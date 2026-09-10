import { describe, it, expect } from "bun:test";
import { calculateCrapScore, analyzeFileCrap } from "../src/tools/crap";
import { writeFileSync, unlinkSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";

describe("CRAP Calculator", () => {
  it("computes CRAP score correctly according to the mathematical formula", () => {
    // CRAP = CC^2 * (1 - cov)^3 + CC
    
    // Case 1: 100% coverage (cov = 1) -> CRAP = CC
    expect(calculateCrapScore(6, 1.0)).toBe(6);
    expect(calculateCrapScore(8, 1.0)).toBe(8);

    // Case 2: 0% coverage (cov = 0) -> CRAP = CC^2 + CC
    expect(calculateCrapScore(2, 0.0)).toBe(6); // 2^2 + 2 = 6
    expect(calculateCrapScore(3, 0.0)).toBe(12); // 3^2 + 3 = 12

    // Case 3: Partial coverage
    // CC = 6, cov = 0.5 -> 36 * (0.5)^3 + 6 = 36 * 0.125 + 6 = 4.5 + 6 = 10.5
    expect(calculateCrapScore(6, 0.5)).toBeCloseTo(10.5, 2);
  });

  it("analyzes TypeScript source file and detects high CRAP functions", () => {
    const code = `
export function simple(a: number): number {
  return a + 1;
}

export function complex(a: number, b: number, c: boolean): number {
  if (a > 0 && b > 0) {
    if (c) {
      return a + b;
    } else {
      for (let i = 0; i < 5; i++) {
        if (i === 2) return i;
      }
    }
  } else if (a === 0 || b === 0) {
    return 0;
  }
  return -1;
}
`;
    const tempFile = join(tmpdir(), "crap-test-code.ts");
    writeFileSync(tempFile, code);

    try {
      // Mock coverage: 100% for simple, 30% for complex
      const coverageMap: Record<string, number> = {
        simple: 1.0,
        complex: 0.3,
      };

      const report = analyzeFileCrap(tempFile, coverageMap, 8);
      
      expect(report.functions.length).toBe(2);

      const simpleFn = report.functions.find(f => f.functionName === "simple")!;
      expect(simpleFn.cyclomaticComplexity).toBe(1);
      expect(simpleFn.crap).toBe(1);

      const complexFn = report.functions.find(f => f.functionName === "complex")!;
      expect(complexFn.cyclomaticComplexity).toBeGreaterThanOrEqual(6);
      expect(complexFn.crap).toBeGreaterThan(8);

      expect(report.passed).toBe(false);
      expect(report.violations.length).toBe(1);
      expect(report.violations[0].functionName).toBe("complex");
    } finally {
      unlinkSync(tempFile);
    }
  });
});
