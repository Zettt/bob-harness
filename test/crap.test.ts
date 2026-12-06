import { describe, it, expect, beforeEach, afterEach } from "bun:test";
import { calculateCrapScore, analyzeFileCrap, parseLcov } from "../src/tools/crap";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";

describe("CRAP Calculator & AST Complexity", () => {
  let tempDir: string;

  beforeEach(() => {
    tempDir = mkdtempSync(join(tmpdir(), "bob-test-crap-"));
  });

  afterEach(() => {
    rmSync(tempDir, { recursive: true, force: true });
  });

  it("computes CRAP score according to mathematical formula", () => {
    expect(calculateCrapScore(6, 1.0)).toBe(6);
    expect(calculateCrapScore(8, 1.0)).toBe(8);
    expect(calculateCrapScore(2, 0.0)).toBe(6);
    expect(calculateCrapScore(3, 0.0)).toBe(12);
    expect(calculateCrapScore(6, 0.5)).toBeCloseTo(10.5, 2);
  });

  it("counts else-if and ?? once and ignores TypeScript ?: and ?. syntax", () => {
    const code = `
export interface Opts {
  label?: string;
}

export function normalizeInput(val?: string | null, opts?: Opts): string {
  const trimmed = opts?.label?.trim() ?? val ?? "fallback";
  if (trimmed === "a") {
    return "alpha";
  } else if (trimmed === "b") {
    return "beta";
  }
  return trimmed;
}
`;
    const file = join(tempDir, "syntax.ts");
    writeFileSync(file, code);

    const report = analyzeFileCrap(file);
    const fn = report.functions.find((f) => f.functionName === "normalizeInput")!;
    expect(fn).toBeDefined();
    // Base 1 + two ?? (+2) + if (+1) + else if (+1) = 5 (0 from ?: or ?.)
    expect(fn.cyclomaticComplexity).toBe(5);
  });

  it("extracts class methods, object methods, and scores nested closures separately", () => {
    const code = `
export class OrderProcessor {
  process(items: number[]): number[] {
    if (items.length === 0) return [];
    return items.map((n) => {
      if (n > 10 && n < 100) return n * 2;
      return n;
    });
  }
}

export const handlers = {
  check(flag: boolean) {
    return flag ? 1 : 0;
  },
};
`;
    const file = join(tempDir, "methods.ts");
    writeFileSync(file, code);

    const report = analyzeFileCrap(file);
    expect(report.functions.length).toBe(3);

    const processMethod = report.functions.find((f) => f.functionName === "process")!;
    // Base 1 + single if (nested .map callback not counted in outer!) = 2
    expect(processMethod.cyclomaticComplexity).toBe(2);

    const checkMethod = report.functions.find((f) => f.functionName === "check")!;
    expect(checkMethod.cyclomaticComplexity).toBe(2);

    const anonCallback = report.functions.find((f) => f.functionName !== "process" && f.functionName !== "check")!;
    // Base 1 + if (+1) + && (+1) = 3
    expect(anonCallback.cyclomaticComplexity).toBe(3);
  });

  it("ingests lcov.info line coverage and assigns 0% coverage to files absent from lcov", () => {
    const hitFile = join(tempDir, "covered.ts");
    const unhitFile = join(tempDir, "unloaded.ts");

    writeFileSync(
      hitFile,
      [
        "export function branchy(x: number): number {",
        "  if (x > 10) {",
        "    return 10;",
        "  }",
        "  if (x < 0) {",
        "    return 0;",
        "  }",
        "  return x;",
        "}",
        "",
      ].join("\n")
    );

    writeFileSync(
      unhitFile,
      [
        "export function neverImported(x: number): number {",
        "  if (x > 1) return 1;",
        "  if (x < -1) return -1;",
        "  return 0;",
        "}",
        "",
      ].join("\n")
    );

    const lcovText = [
      `SF:${hitFile}`,
      "DA:1,1",
      "DA:2,1",
      "DA:3,0",
      "DA:5,1",
      "DA:6,0",
      "DA:8,1",
      "end_of_record",
      "",
    ].join("\n");

    const lcovData = parseLcov(lcovText, tempDir);
    const hitReport = analyzeFileCrap(hitFile, undefined, 8, { lcovData, rootDir: tempDir });
    expect(hitReport.mode).toBe("coverage");
    expect(hitReport.functions[0].coverage).toBeCloseTo(4 / 6, 2);

    // Unloaded file absent from lcov -> 0% coverage -> CC=3 => CRAP = 3^2 * 1 + 3 = 12 (FAIL)
    const unhitReport = analyzeFileCrap(unhitFile, undefined, 8, { lcovData, rootDir: tempDir });
    expect(unhitReport.functions[0].coverage).toBe(0);
    expect(unhitReport.functions[0].crap).toBe(12);
    expect(unhitReport.passed).toBe(false);
  });
});
