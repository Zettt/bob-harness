import { describe, it, expect } from "bun:test";
import {
  generateMutants,
  evaluateMutant,
  runMutationSuite,
  stripStrings,
  getModifiedLinesFromGit,
} from "../src/tools/mutation";

describe("Mutation Testing Engine", () => {
  it("strips strings correctly to avoid false positive mutations", () => {
    const line = 'const msg = "age >= 18 is true";';
    const stripped = stripStrings(line);
    expect(stripped).toBe('const msg = "";');
  });

  it("generates AST operator mutants for boundary and logical operators", () => {
    const code = `
function isAdult(age: number): boolean {
  if (age >= 18 && true) {
    return true;
  }
  return false;
}
`;
    const mutants = generateMutants(code, "sample.ts");
    expect(mutants.length).toBeGreaterThanOrEqual(3);

    // Should mutate >= to >
    const compMutant = mutants.find((m) => m.mutatorName === "GreaterThanOrEqual");
    expect(compMutant).toBeDefined();
    expect(compMutant?.mutatedSnippet).toContain(">");

    // Should mutate && to ||
    const logMutant = mutants.find((m) => m.mutatorName === "LogicalAnd");
    expect(logMutant).toBeDefined();
    expect(logMutant?.mutatedSnippet).toContain("||");

    // Should mutate true to false
    const boolMutant = mutants.find((m) => m.mutatorName === "BooleanTrue");
    expect(boolMutant).toBeDefined();
    expect(boolMutant?.mutatedSnippet).toContain("false");
  });

  it("respects lineRange filters when generating mutants", () => {
    const code = `
const a = 1 >= 0;
const b = 2 <= 10;
const c = 3 === 3;
`;
    // Mutate only line 3 (index 2)
    const mutants = generateMutants(code, "sample.ts", [3, 3]);
    expect(mutants.length).toBe(1);
    expect(mutants[0].line).toBe(3);
    expect(mutants[0].mutatorName).toBe("LessThanOrEqual");
  });

  it("evaluates a mutant against a test runner function", () => {
    const mutant = {
      id: "mut-1",
      file: "math.ts",
      line: 3,
      mutatorName: "BinaryOperator",
      originalSnippet: "a + b",
      mutatedSnippet: "a - b",
      killed: false,
    };

    const killerTestRunner = () => {
      return { success: false, error: "Assertion failed: expected 5, got 1" };
    };

    const killedResult = evaluateMutant(mutant, killerTestRunner);
    expect(killedResult.killed).toBe(true);

    const weakTestRunner = () => {
      return { success: true };
    };

    const survivedResult = evaluateMutant(mutant, weakTestRunner);
    expect(survivedResult.killed).toBe(false);
  });

  it("runs full mutation suite and produces structured report", () => {
    const mutants = [
      {
        id: "mut-1",
        file: "math.ts",
        line: 1,
        mutatorName: "GreaterThanOrEqual",
        originalSnippet: "a >= b",
        mutatedSnippet: "a > b",
        killed: false,
      },
      {
        id: "mut-2",
        file: "math.ts",
        line: 2,
        mutatorName: "BooleanTrue",
        originalSnippet: "return true",
        mutatedSnippet: "return false",
        killed: false,
      },
    ];

    // First mutant killed, second survives
    const report = runMutationSuite(mutants, (m) => ({
      success: m.id === "mut-2",
    }));

    expect(report.totalMutants).toBe(2);
    expect(report.killedMutants).toBe(1);
    expect(report.survivedMutants).toBe(1);
    expect(report.mutationScore).toBe(50);
    expect(report.passed).toBe(false);
    expect(report.survivors.length).toBe(1);
  });
});
