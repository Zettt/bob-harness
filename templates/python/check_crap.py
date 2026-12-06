#!/usr/bin/env python3
"""CRAP (Change Risk Anti-Patterns) Score Calculator for Python.

Formula: CRAP(m) = CC(m)^2 * (1 - Cov(m))^3 + CC(m)
Threshold: CRAP(m) <= 8.0
"""

import argparse
import ast
import json
import subprocess
import sys
from dataclasses import dataclass
from pathlib import Path

try:
    from radon.complexity import cc_visit  # type: ignore
except ImportError:
    cc_visit = None


@dataclass
class ComplexityBlock:
    name: str
    lineno: int
    endline: int
    complexity: int


def compute_node_complexity(func_node: ast.AST) -> int:
    complexity = 1
    stack = list(ast.iter_child_nodes(func_node))
    while stack:
        node = stack.pop()
        if isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef, ast.ClassDef)):
            continue
        if isinstance(node, (ast.If, ast.For, ast.AsyncFor, ast.While, ast.ExceptHandler, ast.IfExp)):
            complexity += 1
        elif isinstance(node, ast.BoolOp):
            complexity += max(1, len(node.values) - 1)
        elif isinstance(node, ast.comprehension):
            complexity += 1 + len(node.ifs)
        elif hasattr(ast, "match_case") and isinstance(node, ast.match_case):
            complexity += 1
        stack.extend(ast.iter_child_nodes(node))
    return complexity


def extract_stdlib_blocks(code: str) -> list[ComplexityBlock]:
    tree = ast.parse(code)
    blocks: list[ComplexityBlock] = []
    for node in ast.walk(tree):
        if isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef)):
            end_line = getattr(node, "end_lineno", node.lineno) or node.lineno
            blocks.append(
                ComplexityBlock(
                    name=node.name,
                    lineno=node.lineno,
                    endline=end_line,
                    complexity=compute_node_complexity(node),
                )
            )
    blocks.sort(key=lambda b: b.lineno)
    return blocks


def visit_complexity_blocks(code: str) -> list[ComplexityBlock]:
    if cc_visit is not None:
        return [
            ComplexityBlock(
                name=b.name,
                lineno=b.lineno,
                endline=getattr(b, "endline", b.lineno),
                complexity=b.complexity,
            )
            for b in cc_visit(code)
        ]
    return extract_stdlib_blocks(code)


def calculate_crap(cc: int, coverage: float) -> float:
    cov = max(0.0, min(1.0, coverage))
    return round((cc**2) * ((1.0 - cov) ** 3) + cc, 2)


def get_coverage_data(target_file: Path, cov_file: Path | None) -> dict[int, bool]:
    """Return map of line_number -> is_executed for target file."""
    if cov_file and cov_file.exists():
        data = json.loads(cov_file.read_text(encoding="utf-8"))
    else:
        tmp_cov = Path(".scratch/crap_coverage.json")
        tmp_cov.parent.mkdir(parents=True, exist_ok=True)
        dot_cov = Path(".scratch/.coverage_crap")
        cmd_run = [
            "uv",
            "run",
            "coverage",
            "run",
            f"--data-file={dot_cov.as_posix()}",
            f"--source={target_file.as_posix()}",
            "-m",
            "pytest",
            "-q",
        ]
        res = subprocess.run(cmd_run, capture_output=True, text=True)
        if res.returncode != 0 and not dot_cov.exists():
            sys.stderr.write(f"Coverage run failed: {res.stderr}\n")
            return {}

        cmd_json = [
            "uv",
            "run",
            "coverage",
            "json",
            f"--data-file={dot_cov.as_posix()}",
            "-o",
            tmp_cov.as_posix(),
        ]
        subprocess.run(cmd_json, capture_output=True, text=True)
        if not tmp_cov.exists():
            sys.stderr.write("Failed to generate coverage json\n")
            return {}

        data = json.loads(tmp_cov.read_text(encoding="utf-8"))

    files_cov = data.get("files", {})
    resolved_key = None
    target_abs = target_file.resolve()

    for k in files_cov:
        if Path(k).resolve() == target_abs:
            resolved_key = k
            break

    if not resolved_key:
        return {}

    file_info = files_cov[resolved_key]
    line_map: dict[int, bool] = {}
    for line in file_info.get("executed_lines", []):
        line_map[line] = True
    for line in file_info.get("missing_lines", []):
        line_map[line] = False
    return line_map


