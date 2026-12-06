import { readdirSync, readFileSync, statSync, existsSync, writeFileSync, mkdirSync } from "node:fs";
import { join, relative, dirname, resolve, basename } from "node:path";
import { spawnSync, execSync } from "node:child_process";
import { homedir } from "node:os";
import ts from "typescript";
import type {
  ArchitectureLayer,
  ArchitectureRulesConfig,
  ArchitectureNode,
  ArchitectureEdge,
  ArchitectureReport,
  ArchifyArchitectureSpec,
  ArchifyComponent,
  ArchifyConnection,
} from "../types";

export { renderStandaloneArchitectureHtml, detectArchifyInstallation } from "./viewer";
export type { ArchitectureReport, ArchitectureLayer, ArchitectureRulesConfig };

export interface ParsedImport {
  specifier: string;
  line: number;
  isTypeOnly?: boolean;
}

interface ResolvedArchitectureRules {
  sourceDirs?: string[];
  layers: Record<Exclude<ArchitectureLayer, "other">, string[]>;
  allowedImports: Partial<Record<ArchitectureLayer, ArchitectureLayer[]>>;
  forbiddenDomainPackages: string[];
}

const DEFAULT_LAYERS: Record<Exclude<ArchitectureLayer, "other">, string[]> = {
  domain: ["/domain/", "domain."],
  usecases: ["/usecases/", "/application/"],
  adapters: ["/adapters/", "/gateways/"],
  browser: ["/browser/"],
  server: ["/server/"],
  infrastructure: ["/infrastructure/", "/db/", "/http/"],
};

const DEFAULT_ALLOWED_IMPORTS: Partial<Record<ArchitectureLayer, ArchitectureLayer[]>> = {
  domain: ["domain"],
  usecases: ["domain", "usecases"],
  adapters: ["domain", "usecases", "adapters"],
  browser: ["domain", "usecases", "browser"],
  server: ["domain", "usecases", "adapters", "server", "infrastructure"],
  infrastructure: ["domain", "usecases", "adapters", "server", "infrastructure"],
};

const DEFAULT_FORBIDDEN_DOMAIN_PACKAGES = [
  "node:",
  "bun",
  "bun:",
  "fs",
  "path",
  "http",
  "https",
  "net",
  "child_process",
  "os",
  "sqlite3",
  "better-sqlite3",
  "pg",
  "mysql2",
  "hono",
  "express",
  "fastify",
  "react",
  "react-dom",
  "leaflet",
];

const IGNORED_SCAN_DIRS = new Set(["node_modules", ".git", "dist", ".scratch", "test", "tests", "scripts", "docs"]);
const RESOLVE_EXTENSIONS = ["", ".ts", ".tsx", ".js", ".jsx", "/index.ts", "/index.tsx", "/index.js"];

function lineOfNode(sf: ts.SourceFile, node: ts.Node): number {
  return sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1;
}

function extractCallImport(node: ts.CallExpression, sf: ts.SourceFile): ParsedImport | undefined {
  const isDynImport = node.expression.kind === ts.SyntaxKind.ImportKeyword;
  const isRequire = ts.isIdentifier(node.expression) && node.expression.text === "require";
  if (!isDynImport && !isRequire) return undefined;
  const firstArg = node.arguments[0];
  if (!firstArg || !ts.isStringLiteral(firstArg)) return undefined;
  return { specifier: firstArg.text, line: lineOfNode(sf, node), isTypeOnly: false };
}

function extractStatementImport(node: ts.Node, sf: ts.SourceFile): ParsedImport | undefined {
  if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier)) {
    return {
      specifier: node.moduleSpecifier.text,
      line: lineOfNode(sf, node),
      isTypeOnly: Boolean(node.importClause?.isTypeOnly),
    };
  }
  if (ts.isExportDeclaration(node) && node.moduleSpecifier && ts.isStringLiteral(node.moduleSpecifier)) {
    return {
      specifier: node.moduleSpecifier.text,
      line: lineOfNode(sf, node),
      isTypeOnly: Boolean(node.isTypeOnly),
    };
  }
  return undefined;
}

