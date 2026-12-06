import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import type { ArchitectureEdge, ArchitectureLayer, ArchitectureNode, ArchitectureReport } from "../types";

export interface ArchifyProbeOptions {
  envPath?: string;
  candidatePaths?: string[];
  checkPathCmd?: () => boolean;
}

export interface ArchifyDetectionResult {
  installed: boolean;
  location?: string;
  message: string;
}

const LAYER_ORDER: ArchitectureLayer[] = [
  "domain",
  "usecases",
  "adapters",
  "browser",
  "server",
  "infrastructure",
  "other",
];

const LAYER_COLORS: Record<ArchitectureLayer, string> = {
  domain: "#0f766e",
  usecases: "#0369a1",
  adapters: "#4f46e5",
  browser: "#7c3aed",
  server: "#2563eb",
  infrastructure: "#475569",
  other: "#64748b",
};

function safeExists(filePath: string | undefined): boolean {
  if (!filePath) return false;
  try {
    return existsSync(filePath);
  } catch {
    return false;
  }
}

function defaultArchifyCandidates(cwd: string = process.cwd()): string[] {
  const home = homedir();
  return [
    join(home, ".agents", "skills", "archify", "bin", "archify.mjs"),
    join(home, ".skills-manager", "skills", "archify", "bin", "archify.mjs"),
    join(home, ".gemini", "config", "skills", "archify", "bin", "archify.mjs"),
    join(cwd, "node_modules", "@tt-a1i", "archify", "bin", "archify.mjs"),
  ];
}

function defaultArchifyOnPath(): boolean {
  try {
    const res = spawnSync("which", ["archify"], { encoding: "utf-8" });
    return res.status === 0 && Boolean(res.stdout.trim());
  } catch {
    return false;
  }
}

