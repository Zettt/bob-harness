import { readdirSync, readFileSync, statSync, existsSync, writeFileSync, mkdirSync } from "node:fs";
import { join, relative, dirname } from "node:path";
import { spawnSync, execSync } from "node:child_process";
import { homedir } from "node:os";
import type {
  ArchitectureNode,
  ArchitectureEdge,
  ArchitectureReport,
  ArchifyArchitectureSpec,
  ArchifyComponent,
  ArchifyConnection,
} from "../types";

export type { ArchitectureReport };

export interface ParsedImport {
  specifier: string;
  line: number;
}

export function parseImports(source: string): ParsedImport[] {
  const lines = source.split("\n");
  const imports: ParsedImport[] = [];
  const importRegex = /(?:import\s+(?:type\s+)?(?:.*?from\s+)?['"]([^'"]+)['"])|(?:require\(['"]([^'"]+)['"]\))/;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line || line.startsWith("//")) continue;

    const match = line.match(importRegex);
    if (match) {
      const specifier = match[1] || match[2];
      imports.push({
        specifier,
        line: i + 1,
      });
    }
  }

  return imports;
}

export function classifyLayer(path: string): "domain" | "usecases" | "adapters" | "infrastructure" | "other" {
  const lower = path.toLowerCase();
  if (lower.includes("/domain/") || lower.includes("domain.")) return "domain";
  if (lower.includes("/usecases/") || lower.includes("/application/")) return "usecases";
  if (lower.includes("/adapters/") || lower.includes("/gateways/")) return "adapters";
  if (lower.includes("/infrastructure/") || lower.includes("/db/") || lower.includes("/http/")) return "infrastructure";
  return "other";
}

function scanFiles(dir: string, fileList: string[] = []): string[] {
  if (!dir) return fileList;
  try {
    const entries = readdirSync(dir);
    for (const entry of entries) {
      if (entry === "node_modules" || entry === ".git" || entry === "dist") continue;
      const fullPath = join(dir, entry);
      const stat = statSync(fullPath);
      if (stat.isDirectory()) {
        scanFiles(fullPath, fileList);
      } else if (/\.(ts|tsx|js|jsx)$/.test(entry) && !entry.includes(".test.") && !entry.includes(".spec.")) {
        fileList.push(fullPath);
      }
    }
  } catch {
    // Directory might not exist
  }
  return fileList;
}

