import { readFileSync, writeFileSync, copyFileSync, unlinkSync, existsSync } from "node:fs";
import { execSync } from "node:child_process";
import type { Mutant, MutationReport } from "../types";

export interface MutatorRule {
  name: string;
  pattern: RegExp;
  replacement: string;
}

export const DEFAULT_MUTATOR_RULES: MutatorRule[] = [
  { name: "GreaterThanOrEqual", pattern: />=/g, replacement: ">" },
  { name: "LessThanOrEqual", pattern: /<=/g, replacement: "<" },
  { name: "StrictEquality", pattern: /===/g, replacement: "!==" },
  { name: "StrictInequality", pattern: /!==/g, replacement: "===" },
  { name: "AdditionToSubtraction", pattern: /(?<=\s)\+(?=\s)/g, replacement: "-" },
  { name: "SubtractionToAddition", pattern: /(?<=\s)\-(?=\s)/g, replacement: "+" },
  { name: "BooleanTrue", pattern: /\btrue\b/g, replacement: "false" },
  { name: "BooleanFalse", pattern: /\bfalse\b/g, replacement: "true" },
  { name: "LogicalAnd", pattern: /&&/g, replacement: "||" },
  { name: "LogicalOr", pattern: /\|\|/g, replacement: "&&" },
];

export function stripStrings(line: string): string {
  return line.replace(/(\`[^\`]*\`|"[^"]*"|'[^']*')/g, '""');
}

export function generateMutants(
  code: string,
  fileName: string = "file.ts",
  lineRange?: [number, number]
): Mutant[] {
  const lines = code.split("\n");
  const mutants: Mutant[] = [];
  let counter = 1;

  for (let i = 0; i < lines.length; i++) {
    const lineNum = i + 1;
    if (lineRange && (lineNum < lineRange[0] || lineNum > lineRange[1])) {
      continue;
    }

    const lineText = lines[i];
    const trimmed = lineText.trim();
    if (!trimmed || trimmed.startsWith("//") || trimmed.startsWith("/*") || trimmed.startsWith("*")) {
      continue;
    }

    // Skip import and export statements
    if (trimmed.startsWith("import ") || trimmed.startsWith("export type ") || trimmed.startsWith("export interface ")) {
      continue;
    }

    const stripped = stripStrings(lineText);

    for (const rule of DEFAULT_MUTATOR_RULES) {
      rule.pattern.lastIndex = 0;
      if (rule.pattern.test(stripped)) {
        rule.pattern.lastIndex = 0;
        // Mutate only the first match on the line
        const mutatedLine = lineText.replace(rule.pattern, rule.replacement);
        if (mutatedLine !== lineText) {
          mutants.push({
            id: `mutant-${counter++}`,
            file: fileName,
            line: lineNum,
            mutatorName: rule.name,
            originalSnippet: lineText.trim(),
            mutatedSnippet: mutatedLine.trim(),
            killed: false,
          });
        }
      }
    }
  }

  return mutants;
}

export function evaluateMutant(
  mutant: Mutant,
  testRunner: () => { success: boolean; error?: string }
): Mutant {
  const result = testRunner();
  return {
    ...mutant,
    killed: !result.success,
    output: result.error,
  };
}

export function runMutationSuite(
  mutants: Mutant[],
  testRunner: (mutant: Mutant) => { success: boolean; error?: string }
): MutationReport {
  let killed = 0;
  const survivors: Mutant[] = [];

  for (const mutant of mutants) {
    const evaluated = evaluateMutant(mutant, () => testRunner(mutant));
    if (evaluated.killed) {
      killed++;
    } else {
      survivors.push(evaluated);
    }
  }

  const total = mutants.length;
  const mutationScore = total === 0 ? 100 : Math.round((killed / total) * 100);

  return {
    totalMutants: total,
    killedMutants: killed,
    survivedMutants: survivors.length,
    mutationScore,
    passed: survivors.length === 0,
    survivors,
  };
}

export function getModifiedLinesFromGit(filePath: string, cwd: string = process.cwd()): [number, number][] {
  try {
    const diff = execSync(`git diff -U0 HEAD -- "${filePath}"`, {
      cwd,
      encoding: "utf-8",
      stdio: ["ignore", "pipe", "ignore"],
    });

    const ranges: [number, number][] = [];
    const hunkHeaderRegex = /^@@ -\d+(?:,\d+)? \+(\d+)(?:,(\d+))? @@/gm;
    let match: RegExpExecArray | null;

    while ((match = hunkHeaderRegex.exec(diff)) !== null) {
      const start = parseInt(match[1], 10);
      const count = match[2] !== undefined ? parseInt(match[2], 10) : 1;
      if (count > 0) {
        ranges.push([start, start + count - 1]);
      }
    }
    return ranges;
  } catch {
    return [];
  }
}

export function evaluateFileMutation(
  filePath: string,
  options: {
    testCommand?: string;
    lineRange?: [number, number];
    useGitDiff?: boolean;
    cwd?: string;
  } = {}
): MutationReport {
  const cwd = options.cwd || process.cwd();
  const testCmd = options.testCommand || "bun test";

  if (!existsSync(filePath)) {
    throw new Error(`File not found: ${filePath}`);
  }

  const originalContent = readFileSync(filePath, "utf-8");
  const backupPath = `${filePath}.bak`;
  copyFileSync(filePath, backupPath);

  let mutants: Mutant[] = [];

  try {
    if (options.useGitDiff) {
      const ranges = getModifiedLinesFromGit(filePath, cwd);
      if (ranges.length === 0) {
        // No modifications detected or diff empty
        mutants = generateMutants(originalContent, filePath);
      } else {
        for (const range of ranges) {
          mutants.push(...generateMutants(originalContent, filePath, range));
        }
      }
    } else {
      mutants = generateMutants(originalContent, filePath, options.lineRange);
    }

    // Baseline test check
    let baselinePassed = false;
    try {
      execSync(testCmd, { cwd, stdio: ["ignore", "pipe", "pipe"] });
      baselinePassed = true;
    } catch {
      baselinePassed = false;
    }

    if (!baselinePassed) {
      throw new Error(`Baseline test suite fails before mutation testing runs: '${testCmd}'`);
    }

    const report = runMutationSuite(mutants, (mutant) => {
      const lines = originalContent.split("\n");
      const lineIdx = mutant.line - 1;
      const rule = DEFAULT_MUTATOR_RULES.find((r) => r.name === mutant.mutatorName);
      if (!rule) return { success: true };

      rule.pattern.lastIndex = 0;
      lines[lineIdx] = lines[lineIdx].replace(rule.pattern, rule.replacement);
      writeFileSync(filePath, lines.join("\n"), "utf-8");

      try {
        execSync(testCmd, { cwd, stdio: ["ignore", "pipe", "pipe"] });
        // Tests passed -> mutant survived
        return { success: true };
      } catch (err: any) {
        // Tests failed -> mutant killed
        return {
          success: false,
          error: (err.stdout ? err.stdout.toString() : "") + (err.stderr ? err.stderr.toString() : ""),
        };
      }
    });

    report.file = filePath;
    return report;
  } finally {
    if (existsSync(backupPath)) {
      copyFileSync(backupPath, filePath);
      unlinkSync(backupPath);
    }
  }
}
