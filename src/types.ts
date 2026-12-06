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
  endLine?: number;
  cyclomaticComplexity: number;
  coverage: number;
  crap: number;
}

export interface CrapReport {
  passed: boolean;
  mode?: "coverage" | "static";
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
  startOffset?: number;
  endOffset?: number;
  replacement?: string;
  status?: "killed" | "survived" | "no-coverage";
  killed: boolean;
  output?: string;
}

export interface MutationReport {
  file?: string;
  totalMutants: number;
  killedMutants: number;
  survivedMutants: number;
  noCoverageMutants?: Mutant[];
  mutationScore: number;
  passed: boolean;
  survivors: Mutant[];
}

export type ArchitectureLayer =
  | "domain"
  | "usecases"
  | "adapters"
  | "browser"
  | "server"
  | "infrastructure"
  | "other";

export interface ArchitectureRulesConfig {
  sourceDirs?: string[];
  layers?: Partial<Record<Exclude<ArchitectureLayer, "other">, string[]>>;
  allowedImports?: Partial<Record<ArchitectureLayer, ArchitectureLayer[]>>;
  forbiddenDomainPackages?: string[];
}

export interface ArchitectureNode {
  id: string;
  name: string;
  layer: ArchitectureLayer;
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
  zeroModulesScanned?: boolean;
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

export interface ArchifyComponentSource {
  path: string;
  line?: number;
  end_line?: number;
  label?: string;
}

export interface ArchifyComponent {
  id: string;
  type: "backend" | "frontend" | "database" | "external" | "cloud" | "security" | "messagebus";
  label: string;
  sublabel?: string;
  pos: [number, number];
  size?: [number, number];
  sources?: ArchifyComponentSource[];
}

export interface ArchifyConnection {
  id: string;
  from: string;
  to: string;
  label?: string;
  variant?: string;
  fromSide?: "top" | "bottom" | "left" | "right";
  toSide?: "top" | "bottom" | "left" | "right";
}

export interface ArchifyBoundary {
  kind: string;
  label: string;
  wraps: string[];
}

export interface ArchifyCard {
  dot?: string;
  title: string;
  items: string[];
}

export interface ArchifyArchitectureSpec {
  schema_version: 1;
  diagram_type: "architecture";
  meta: {
    title: string;
    subtitle?: string;
    output?: string;
    animation?: string;
    quality_profile?: "standard" | "showcase";
    repository?: {
      url: string;
      revision: string;
    };
    views?: Array<{
      id: string;
      label: string;
      focus: string[];
      note?: string;
    }>;
  };
  components: ArchifyComponent[];
  boundaries?: ArchifyBoundary[];
  connections: ArchifyConnection[];
  cards?: ArchifyCard[];
}
