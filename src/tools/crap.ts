import { readFileSync } from "node:fs";
import { isAbsolute, resolve } from "node:path";
import ts from "typescript";
import type { CrapFunctionReport, CrapReport } from "../types";

export type LcovCoverageData = Map<string, Map<number, number>>;

export interface AnalyzeCrapOptions {
  lcovData?: LcovCoverageData;
  rootDir?: string;
}

const FUNCTION_LIKE_KINDS = new Set<ts.SyntaxKind>([
  ts.SyntaxKind.FunctionDeclaration,
  ts.SyntaxKind.FunctionExpression,
  ts.SyntaxKind.ArrowFunction,
  ts.SyntaxKind.MethodDeclaration,
  ts.SyntaxKind.Constructor,
  ts.SyntaxKind.GetAccessor,
  ts.SyntaxKind.SetAccessor,
]);

const DECISION_NODE_KINDS = new Set<ts.SyntaxKind>([
  ts.SyntaxKind.IfStatement,
  ts.SyntaxKind.ConditionalExpression,
  ts.SyntaxKind.ForStatement,
  ts.SyntaxKind.ForInStatement,
  ts.SyntaxKind.ForOfStatement,
  ts.SyntaxKind.WhileStatement,
  ts.SyntaxKind.DoStatement,
  ts.SyntaxKind.CatchClause,
  ts.SyntaxKind.CaseClause,
]);

const LOGICAL_OPERATOR_KINDS = new Set<ts.SyntaxKind>([
  ts.SyntaxKind.AmpersandAmpersandToken,
  ts.SyntaxKind.BarBarToken,
  ts.SyntaxKind.QuestionQuestionToken,
  ts.SyntaxKind.AmpersandAmpersandEqualsToken,
  ts.SyntaxKind.BarBarEqualsToken,
  ts.SyntaxKind.QuestionQuestionEqualsToken,
]);

export function calculateCrapScore(cc: number, coverage: number): number {
  const boundedCoverage = Math.max(0, Math.min(1, coverage));
  const crap = Math.pow(cc, 2) * Math.pow(1 - boundedCoverage, 3) + cc;
  return Math.round(crap * 100) / 100;
}

function decisionWeight(node: ts.Node): number {
  if (DECISION_NODE_KINDS.has(node.kind)) return 1;
  if (ts.isBinaryExpression(node) && LOGICAL_OPERATOR_KINDS.has(node.operatorToken.kind)) return 1;
  return 0;
}

export function computeFunctionComplexity(fnNode: ts.Node): number {
  let complexity = 1;
  const visit = (child: ts.Node): void => {
    if (FUNCTION_LIKE_KINDS.has(child.kind)) return;
    complexity += decisionWeight(child);
    ts.forEachChild(child, visit);
  };
  ts.forEachChild(fnNode, visit);
  return complexity;
}

export function measureComplexity(code: string, fileName: string = "snippet.ts"): number {
  const sf = createAstSourceFile(fileName, code);
  let total = 1;
  const walk = (node: ts.Node): void => {
    total += decisionWeight(node);
    ts.forEachChild(node, walk);
  };
  ts.forEachChild(sf, walk);
  return total;
}

