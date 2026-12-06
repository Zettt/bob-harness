import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { execSync } from "node:child_process";
import { isAbsolute, resolve } from "node:path";
import ts from "typescript";
import type { Mutant, MutationReport } from "../types";
import type { LcovCoverageData } from "./crap";

export interface TokenMutationSpec {
  name: string;
  replacement: string;
}

const BINARY_OPERATOR_MUTATIONS: Partial<Record<ts.SyntaxKind, TokenMutationSpec>> = {
  [ts.SyntaxKind.GreaterThanEqualsToken]: { name: "GreaterThanOrEqual", replacement: ">" },
  [ts.SyntaxKind.LessThanEqualsToken]: { name: "LessThanOrEqual", replacement: "<" },
  [ts.SyntaxKind.GreaterThanToken]: { name: "GreaterThan", replacement: ">=" },
  [ts.SyntaxKind.LessThanToken]: { name: "LessThan", replacement: "<=" },
  [ts.SyntaxKind.EqualsEqualsEqualsToken]: { name: "StrictEquality", replacement: "!==" },
  [ts.SyntaxKind.ExclamationEqualsEqualsToken]: { name: "StrictInequality", replacement: "===" },
  [ts.SyntaxKind.EqualsEqualsToken]: { name: "Equality", replacement: "!=" },
  [ts.SyntaxKind.ExclamationEqualsToken]: { name: "Inequality", replacement: "==" },
  [ts.SyntaxKind.PlusToken]: { name: "AdditionToSubtraction", replacement: "-" },
  [ts.SyntaxKind.MinusToken]: { name: "SubtractionToAddition", replacement: "+" },
  [ts.SyntaxKind.AmpersandAmpersandToken]: { name: "LogicalAnd", replacement: "||" },
  [ts.SyntaxKind.BarBarToken]: { name: "LogicalOr", replacement: "&&" },
};

const SKIP_DECLARATION_KINDS = new Set<ts.SyntaxKind>([
  ts.SyntaxKind.ImportDeclaration,
  ts.SyntaxKind.TypeAliasDeclaration,
  ts.SyntaxKind.InterfaceDeclaration,
]);

function isStringOperand(expr: ts.Expression): boolean {
  return (
    ts.isStringLiteral(expr) ||
    ts.isNoSubstitutionTemplateLiteral(expr) ||
    ts.isTemplateExpression(expr)
  );
}

function resolveNodeMutation(node: ts.Node, sf: ts.SourceFile): { start: number; end: number; spec: TokenMutationSpec } | undefined {
  if (ts.isBinaryExpression(node)) {
    const opKind = node.operatorToken.kind;
    if (opKind === ts.SyntaxKind.PlusToken && (isStringOperand(node.left) || isStringOperand(node.right))) {
      return undefined;
    }
    const spec = BINARY_OPERATOR_MUTATIONS[opKind];
    if (!spec) return undefined;
    return { start: node.operatorToken.getStart(sf), end: node.operatorToken.getEnd(), spec };
  }
  if (node.kind === ts.SyntaxKind.TrueKeyword) {
    return { start: node.getStart(sf), end: node.getEnd(), spec: { name: "BooleanTrue", replacement: "false" } };
  }
  if (node.kind === ts.SyntaxKind.FalseKeyword) {
    return { start: node.getStart(sf), end: node.getEnd(), spec: { name: "BooleanFalse", replacement: "true" } };
  }
  return undefined;
}

function buildMutantRecord(
  code: string,
  sf: ts.SourceFile,
  fileName: string,
  idNum: number,
  span: { start: number; end: number; spec: TokenMutationSpec }
): Mutant {
  const pos = sf.getLineAndCharacterOfPosition(span.start);
  const lineStarts = sf.getLineStarts();
  const lineStart = lineStarts[pos.line];
  const lineEnd = pos.line + 1 < lineStarts.length ? lineStarts[pos.line + 1] : code.length;
  const origLine = code.slice(lineStart, lineEnd).replace(/\r?\n$/, "");
  const mutLine = (code.slice(lineStart, span.start) + span.spec.replacement + code.slice(span.end, lineEnd)).replace(
    /\r?\n$/,
    ""
  );

  return {
    id: `mutant-${idNum}`,
    file: fileName,
    line: pos.line + 1,
    mutatorName: span.spec.name,
    originalSnippet: origLine.trim(),
    mutatedSnippet: mutLine.trim(),
    startOffset: span.start,
    endOffset: span.end,
    replacement: span.spec.replacement,
    killed: false,
  };
}

