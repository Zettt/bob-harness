export type StageName = "specifier" | "coder" | "cleaner" | "hardener" | "qa";

export interface StageResult {
  stage: StageName;
  passed: boolean;
  commitHash?: string;
  durationMs: number;
  attempts: number;
  outputSummary?: string;
  error?: string;
}

export interface RunManifest {
  storyId: string;
  startedAt: string;
  finishedAt?: string;
  status: "in_progress" | "passed" | "failed";
  branch: string;
  stages: Record<StageName, StageResult | undefined>;
  metrics?: {
    crapMaxScore?: number;
    mutationKillPercentage?: number;
    unitTestsPassed?: number;
    e2eTestsPassed?: number;
  };
}

export interface CrapFunctionReport {
  file: string;
  functionName: string;
  line: number;
  cyclomaticComplexity: number;
  coverage: number;
  crap: number;
}

export interface CrapReport {
  passed: boolean;
  maxAllowedCrap: number;
  maxFoundCrap: number;
  functions: CrapFunctionReport[];
  violations: CrapFunctionReport[];
}

export interface Mutant {
  id: string;
  file: string;
  line: number;
  mutatorName: string;
  originalSnippet: string;
  mutatedSnippet: string;
  killed: boolean;
}

export interface MutationReport {
  totalMutants: number;
  killedMutants: number;
  survivedMutants: number;
  mutationScore: number;
  survivors: Mutant[];
}

export interface ArchitectureNode {
  id: string;
  name: string;
  layer: "domain" | "usecases" | "adapters" | "infrastructure" | "other";
  path: string;
}

export interface ArchitectureEdge {
  from: string;
  to: string;
  isViolation: boolean;
  ruleViolated?: string;
}

export interface ArchitectureReport {
  passed: boolean;
  violations: Array<{
    from: string;
    to: string;
    rule: string;
    line?: number;
  }>;
  graph: {
    nodes: ArchitectureNode[];
    edges: ArchitectureEdge[];
  };
}