function createAstSourceFile(filePath: string, source: string): ts.SourceFile {
  const kind = filePath.endsWith(".tsx") || filePath.endsWith(".jsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
  return ts.createSourceFile(filePath, source, ts.ScriptTarget.Latest, true, kind);
}

function extractDirectName(node: ts.Node, sf: ts.SourceFile): string | undefined {
  if (node.kind === ts.SyntaxKind.Constructor) return "constructor";
  const named = node as ts.NamedDeclaration;
  return named.name ? named.name.getText(sf) : undefined;
}

function extractParentAssignedName(node: ts.Node, sf: ts.SourceFile): string | undefined {
  const parent = node.parent;
  if (!parent) return undefined;
  if (ts.isVariableDeclaration(parent) || ts.isPropertyAssignment(parent) || ts.isPropertyDeclaration(parent)) {
    return parent.name.getText(sf);
  }
  return undefined;
}

function inferFunctionName(node: ts.Node, sf: ts.SourceFile, startLine: number): string {
  return extractDirectName(node, sf) ?? extractParentAssignedName(node, sf) ?? `<anonymous@L${startLine}>`;
}

export interface ExtractedAstFunction {
  name: string;
  line: number;
  endLine: number;
  cyclomaticComplexity: number;
}

export function extractFunctions(source: string, filePath: string = "module.ts"): ExtractedAstFunction[] {
  const sf = createAstSourceFile(filePath, source);
  const extracted: ExtractedAstFunction[] = [];

  const visit = (node: ts.Node): void => {
    if (FUNCTION_LIKE_KINDS.has(node.kind) && (node as ts.FunctionLikeDeclarationBase).body) {
      const startLine = sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1;
      const endLine = sf.getLineAndCharacterOfPosition(node.getEnd()).line + 1;
      extracted.push({
        name: inferFunctionName(node, sf, startLine),
        line: startLine,
        endLine,
        cyclomaticComplexity: computeFunctionComplexity(node),
      });
    }
    ts.forEachChild(node, visit);
  };

  ts.forEachChild(sf, visit);
  return extracted;
}

function normalizeLcovFilePath(rawPath: string, rootDir: string): string {
  return isAbsolute(rawPath) ? resolve(rawPath) : resolve(rootDir, rawPath);
}

function recordDaLine(line: string, targetMap: Map<number, number> | undefined): void {
  if (!targetMap) return;
  const [lineStr, hitsStr] = line.slice(3).split(",");
  const lineNum = parseInt(lineStr, 10);
  const hits = parseInt(hitsStr, 10);
  if (!Number.isNaN(lineNum) && !Number.isNaN(hits)) {
    targetMap.set(lineNum, (targetMap.get(lineNum) ?? 0) + hits);
  }
}

export function parseLcov(lcovContent: string, rootDir: string = process.cwd()): LcovCoverageData {
  const data: LcovCoverageData = new Map();
  let currentFileMap: Map<number, number> | undefined;

  for (const rawLine of lcovContent.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (line.startsWith("SF:")) {
      const normPath = normalizeLcovFilePath(line.slice(3).trim(), rootDir);
      currentFileMap = data.get(normPath) ?? new Map<number, number>();
      data.set(normPath, currentFileMap);
    } else if (line.startsWith("DA:")) {
      recordDaLine(line, currentFileMap);
    } else if (line === "end_of_record") {
      currentFileMap = undefined;
    }
  }
  return data;
}

function countInstrumentedSpan(
  fileMap: Map<number, number>,
  startLine: number,
  endLine: number
): { total: number; covered: number } {
  let total = 0;
  let covered = 0;
  for (const [lineNum, hits] of fileMap.entries()) {
    if (lineNum >= startLine && lineNum <= endLine) {
      total++;
      if (hits > 0) covered++;
    }
  }
  return { total, covered };
}

function computeSpanCoverage(fileMap: Map<number, number> | undefined, startLine: number, endLine: number): number {
  if (!fileMap) return 0;
  const { total, covered } = countInstrumentedSpan(fileMap, startLine, endLine);
  if (total > 0) return covered / total;
  return [...fileMap.values()].some((h) => h > 0) ? 1 : 0;
}

function resolveFunctionCoverage(
  fn: ExtractedAstFunction,
  absFile: string,
  coverageMap: Record<string, number> | undefined,
  options: AnalyzeCrapOptions
): number {
  if (coverageMap && coverageMap[fn.name] !== undefined) {
    return coverageMap[fn.name];
  }
  if (options.lcovData) {
    return computeSpanCoverage(options.lcovData.get(absFile), fn.line, fn.endLine);
  }
  return 1.0;
}

export function analyzeFileCrap(
  filePath: string,
  coverageMap?: Record<string, number>,
  maxAllowedCrap: number = 8,
  options: AnalyzeCrapOptions = {}
): CrapReport {
  const rootDir = options.rootDir ?? process.cwd();
  const absFile = normalizeLcovFilePath(filePath, rootDir);
  const content = readFileSync(filePath, "utf-8");
  const extracted = extractFunctions(content, filePath);
  const hasCoverageSource = Boolean(options.lcovData || (coverageMap && Object.keys(coverageMap).length > 0));

  const functionReports: CrapFunctionReport[] = extracted.map((fn) => {
    const cov = resolveFunctionCoverage(fn, absFile, coverageMap, options);
    return {
      file: filePath,
      functionName: fn.name,
      line: fn.line,
      endLine: fn.endLine,
      cyclomaticComplexity: fn.cyclomaticComplexity,
      coverage: Math.round(cov * 10000) / 10000,
      crap: calculateCrapScore(fn.cyclomaticComplexity, cov),
    };
  });

  const violations = functionReports.filter((f) => f.crap > maxAllowedCrap);
  const maxFoundCrap = functionReports.reduce((max, f) => Math.max(max, f.crap), 0);

  return {
    passed: violations.length === 0,
    mode: hasCoverageSource ? "coverage" : "static",
    maxAllowedCrap,
    maxFoundCrap,
    functions: functionReports,
    violations,
  };
}
