import { describe, it, expect, afterAll } from "bun:test";
import { createViewerServer } from "../src/viewer/server";
import { mkdtempSync, rmSync, writeFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";

describe("Interactive Architecture Viewer Server", () => {
  const projectDir = mkdtempSync(join(tmpdir(), "bob-viewer-test-"));
  const runsDir = join(projectDir, ".scratch", "runs", "test-story");
  mkdirSync(runsDir, { recursive: true });

  const mockGraph = {
    passed: true,
    violations: [],
    graph: {
      nodes: [
        { id: "src/domain/user.ts", name: "user.ts", layer: "domain", path: "src/domain/user.ts" },
        { id: "src/adapters/db.ts", name: "db.ts", layer: "adapters", path: "src/adapters/db.ts" }
      ],
      edges: [
        { from: "src/adapters/db.ts", to: "src/domain/user.ts", isViolation: false }
      ]
    }
  };
  writeFileSync(join(runsDir, "architecture-graph.json"), JSON.stringify(mockGraph));
  writeFileSync(join(projectDir, "sample.ts"), "export const a = 1;");

  const server = createViewerServer({
    projectDir,
    storyId: "test-story",
    port: 3999,
  });

  afterAll(() => {
    server.stop();
    rmSync(projectDir, { recursive: true, force: true });
  });

  it("serves the interactive HTML canvas on GET /", async () => {
    const res = await server.fetch(new Request("http://localhost/"));
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain("Uncle Bob Architecture Viewer");
    expect(html).toContain("<svg");
  });

  it("serves the architecture graph JSON on GET /api/graph", async () => {
    const res = await server.fetch(new Request("http://localhost/api/graph"));
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.graph.nodes.length).toBe(2);
    expect(data.graph.edges.length).toBe(1);
  });

  it("serves the source code on GET /api/source", async () => {
    const res = await server.fetch(new Request("http://localhost/api/source?file=sample.ts"));
    expect(res.status).toBe(200);
    const text = await res.text();
    expect(text).toContain("export const a = 1;");
  });
});
