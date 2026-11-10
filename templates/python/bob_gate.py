#!/usr/bin/env python3
"""Unified Stage Gate Auditor & Manifest Generator for Bob Harness."""

import argparse
import datetime
import json
import subprocess
import sys
from pathlib import Path


def run_cmd(cmd: list[str]) -> tuple[bool, str]:
    res = subprocess.run(cmd, capture_output=True, text=True)
    return (res.returncode == 0, res.stdout + res.stderr)


def get_current_git_commit() -> str:
    res = subprocess.run(["git", "rev-parse", "HEAD"], capture_output=True, text=True)
    return res.stdout.strip() if res.returncode == 0 else "unknown"


def audit_gate(
    stage: str,
    story_id: str,
    target_file: Path | None = None,
    line_range: tuple[int, int] | None = None,
    use_git_diff: bool = False,
) -> dict:
    timestamp = datetime.datetime.now(datetime.timezone.utc).isoformat()
    passed = False
    details = ""

    if stage == "specifier":
        feature_path = Path(f"specs/{story_id}/acceptance.feature")
        qa_doc = Path(f"specs/{story_id}/qa_procedure.md")
        test_dir = Path("test")
        has_tests = test_dir.exists() and any(test_dir.glob("*.py"))
        if (feature_path.exists() and qa_doc.exists()) or has_tests:
            passed = True
            details = f"Verified specifications in specs/{story_id}/ or test/"
        else:
            details = f"Missing specifications in specs/{story_id}/ and test/"

    elif stage == "coder":
        success, out = run_cmd(["uv", "run", "pytest", "-q"])
        passed = success
        details = "All pytest suites passing green" if success else f"Pytest failed: {out[-300:]}"

    elif stage == "cleaner":
        success, out = run_cmd(["uv", "run", "lint-imports"])
        passed = success
        details = "Zero Clean Architecture boundary violations" if success else f"Import linter failed:\n{out}"

    elif stage == "hardener":
        if not target_file or not target_file.exists():
            return {"stage": stage, "passed": False, "error": "Target file required for hardener"}
        
        # 1. CRAP audit
        crap_cmd = ["uv", "run", "python", "scripts/check_crap.py", "--file", str(target_file)]
        if line_range:
            crap_cmd.extend(["--range", str(line_range[0]), str(line_range[1])])
        crap_success, crap_out = run_cmd(crap_cmd)

        # 2. Mutation testing audit
        mut_cmd = ["uv", "run", "python", "scripts/run_mutation.py", "--file", str(target_file)]
        if use_git_diff:
            mut_cmd.append("--diff")
        elif line_range:
            mut_cmd.extend(["--range", str(line_range[0]), str(line_range[1])])
        mut_success, mut_out = run_cmd(mut_cmd)

        passed = crap_success and mut_success
        if not crap_success:
            details = f"CRAP audit failed:\n{crap_out}"
        elif not mut_success:
            details = f"Mutation audit failed (mutants survived):\n{mut_out}"
        else:
            details = "CRAP <= 8.0 and 100% mutation kill rate verified"

    elif stage == "qa":
        success_test, _ = run_cmd(["uv", "run", "pytest", "-q"])
        success_arch, _ = run_cmd(["uv", "run", "lint-imports"])
        passed = success_test and success_arch
        details = "Full regression test and architecture checks passed" if passed else "Regression check failed"

    return {
        "stage": stage,
        "story_id": story_id,
        "passed": passed,
        "commit": get_current_git_commit(),
        "timestamp": timestamp,
        "details": details,
    }


def main():
    parser = argparse.ArgumentParser(description="Audit Bob Harness stage gates.")
    parser.add_argument("--stage", "-s", required=True, choices=["specifier", "coder", "cleaner", "hardener", "qa"])
    parser.add_argument("--story", required=True, help="Story ID")
    parser.add_argument("--file", "-f", type=Path, default=None, help="Target file under verification")
    parser.add_argument("--range", nargs=2, type=int, metavar=("START", "END"), help="Line range to audit")
    parser.add_argument("--diff", action="store_true", help="Scope audit to modified lines from git diff")
    parser.add_argument("--manifest-dir", type=Path, default=Path(".scratch/runs"))

    args = parser.parse_args()
    line_range = tuple(args.range) if args.range else None
    report = audit_gate(args.stage, args.story, args.file, line_range=line_range, use_git_diff=args.diff)

    run_dir = args.manifest_dir / args.story
    run_dir.mkdir(parents=True, exist_ok=True)
    manifest_path = run_dir / "stage-manifest.json"

    manifest = {}
    if manifest_path.exists():
        try:
            with open(manifest_path, "r", encoding="utf-8") as f:
                manifest = json.load(f)
        except Exception:
            manifest = {}

    manifest["story_id"] = args.story
    manifest["updated_at"] = report["timestamp"]
    if "stages" not in manifest:
        manifest["stages"] = {}
    manifest["stages"][args.stage] = report

    with open(manifest_path, "w", encoding="utf-8") as f:
        json.dump(manifest, f, indent=2)

    print(f"\n[Bob Harness Gate Audit - Stage: {args.stage.upper()}]")
    print(f"Status: {'PASSED' if report['passed'] else 'FAILED'}")
    print(f"Commit: {report['commit']}")
    print(f"Details: {report['details']}")
    print(f"Manifest written to: {manifest_path}\n")

    sys.exit(0 if report["passed"] else 1)


if __name__ == "__main__":
    main()
