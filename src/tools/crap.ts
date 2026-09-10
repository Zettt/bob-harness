import { readFileSync } from "node:fs";
import type { CrapFunctionReport, CrapReport } from "../types";

export function calculateCrapScore(cc: number, coverage: number): number {
  const boundedCoverage = Math.max(0, Math.min(1, coverage));
  const crap = Math.pow(cc, 2) * Math.pow(1 - boundedCoverage, 3) + cc;
  return Math.round(crap * 100) / 100;
}

export function measureComplexity(code: string): number {
  let complexity = 1;

  // Strip string literals, template literals, and regex patterns
  const sanitized = code.replace(/'[^']*'|"[^"]*"|`[^`]*`|\/[^\n/]+\/[gimsuy]*/g, "");

  const patterns = [
    /\bif\b/g,
    /\belse\s+if\b/g,
    /\bfor\b/g,
    /\bwhile\b/g,
    /\bcase\b/g,
    /\bcatch\b/g,
    /\?/g,
    /&&/g,
    /\|\|/g,
    /\?\?/g,
  ];

  for (const pattern of patterns) {
    const matches = sanitized.match(pattern);
    if (matches) {
      complexity += matches.length;
    }
  }

  return complexity;
}

interface ExtractedFunction {
  name: string;
  line: number;
  body: string;
}

function extractFunctionBody(lines: string[], startIndex: number): string {
  let braceCount = 0;
  const bodyLines: string[] = [];
  let foundStart = false;

  for (let j = startIndex; j < lines.length; j++) {
    const curLine = lines[j];
    bodyLines.push(curLine);
    for (const char of curLine) {
      if (char === "{") {
        braceCount++;
        foundStart = true;
      } else if (char === "}") {
        braceCount--;
      }
    }
    if (foundStart && braceCount === 0) break;
  }
  return bodyLines.join("\n");
}

export function extractFunctions(source: string): ExtractedFunction[] {
  const lines = source.split("\n");
  const functions: ExtractedFunction[] = [];
  const fnRegex = /(?:export\s+)?(?:async\s+)?(?:function\s+([a-zA-Z0-9_$]+)|(?:const|let|var)\s+([a-zA-Z0-9_$]+)\s*=\s*(?:async\s*)?\([^)]*\)\s*(?::\s*[^=]+)?=>)/;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const match = line.match(fnRegex);
    if (!match) continue;

    const name = match[1] || match[2] || `anonymous_${i + 1}`;
    const body = extractFunctionBody(lines, i);

    functions.push({
      name,
      line: i + 1,
      body,
    });
  }

  return functions;
}

export function analyzeFileCrap(
  filePath: string,
  coverageMap: Record<string, number> = {},
  maxAllowedCrap: number = 8
): CrapReport {
  const content = readFileSync(filePath, "utf-8");
  const extracted = extractFunctions(content);
  const functionReports: CrapFunctionReport[] = [];

  for (const fn of extracted) {
    const cc = measureComplexity(fn.body);
    const cov = coverageMap[fn.name] !== undefined ? coverageMap[fn.name] : 1.0;
    const crap = calculateCrapScore(cc, cov);

    functionReports.push({
      file: filePath,
      functionName: fn.name,
      line: fn.line,
      cyclomaticComplexity: cc,
      coverage: cov,
      crap,
    });
  }

  const violations = functionReports.filter((f) => f.crap > maxAllowedCrap);
  const maxFoundCrap = functionReports.reduce((max, f) => Math.max(max, f.crap), 0);

  return {
    passed: violations.length === 0,
    maxAllowedCrap,
    maxFoundCrap,
    functions: functionReports,
    violations,
  };
}