export function parseImports(source: string, fileName: string = "module.ts"): ParsedImport[] {
  const kind = fileName.endsWith(".tsx") || fileName.endsWith(".jsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
  const sf = ts.createSourceFile(fileName, source, ts.ScriptTarget.Latest, true, kind);
  const imports: ParsedImport[] = [];

  const visit = (node: ts.Node): void => {
    const stmtImp = extractStatementImport(node, sf);
    if (stmtImp) {
      imports.push(stmtImp);
      return;
    }
    if (ts.isCallExpression(node)) {
      const callImp = extractCallImport(node, sf);
      if (callImp) imports.push(callImp);
    }
    ts.forEachChild(node, visit);
  };

  ts.forEachChild(sf, visit);
  return imports;
}

export function classifyLayer(
  filePath: string,
  customLayers: Record<Exclude<ArchitectureLayer, "other">, string[]> = DEFAULT_LAYERS
): ArchitectureLayer {
  const normalized = "/" + filePath.replace(/\\/g, "/").toLowerCase();
  const orderedLayers: Array<Exclude<ArchitectureLayer, "other">> = [
    "domain",
    "usecases",
    "adapters",
    "browser",
    "server",
    "infrastructure",
  ];

  for (const layer of orderedLayers) {
    const patterns = customLayers[layer] ?? DEFAULT_LAYERS[layer];
    if (patterns.some((p) => normalized.includes(p.toLowerCase()))) {
      return layer;
    }
  }
  return "other";
}

function loadArchitectureRules(projectRoot: string, rulesPath?: string): ResolvedArchitectureRules {
  const candidate = rulesPath ? resolve(rulesPath) : join(projectRoot, "architecture_rules.json");
  const layers = { ...DEFAULT_LAYERS };
  const allowedImports = { ...DEFAULT_ALLOWED_IMPORTS };
  let forbiddenDomainPackages = [...DEFAULT_FORBIDDEN_DOMAIN_PACKAGES];
  let sourceDirs: string[] | undefined;

  if (existsSync(candidate)) {
    const parsed = JSON.parse(readFileSync(candidate, "utf-8")) as ArchitectureRulesConfig;
    if (parsed.sourceDirs) sourceDirs = parsed.sourceDirs;
    if (parsed.layers) Object.assign(layers, parsed.layers);
    if (parsed.allowedImports) Object.assign(allowedImports, parsed.allowedImports);
    if (parsed.forbiddenDomainPackages) forbiddenDomainPackages = parsed.forbiddenDomainPackages;
  }

  return { sourceDirs, layers, allowedImports, forbiddenDomainPackages };
}

function isProjectRootDir(absTarget: string): boolean {
  return (
    existsSync(join(absTarget, "architecture_rules.json")) ||
    existsSync(join(absTarget, "package.json")) ||
    existsSync(join(absTarget, "src")) ||
    existsSync(join(absTarget, "app"))
  );
}

function inferParentProjectRoot(absTarget: string): string {
  const parent = dirname(absTarget);
  const name = basename(absTarget);
  if (name === "src" || name === "app" || existsSync(join(parent, "architecture_rules.json"))) {
    return parent;
  }
  return absTarget;
}

function resolveScanContext(targetPath: string, rulesPath?: string): {
  projectRoot: string;
  scanDirs: string[];
  rules: ResolvedArchitectureRules;
} {
  const absTarget = resolve(targetPath);
  if (!isProjectRootDir(absTarget)) {
    const projectRoot = inferParentProjectRoot(absTarget);
    const rules = loadArchitectureRules(projectRoot, rulesPath);
    return { projectRoot, scanDirs: [absTarget], rules };
  }

  const rules = loadArchitectureRules(absTarget, rulesPath);
  if (rules.sourceDirs && rules.sourceDirs.length > 0) {
    const configured = rules.sourceDirs.map((d) => join(absTarget, d)).filter(existsSync);
    return { projectRoot: absTarget, scanDirs: configured, rules };
  }

  const standardDirs = ["src", "app"].map((d) => join(absTarget, d)).filter(existsSync);
  const scanDirs = standardDirs.length > 0 ? standardDirs : [absTarget];
  return { projectRoot: absTarget, scanDirs, rules };
}

function isAnalyzableSourceFile(entry: string): boolean {
  return /\.(ts|tsx|js|jsx)$/.test(entry) && !entry.includes(".test.") && !entry.includes(".spec.") && !entry.endsWith(".d.ts");
}

function scanFiles(dir: string, fileList: string[] = []): string[] {
  if (!existsSync(dir)) return fileList;
  if (!statSync(dir).isDirectory()) {
    if (isAnalyzableSourceFile(basename(dir))) fileList.push(dir);
    return fileList;
  }

  for (const entry of readdirSync(dir)) {
    if (IGNORED_SCAN_DIRS.has(entry)) continue;
    const fullPath = join(dir, entry);
    if (statSync(fullPath).isDirectory()) {
      scanFiles(fullPath, fileList);
    } else if (isAnalyzableSourceFile(entry)) {
      fileList.push(fullPath);
    }
  }
  return fileList;
}

function resolveRelativeTarget(fromFileAbs: string, specifier: string, projectRoot: string): string {
  const baseAbs = resolve(dirname(fromFileAbs), specifier);
  for (const ext of RESOLVE_EXTENSIONS) {
    const candidate = baseAbs + ext;
    if (existsSync(candidate) && !statSync(candidate).isDirectory()) {
      return relative(projectRoot, candidate).replace(/\\/g, "/");
    }
  }
  return relative(projectRoot, baseAbs).replace(/\\/g, "/");
}

function isForbiddenDomainPackage(specifier: string, forbiddenList: string[]): boolean {
  return forbiddenList.some((pattern) => {
    if (pattern.endsWith(":")) return specifier.startsWith(pattern);
    return specifier === pattern || specifier.startsWith(`${pattern}/`);
  });
}

function buildLayerViolationMessage(fromLayer: ArchitectureLayer, targetLayer: ArchitectureLayer): string {
  if (fromLayer === "domain") {
    return "Domain layer cannot import outer layers (Clean Architecture Dependency Inversion Principle)";
  }
  return `Layer '${fromLayer}' cannot import '${targetLayer}' directly`;
}

function evaluateImport(
  fromFileAbs: string,
  fromRelPath: string,
  fromLayer: ArchitectureLayer,
  imp: ParsedImport,
  projectRoot: string,
  rules: ResolvedArchitectureRules
): ArchitectureEdge | undefined {
  if (!imp.specifier.startsWith(".")) {
    if (fromLayer === "domain" && !imp.isTypeOnly && isForbiddenDomainPackage(imp.specifier, rules.forbiddenDomainPackages)) {
      return {
        from: fromRelPath,
        to: imp.specifier,
        isViolation: true,
        ruleViolated: `Domain module cannot import framework or I/O package '${imp.specifier}'`,
      };
    }
    return undefined;
  }

  const resolvedTarget = resolveRelativeTarget(fromFileAbs, imp.specifier, projectRoot);
  const targetLayer = classifyLayer(resolvedTarget, rules.layers);
  const allowed = rules.allowedImports[fromLayer];
  const isViolation = Boolean(allowed && targetLayer !== "other" && !allowed.includes(targetLayer));

  return {
    from: fromRelPath,
    to: resolvedTarget,
    isViolation,
    ruleViolated: isViolation ? buildLayerViolationMessage(fromLayer, targetLayer) : undefined,
  };
}

export function checkArchitecture(
  targetPath: string,
  options: { rulesPath?: string } = {}
): ArchitectureReport {
  const { projectRoot, scanDirs, rules } = resolveScanContext(targetPath, options.rulesPath);
  const files = scanDirs.flatMap((dir) => scanFiles(dir));

  if (files.length === 0) {
    return {
      passed: false,
      zeroModulesScanned: true,
      violations: [],
      graph: { nodes: [], edges: [] },
    };
  }

  const nodes: ArchitectureNode[] = [];
  const edges: ArchitectureEdge[] = [];
  const violations: ArchitectureReport["violations"] = [];

  for (const file of files) {
    const relPath = relative(projectRoot, file).replace(/\\/g, "/");
    const layer = classifyLayer(relPath, rules.layers);
    nodes.push({ id: relPath, name: basename(relPath), layer, path: relPath });

    const imports = parseImports(readFileSync(file, "utf-8"), file);
    for (const imp of imports) {
      const edge = evaluateImport(file, relPath, layer, imp, projectRoot, rules);
      if (!edge) continue;
      edges.push(edge);
      if (edge.isViolation && edge.ruleViolated) {
        violations.push({ from: relPath, to: edge.to, rule: edge.ruleViolated, line: imp.line });
      }
    }
  }

  return {
    passed: violations.length === 0,
    zeroModulesScanned: false,
    violations,
    graph: { nodes, edges },
  };
}

export function sanitizeArchifyId(raw: string): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9_-]/g, "_").replace(/^_+|_+$/g, "");
  return cleaned || "node";
}

