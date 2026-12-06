#!/usr/bin/env bun
import {
  checkArchitecture,
  exportToArchifySpec,
  renderStandaloneArchitectureHtml,
  detectArchifyInstallation,
} from "./tools/arch";
import { analyzeFileCrap, parseLcov, type LcovCoverageData } from "./tools/crap";
import { evaluateFileMutation } from "./tools/mutation";
import { execSync } from "node:child_process";
import { basename, dirname, join, resolve } from "node:path";
import { existsSync, statSync, readdirSync, readFileSync, mkdirSync, writeFileSync } from "node:fs";

const HELP_TEXT = `Bob Harness Deterministic Verification CLI

Commands:
  view [--story <id>] [--project <dir>]     Open architecture diagram in default browser
  check-arch [dir] [--html <out.html>]      Verify Clean Architecture inward dependency boundaries
  check-crap [--file <path> | <dir>]        Calculate cyclomatic complexity and CRAP score
  check-mutation --file <path> [--diff]     Execute AST mutation testing and verify 100% kill rate
`;

const IGNORED_CLI_DIRS = new Set(["node_modules", ".git", "dist", ".scratch"]);

function isSourceCodeFile(entry: string): boolean {
  if (!/\.(ts|tsx|js|jsx)$/.test(entry)) return false;
  return !entry.includes(".test.") && !entry.includes(".spec.") && !entry.endsWith(".d.ts");
}

function collectDirSourceFiles(dir: string, acc: string[]): void {
  for (const entry of readdirSync(dir)) {
    if (IGNORED_CLI_DIRS.has(entry)) continue;
    scanTsFilesInto(join(dir, entry), acc);
  }
}

function scanTsFilesInto(target: string, acc: string[]): void {
  if (!existsSync(target)) return;
  if (statSync(target).isDirectory()) {
    collectDirSourceFiles(target, acc);
  } else if (isSourceCodeFile(basename(target))) {
    acc.push(target);
  }
}

export function scanTsFiles(target: string): string[] {
  const results: string[] = [];
  scanTsFilesInto(target, results);
  return results;
}

function getFlagValue(args: string[], flag: string): string | undefined {
  const idx = args.indexOf(flag);
  return idx !== -1 ? args[idx + 1] : undefined;
}

function getFirstPositional(args: string[]): string | undefined {
  return args[1] && !args[1].startsWith("--") ? args[1] : undefined;
}

export function openFileInBrowser(htmlPath: string, runner: (cmd: string) => void = (c) => execSync(c)): void {
  try {
    runner(`open "${htmlPath}"`);
  } catch {
    try {
      runner(`xdg-open "${htmlPath}"`);
    } catch {
      console.log(`Open in browser: file://${htmlPath}`);
    }
  }
}

function loadOrScanReport(projectDir: string, graphJsonPath: string) {
  if (existsSync(graphJsonPath)) {
    return JSON.parse(readFileSync(graphJsonPath, "utf-8"));
  }
  return checkArchitecture(projectDir);
}

function handleView(args: string[]): number {
  const storyId = getFlagValue(args, "--story") ?? "story-01";
  const projectDir = getFlagValue(args, "--project") ?? process.cwd();
  const runsDir = join(projectDir, ".scratch", "runs", storyId);
  const htmlPath = join(runsDir, "architecture.html");
  const graphJsonPath = join(runsDir, "architecture-graph.json");

  if (!existsSync(htmlPath)) {
    const report = loadOrScanReport(projectDir, graphJsonPath);
    if (report.zeroModulesScanned) {
      console.error(`Error: Zero source modules found in ${projectDir} for story '${storyId}'.`);
      return 1;
    }
    renderStandaloneArchitectureHtml(report, htmlPath, { title: `Architecture - ${storyId}` });
  }

  console.log(`Architecture diagram ready: ${htmlPath}`);
  console.log(detectArchifyInstallation().message);
  if (!args.includes("--no-open")) {
    openFileInBrowser(htmlPath);
  }
  return 0;
}

