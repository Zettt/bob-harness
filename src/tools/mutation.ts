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
];

export function generateMutants(code: string, fileName: string = "file.ts"): Mutant[] {
  const lines = code.split("\n");
  const mutants: Mutant[] = [];
  let counter = 1;

  for (let i = 0; i < lines.length; i++) {
    const lineText = lines[i];

    // Skip comment lines or empty lines
    const trimmed = lineText.trim();
    if (!trimmed || trimmed.startsWith("//") || trimmed.startsWith("/*") || trimmed.startsWith("*")) {
      continue;
    }

    for (const rule of DEFAULT_MUTATOR_RULES) {
      if (rule.pattern.test(lineText)) {
        // Reset regex state
        rule.pattern.lastIndex = 0;
        
        const mutatedLine = lineText.replace(rule.pattern, rule.replacement);
        if (mutatedLine !== lineText) {
          mutants.push({
            id: `mutant-${counter++}`,
            file: fileName,
            line: i + 1,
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
  // If the test suite fails, the mutant was caught and killed.
  // If the test suite passes, the mutant survived.
  return {
    ...mutant,
    killed: !result.success,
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
    survivors,
  };
}
