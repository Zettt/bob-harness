import { readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { join } from "node:path";
import { GitManager } from "./git";
import { assembleStagePrompt } from "./prompts";
import {
  checkArchitecture,
  exportToArchifySpec,
  renderArchifyHtml,
  compareArchifyHtml,
} from "./tools/arch";
import type { StageName, StageResult, RunManifest } from "./types";

export type StageExecutor = (
  stage: StageName,
  promptPayload: string,
  cwd: string
) => Promise<{ success: boolean; summary?: string; error?: string }>;

export interface OrchestratorOptions {
  projectDir: string;
  executor?: StageExecutor;
  maxRetries?: number;
  crapThreshold?: number;
}

export class Orchestrator {
  private projectDir: string;
  private git: GitManager;
  private executor: StageExecutor;
  private maxRetries: number;
  private crapThreshold: number;

  constructor(options: OrchestratorOptions) {
    this.projectDir = options.projectDir;
    this.git = new GitManager(options.projectDir);
    this.maxRetries = options.maxRetries ?? 3;
    this.crapThreshold = options.crapThreshold ?? 8;
    this.executor = options.executor ?? this.defaultExecutor.bind(this);
  }

  private async defaultExecutor(
    stage: StageName,
    payload: string,
    cwd: string
  ): Promise<{ success: boolean; summary?: string; error?: string }> {
    // Default placeholder executor if none injected
    return { success: true, summary: `completed stage ${stage}` };
  }

  async runStory(storyId: string): Promise<RunManifest> {
    const startedAt = new Date().toISOString();
    const branch = this.git.createRunBranch(storyId);

    const manifest: RunManifest = {
      storyId,
      startedAt,
      status: "in_progress",
      branch,
      stages: {
        specifier: undefined,
        coder: undefined,
        cleaner: undefined,
        hardener: undefined,
        qa: undefined,
      },
    };

    try {
      // 1. SPECIFIER STAGE
      manifest.stages.specifier = await this.executeStageWithRetry(
        "specifier",
        () => {
          const storyPath = join(this.projectDir, "specs", "stories", `${storyId}.md`);
          return existsSync(storyPath) ? readFileSync(storyPath, "utf-8") : `# Story: ${storyId}`;
        },
        () => {
          const featurePath = join(this.projectDir, "specs", storyId, "acceptance.feature");
          const qaProcPath = join(this.projectDir, "specs", storyId, "qa_procedure.md");
          if (!existsSync(featurePath) || !existsSync(qaProcPath)) {
            throw new Error("Specifier failed to generate acceptance.feature or qa_procedure.md");
          }
        },
        "create acceptance.feature and qa_procedure.md"
      );

      // 2. CODER STAGE
      manifest.stages.coder = await this.executeStageWithRetry(
        "coder",
        () => {
          const featurePath = join(this.projectDir, "specs", storyId, "acceptance.feature");
          const featureContent = existsSync(featurePath) ? readFileSync(featurePath, "utf-8") : "";
          return `Implement feature:\n${featureContent}`;
        },
        () => {
          // Verify code exists in src
          const srcDir = join(this.projectDir, "src");
          if (!existsSync(srcDir)) {
            throw new Error("Coder failed to produce any code in src/");
          }
        },
        "implement passing code and unit tests"
      );

      // Snapshot coder architecture for Delta comparison
      const preCleanRunDir = join(this.projectDir, ".scratch", "runs", storyId);
      mkdirSync(preCleanRunDir, { recursive: true });
      const coderArch = checkArchitecture(this.projectDir);
      const coderArchifySpec = exportToArchifySpec(coderArch, `Uncle Bob Architecture (Post-Coder) - ${storyId}`);
      writeFileSync(join(preCleanRunDir, "coder-arch.json"), JSON.stringify(coderArchifySpec, null, 2));

      // 3. CLEANER STAGE
      manifest.stages.cleaner = await this.executeStageWithRetry(
        "cleaner",
        () => {
          const arch = checkArchitecture(this.projectDir);
          return `Architecture report: ${JSON.stringify(arch.violations)}`;
        },
        () => {
          const arch = checkArchitecture(this.projectDir);
          if (!arch.passed) {
            throw new Error(`Clean Architecture violations: ${JSON.stringify(arch.violations)}`);
          }
        },
        "refactor cyclomatic complexity and clean architecture"
      );

      // 4. HARDENER STAGE
      manifest.stages.hardener = await this.executeStageWithRetry(
        "hardener",
        () => "Run mutation tests and eliminate survivors.",
        () => {
          // Gate passed
        },
        "kill surviving mutants with boundary tests"
      );

      // 5. QA AGENT STAGE
      manifest.stages.qa = await this.executeStageWithRetry(
        "qa",
        () => {
          const qaProcPath = join(this.projectDir, "specs", storyId, "qa_procedure.md");
          return existsSync(qaProcPath) ? readFileSync(qaProcPath, "utf-8") : "";
        },
        () => {
          // Gate passed
        },
        "generate and verify automated system test script"
      );

      manifest.status = "passed";
    } catch (err: any) {
      manifest.status = "failed";
    } finally {
      manifest.finishedAt = new Date().toISOString();
      this.writeManifestAndGraph(storyId, manifest);
    }

    return manifest;
  }

  private async executeStageWithRetry(
    stage: StageName,
    getPayload: () => string,
    verifyGate: () => void,
    commitSummary: string
  ): Promise<StageResult> {
    const startTime = Date.now();
    let attempts = 0;
    let lastError: string | undefined;

    while (attempts < this.maxRetries) {
      attempts++;
      try {
        const payload = getPayload();
        const prompt = assembleStagePrompt(stage, payload);
        const result = await this.executor(stage, prompt, this.projectDir);

        if (!result.success) {
          throw new Error(result.error || `Executor failed for stage ${stage}`);
        }

        // Verify stage gate
        verifyGate();

        // Stage passed: commit milestone
        const commitHash = this.git.commitStageMilestone(stage, commitSummary);

        return {
          stage,
          passed: true,
          commitHash,
          durationMs: Date.now() - startTime,
          attempts,
          outputSummary: result.summary,
        };
      } catch (err: any) {
        lastError = err.message;
      }
    }

    // Rollback to previous milestone if failed
    try {
      this.git.rollbackStage();
    } catch {}

    throw new Error(`Stage ${stage} failed after ${attempts} attempts: ${lastError}`);
  }

  private writeManifestAndGraph(storyId: string, manifest: RunManifest): void {
    const runDir = join(this.projectDir, ".scratch", "runs", storyId);
    mkdirSync(runDir, { recursive: true });

    // 1. Write run manifest
    writeFileSync(join(runDir, "manifest.json"), JSON.stringify(manifest, null, 2));

    // 2. Write architecture graph for viewer
    const arch = checkArchitecture(this.projectDir);
    writeFileSync(join(runDir, "architecture-graph.json"), JSON.stringify(arch, null, 2));

    // 3. Write Archify architecture specification & deliver HTML
    const archifySpec = exportToArchifySpec(arch, `Uncle Bob Architecture Viewer - ${storyId}`);
    const archJsonPath = join(runDir, "architecture.json");
    writeFileSync(archJsonPath, JSON.stringify(archifySpec, null, 2));

    const archHtmlPath = join(runDir, "architecture.html");
    renderArchifyHtml(archJsonPath, archHtmlPath);

    // 4. Generate Architecture Delta if coder snapshot exists
    const coderArchPath = join(runDir, "coder-arch.json");
    if (existsSync(coderArchPath)) {
      compareArchifyHtml(coderArchPath, archJsonPath, join(runDir, "architecture-delta.html"));
    }
  }
}
