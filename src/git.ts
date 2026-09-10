import { spawnSync } from "node:child_process";
import type { StageName } from "./types";

export class GitManager {
  private cwd: string;

  constructor(cwd: string = process.cwd()) {
    this.cwd = cwd;
  }

  private runGit(args: string[]): string {
    const result = spawnSync("git", args, { cwd: this.cwd, encoding: "utf-8" });
    if (result.status !== 0) {
      throw new Error(`git ${args.join(" ")} failed: ${result.stderr.trim()}`);
    }
    return result.stdout.trim();
  }

  getCurrentBranch(): string {
    return this.runGit(["rev-parse", "--abbrev-ref", "HEAD"]);
  }

  createRunBranch(storyId: string): string {
    const branchName = `run/${storyId}`;
    try {
      this.runGit(["checkout", "-b", branchName]);
    } catch {
      this.runGit(["checkout", branchName]);
    }
    return branchName;
  }

  commitStageMilestone(stage: StageName, summary: string): string {
    this.runGit(["add", "-A"]);
    const status = this.runGit(["status", "--porcelain"]);
    if (!status) {
      return this.getLatestCommitHash();
    }
    const message = `[stage:${stage}] ${summary}`;
    this.runGit(["commit", "-m", message]);
    return this.getLatestCommitHash();
  }

  rollbackStage(): void {
    this.runGit(["reset", "--hard", "HEAD~1"]);
  }

  getLatestCommitHash(): string {
    return this.runGit(["rev-parse", "HEAD"]);
  }

  getLatestCommitMessage(): string {
    return this.runGit(["log", "-1", "--pretty=%B"]);
  }

  getDiffFiles(baseBranch: string = "main"): string[] {
    try {
      const output = this.runGit(["diff", "--name-only", `${baseBranch}...HEAD`]);
      return output ? output.split("\n").filter(Boolean) : [];
    } catch {
      const fallback = this.runGit(["status", "--porcelain"]);
      return fallback
        ? fallback.split("\n").map((l) => l.slice(3)).filter(Boolean)
        : [];
    }
  }
}
