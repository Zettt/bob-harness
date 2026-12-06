import type { StageName } from "../types";

export const STAGE_PROMPTS: Record<StageName, string> = {
  specifier: `You are the Specifier subagent.
Convert the story into behavioral Gherkin acceptance scenarios (specs/<story-id>/acceptance.feature) and a human-perspective system QA procedure (specs/<story-id>/qa_procedure.md).
Keep production source files untouched.`,

  coder: `You are the Coder subagent.
Implement production code alongside unit tests until all unit tests and Gherkin acceptance scenarios pass green.`,

  cleaner: `You are the Cleaner subagent.
Enforce Clean Architecture inward dependencies (zero outward imports and zero domain I/O imports) and refactor every function to CRAP <= 8 while keeping all tests green.`,

  hardener: `You are the Hardener subagent.
Run diff-scoped AST mutation testing, extract pure tested controllers for DOM-less UI branches, add boundary assertions to kill surviving mutants, and document proven equivalent mutants.`,

  qa: `You are the QA subagent.
Translate qa_procedure.md (when present) into an executable system verification script, verify tests, architecture (0 violations), and CRAP (<= 8), inspect the diff for scope hygiene, and write the run manifest.`,
};

export function assembleStagePrompt(stage: StageName, contextPayload: string): string {
  const base = STAGE_PROMPTS[stage];
  return `${base}\n\n=== CONTEXT & INPUT ARTIFACTS ===\n${contextPayload}`;
}