export interface ExportArchifyOptions {
  title?: string;
  repoRoot?: string;
  includeSources?: boolean;
}

const ARCHIFY_LAYER_COLS: Record<ArchitectureLayer, number> = {
  domain: 1,
  usecases: 2,
  adapters: 3,
  browser: 4,
  server: 4,
  infrastructure: 5,
  other: 6,
};

const ARCHIFY_COMPONENT_TYPES: Record<ArchitectureLayer, ArchifyComponent["type"]> = {
  domain: "backend",
  usecases: "backend",
  adapters: "frontend",
  browser: "frontend",
  server: "backend",
  infrastructure: "database",
  other: "external",
};

function createArchifyComponent(
  node: ArchitectureNode,
  countInLayer: number,
  includeSources: boolean
): ArchifyComponent {
  const baseCol = ARCHIFY_LAYER_COLS[node.layer];
  const subCol = countInLayer >= 4 ? Math.floor(countInLayer / 4) : 0;
  const row = countInLayer % 4;
  const comp: ArchifyComponent = {
    id: sanitizeArchifyId(node.id),
    type: ARCHIFY_COMPONENT_TYPES[node.layer],
    label: node.name,
    sublabel: node.layer.toUpperCase(),
    pos: [baseCol * 300 + subCol * 260 - 220, row * 120 + 80],
    size: [150, 55],
  };
  if (includeSources) {
    comp.sources = [{ path: node.path, line: 1, label: node.name }];
  }
  return comp;
}