def analyze_file(
    target_file: Path,
    cov_file: Path | None = None,
    threshold: float = 8.0,
    line_range: tuple[int, int] | None = None,
) -> dict:
    code = target_file.read_text(encoding="utf-8")
    blocks = visit_complexity_blocks(code)
    coverage_map = get_coverage_data(target_file, cov_file)

    reports = []
    violations = []
    max_crap = 0.0

    for b in blocks:
        if line_range is not None and not (line_range[0] <= b.lineno <= line_range[1]):
            continue

        func_lines = [ln for ln in range(b.lineno, b.endline + 1) if ln in coverage_map]
        if func_lines:
            covered_count = sum(1 for ln in func_lines if coverage_map[ln])
            cov_ratio = covered_count / len(func_lines)
        else:
            cov_ratio = 0.0 if coverage_map else 1.0

        crap = calculate_crap(b.complexity, cov_ratio)
        max_crap = max(max_crap, crap)

        item = {
            "name": b.name,
            "line": b.lineno,
            "end_line": b.endline,
            "complexity": b.complexity,
            "coverage": round(cov_ratio * 100, 1),
            "crap": crap,
        }
        reports.append(item)
        if crap > threshold:
            violations.append(item)

    return {
        "file": str(target_file),
        "passed": len(violations) == 0,
        "max_allowed_crap": threshold,
        "max_found_crap": max_crap,
        "functions": reports,
        "violations": violations,
    }


def main() -> None:
    parser = argparse.ArgumentParser(description="Calculate CRAP scores for a Python source file.")
    parser.add_argument("--file", "-f", required=True, type=Path, help="Target Python file")
    parser.add_argument("--threshold", "-t", type=float, default=8.0, help="CRAP threshold (default: 8.0)")
    parser.add_argument("--cov-file", type=Path, default=None, help="Path to pre-generated coverage.json")
    parser.add_argument("--range", nargs=2, type=int, metavar=("START", "END"), help="Line range to audit")
    parser.add_argument("--json", action="store_true", help="Output raw JSON")

    args = parser.parse_args()
    if not args.file.exists():
        sys.stderr.write(f"Error: File not found: {args.file}\n")
        sys.exit(1)

    line_range = (args.range[0], args.range[1]) if args.range else None
    result = analyze_file(args.file, args.cov_file, args.threshold, line_range=line_range)

    if args.json:
        print(json.dumps(result, indent=2))
    else:
        print(f"\nCRAP Analysis for {result['file']}:")
        print(f"Status: {'PASS' if result['passed'] else 'FAIL'} (Threshold: {result['max_allowed_crap']})")
        print(f"Max Found CRAP: {result['max_found_crap']}\n")
        print(f"{'Function':<30} {'Line':<8} {'CC':<6} {'Coverage':<10} {'CRAP':<8}")
        print("-" * 65)
        for fn in result["functions"]:
            mark = " (!)" if fn["crap"] > result["max_allowed_crap"] else ""
            print(f"{fn['name']:<30} {fn['line']:<8} {fn['complexity']:<6} {fn['coverage']}%{'':<4} {fn['crap']}{mark}")

        if result["violations"]:
            print(f"\nFAIL: {len(result['violations'])} functions exceed CRAP threshold {result['max_allowed_crap']}:")
            for v in result["violations"]:
                print(f"  - {v['name']} (line {v['line']}): CC={v['complexity']}, Cov={v['coverage']}%, CRAP={v['crap']}")

    sys.exit(0 if result["passed"] else 1)


if __name__ == "__main__":
    main()
