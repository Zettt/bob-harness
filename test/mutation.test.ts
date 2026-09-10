import { describe, it, expect } from "bun:test";
import { generateMutants, evaluateMutant } from "../src/tools/mutation";

describe("Mutation Testing Engine", () => {
  it("generates AST operator mutants for boundary and logical operators", () => {
    const code = `
function isAdult(age: number): boolean {
  if (age >= 18) {
    return true;
  }
  return false;
}
`;
    const mutants = generateMutants(code, "sample.ts");
    expect(mutants.length).toBeGreaterThanOrEqual(2);

    // Should mutate >= to >
    const compMutant = mutants.find(m => m.originalSnippet.includes(">="));
    expect(compMutant).toBeDefined();
    expect(compMutant?.mutatedSnippet).toContain(">");

    // Should mutate true to false
    const boolMutant = mutants.find(m => m.originalSnippet.includes("true"));
    expect(boolMutant).toBeDefined();
    expect(boolMutant?.mutatedSnippet).toContain("false");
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

    // A test suite that fails when mutant is active (kills the mutant)
    const killerTestRunner = () => {
      // Simulate test failure on mutated code
      return { success: false, error: "Assertion failed: expected 5, got 1" };
    };

    const killedResult = evaluateMutant(mutant, killerTestRunner);
    expect(killedResult.killed).toBe(true);

    // A weak test suite that passes even when mutant is active (mutant survives)
    const weakTestRunner = () => {
      // Simulate test passing
      return { success: true };
    };

    const survivedResult = evaluateMutant(mutant, weakTestRunner);
    expect(survivedResult.killed).toBe(false);
  });
});