function assignConnectionSides(conn: ArchifyConnection, source?: ArchifyComponent, target?: ArchifyComponent): void {
  if (!source || !target) return;
  if (source.pos[0] === target.pos[0]) {
    conn.fromSide = "right";
    conn.toSide = "right";
    return;
  }
  const goesRight = source.pos[0] < target.pos[0];
  conn.toSide = goesRight ? "left" : "right";
  conn.fromSide = source.pos[1] > target.pos[1] ? "top" : goesRight ? "right" : "left";
}

function resolveGitRevision(): string {
  try {
    const head = execSync("git rev-parse HEAD", { encoding: "utf-8", stdio: ["ignore", "pipe", "ignore"] }).trim();
    if (/^[a-fA-F0-9]{40}$/.test(head)) return head;
  } catch {}
  return "0000000000000000000000000000000000000000";
}

function ensureTargetComponent(edgeTo: string, targetId: string, components: ArchifyComponent[]): void {
  if (components.some((c) => c.id === targetId)) return;
  components.push({
    id: targetId,
    type: "external",
    label: edgeTo.split("/").pop() || edgeTo,
    sublabel: "EXTERNAL",
    pos: [6 * 240 - 180, components.length * 50 + 80],
    size: [140, 50],
  });
}

export function exportToArchifySpec(
  report: ArchitectureReport,
  titleOrOptions: string | ExportArchifyOptions = "Uncle Bob Architecture Viewer"
): ArchifyArchitectureSpec {
  const options = typeof titleOrOptions === "string" ? { title: titleOrOptions } : titleOrOptions;
  const title = options.title ?? "Uncle Bob Architecture Viewer";
  const includeSources = options.includeSources ?? false;
  const layerCounts: Record<string, number> = {};
  const components: ArchifyComponent[] = [];
  const componentIdMap = new Map<string, string>();

  for (const node of report.graph.nodes) {
    const count = layerCounts[node.layer] ?? 0;
    layerCounts[node.layer] = count + 1;
    const comp = createArchifyComponent(node, count, includeSources);
    componentIdMap.set(node.id, comp.id);
    components.push(comp);
  }

  const connections: ArchifyConnection[] = report.graph.edges.map((edge, index) => {
    const sourceId = componentIdMap.get(edge.from) ?? sanitizeArchifyId(edge.from);
    const targetId = componentIdMap.get(edge.to) ?? sanitizeArchifyId(edge.to);
    ensureTargetComponent(edge.to, targetId, components);
    const conn: ArchifyConnection = { id: `conn_${sourceId}_to_${targetId}_${index}`, from: sourceId, to: targetId };
    assignConnectionSides(
      conn,
      components.find((c) => c.id === sourceId),
      components.find((c) => c.id === targetId)
    );
    if (edge.isViolation) {
      conn.label = edge.ruleViolated ? `VIOLATION: ${edge.ruleViolated}` : "VIOLATION";
      conn.variant = "dashed";
    }
    return conn;
  });

  const meta: ArchifyArchitectureSpec["meta"] = {
    title,
    subtitle: report.passed ? "Clean Architecture: 0 Violations" : `${report.violations.length} Boundary Violation(s) Detected`,
    output: "architecture.html",
    animation: "trace",
    quality_profile: "standard",
    views: [
      {
        id: "all-modules",
        label: "All Modules",
        focus: components.map((c) => c.id),
        note: "High-level module dependency overview across Clean Architecture layers.",
      },
    ],
  };

  if (includeSources) {
    meta.repository = { url: "https://github.com/local/project", revision: resolveGitRevision() };
  }

  return {
    schema_version: 1,
    diagram_type: "architecture",
    meta,
    components,
    connections,
    cards: [
      {
        dot: "cyan",
        title: "Clean Architecture Rules",
        items: [
          "Inward Dependency Rule: Inner business layers must never import outer infrastructure or adapters.",
          "Domain (Entities) -> Use Cases -> Adapters -> Infrastructure",
        ],
      },
      {
        dot: report.passed ? "emerald" : "rose",
        title: "Verification Status",
        items: [
          report.passed ? "PASS: Zero architectural violations detected" : `FAIL: ${report.violations.length} boundary violation(s) detected`,
          `Scanned modules: ${report.graph.nodes.length}`,
        ],
      },
    ],
  };
}

