import { describe, it, expect, beforeEach, afterEach } from "bun:test";
import {
  generateMutants,
  evaluateMutant,
  runMutationSuite,
  evaluateFileMutation,
} from "../src/tools/mutation";
import { parseLcov } from "../src/tools/crap";
import { mkdtempSync, rmSync, writeFileSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";

describe("Mutation Testing Engine", () => {
  let tempDir: string;

  beforeEach(() => {
    tempDir = mkdtempSync(join(tmpdir(), "bob-test-mut-"));
  });

  afterEach(() => {
    rmSync(tempDir, { recursive: true, force: true });
  });

  it("produces single-site AST mutants without altering string literals, comments, or TypeScript types", () => {
    const code = `
export type TrueType = true;
export function checkBounds(age: number, active: true = true): boolean {
  // age >= 18 && true inside comment
  const banner = "age >= 18 && true";
  if (age >= 18 && age >= 21) {
    return active;
  }
  return false;
}
`;
    const mutants = generateMutants(code, "bounds.ts");

    // String literal and type annotation 'TrueType = true' and 'active: true' must remain untouched
    for (const m of mutants) {
      expect(m.mutatedSnippet).not.toContain('"age > 18');
      expect(m.mutatedSnippet).not.toContain("TrueType = false");
      expect(m.mutatedSnippet).not.toContain("active: false");
    }

    // Line 'if (age >= 18 && age >= 21)' has two '>=' and one '&&' -> 3 separate single-site mutants
    const ifLineMutants = mutants.filter((m) => m.originalSnippet.startsWith("if (age >= 18 && age >= 21)"));
    expect(ifLineMutants.length).toBe(3);
    expect(ifLineMutants.some((m) => m.mutatedSnippet.startsWith("if (age > 18 && age >= 21)"))).toBe(true);
    expect(ifLineMutants.some((m) => m.mutatedSnippet.startsWith("if (age >= 18 && age > 21)"))).toBe(true);
    expect(ifLineMutants.some((m) => m.mutatedSnippet.startsWith("if (age >= 18 || age >= 21)"))).toBe(true);
  });

  it("skips string concatenation + operators while mutating numeric addition", () => {
    const code = `
export function greetAndSum(name: string, a: number, b: number) {
  const greeting = "Hello, " + name;
  return a + b;
}
`;
    const mutants = generateMutants(code, "sum.ts");
    expect(mutants.length).toBe(1);
    expect(mutants[0].mutatedSnippet).toContain("a - b");
  });

  it("respects lineRange filters when generating mutants", () => {
    const code = `
const a = 1 >= 0;
const b = 2 <= 10;
const c = 3 === 3;
`;
    const mutants = generateMutants(code, "sample.ts", [3, 3]);
    expect(mutants.length).toBe(1);
    expect(mutants[0].line).toBe(3);
    expect(mutants[0].mutatorName).toBe("LessThanOrEqual");
  });

  it("evaluates mutants and produces structured report", () => {
    const m1 = {
      id: "mut-1",
      file: "math.ts",
      line: 1,
      mutatorName: "GreaterThanOrEqual",
      originalSnippet: "a >= b",
      mutatedSnippet: "a > b",
      killed: false,
    };
    const m2 = {
      id: "mut-2",
      file: "math.ts",
      line: 2,
      mutatorName: "BooleanTrue",
      originalSnippet: "return true",
      mutatedSnippet: "return false",
      killed: false,
    };

    expect(evaluateMutant(m1, () => ({ success: false, error: "failed" })).killed).toBe(true);
    const report = runMutationSuite([m1, m2], (m) => ({ success: m.id === "mut-2" }));
    expect(report.killedMutants).toBe(1);
    expect(report.survivedMutants).toBe(1);
    expect(report.passed).toBe(false);
  });

  it("reports 0 mutants on empty git diff without falling back to whole-file mutation, and supports --base", () => {
    spawnSync("git", ["init", "-b", "main"], { cwd: tempDir });
    spawnSync("git", ["config", "user.email", "test@bob.local"], { cwd: tempDir });
    spawnSync("git", ["config", "user.name", "BobTest"], { cwd: tempDir });

    const srcFile = join(tempDir, "calc.ts");
    const testFile = join(tempDir, "calc.test.ts");
    writeFileSync(srcFile, "export function add(a: number, b: number) { return a + b; }\n");
    writeFileSync(
      testFile,
      'import { expect, test } from "bun:test";\nimport { add } from "./calc";\ntest("add", () => { expect(add(2, 3)).toBe(5); });\n'
    );
    spawnSync("git", ["add", "."], { cwd: tempDir });
    spawnSync("git", ["commit", "-m", "initial"], { cwd: tempDir });

    // Clean working tree -> --diff returns 0 mutants (no whole-file fallback!)
    const emptyDiffReport = evaluateFileMutation(srcFile, {
      cwd: tempDir,
      useGitDiff: true,
      testCommand: `bun test ${testFile}`,
    });
    expect(emptyDiffReport.totalMutants).toBe(0);
    expect(emptyDiffReport.passed).toBe(true);

    // Commit a new function and scope via baseRef = HEAD~1
    writeFileSync(
      srcFile,
      [
        "export function add(a: number, b: number) { return a + b; }",
        "export function isPositive(x: number) { return x > 0; }",
        "",
      ].join("\n")
    );
    writeFileSync(
      testFile,
      [
        'import { expect, test } from "bun:test";',
        'import { add, isPositive } from "./calc";',
        'test("add", () => { expect(add(2, 3)).toBe(5); });',
        'test("pos", () => { expect(isPositive(1)).toBe(true); expect(isPositive(0)).toBe(false); });',
        "",
      ].join("\n")
    );
    spawnSync("git", ["add", "."], { cwd: tempDir });
    spawnSync("git", ["commit", "-m", "add isPositive"], { cwd: tempDir });

    const baseReport = evaluateFileMutation(srcFile, {
      cwd: tempDir,
      baseRef: "HEAD~1",
      testCommand: `bun test ${testFile}`,
    });
    expect(baseReport.totalMutants).toBe(1);
    expect(baseReport.killedMutants).toBe(1);
    expect(baseReport.passed).toBe(true);
    // Confirm original source restored intact
    expect(readFileSync(srcFile, "utf-8")).toContain("return x > 0;");
  });

  it("classifies uncovered lines as no-coverage distinct from survived when lcovData is supplied", () => {
    const srcFile = join(tempDir, "guarded.ts");
    const testFile = join(tempDir, "guarded.test.ts");
    writeFileSync(
      srcFile,
      [
        "export function coveredCheck(x: number) { return x >= 10; }",
        "export function uncoveredCheck(y: number) { return y >= 20; }",
        "",
      ].join("\n")
    );
    // Weak test hits line 1 (x=20 passes both >=10 and >10 -> survives!) and never calls line 2
    writeFileSync(
      testFile,
      [
        'import { expect, test } from "bun:test";',
        'import { coveredCheck } from "./guarded";',
        'test("weak", () => { expect(coveredCheck(20)).toBe(true); });',
        "",
      ].join("\n")
    );

    const lcov = parseLcov(`SF:${srcFile}\nDA:1,1\nDA:2,0\nend_of_record\n`, tempDir);
    const report = evaluateFileMutation(srcFile, {
      cwd: tempDir,
      testCommand: `bun test ${testFile}`,
      lcovData: lcov,
    });

    expect(report.passed).toBe(false);
    expect(report.survivedMutants).toBe(1);
    expect(report.noCoverageMutants?.length).toBe(1);
    expect(report.noCoverageMutants?.[0].line).toBe(2);
  });
});
