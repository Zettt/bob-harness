import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import ts from "typescript";

const IGNORED_DIRS = new Set(["node_modules", ".git", "dist", ".scratch"]);
const BANNED_SUPPRESSIONS = [
  { label: "@ts-ignore", pattern: /@ts-ignore\b/ },
  { label: "@ts-nocheck", pattern: /@ts-nocheck\b/ },
  { label: "eslint-disable", pattern: /eslint-disable\b/ },
];

function collectLintTargets(dir: string, acc: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    if (IGNORED_DIRS.has(entry)) continue;
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) {
      collectLintTargets(full, acc);
    } else if (entry.endsWith(".ts") || entry.endsWith(".bak")) {
      acc.push(full);
    }
  }
  return acc;
}

function checkSuppressions(filePath: string, content: string): string[] {
  if (filePath.endsWith("scripts/lint.ts")) return [];
  const errors: string[] = [];
  const lines = content.split("\n");
  for (let i = 0; i < lines.length; i++) {
    for (const rule of BANNED_SUPPRESSIONS) {
      if (rule.pattern.test(lines[i])) {
        errors.push(`${filePath}:${i + 1}: banned suppression comment '${rule.label}'`);
      }
    }
  }
  return errors;
}

function checkSyntax(filePath: string, content: string): string[] {
  const sf = ts.createSourceFile(filePath, content, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const parseDiagnostics = (sf as unknown as { parseDiagnostics?: ts.DiagnosticWithLocation[] }).parseDiagnostics ?? [];
  return parseDiagnostics.map((diag) => {
    const pos = sf.getLineAndCharacterOfPosition(diag.start);
    const msg = ts.flattenDiagnosticMessageText(diag.messageText, "\n");
    return `${filePath}:${pos.line + 1}:${pos.character + 1}: syntax error: ${msg}`;
  });
}

export function lintRepository(rootDir: string): string[] {
  const targets = collectLintTargets(rootDir);
  const violations: string[] = [];
  for (const file of targets) {
    if (file.endsWith(".bak")) {
      violations.push(`${file}: leftover backup file`);
      continue;
    }
    const content = readFileSync(file, "utf-8");
    violations.push(...checkSuppressions(file, content));
    violations.push(...checkSyntax(file, content));
  }
  return violations;
}

if (import.meta.main) {
  const violations = lintRepository(process.cwd());
  if (violations.length > 0) {
    for (const v of violations) console.error(v);
    process.exit(1);
  }
  console.log("PASS: Lint checks clean.");
}