export function findArchifyCli(): string {
  if (process.env.ARCHIFY_PATH && existsSync(process.env.ARCHIFY_PATH)) {
    return process.env.ARCHIFY_PATH;
  }
  const home = homedir();
  const homeCandidates = [
    join(home, ".agents", "skills", "archify", "bin", "archify.mjs"),
    join(home, ".skills-manager", "skills", "archify", "bin", "archify.mjs"),
    join(home, ".gemini", "config", "skills", "archify", "bin", "archify.mjs"),
  ];
  for (const candidate of homeCandidates) {
    if (existsSync(candidate)) return candidate;
  }

  const localPath = join(process.cwd(), "node_modules", "@tt-a1i", "archify", "bin", "archify.mjs");
  if (existsSync(localPath)) return localPath;

  return "archify";
}

export function renderArchifyHtml(
  specOrJsonPath: ArchifyArchitectureSpec | string,
  htmlPath: string
): { success: boolean; error?: string } {
  const cli = findArchifyCli();
  let jsonPath: string;

  if (typeof specOrJsonPath === "string") {
    jsonPath = specOrJsonPath;
  } else {
    jsonPath = htmlPath.replace(/\.html$/, ".architecture.json");
    mkdirSync(dirname(jsonPath), { recursive: true });
    writeFileSync(jsonPath, JSON.stringify(specOrJsonPath, null, 2));
  }

  mkdirSync(dirname(htmlPath), { recursive: true });
  const proc = spawnSync("node", [cli, "deliver", "architecture", jsonPath, htmlPath, "--quality", "standard"], {
    encoding: "utf-8",
  });

  if (proc.status === 0 && existsSync(htmlPath)) {
    return { success: true };
  }
  return { success: false, error: proc.stderr || proc.stdout || "Failed to render Archify HTML" };
}

export function compareArchifyHtml(
  baseJsonPath: string,
  headJsonPath: string,
  htmlPath: string
): { success: boolean; error?: string } {
  const cli = findArchifyCli();
  mkdirSync(dirname(htmlPath), { recursive: true });

  const proc = spawnSync(
    "node",
    [cli, "compare", "architecture", baseJsonPath, headJsonPath, htmlPath, "--quality", "standard", "--json"],
    { encoding: "utf-8" }
  );

  if (proc.status === 0 && existsSync(htmlPath)) {
    return { success: true };
  }
  return { success: false, error: proc.stderr || proc.stdout || "Failed to compare Archify architectures" };
}
