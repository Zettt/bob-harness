#!/usr/bin/env python3
"""Diff-scoped Mutation Testing Engine for Python (Bob Harness Stage 4).

Generates syntactic and AST operator mutations against target code,
evaluates test suites against each mutant, and enforces a 100% kill rate.
"""

import argparse
import json
import re
import shlex
import shutil
import subprocess
import sys
from dataclasses import asdict, dataclass
from pathlib import Path


@dataclass
class Mutant:
    id: str
    file: str
    line: int
    mutator_name: str
    original_snippet: str
    mutated_snippet: str
    killed: bool = False
    killer_test_output: str = ""


DEFAULT_MUTATOR_RULES = [
    ("GreaterThanOrEqual", re.compile(r">="), ">"),
    ("LessThanOrEqual", re.compile(r"<="), "<"),
    ("Equality", re.compile(r"=="), "!="),
    ("Inequality", re.compile(r"!="), "=="),
    ("AdditionToSubtraction", re.compile(r"(?<=\s)\+(?=\s)"), "-"),
    ("SubtractionToAddition", re.compile(r"(?<=\s)\-(?=\s)"), "+"),
    ("BooleanTrue", re.compile(r"\bTrue\b"), "False"),
    ("BooleanFalse", re.compile(r"\bFalse\b"), "True"),
    ("LogicalAnd", re.compile(r"\band\b"), "or"),
    ("LogicalOr", re.compile(r"\bor\b"), "and"),
    ("InToNotIn", re.compile(r"\bin\b"), "not in"),
]


def mutate_line_avoiding_strings(line: str, pattern: re.Pattern, replacement: str) -> str:
    """Mutate line avoiding occurrences inside quoted string literals."""
    tokens = re.split(r"(\".*?\"|'.*?')", line)
    for idx, token in enumerate(tokens):
        if idx % 2 == 1:
            # String literal segment, leave unchanged
            continue
        if pattern.search(token):
            mutated_token = pattern.sub(replacement, token, count=1)
            tokens[idx] = mutated_token
            return "".join(tokens)
    return line


def get_git_diff_ranges(target_file: Path) -> set[int]:
    """Extract line numbers modified in git diff HEAD for target file."""
    try:
        res = subprocess.run(
            ["git", "diff", "-U0", "HEAD", "--", str(target_file)],
            capture_output=True,
            text=True,
        )
        if res.returncode != 0:
            return set()
        
        modified_lines: set[int] = set()
        for match in re.finditer(r"^@@ -\d+(?:,\d+)? \+(\d+)(?:,(\d+))? @@", res.stdout, re.MULTILINE):
            start = int(match.group(1))
            count = int(match.group(2)) if match.group(2) is not None else 1
            for ln in range(start, start + count):
                modified_lines.add(ln)
        return modified_lines
    except Exception:
        return set()


def generate_mutants(file_path: Path, lines_to_mutate: set[int] | None = None) -> list[Mutant]:
    content = file_path.read_text(encoding="utf-8")
    lines = content.splitlines()
    mutants: list[Mutant] = []
    counter = 1
    in_def_signature = False

    for idx, line in enumerate(lines, start=1):
        trimmed = line.strip()

        if trimmed.startswith("def ") or trimmed.startswith("async def "):
            if not trimmed.endswith(":"):
                in_def_signature = True
            continue

        if in_def_signature:
            if "):" in trimmed or ") ->" in trimmed:
                in_def_signature = False
            continue

        if lines_to_mutate is not None and idx not in lines_to_mutate:
            continue

        if not trimmed or trimmed.startswith("#"):
            continue

        for rule_name, pattern, replacement in DEFAULT_MUTATOR_RULES:
            if trimmed.startswith("for ") and rule_name == "InToNotIn":
                continue

            mutated_line = mutate_line_avoiding_strings(line, pattern, replacement)
            if mutated_line != line:
                mutants.append(
                    Mutant(
                        id=f"mutant-{counter}",
                        file=str(file_path),
                        line=idx,
                        mutator_name=rule_name,
                        original_snippet=line.strip(),
                        mutated_snippet=mutated_line.strip(),
                    )
                )
                counter += 1

    return mutants


def run_test_suite(test_cmd: list[str]) -> tuple[bool, str]:
    res = subprocess.run(test_cmd, capture_output=True, text=True)
    return (res.returncode == 0, res.stdout + res.stderr)


