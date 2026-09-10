import { readFileSync, existsSync } from "node:fs";
import { join } from "node:path";

export interface ViewerServerOptions {
  projectDir: string;
  storyId?: string;
  port?: number;
}

export function createViewerServer(options: ViewerServerOptions) {
  const { projectDir, storyId = "default", port = 3000 } = options;

  const htmlContent = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <title>Uncle Bob Architecture Viewer</title>
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; background: #0d1117; color: #c9d1d9; display: flex; height: 100vh; overflow: hidden; }
    #sidebar { width: 340px; background: #161b22; border-right: 1px solid #30363d; padding: 20px; overflow-y: auto; display: flex; flex-direction: column; gap: 16px; }
    #canvas-container { flex: 1; position: relative; display: flex; flex-direction: column; }
    header { padding: 16px 24px; background: #161b22; border-bottom: 1px solid #30363d; display: flex; justify-content: space-between; align-items: center; }
    h1 { font-size: 1.1rem; color: #58a6ff; font-weight: 600; }
    .badge { padding: 4px 8px; border-radius: 4px; font-size: 0.75rem; font-weight: 600; }
    .badge-pass { background: #238636; color: #fff; }
    .badge-fail { background: #da3633; color: #fff; }
    #graph-svg { flex: 1; width: 100%; height: 100%; cursor: grab; }
    .node-rect { stroke-width: 2px; cursor: pointer; transition: all 0.2s; }
    .node-domain { fill: #1f6feb; stroke: #388bfd; }
    .node-usecases { fill: #238636; stroke: #2ea043; }
    .node-adapters { fill: #d29922; stroke: #e3b341; }
    .node-infrastructure { fill: #8957e5; stroke: #a371f7; }
    .node-other { fill: #484f58; stroke: #8b949e; }
    .node-text { fill: #ffffff; font-size: 12px; font-weight: 500; pointer-events: none; text-anchor: middle; }
    .edge-line { stroke: #8b949e; stroke-width: 1.5px; marker-end: url(#arrow); }
    .edge-violation { stroke: #f85149; stroke-width: 3px; stroke-dasharray: 4; marker-end: url(#arrow-violation); }
    #code-modal { display: none; position: absolute; top: 20px; right: 20px; width: 550px; bottom: 20px; background: #161b22; border: 1px solid #30363d; border-radius: 8px; box-shadow: 0 8px 24px rgba(0,0,0,0.5); flex-direction: column; z-index: 100; }
    #modal-header { padding: 12px 16px; border-bottom: 1px solid #30363d; display: flex; justify-content: space-between; align-items: center; font-size: 0.9rem; font-weight: 600; }
    #code-content { flex: 1; padding: 16px; font-family: monospace; font-size: 12px; overflow: auto; white-space: pre; background: #0d1117; color: #e6edf3; }
    .close-btn { background: none; border: none; color: #8b949e; font-size: 1.2rem; cursor: pointer; }
    .close-btn:hover { color: #f85149; }
    .legend-item { display: flex; align-items: center; gap: 8px; font-size: 0.8rem; }
    .legend-color { width: 12px; height: 12px; border-radius: 3px; }
  </style>
</head>
<body>
  <div id="sidebar">
    <h2>Clean Architecture</h2>
    <p style="font-size: 0.85rem; color: #8b949e;">Uncle Bob's Inward Dependency Rule: Inner business layers (Domain) must never import outer infrastructure or adapters.</p>
    <div style="display: flex; flex-direction: column; gap: 8px;">
      <div class="legend-item"><div class="legend-color" style="background: #1f6feb;"></div> Domain (Entities)</div>
      <div class="legend-item"><div class="legend-color" style="background: #238636;"></div> Use Cases (Application)</div>
      <div class="legend-item"><div class="legend-color" style="background: #d29922;"></div> Adapters (Gateways)</div>
      <div class="legend-item"><div class="legend-color" style="background: #8957e5;"></div> Infrastructure (External)</div>
    </div>
    <div id="selection-details" style="margin-top: 16px;">
      <h3 style="font-size: 0.9rem; margin-bottom: 8px;">Selected Node</h3>
      <p id="selected-name" style="font-size: 0.85rem; color: #8b949e;">Click any node on the canvas</p>
      <button id="view-source-btn" style="display: none; margin-top: 12px; padding: 6px 12px; background: #238636; border: none; color: #fff; border-radius: 4px; cursor: pointer; font-size: 0.8rem;">View Source Code</button>
    </div>
  </div>

  <div id="canvas-container">
    <header>
      <h1>Uncle Bob Architecture Viewer</h1>
      <span id="arch-badge" class="badge badge-pass">Loading...</span>
    </header>
    <svg id="graph-svg">
      <defs>
        <marker id="arrow" viewBox="0 -5 10 10" refX="15" refY="0" markerWidth="6" markerHeight="6" orient="auto">
          <path d="M0,-5L10,0L0,5" fill="#8b949e"></path>
        </marker>
        <marker id="arrow-violation" viewBox="0 -5 10 10" refX="15" refY="0" markerWidth="6" markerHeight="6" orient="auto">
          <path d="M0,-5L10,0L0,5" fill="#f85149"></path>
        </marker>
      </defs>
      <g id="viewport"></g>
    </svg>

    <div id="code-modal">
      <div id="modal-header">
        <span id="modal-title">Source Code</span>
        <button class="close-btn" onclick="document.getElementById('code-modal').style.display='none'">&times;</button>
      </div>
      <div id="code-content"></div>
    </div>
  </div>

  <script>
    let currentSelectedNode = null;

    async function loadGraph() {
      const res = await fetch('/api/graph');
      const data = await res.json();

      const badge = document.getElementById('arch-badge');
      if (data.passed) {
        badge.textContent = 'Architecture: 0 Violations';
        badge.className = 'badge badge-pass';
      } else {
        badge.textContent = data.violations.length + ' Violations Detected';
        badge.className = 'badge badge-fail';
      }

      renderSvg(data.graph);
    }

    function renderSvg(graph) {
      const g = document.getElementById('viewport');
      g.innerHTML = '';

      const nodeMap = {};
      const spacingX = 220;
      const spacingY = 120;
      const layerPositions = { domain: 1, usecases: 2, adapters: 3, infrastructure: 4, other: 5 };
      const layerCounts = { domain: 0, usecases: 0, adapters: 0, infrastructure: 0, other: 0 };

      graph.nodes.forEach(node => {
        const col = layerPositions[node.layer] || 3;
        const row = layerCounts[node.layer] || 0;
        layerCounts[node.layer] = row + 1;

        const x = col * spacingX - 100;
        const y = row * spacingY + 80;
        nodeMap[node.id] = { ...node, x, y };

        const rect = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
        rect.setAttribute('x', x - 70);
        rect.setAttribute('y', y - 25);
        rect.setAttribute('width', 140);
        rect.setAttribute('height', 50);
        rect.setAttribute('rx', '6');
        rect.setAttribute('class', 'node-rect node-' + node.layer);

        rect.onclick = () => selectNode(node);

        const text = document.createElementNS('http://www.w3.org/2000/svg', 'text');
        text.setAttribute('x', x);
        text.setAttribute('y', y + 4);
        text.setAttribute('class', 'node-text');
        text.textContent = node.name;

        g.appendChild(rect);
        g.appendChild(text);
      });

      graph.edges.forEach(edge => {
        const source = nodeMap[edge.from];
        const target = Object.values(nodeMap).find(n => n.id.includes(edge.to) || edge.to.includes(n.name));
        if (source && target) {
          const line = document.createElementNS('http://www.w3.org/2000/svg', 'line');
          line.setAttribute('x1', source.x);
          line.setAttribute('y1', source.y);
          line.setAttribute('x2', target.x);
          line.setAttribute('y2', target.y);
          line.setAttribute('class', edge.isViolation ? 'edge-violation' : 'edge-line');
          g.appendChild(line);
        }
      });
    }

    function selectNode(node) {
      currentSelectedNode = node;
      document.getElementById('selected-name').innerHTML = '<strong>' + node.name + '</strong><br><span style="color:#58a6ff">' + node.layer + '</span><br>' + node.path;
      const btn = document.getElementById('view-source-btn');
      btn.style.display = 'block';
      btn.onclick = () => openSourceModal(node.path);
    }

    async function openSourceModal(path) {
      const res = await fetch('/api/source?file=' + encodeURIComponent(path));
      const code = await res.text();
      document.getElementById('modal-title').textContent = path;
      document.getElementById('code-content').textContent = code;
      document.getElementById('code-modal').style.display = 'flex';
    }

    loadGraph();
  </script>
</body>
</html>`;

  return Bun.serve({
    port,
    fetch(req) {
      const url = new URL(req.url);

      if (url.pathname === "/") {
        return new Response(htmlContent, {
          headers: { "Content-Type": "text/html; charset=utf-8" },
        });
      }

      if (url.pathname === "/api/graph") {
        const graphPath = join(projectDir, ".scratch", "runs", storyId, "architecture-graph.json");
        if (existsSync(graphPath)) {
          const data = readFileSync(graphPath, "utf-8");
          return new Response(data, { headers: { "Content-Type": "application/json" } });
        }
        return new Response(JSON.stringify({ passed: true, violations: [], graph: { nodes: [], edges: [] } }), {
          headers: { "Content-Type": "application/json" },
        });
      }

      if (url.pathname === "/api/source") {
        const fileParam = url.searchParams.get("file");
        if (!fileParam) return new Response("Missing file param", { status: 400 });
        const filePath = join(projectDir, fileParam);
        if (existsSync(filePath)) {
          const content = readFileSync(filePath, "utf-8");
          return new Response(content, { headers: { "Content-Type": "text/plain" } });
        }
        return new Response("File not found", { status: 404 });
      }

      return new Response("Not Found", { status: 404 });
    },
  });
}