function resolveOptionalOutputFlag(args: string[], flag: string, fallback: string): string {
  const raw = getFlagValue(args, flag);
  return raw && !raw.startsWith("--") ? raw : fallback;
}

function exportCheckArchArtifacts(args: string[], report: ReturnType<typeof checkArchitecture>): void {
  const wantsHtml = args.includes("--html");
  const wantsArchify = args.includes("--archify");
  if (!wantsHtml && !wantsArchify) return;

  if (wantsHtml) {
    const outHtml = resolveOptionalOutputFlag(args, "--html", "architecture.html");
    renderStandaloneArchitectureHtml(report, outHtml, { title: "Clean Architecture Verification" });
    console.log(`Exported standalone HTML diagram to: ${outHtml}`);
  }
  if (wantsArchify) {
    const outJson = resolveOptionalOutputFlag(args, "--archify", "architecture.json");
    const spec = exportToArchifySpec(report, { title: "Clean Architecture Verification", includeSources: true });
    mkdirSync(dirname(outJson), { recursive: true });
    writeFileSync(outJson, JSON.stringify(spec, null, 2), "utf-8");
    console.log(`Exported Archify IR specification to: ${outJson}`);
  }
  console.log(detectArchifyInstallation().message);
}

function handleCheckArch(args: string[]): number {
  console.log("Running Clean Architecture Boundary Checker...");
  const positional = getFirstPositional(args) ?? process.cwd();
  const report = checkArchitecture(positional, { rulesPath: getFlagValue(args, "--rules") });

  if (report.zeroModulesScanned) {
    console.error(`FAIL: Zero source modules found in ${positional}.`);
    return 1;
  }

  exportCheckArchArtifacts(args, report);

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

function runCoverageCollection(args: string[]): string {
  const testCmd =
    getFlagValue(args, "--test-cmd") ??
    "bun test --coverage --coverage-reporter=lcov --coverage-dir=.scratch/coverage";
  execSync(testCmd, { stdio: "inherit" });
  return ".scratch/coverage/lcov.info";
}

function resolveLcovRoot(lcovPath: string): string {
  const abs = resolve(lcovPath);
  const norm = abs.replace(/\\/g, "/");
  if (norm.endsWith("/.scratch/coverage/lcov.info")) {
    return dirname(dirname(dirname(abs)));
  }
  return dirname(abs);
}

function resolveCliLcovData(args: string[]): { lcovData: LcovCoverageData; rootDir: string } | undefined {
  const lcovPath = getFlagValue(args, "--lcov") ?? (args.includes("--coverage") ? runCoverageCollection(args) : undefined);
  if (!lcovPath) return undefined;
  if (!existsSync(lcovPath)) throw new Error(`LCOV file not found: ${lcovPath}`);
  const rootDir = resolveLcovRoot(lcovPath);
  return { lcovData: parseLcov(readFileSync(lcovPath, "utf-8"), rootDir), rootDir };
}

function printCrapViolations(
  file: string,
  maxFoundCrap: number,
  violations: ReturnType<typeof analyzeFileCrap>["violations"],
  isStatic: boolean
): void {
  console.error(`\nCRAP VIOLATION in ${file} (Max CRAP: ${maxFoundCrap}):`);
  for (const fn of violations) {
    const covLabel = isStatic ? "N/A (static)" : `${Math.round(fn.coverage * 1000) / 10}%`;
    console.error(`  - ${fn.functionName} (line ${fn.line}): CC=${fn.cyclomaticComplexity}, Cov=${covLabel}, CRAP=${fn.crap}`);
  }
}

function auditFilesForCrap(files: string[], threshold: number, lcovInfo?: { lcovData: LcovCoverageData; rootDir: string }): number {
  let totalViolations = 0;
  for (const file of files) {
    const report = analyzeFileCrap(file, undefined, threshold, {
      lcovData: lcovInfo?.lcovData,
      rootDir: lcovInfo?.rootDir ?? process.cwd(),
    });
    if (report.passed) continue;
    totalViolations += report.violations.length;
    printCrapViolations(file, report.maxFoundCrap, report.violations, report.mode === "static");
  }
  return totalViolations;
}

function handleCheckCrap(args: string[]): number {
  const targetPath = getFlagValue(args, "--file") ?? getFirstPositional(args) ?? "src/";
  const threshold = parseFloat(getFlagValue(args, "--threshold") ?? "8");
  const files = scanTsFiles(targetPath);

  if (files.length === 0) {
    console.error(`No source files found in: ${targetPath}`);
    return 1;
  }

  const lcovInfo = resolveCliLcovData(args);
  if (!lcovInfo) {
    console.log(
      "Note: Running in static complexity-only mode (pass --lcov <lcov.info> or --coverage for coverage-weighted CRAP scores)."
    );
  }

  const totalViolations = auditFilesForCrap(files, threshold, lcovInfo);
  if (totalViolations === 0) {
    console.log(`PASS: All analyzed functions in ${files.length} file(s) satisfy CRAP <= ${threshold}.`);
    return 0;
  }

  console.error(`\nFAIL: ${totalViolations} function(s) exceed CRAP threshold ${threshold}.`);
  return 1;
}

function parseLineRange(args: string[]): [number, number] | undefined {
  const idx = args.indexOf("--range");
  if (idx === -1 || !args[idx + 1] || !args[idx + 2]) return undefined;
  return [parseInt(args[idx + 1], 10), parseInt(args[idx + 2], 10)];
}

function printMutationFailures(report: ReturnType<typeof evaluateFileMutation>): void {
  if (report.survivors.length > 0) {
    console.error(`\nFAIL: ${report.survivors.length} mutant(s) survived on tested lines:`);
    for (const s of report.survivors) {
      console.error(`  - Line ${s.line} [${s.mutatorName}]: '${s.originalSnippet}' -> '${s.mutatedSnippet}'`);
    }
  }
  const uncovered = report.noCoverageMutants ?? [];
  if (uncovered.length > 0) {
    console.error(`\nFAIL: ${uncovered.length} mutant(s) on uncovered lines (no-coverage):`);
    for (const u of uncovered) {
      console.error(`  - Line ${u.line} [${u.mutatorName}]: '${u.originalSnippet}'`);
    }
  }
}

function formatMutationPassBanner(totalMutants: number): string {
  return totalMutants === 0
    ? "PASS: 0/0 mutants in scope (no modified lines or mutable operators)."
    : "PASS: 100% mutant kill rate achieved.";
}

function handleCheckMutation(args: string[]): number {
  const filePath = getFlagValue(args, "--file") ?? getFirstPositional(args);
  if (!filePath) {
    console.error(
      "Usage: bob-harness check-mutation --file <path> [--test-cmd <cmd>] [--diff] [--base <ref>] [--range <start> <end>] [--lcov <path>]"
    );
    return 1;
  }

  const report = evaluateFileMutation(filePath, {
    useGitDiff: args.includes("--diff") || args.includes("--git-diff"),
    baseRef: getFlagValue(args, "--base"),
    testCommand: getFlagValue(args, "--test-cmd"),
    lineRange: parseLineRange(args),
    lcovData: resolveCliLcovData(args)?.lcovData,
  });

  console.log(`\nMutation Report for ${filePath}:`);
  console.log(`Status: ${report.passed ? "PASS" : "FAIL"}`);
  console.log(`Score: ${report.mutationScore}% (${report.killedMutants}/${report.totalMutants} killed)`);

  if (report.passed) {
    console.log(formatMutationPassBanner(report.totalMutants));
    return 0;
  }

  printMutationFailures(report);
  return 1;
}

const CLI_HANDLERS: Record<string, (cliArgs: string[]) => number> = {
  view: handleView,
  "check-arch": handleCheckArch,
  "check-crap": handleCheckCrap,
  "check-mutation": handleCheckMutation,
};

function isHelpCommand(command: string | undefined): boolean {
  return !command || command === "help" || command === "--help" || command === "-h";
}

export function dispatchCli(args: string[]): number {
  const command = args[0];
  if (isHelpCommand(command)) {
    console.log(HELP_TEXT);
    return 0;
  }

  const handler = CLI_HANDLERS[command];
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
