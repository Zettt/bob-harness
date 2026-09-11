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
) -> dict:
    timestamp = datetime.datetime.now(datetime.timezone.utc).isoformat()
    passed = False
    details = ""

    if stage == "specifier":
        # Check acceptance.feature or red test exists
        feature_path = Path(f"specs/{story_id}/acceptance.feature")
        qa_doc = Path(f"specs/{story_id}/qa_procedure.md")
        if feature_path.exists() and qa_doc.exists():
            passed = True
            details = f"Verified {feature_path} and {qa_doc}"
        else:
            details = f"Missing specs in specs/{story_id}/"

    elif stage == "coder":
        # Run pytest to verify all tests pass green
        success, out = run_cmd(["uv", "run", "pytest", "-q"])
        passed = success
        details = "All pytest suites passing green" if success else f"Pytest failed: {out[-300:]}"

    elif stage == "cleaner":
        # Run import-linter to verify clean architecture
        success, out = run_cmd(["uv", "run", "lint-imports"])
        passed = success
        details = "Zero Clean Architecture boundary violations" if success else f"Import linter failed:\n{out}"

    elif stage == "hardener":
        # Run CRAP audit on target file
        if not target_file or not target_file.exists():
            return {"stage": stage, "passed": False, "error": "Target file required for hardener"}
        
        cmd = ["uv", "run", "python", "scripts/check_crap.py", "--file", str(target_file)]
        if line_range:
            cmd.extend(["--range", str(line_range[0]), str(line_range[1])])
        crap_success, crap_out = run_cmd(cmd)
        passed = crap_success
        details = "CRAP <= 8.0 satisfied" if crap_success else f"CRAP audit failed:\n{crap_out}"

    elif stage == "qa":
        # Full regression check + git log audit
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
    parser.add_argument("--manifest-dir", type=Path, default=Path(".scratch/runs"))

    args = parser.parse_args()
    line_range = tuple(args.range) if args.range else None
    report = audit_gate(args.stage, args.story, args.file, line_range=line_range)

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
