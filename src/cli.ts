#!/usr/bin/env bun
import { checkArchitecture, exportToArchifySpec, renderArchifyHtml } from "./tools/arch";
import { analyzeFileCrap } from "./tools/crap";
import { evaluateFileMutation } from "./tools/mutation";
import { execSync } from "node:child_process";
import { join } from "node:path";
import { existsSync, statSync, readdirSync } from "node:fs";

const HELP_TEXT = `Bob Harness Deterministic Verification CLI

Commands:
  view [--story <id>] [--project <dir>]     Open architecture diagram in default browser
  check-arch [dir] [--html <out.html>]      Verify Clean Architecture inward dependency boundaries
  check-crap [--file <path> | <dir>]        Calculate cyclomatic complexity and CRAP score
  check-mutation --file <path> [--diff]     Execute AST mutation testing and verify 100% kill rate
`;

function isSourceCodeFile(entry: string): boolean {
  return /\.(ts|tsx|js|jsx)$/.test(entry) && !entry.includes(".test.") && !entry.includes(".spec.") && !entry.endsWith(".d.ts");
}

function scanTsFiles(target: string): string[] {
  if (!existsSync(target)) return [];
  if (!statSync(target).isDirectory()) return [target];

  const results: string[] = [];
  for (const entry of readdirSync(target)) {
    if (entry === "node_modules" || entry === ".git" || entry === "dist" || entry === ".scratch") continue;
    const full = join(target, entry);
    if (statSync(full).isDirectory()) {
      results.push(...scanTsFiles(full));
    } else if (isSourceCodeFile(entry)) {
      results.push(full);
    }
  }
  return results;
}

function getFlagValue(args: string[], flag: string): string | undefined {
  const idx = args.indexOf(flag);
  return idx !== -1 ? args[idx + 1] : undefined;
}

function openFileInBrowser(htmlPath: string): void {
  try {
    execSync(`open "${htmlPath}"`);
  } catch {
    try {
      execSync(`xdg-open "${htmlPath}"`);
    } catch {
      console.log(`Open in browser: file://${htmlPath}`);
    }
  }
}

function handleView(args: string[]): number {
  const storyId = getFlagValue(args, "--story") ?? "story-01";
  const projectDir = getFlagValue(args, "--project") ?? process.cwd();
  const runsDir = join(projectDir, ".scratch", "runs", storyId);
  const htmlPath = join(runsDir, "architecture.html");
  const jsonPath = join(runsDir, "architecture.json");

  if (!existsSync(htmlPath)) {
    if (!existsSync(jsonPath)) {
      console.error(`Error: No architecture artifact found for story: ${storyId}`);
      return 1;
    }
    renderArchifyHtml(jsonPath, htmlPath);
  }

  console.log(`Opening Architecture diagram: ${htmlPath}`);
  openFileInBrowser(htmlPath);
  return 0;
}

function handleCheckArch(args: string[]): number {
  console.log("Running Clean Architecture Boundary Checker...");
  const positional = args[1] && !args[1].startsWith("--") ? args[1] : process.cwd();
  const rulesPath = getFlagValue(args, "--rules");
  const report = checkArchitecture(positional, { rulesPath });

  if (report.zeroModulesScanned) {
    console.error(`FAIL: Zero source modules found in ${positional}.`);
    return 1;
  }

  if (args.includes("--html")) {
    const outHtml = getFlagValue(args, "--html") ?? "architecture.html";
    const spec = exportToArchifySpec(report, "Clean Architecture Verification");
    const res = renderArchifyHtml(spec, outHtml);
    if (res.success) console.log(`Exported HTML diagram to: ${outHtml}`);
  }

  if (report.passed) {
    console.log(`PASS: Zero architectural violations detected across ${report.graph.nodes.length} modules.`);
    return 0;
  }

  console.error(`FAIL: ${report.violations.length} architectural boundary violations detected:`);
  for (const v of report.violations) {
    console.error(`  - ${v.from} -> ${v.to} (line ${v.line}): ${v.rule}`);
  }
  return 1;
}

function handleCheckCrap(args: string[]): number {
  const positional = args[1] && !args[1].startsWith("--") ? args[1] : undefined;
  const targetPath = getFlagValue(args, "--file") ?? positional ?? "src/";
  const files = scanTsFiles(targetPath);

  if (files.length === 0) {
    console.error(`No source files found in: ${targetPath}`);
    return 1;
  }

  let totalViolations = 0;
  for (const file of files) {
    const report = analyzeFileCrap(file);
    if (report.passed) continue;
    totalViolations += report.violations.length;
    console.error(`\nCRAP VIOLATION in ${file} (Max CRAP: ${report.maxFoundCrap}):`);
    for (const fn of report.violations) {
      console.error(`  - ${fn.functionName} (line ${fn.line}): CC=${fn.cyclomaticComplexity}, Cov=${fn.coverage * 100}%, CRAP=${fn.crap}`);
    }
  }

  if (totalViolations === 0) {
    console.log(`PASS: All analyzed functions in ${files.length} file(s) satisfy CRAP <= 8.`);
    return 0;
  }

  console.error(`\nFAIL: ${totalViolations} function(s) exceed CRAP threshold 8.`);
  return 1;
}

function parseLineRange(args: string[]): [number, number] | undefined {
  const idx = args.indexOf("--range");
  if (idx === -1 || !args[idx + 1] || !args[idx + 2]) return undefined;
  return [parseInt(args[idx + 1], 10), parseInt(args[idx + 2], 10)];
}

function handleCheckMutation(args: string[]): number {
  const positional = args[1] && !args[1].startsWith("--") ? args[1] : undefined;
  const filePath = getFlagValue(args, "--file") ?? positional;
  if (!filePath) {
    console.error("Usage: bob-harness check-mutation --file <path> [--range <start> <end>] [--diff]");
    return 1;
  }

  const useGitDiff = args.includes("--diff") || args.includes("--git-diff");
  const report = evaluateFileMutation(filePath, {
    useGitDiff,
    lineRange: parseLineRange(args),
  });

  console.log(`\nMutation Report for ${filePath}:`);
  console.log(`Status: ${report.passed ? "PASS" : "FAIL"}`);
  console.log(`Score: ${report.mutationScore}% (${report.killedMutants}/${report.totalMutants} killed)`);

  if (report.passed) {
    console.log("PASS: 100% mutant kill rate achieved.");
    return 0;
  }

  console.error(`\nFAIL: ${report.survivors.length} mutant(s) survived:`);
  for (const s of report.survivors) {
    console.error(`  - Line ${s.line} [${s.mutatorName}]: '${s.originalSnippet}' -> '${s.mutatedSnippet}'`);
  }
  return 1;
}

export function dispatchCli(args: string[]): number {
  const command = args[0];
  if (!command || command === "help" || command === "--help" || command === "-h") {
    console.log(HELP_TEXT);
    return 0;
  }

  const handlers: Record<string, (cliArgs: string[]) => number> = {
    view: handleView,
    "check-arch": handleCheckArch,
    "check-crap": handleCheckCrap,
    "check-mutation": handleCheckMutation,
  };

  const handler = handlers[command];
  if (!handler) {
    console.error(`Unknown command: ${command}\n\n${HELP_TEXT}`);
    return 1;
  }

  try {
    return handler(args);
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    console.error(`Error: ${message}`);
    return 1;
  }
}

if (import.meta.main) {
  process.exit(dispatchCli(process.argv.slice(2)));
}