export function detectArchifyInstallation(options: ArchifyProbeOptions = {}): ArchifyDetectionResult {
  const envCandidate = options.envPath ?? process.env.ARCHIFY_PATH;
  if (safeExists(envCandidate)) {
    return {
      installed: true,
      location: envCandidate,
      message: `Note: Archify detected (${envCandidate}). Archify is an optional dependency; pass --archify to export Archify IR for enhanced or delta diagrams.`,
    };
  }

  const candidates = options.candidatePaths ?? defaultArchifyCandidates();
  const foundPath = candidates.find((candidate) => safeExists(candidate));
  if (foundPath) {
    return {
      installed: true,
      location: foundPath,
      message: `Note: Archify detected (${foundPath}). Archify is an optional dependency; pass --archify to export Archify IR for enhanced or delta diagrams.`,
    };
  }

  const onPath = (options.checkPathCmd ?? defaultArchifyOnPath)();
  if (onPath) {
    return {
      installed: true,
      location: "archify",
      message: "Note: Archify CLI detected on PATH. Archify is an optional dependency; pass --archify to export Archify IR for enhanced or delta diagrams.",
    };
  }

  return {
    installed: false,
    message:
      "Note: Archify is an optional dependency (not detected). Using built-in standalone HTML viewer; install the Archify skill or CLI to upgrade diagrams.",
  };
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

interface PositionedNode {
  node: ArchitectureNode;
  x: number;
  y: number;
  width: number;
  height: number;
}

function layoutNodes(nodes: ArchitectureNode[]): { positioned: PositionedNode[]; width: number; height: number } {
  const activeLayers = LAYER_ORDER.filter((layer) => nodes.some((n) => n.layer === layer));
  const columns = activeLayers.length > 0 ? activeLayers : (["other"] as ArchitectureLayer[]);
  const positioned: PositionedNode[] = [];
  let maxRows = 1;

  columns.forEach((layer, colIdx) => {
    const inLayer = nodes.filter((n) => n.layer === layer);
    maxRows = Math.max(maxRows, inLayer.length);
    inLayer.forEach((node, rowIdx) => {
      positioned.push({
        node,
        x: 40 + colIdx * 230,
        y: 70 + rowIdx * 82,
        width: 190,
        height: 54,
      });
    });
  });

  return {
    positioned,
    width: Math.max(680, columns.length * 230 + 60),
    height: Math.max(320, maxRows * 82 + 100),
  };
}

function renderSvgEdges(edges: ArchitectureEdge[], nodeMap: Map<string, PositionedNode>): string {
  return edges
    .map((edge) => {
      const src = nodeMap.get(edge.from);
      const tgt = nodeMap.get(edge.to);
      if (!src || !tgt) return "";
      const x1 = src.x + src.width / 2;
      const y1 = src.y + src.height / 2;
      const x2 = tgt.x + tgt.width / 2;
      const y2 = tgt.y + tgt.height / 2;
      const stroke = edge.isViolation ? "#dc2626" : "#64748b";
      const dash = edge.isViolation ? ' stroke-dasharray="6,4"' : "";
      const marker = edge.isViolation ? "url(#arrow-violation)" : "url(#arrow-valid)";
      return `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${stroke}" stroke-width="${edge.isViolation ? 2.4 : 1.5}"${dash} marker-end="${marker}" />`;
    })
    .join("\n");
}

function renderSvgNodes(positioned: PositionedNode[]): string {
  return positioned
    .map(({ node, x, y, width, height }) => {
      const fill = LAYER_COLORS[node.layer];
      const safeId = escapeHtml(node.id);
      const safeName = escapeHtml(node.name);
      const safeLayer = escapeHtml(node.layer.toUpperCase());
      return `<g class="arch-node" data-node-id="${safeId}" transform="translate(${x},${y})" style="cursor:pointer">
  <rect width="${width}" height="${height}" rx="8" fill="#0f172a" stroke="${fill}" stroke-width="2" />
  <text x="12" y="22" fill="#f8fafc" font-size="13" font-weight="600" font-family="system-ui, sans-serif">${safeName}</text>
  <text x="12" y="40" fill="#94a3b8" font-size="10" font-family="ui-monospace, monospace">${safeLayer}</text>
</g>`;
    })
    .join("\n");
}

function renderViolationsSection(report: ArchitectureReport): string {
  if (report.violations.length === 0) {
    return `<div class="pass-banner">PASS: Zero Clean Architecture boundary violations across ${report.graph.nodes.length} module(s).</div>`;
  }
  const items = report.violations
    .map(
      (v) =>
        `<li><code>${escapeHtml(v.from)}</code> &rarr; <code>${escapeHtml(v.to)}</code>${v.line ? ` (line ${v.line})` : ""}: ${escapeHtml(v.rule)}</li>`
    )
    .join("\n");
  return `<div class="fail-banner"><strong>FAIL: ${report.violations.length} violation(s)</strong><ul>${items}</ul></div>`;
}

function buildHtmlDocument(title: string, report: ArchitectureReport): string {
  const { positioned, width, height } = layoutNodes(report.graph.nodes);
  const nodeMap = new Map(positioned.map((p) => [p.node.id, p]));
  const svgEdges = renderSvgEdges(report.graph.edges, nodeMap);
  const svgNodes = renderSvgNodes(positioned);
  const payloadJson = JSON.stringify({ nodes: report.graph.nodes, edges: report.graph.edges }).replace(/</g, "\\u003c");

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${escapeHtml(title)}</title>
<style>
  body { margin: 0; font-family: system-ui, -apple-system, sans-serif; background: #020617; color: #e2e8f0; }
  header { padding: 16px 24px; border-bottom: 1px solid #1e293b; display: flex; justify-content: space-between; align-items: center; }
  h1 { margin: 0; font-size: 18px; }
  .badge { padding: 4px 10px; border-radius: 999px; font-size: 12px; font-weight: 600; }
  .badge-pass { background: #064e3b; color: #6ee7b7; }
  .badge-fail { background: #7f1d1d; color: #fca5a5; }
  main { display: grid; grid-template-columns: 1fr 340px; min-height: calc(100vh - 61px); }
  .canvas-wrap { padding: 20px; overflow: auto; }
  aside { border-left: 1px solid #1e293b; padding: 16px; background: #0f172a; font-size: 13px; }
  .pass-banner { padding: 10px 12px; background: #064e3b; color: #a7f3d0; border-radius: 6px; margin-bottom: 14px; }
  .fail-banner { padding: 10px 12px; background: #450a0a; color: #fecaca; border-radius: 6px; margin-bottom: 14px; }
  code { font-family: ui-monospace, monospace; font-size: 12px; color: #93c5fd; }
  ul { padding-left: 18px; margin: 8px 0; }
</style>
</head>
<body>
<header>
  <h1>${escapeHtml(title)}</h1>
  <span class="badge ${report.passed ? "badge-pass" : "badge-fail"}">${report.passed ? "0 VIOLATIONS" : `${report.violations.length} VIOLATION(S)`}</span>
</header>
<main>
  <div class="canvas-wrap">
    ${renderViolationsSection(report)}
    <svg width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" xmlns="http://www.w3.org/2000/svg">
      <defs>
        <marker id="arrow-valid" markerWidth="8" markerHeight="8" refX="7" refY="4" orient="auto">
          <path d="M0,0 L8,4 L0,8 Z" fill="#64748b" />
        </marker>
        <marker id="arrow-violation" markerWidth="8" markerHeight="8" refX="7" refY="4" orient="auto">
          <path d="M0,0 L8,4 L0,8 Z" fill="#dc2626" />
        </marker>
      </defs>
      ${svgEdges}
      ${svgNodes}
    </svg>
  </div>
  <aside id="inspector">
    <h3>Module Inspector</h3>
    <p>Select a module node to inspect its source path and dependency edges.</p>
    <ul>
      ${report.graph.nodes.map((n) => `<li><code>${escapeHtml(n.path)}</code> (${escapeHtml(n.layer)})</li>`).join("\n      ")}
    </ul>
  </aside>
</main>
<script>
  const GRAPH = ${payloadJson};
  const inspector = document.getElementById("inspector");
  document.querySelectorAll(".arch-node").forEach((el) => {
    el.addEventListener("click", () => {
      const id = el.getAttribute("data-node-id");
      const mod = GRAPH.nodes.find((n) => n.id === id);
      if (!mod || !inspector) return;
      const outEdges = GRAPH.edges.filter((e) => e.from === id);
      const inEdges = GRAPH.edges.filter((e) => e.to === id);
      inspector.innerHTML = "<h3>" + mod.name + "</h3>" +
        "<p><strong>Layer:</strong> " + mod.layer + "<br/><strong>Source:</strong> <code>" + mod.path + "</code></p>" +
        "<h4>Imports (" + outEdges.length + ")</h4><ul>" +
        (outEdges.map((e) => "<li><code>" + e.to + "</code>" + (e.isViolation ? " [VIOLATION]" : "") + "</li>").join("") || "<li>None</li>") +
        "</ul><h4>Imported By (" + inEdges.length + ")</h4><ul>" +
        (inEdges.map((e) => "<li><code>" + e.from + "</code></li>").join("") || "<li>None</li>") + "</ul>";
    });
  });
</script>
</body>
</html>`;
}

export function renderStandaloneArchitectureHtml(
  report: ArchitectureReport,
  htmlPath: string,
  options: { title?: string } = {}
): { success: boolean; htmlPath: string } {
  const title = options.title ?? "Clean Architecture Dependency Graph";
  mkdirSync(dirname(htmlPath), { recursive: true });
  writeFileSync(htmlPath, buildHtmlDocument(title, report), "utf-8");
  return { success: true, htmlPath };
}