export function checkArchitecture(projectDir: string): ArchitectureReport {
  const srcDir = join(projectDir, "src");
  const files = scanFiles(srcDir);

  const nodes: ArchitectureNode[] = [];
  const edges: ArchitectureEdge[] = [];
  const violations: ArchitectureReport["violations"] = [];

  for (const file of files) {
    const relPath = relative(projectDir, file);
    const layer = classifyLayer(relPath);
    const id = relPath;

    nodes.push({
      id,
      name: relPath.split("/").pop() || relPath,
      layer,
      path: relPath,
    });

    const content = readFileSync(file, "utf-8");
    const imports = parseImports(content);

    for (const imp of imports) {
      const targetSpecifier = imp.specifier;
      
      // Determine if import is internal relative import
      if (targetSpecifier.startsWith(".")) {
        const targetLayer = classifyLayer(targetSpecifier);
        let isViolation = false;
        let ruleViolated: string | undefined;

        // Clean Architecture rules:
        // 1. Domain cannot import anything outer
        if (layer === "domain" && (targetLayer === "adapters" || targetLayer === "infrastructure" || targetLayer === "usecases")) {
          isViolation = true;
          ruleViolated = "Domain layer cannot import outer layers (Clean Architecture Dependency Inversion Principle)";
        }

        // 2. UseCases cannot import adapters or infrastructure directly
        if (layer === "usecases" && (targetLayer === "adapters" || targetLayer === "infrastructure")) {
          isViolation = true;
          ruleViolated = "UseCases cannot import concrete adapters or infrastructure directly";
        }

        if (isViolation && ruleViolated) {
          violations.push({
            from: relPath,
            to: targetSpecifier,
            rule: ruleViolated,
            line: imp.line,
          });
        }

        edges.push({
          from: id,
          to: targetSpecifier,
          isViolation,
          ruleViolated,
        });
      }
    }
  }

  return {
    passed: violations.length === 0,
    violations,
    graph: {
      nodes,
      edges,
    },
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

export function exportToArchifySpec(
  report: ArchitectureReport,
  titleOrOptions: string | ExportArchifyOptions = "Uncle Bob Architecture Viewer"
): ArchifyArchitectureSpec {
  const options: ExportArchifyOptions =
    typeof titleOrOptions === "string" ? { title: titleOrOptions } : titleOrOptions;
  const title = options.title || "Uncle Bob Architecture Viewer";
  const includeSources = options.includeSources ?? false;

  const layerPositions: Record<string, number> = {
    domain: 1,
    usecases: 2,
    adapters: 3,
    infrastructure: 4,
    other: 5,
  };
  const layerCounts: Record<string, number> = {
    domain: 0,
    usecases: 0,
    adapters: 0,
    infrastructure: 0,
    other: 0,
  };

  const components: ArchifyComponent[] = [];
  const componentIdMap = new Map<string, string>();

  for (const node of report.graph.nodes) {
    const baseCol = layerPositions[node.layer] || 3;
    const count = layerCounts[node.layer] || 0;
    layerCounts[node.layer] = count + 1;

    // Distribute nodes cleanly across grid with ample corridor clearance
    const subCol = count >= 4 ? Math.floor(count / 4) : 0;
    const row = count % 4;
    const x = baseCol * 300 + subCol * 260 - 220;
    const y = row * 120 + 80;

    const id = sanitizeArchifyId(node.id);
    componentIdMap.set(node.id, id);

    let compType: ArchifyComponent["type"] = "backend";
    if (node.layer === "domain") compType = "backend";
    else if (node.layer === "usecases") compType = "backend";
    else if (node.layer === "adapters") compType = "frontend";
    else if (node.layer === "infrastructure") compType = "database";
    else compType = "external";

    const comp: ArchifyComponent = {
      id,
      type: compType,
      label: node.name,
      sublabel: node.layer.toUpperCase(),
      pos: [x, y],
      size: [150, 55],
    };

    if (includeSources) {
      comp.sources = [
        {
          path: node.path,
          line: 1,
          label: node.name,
        },
      ];
    }

    components.push(comp);
  }

  const connections: ArchifyConnection[] = [];
  report.graph.edges.forEach((edge, index) => {
    const sourceId = componentIdMap.get(edge.from) || sanitizeArchifyId(edge.from);

    // Resolve target node ID
    let targetNode = report.graph.nodes.find((n) => n.id === edge.to || n.path === edge.to);
    if (!targetNode) {
      const cleanTarget = edge.to.replace(/^\.\.?\//, "");
      targetNode = report.graph.nodes.find(
        (n) => n.id.includes(cleanTarget) || n.path.includes(cleanTarget) || cleanTarget.includes(n.name.replace(/\.[^/.]+$/, ""))
      );
    }

    const targetId = targetNode ? componentIdMap.get(targetNode.id)! : sanitizeArchifyId(edge.to);

    // If targetId is not among components, create a fallback external component so Archify validation succeeds
    if (!components.some((c) => c.id === targetId)) {
      components.push({
        id: targetId,
        type: "external",
        label: edge.to.split("/").pop() || edge.to,
        sublabel: "EXTERNAL",
        pos: [5 * 240 - 180, components.length * 50 + 80],
        size: [140, 50],
      });
    }

    const sourceComp = components.find((c) => c.id === sourceId);
    const targetComp = components.find((c) => c.id === targetId);

    const conn: ArchifyConnection = {
      id: `conn_${sourceId}_to_${targetId}_${index}`,
      from: sourceId,
      to: targetId,
    };

    if (sourceComp && targetComp) {
      if (sourceComp.pos[0] === targetComp.pos[0]) {
        conn.fromSide = "right";
        conn.toSide = "right";
      } else if (sourceComp.pos[0] < targetComp.pos[0]) {
        conn.toSide = "left";
        conn.fromSide = sourceComp.pos[1] > targetComp.pos[1] ? "top" : "right";
      } else {
        conn.toSide = "right";
        conn.fromSide = sourceComp.pos[1] > targetComp.pos[1] ? "top" : "left";
      }
    }

    if (edge.isViolation) {
      conn.label = edge.ruleViolated ? `VIOLATION: ${edge.ruleViolated}` : "VIOLATION";
      conn.variant = "dashed";
    }
    connections.push(conn);
  });

  const metaObj: ArchifyArchitectureSpec["meta"] = {
    title,
    subtitle: report.passed
      ? "Clean Architecture: 0 Violations"
      : `${report.violations.length} Boundary Violation(s) Detected`,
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
    let revision = "0000000000000000000000000000000000000000";
    try {
      const head = execSync("git rev-parse HEAD", { encoding: "utf-8", stdio: ["ignore", "pipe", "ignore"] }).trim();
      if (/^[a-fA-F0-9]{40}$/.test(head)) revision = head;
    } catch {}
    metaObj.repository = {
      url: "https://github.com/local/project",
      revision,
    };
  }

  return {
    schema_version: 1,
    diagram_type: "architecture",
    meta: metaObj,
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
          report.passed
            ? "PASS: Zero architectural violations detected"
            : `FAIL: ${report.violations.length} boundary violation(s) detected`,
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