export function generateMutants(
  code: string,
  fileName: string = "file.ts",
  lineRange?: [number, number]
): Mutant[] {
  const kind = fileName.endsWith(".tsx") || fileName.endsWith(".jsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
  const sf = ts.createSourceFile(fileName, code, ts.ScriptTarget.Latest, true, kind);
  const mutants: Mutant[] = [];

  const visit = (node: ts.Node): void => {
    if (ts.isTypeNode(node) || SKIP_DECLARATION_KINDS.has(node.kind)) return;

    const span = resolveNodeMutation(node, sf);
    if (span) {
      const lineNum = sf.getLineAndCharacterOfPosition(span.start).line + 1;
      const inRange = !lineRange || (lineNum >= lineRange[0] && lineNum <= lineRange[1]);
      if (inRange) {
        mutants.push(buildMutantRecord(code, sf, fileName, mutants.length + 1, span));
      }
    }
    ts.forEachChild(node, visit);
  };

  ts.forEachChild(sf, visit);
  return mutants;
}

export function evaluateMutant(
  mutant: Mutant,
  testRunner: () => { success: boolean; error?: string }
): Mutant {
  const result = testRunner();
  const killed = !result.success;
  return {
    ...mutant,
    killed,
    status: killed ? "killed" : "survived",
    output: result.error,
  };
}

export function runMutationSuite(
  mutants: Mutant[],
  testRunner: (mutant: Mutant) => { success: boolean; error?: string },
  isLineCovered?: (line: number) => boolean
): MutationReport {
  let killed = 0;
  const survivors: Mutant[] = [];
  const noCoverageMutants: Mutant[] = [];

  for (const mutant of mutants) {
    if (isLineCovered && !isLineCovered(mutant.line)) {
      noCoverageMutants.push({ ...mutant, killed: false, status: "no-coverage" });
      continue;
    }
    const evaluated = evaluateMutant(mutant, () => testRunner(mutant));
    if (evaluated.killed) {
      killed++;
    } else {
      survivors.push(evaluated);
    }
  }

  const total = mutants.length;
  const mutationScore = total === 0 ? 100 : Math.round((killed / total) * 100);

  return {
    totalMutants: total,
    killedMutants: killed,
    survivedMutants: survivors.length,
    noCoverageMutants,
    mutationScore,
    passed: survivors.length === 0 && noCoverageMutants.length === 0,
    survivors,
  };
}

export function getModifiedLinesFromGit(
  filePath: string,
  cwd: string = process.cwd(),
  baseRef: string = "HEAD"
): [number, number][] {
  try {
    const diff = execSync(`git diff -U0 ${baseRef} -- "${filePath}"`, {
      cwd,
      encoding: "utf-8",
      stdio: ["ignore", "pipe", "ignore"],
    });

    const ranges: [number, number][] = [];
    const hunkHeaderRegex = /^@@ -\d+(?:,\d+)? \+(\d+)(?:,(\d+))? @@/gm;
    let match: RegExpExecArray | null;

    while ((match = hunkHeaderRegex.exec(diff)) !== null) {
      const start = parseInt(match[1], 10);
      const count = match[2] !== undefined ? parseInt(match[2], 10) : 1;
      if (count > 0) ranges.push([start, start + count - 1]);
    }
    return ranges;
  } catch {
    return [];
  }
}

export interface EvaluateMutationOptions {
  testCommand?: string;
  lineRange?: [number, number];
  useGitDiff?: boolean;
  baseRef?: string;
  cwd?: string;
  lcovData?: LcovCoverageData;
}

function selectTargetMutants(content: string, filePath: string, options: EvaluateMutationOptions, cwd: string): Mutant[] {
  if (options.useGitDiff || options.baseRef) {
    const ranges = getModifiedLinesFromGit(filePath, cwd, options.baseRef ?? "HEAD");
    return ranges.flatMap((range) => generateMutants(content, filePath, range));
  }
  return generateMutants(content, filePath, options.lineRange);
}

function createCoverageChecker(filePath: string, cwd: string, lcovData?: LcovCoverageData): ((line: number) => boolean) | undefined {
  if (!lcovData) return undefined;
  const absFile = isAbsolute(filePath) ? resolve(filePath) : resolve(cwd, filePath);
  const fileMap = lcovData.get(absFile);
  return (line: number): boolean => {
    if (!fileMap) return false;
    const hits = fileMap.get(line);
    if (hits !== undefined) return hits > 0;
    return [...fileMap.values()].some((h) => h > 0);
  };
}

function executeTestCommand(testCmd: string, cwd: string): { success: boolean; error?: string } {
  try {
    execSync(testCmd, { cwd, stdio: ["ignore", "pipe", "pipe"] });
    return { success: true };
  } catch (err: unknown) {
    const execErr = err as { stdout?: Buffer; stderr?: Buffer };
    const out = (execErr.stdout ? execErr.stdout.toString() : "") + (execErr.stderr ? execErr.stderr.toString() : "");
    return { success: false, error: out };
  }
}

function applyMutantToSource(originalContent: string, mutant: Mutant): string {
  if (mutant.startOffset !== undefined && mutant.endOffset !== undefined && mutant.replacement !== undefined) {
    return originalContent.slice(0, mutant.startOffset) + mutant.replacement + originalContent.slice(mutant.endOffset);
  }
  return originalContent;
}

export function evaluateFileMutation(
  filePath: string,
  options: EvaluateMutationOptions = {}
): MutationReport {
  const cwd = options.cwd ?? process.cwd();
  const testCmd = options.testCommand ?? "bun test";

  if (!existsSync(filePath)) {
    throw new Error(`File not found: ${filePath}`);
  }

  const originalContent = readFileSync(filePath, "utf-8");
  const mutants = selectTargetMutants(originalContent, filePath, options, cwd);

  if (mutants.length === 0) {
    return {
      file: filePath,
      totalMutants: 0,
      killedMutants: 0,
      survivedMutants: 0,
      noCoverageMutants: [],
      mutationScore: 100,
      passed: true,
      survivors: [],
    };
  }

  if (!executeTestCommand(testCmd, cwd).success) {
    throw new Error(`Baseline test suite fails before mutation testing runs: '${testCmd}'`);
  }

  try {
    const isCovered = createCoverageChecker(filePath, cwd, options.lcovData);
    const report = runMutationSuite(
      mutants,
      (mutant) => {
        writeFileSync(filePath, applyMutantToSource(originalContent, mutant), "utf-8");
        return executeTestCommand(testCmd, cwd);
      },
      isCovered
    );
    report.file = filePath;
    return report;
  } finally {
    writeFileSync(filePath, originalContent, "utf-8");
  }
}