def evaluate_mutants(
    target_file: Path,
    mutants: list[Mutant],
    test_cmd: list[str],
    stop_on_first_survivor: bool = False,
) -> tuple[int, list[Mutant]]:
    backup_file = target_file.with_suffix(target_file.suffix + ".bak")
    shutil.copy2(target_file, backup_file)

    original_lines = target_file.read_text(encoding="utf-8").splitlines(keepends=True)
    killed_count = 0
    survivors: list[Mutant] = []
    mutator_dict = {name: (pattern, repl) for name, pattern, repl in DEFAULT_MUTATOR_RULES}

    try:
        baseline_success, out = run_test_suite(test_cmd)
        if not baseline_success:
            raise RuntimeError(f"Baseline tests fail before mutation: {out}")

        for mutant in mutants:
            mutated_lines = list(original_lines)
            line_idx = mutant.line - 1
            curr_line = mutated_lines[line_idx]

            if mutant.mutator_name not in mutator_dict:
                continue

            pattern, repl = mutator_dict[mutant.mutator_name]
            mutated_line = mutate_line_avoiding_strings(curr_line, pattern, repl)
            if mutated_line == curr_line:
                continue

            mutated_lines[line_idx] = mutated_line
            target_file.write_text("".join(mutated_lines), encoding="utf-8")

            test_success, output = run_test_suite(test_cmd)

            if not test_success:
                mutant.killed = True
                mutant.killer_test_output = output[:200]
                killed_count += 1
            else:
                mutant.killed = False
                survivors.append(mutant)
                if stop_on_first_survivor:
                    break

    finally:
        if backup_file.exists():
            shutil.copy2(backup_file, target_file)
            backup_file.unlink()

    return killed_count, survivors


def main():
    parser = argparse.ArgumentParser(description="Diff-scoped Mutation Testing Engine for Python.")
    parser.add_argument("--file", "-f", required=True, type=Path, help="Target Python source file")
    parser.add_argument("--test-cmd", "-t", default="uv run pytest -q", help="Test command to run")
    parser.add_argument("--json", action="store_true", help="Output results as JSON")
    parser.add_argument("--max-mutants", type=int, default=50, help="Maximum mutants to evaluate")
    parser.add_argument("--range", nargs=2, type=int, metavar=("START", "END"), help="Line range to mutate")
    parser.add_argument("--diff", action="store_true", help="Scope mutations to lines modified in git diff")

    args = parser.parse_args()
    test_cmd = shlex.split(args.test_cmd) if isinstance(args.test_cmd, str) else args.test_cmd

    if not args.file.exists():
        sys.stderr.write(f"File not found: {args.file}\n")
        sys.exit(1)

    lines_to_mutate = None
    if args.diff:
        lines_to_mutate = get_git_diff_ranges(args.file)
    elif args.range:
        lines_to_mutate = set(range(args.range[0], args.range[1] + 1))

    print(f"Generating mutants for {args.file}...")
    mutants = generate_mutants(args.file, lines_to_mutate)
    if args.max_mutants and len(mutants) > args.max_mutants:
        mutants = mutants[: args.max_mutants]

    total = len(mutants)
    print(f"Generated {total} candidate mutants. Running evaluation suite...")

    killed, survivors = evaluate_mutants(args.file, mutants, test_cmd)
    score = 100.0 if total == 0 else round((killed / total) * 100, 1)

    report = {
        "file": str(args.file),
        "total_mutants": total,
        "killed_mutants": killed,
        "survived_mutants": len(survivors),
        "mutation_score": score,
        "passed": len(survivors) == 0,
        "survivors": [asdict(s) for s in survivors],
    }

    if args.json:
        print(json.dumps(report, indent=2))
    else:
        print(f"\nMutation Report for {args.file}:")
        print(f"Status: {'PASS' if report['passed'] else 'FAIL'}")
        print(f"Score: {score}% ({killed}/{total} killed)")
        if survivors:
            print(f"\nFAIL: {len(survivors)} mutants survived:")
            for s in survivors:
                print(f"  - Line {s.line} [{s.mutator_name}]: '{s.original_snippet}' -> '{s.mutated_snippet}'")

    sys.exit(0 if report["passed"] else 1)


if __name__ == "__main__":
    main()
