#!/usr/bin/env bun
import { Orchestrator } from "./orchestrator";
import { checkArchitecture, exportToArchifySpec, renderArchifyHtml } from "./tools/arch";
import { analyzeFileCrap } from "./tools/crap";
import { execSync } from "node:child_process";
import { join } from "node:path";
import { existsSync } from "node:fs";

const args = process.argv.slice(2);
const command = args[0] || "help";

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
      const report = checkArchitecture(process.cwd());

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
      const filePath = fileIndex !== -1 ? args[fileIndex + 1] : undefined;
      if (!filePath) {
        console.error("Usage: bob-harness check-crap --file <path>");
        process.exit(1);
      }
      const report = analyzeFileCrap(filePath);
      console.log(`CRAP Analysis for ${filePath}:`);
      console.log(`Status: ${report.passed ? "PASS" : "FAIL"} (Threshold: ${report.maxAllowedCrap})`);
      console.log(`Max Found CRAP: ${report.maxFoundCrap}`);
      for (const fn of report.functions) {
        console.log(`  - ${fn.functionName} (line ${fn.line}): CC=${fn.cyclomaticComplexity}, Cov=${fn.coverage * 100}%, CRAP=${fn.crap}`);
      }
      process.exit(report.passed ? 0 : 1);
      break;
    }

    default:
      console.log(`Uncle Bob 5-Agent TDD/Mutation/CRAP Harness CLI

Commands:
  run --story <story-id>      Execute the full 5-stage pipeline for a story
  view [--story <id>]         Open standalone Archify architecture diagram in default browser
  check-arch                  Verify Clean Architecture inward dependency boundaries
  check-crap --file <path>    Calculate cyclomatic complexity and CRAP score for a file
`);
      break;
  }
}

main().catch((err) => {
  console.error("Fatal Error:", err);
  process.exit(1);
});
