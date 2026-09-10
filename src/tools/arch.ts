import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import type { ArchitectureNode, ArchitectureEdge, ArchitectureReport } from "../types";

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
