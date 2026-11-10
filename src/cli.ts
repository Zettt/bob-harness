#!/usr/bin/env bun
import { Orchestrator } from "./orchestrator";
import { checkArchitecture, exportToArchifySpec, renderArchifyHtml } from "./tools/arch";
import { analyzeFileCrap } from "./tools/crap";
import { evaluateFileMutation } from "./tools/mutation";
import { execSync } from "node:child_process";
import { join } from "node:path";
import { existsSync, statSync, readdirSync } from "node:fs";

const args = process.argv.slice(2);
const command = args[0] || "help";

function scanTsFiles(target: string): string[] {
  if (!existsSync(target)) return [];
  const stat = statSync(target);
  if (!stat.isDirectory()) {
    return [target];
  }
  const results: string[] = [];
  const entries = readdirSync(target);
  for (const entry of entries) {
    if (entry === "node_modules" || entry === ".git" || entry === "dist") continue;
    const full = join(target, entry);
    const s = statSync(full);
    if (s.isDirectory()) {
      results.push(...scanTsFiles(full));
    } else if (/\.(ts|tsx|js|jsx)$/.test(entry) && !entry.includes(".test.") && !entry.includes(".spec.")) {
      results.push(full);
    }
  }
  return results;
}

async function main() {
  switch (command) {
    case "run": {
      const storyIndex = args.indexOf("--story");
      const storyId = storyIndex !== -1 ? args[storyIndex + 1] : "story-01";
      console.log(`Starting Uncle Bob 5-Agent Harness for story: ${storyId}`);
      
      const orchestrator = new Orchestrator({
        projectDir: process.cwd(),
      });
      
      const manifest = await orchestrator.runStory(storyId);
      console.log("\nPipeline Execution Finished:");
      console.log(`Status: ${manifest.status.toUpperCase()}`);
      console.log(`Branch: ${manifest.branch}`);
      console.log(`Manifest: .scratch/runs/${storyId}/manifest.json`);
      break;
    }

    case "view": {
      const storyIndex = args.indexOf("--story");
      const storyId = storyIndex !== -1 ? args[storyIndex + 1] : "story-01";
      const projectIndex = args.indexOf("--project");
      const projectDir = projectIndex !== -1 ? args[projectIndex + 1] : process.cwd();

      const runsDir = join(projectDir, ".scratch", "runs", storyId);
      const htmlPath = join(runsDir, "architecture.html");
      const jsonPath = join(runsDir, "architecture.json");

      if (!existsSync(htmlPath)) {
        if (existsSync(jsonPath)) {
          console.log(`Compiling Archify HTML from ${jsonPath}...`);
          renderArchifyHtml(jsonPath, htmlPath);
        } else {
          console.error(`Error: No architecture artifact found for story: ${storyId}`);
          console.error(`Expected: ${htmlPath} or ${jsonPath}`);
          process.exit(1);
        }
      }

      console.log(`Opening Archify Architecture diagram: ${htmlPath}`);
      try {
        execSync(`open "${htmlPath}"`);
      } catch {
        try {
          execSync(`xdg-open "${htmlPath}"`);
        } catch {
          console.log(`Open in browser: file://${htmlPath}`);
        }
      }
      break;
    }

    case "check-arch": {
      console.log("Running Clean Architecture Boundary Checker...");
      const targetDir = args[1] && !args[1].startsWith("--") ? args[1] : process.cwd();
      const report = checkArchitecture(targetDir);

      const htmlIndex = args.indexOf("--html");
      if (htmlIndex !== -1) {
        const outHtml = args[htmlIndex + 1] || "architecture.html";
        const spec = exportToArchifySpec(report, "Clean Architecture Verification");
        const res = renderArchifyHtml(spec, outHtml);
        if (res.success) {
          console.log(`Exported Archify HTML diagram to: ${outHtml}`);
        } else {
          console.error(`Warning: Failed to render Archify HTML: ${res.error}`);
        }
      }

      if (report.passed) {
        console.log(`PASS: Zero architectural violations detected across ${report.graph.nodes.length} modules.`);
        process.exit(0);
      } else {
        console.error(`FAIL: ${report.violations.length} architectural boundary violations detected:`);
        for (const v of report.violations) {
          console.error(`  - ${v.from} -> ${v.to} (line ${v.line}): ${v.rule}`);
        }
        process.exit(1);
      }
      break;
    }

    case "check-crap": {
      const fileIndex = args.indexOf("--file");
      let targetPath = fileIndex !== -1 ? args[fileIndex + 1] : undefined;
      if (!targetPath && args[1] && !args[1].startsWith("--")) {
        targetPath = args[1];
      }
      if (!targetPath) {
        targetPath = "src/";
      }

      const files = scanTsFiles(targetPath);
      if (files.length === 0) {
        console.error(`No source files found in: ${targetPath}`);
        process.exit(1);
      }

      let allPassed = true;
      let totalViolations = 0;

      for (const file of files) {
        const report = analyzeFileCrap(file);
        if (!report.passed) {
          allPassed = false;
          totalViolations += report.violations.length;
          console.error(`\nCRAP VIOLATION in ${file} (Max CRAP: ${report.maxFoundCrap}):`);
          for (const fn of report.violations) {
            console.error(`  - ${fn.functionName} (line ${fn.line}): CC=${fn.cyclomaticComplexity}, Cov=${fn.coverage * 100}%, CRAP=${fn.crap}`);
          }
        }
      }

      if (allPassed) {
        console.log(`PASS: All analyzed functions in ${files.length} file(s) satisfy CRAP <= 8.`);
        process.exit(0);
      } else {
        console.error(`\nFAIL: ${totalViolations} function(s) exceed CRAP threshold 8.`);
        process.exit(1);
      }
      break;
    }

    case "check-mutation": {
      const fileIndex = args.indexOf("--file");
      let filePath = fileIndex !== -1 ? args[fileIndex + 1] : undefined;
      if (!filePath && args[1] && !args[1].startsWith("--")) {
        filePath = args[1];
      }

      if (!filePath) {
        console.error("Usage: bob-harness check-mutation --file <path> [--range <start> <end>] [--diff]");
        process.exit(1);
      }

      const useGitDiff = args.includes("--diff") || args.includes("--git-diff");
      const rangeIndex = args.indexOf("--range");
      let lineRange: [number, number] | undefined;
      if (rangeIndex !== -1 && args[rangeIndex + 1] && args[rangeIndex + 2]) {
        lineRange = [parseInt(args[rangeIndex + 1], 10), parseInt(args[rangeIndex + 2], 10)];
      }

      console.log(`Evaluating mutation tests for ${filePath}...`);
      try {
        const report = evaluateFileMutation(filePath, {
          useGitDiff,
          lineRange,
        });

        console.log(`\nMutation Report for ${filePath}:`);
        console.log(`Status: ${report.passed ? "PASS" : "FAIL"}`);
        console.log(`Score: ${report.mutationScore}% (${report.killedMutants}/${report.totalMutants} killed)`);

        if (report.survivors.length > 0) {
          console.error(`\nFAIL: ${report.survivors.length} mutant(s) survived:`);
          for (const s of report.survivors) {
            console.error(`  - Line ${s.line} [${s.mutatorName}]: '${s.originalSnippet}' -> '${s.mutatedSnippet}'`);
          }
          process.exit(1);
        } else {
          console.log("PASS: 100% mutant kill rate achieved.");
          process.exit(0);
        }
      } catch (err: any) {
        console.error("Mutation Error:", err.message);
        process.exit(1);
      }
      break;
    }

    default:
      console.log(`Uncle Bob 5-Agent TDD/Mutation/CRAP Harness CLI

Commands:
  run --story <story-id>                    Execute the full 5-stage pipeline for a story
  view [--story <id>]                       Open standalone Archify architecture diagram in default browser
  check-arch [dir] [--html <out.html>]      Verify Clean Architecture inward dependency boundaries
  check-crap [--file <path> | <dir>]        Calculate cyclomatic complexity and CRAP score
  check-mutation --file <path> [--diff]     Execute AST mutation testing and verify 100% kill rate
`);
      break;
  }
}

main().catch((err) => {
  console.error("Fatal Error:", err);
  process.exit(1);
});
