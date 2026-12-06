#!/usr/bin/env python3
"""Export Clean Architecture dependency graph from Python AST (via Grimp or stdlib ast)."""

import argparse
import ast
import json
import sys
from pathlib import Path

try:
    import grimp  # type: ignore
except ImportError:
    grimp = None

DEFAULT_LAYERS: dict[str, list[str]] = {
    "domain": [".domain", ".models", ".entities"],
    "usecases": [".usecases", ".application", ".services"],
    "adapters": [".adapters", ".gateways", ".repositories", ".db"],
    "infrastructure": [".infrastructure", ".cli", ".web", ".server", ".browser"],
}

DEFAULT_FORBIDDEN: dict[str, set[str]] = {
    "domain": {"usecases", "adapters", "infrastructure"},
    "usecases": {"adapters", "infrastructure"},
}


def _apply_allowed_imports(forbidden: dict[str, set[str]], raw_allowed: dict, layer_names: set[str]) -> None:
    for src_layer, allowed in raw_allowed.items():
        allowed_set = set(allowed)
        forbidden[src_layer] = layer_names - allowed_set


def _apply_forbidden_imports(forbidden: dict[str, set[str]], raw_forbidden: dict) -> None:
    for src_layer, banned in raw_forbidden.items():
        forbidden[src_layer] = set(banned)


def load_rules(rules_path: Path | None) -> tuple[dict[str, list[str]], dict[str, set[str]]]:
    layers = {k: list(v) for k, v in DEFAULT_LAYERS.items()}
    forbidden = {k: set(v) for k, v in DEFAULT_FORBIDDEN.items()}
    if not rules_path or not rules_path.exists():
        return layers, forbidden
    raw = json.loads(rules_path.read_text(encoding="utf-8"))
    if isinstance(raw.get("layers"), dict):
        layers.update(raw["layers"])
    if isinstance(raw.get("allowedImports"), dict):
        _apply_allowed_imports(forbidden, raw["allowedImports"], set(layers.keys()))
    if isinstance(raw.get("forbidden_imports"), dict):
        _apply_forbidden_imports(forbidden, raw["forbidden_imports"])
    return layers, forbidden


def classify_layer(module: str, layers: dict[str, list[str]], rel_path: str = "") -> str:
    norm_path = f"/{rel_path.replace(chr(92), '/')}" if rel_path else ""
    for layer_name, patterns in layers.items():
        if any((p in module or module.endswith(p) or (norm_path and p in norm_path)) for p in patterns):
            return layer_name
    return "other"


def locate_package_dir(package: str, root_dir: Path) -> Path:
    candidates = [root_dir / package, root_dir / "src" / package]
    for candidate in candidates:
        if candidate.is_dir():
            return candidate
    raise FileNotFoundError(f"Package '{package}' not found under {root_dir}")


def resolve_relative_module(current_mod: str, is_pkg_init: bool, level: int, mod_tail: str | None) -> str:
    parts = current_mod.split(".")
    anchor = parts if is_pkg_init else parts[:-1]
    trim = max(0, len(anchor) - (level - 1))
    prefix = ".".join(anchor[:trim])
    if mod_tail:
        return f"{prefix}.{mod_tail}" if prefix else mod_tail
    return prefix


def _collect_module_paths(pkg_dir: Path, root_dir: Path) -> dict[str, str]:
    base_parent = pkg_dir.parent
    module_paths: dict[str, str] = {}
    for py_file in sorted(pkg_dir.rglob("*.py")):
        parts = list(py_file.relative_to(base_parent).with_suffix("").parts)
        if parts and parts[-1] == "__init__":
            parts = parts[:-1]
        if parts:
            module_paths[".".join(parts)] = py_file.relative_to(root_dir).as_posix()
    return module_paths


def _extract_direct_imports(node: ast.Import, mod_name: str, known_modules: set[str]) -> set[str]:
    targets: set[str] = set()
    for alias in node.names:
        target = match_known_module(alias.name, known_modules)
        if target and target != mod_name:
            targets.add(target)
    return targets


def _extract_from_imports(
    node: ast.ImportFrom,
    mod_name: str,
    is_init: bool,
    known_modules: set[str],
) -> set[str]:
    base_mod = (
        resolve_relative_module(mod_name, is_init, node.level, node.module)
        if node.level > 0
        else (node.module or "")
    )
    targets: set[str] = set()
    for alias in node.names:
        candidate = f"{base_mod}.{alias.name}" if base_mod else alias.name
        target = match_known_module(candidate, known_modules) or match_known_module(base_mod, known_modules)
        if target and target != mod_name:
            targets.add(target)
    return targets


def _extract_import_targets(
    node: ast.AST,
    mod_name: str,
    is_init: bool,
    known_modules: set[str],
) -> set[str]:
    if isinstance(node, ast.Import):
        return _extract_direct_imports(node, mod_name, known_modules)
    if isinstance(node, ast.ImportFrom):
        return _extract_from_imports(node, mod_name, is_init, known_modules)
    return set()


def _scan_file_imports(py_file: Path, mod_name: str, known_modules: set[str]) -> set[str]:
    is_init = py_file.name == "__init__.py"
    tree = ast.parse(py_file.read_text(encoding="utf-8"), filename=str(py_file))
    found: set[str] = set()
    for node in ast.walk(tree):
        found.update(_extract_import_targets(node, mod_name, is_init, known_modules))
    return found


def scan_stdlib_graph(package: str, root_dir: Path) -> tuple[dict[str, str], dict[str, set[str]]]:
    pkg_dir = locate_package_dir(package, root_dir)
    module_paths = _collect_module_paths(pkg_dir, root_dir)
    known_modules = set(module_paths.keys())
    imports_map = {
        mod_name: _scan_file_imports(root_dir / rel_str, mod_name, known_modules)
        for mod_name, rel_str in module_paths.items()
    }
    return module_paths, imports_map


def match_known_module(candidate: str, known_modules: set[str]) -> str | None:
    cur = candidate
    while cur:
        if cur in known_modules:
            return cur
        if "." not in cur:
            break
        cur = cur.rsplit(".", 1)[0]
    return None


def _resolve_grimp_module_path(mod: str, pkg_dir: Path, root_dir: Path) -> str:
    rel_base = pkg_dir.parent.relative_to(root_dir).as_posix()
    prefix = "" if rel_base == "." else f"{rel_base}/"
    mod_rel = mod.replace(".", "/")
    init_candidate = root_dir / f"{prefix}{mod_rel}/__init__.py"
    if init_candidate.exists():
        return f"{prefix}{mod_rel}/__init__.py"
    return f"{prefix}{mod_rel}.py"


def build_module_graph(package: str, root_dir: Path) -> tuple[dict[str, str], dict[str, set[str]]]:
    if grimp is not None:
        pkg_dir = locate_package_dir(package, root_dir)
        for candidate in (root_dir, root_dir / "src"):
            if candidate.is_dir() and str(candidate) not in sys.path:
                sys.path.insert(0, str(candidate))
        graph = grimp.build_graph(package)
        paths = {mod: _resolve_grimp_module_path(mod, pkg_dir, root_dir) for mod in sorted(graph.modules)}
        edges = {mod: set(graph.find_modules_directly_imported_by(mod)) for mod in sorted(graph.modules)}
        return paths, edges
    return scan_stdlib_graph(package, root_dir)


def build_archify_payload(package: str, data: dict, nodes: list[dict], edges: list[dict]) -> dict:
    layer_positions = {"domain": 1, "usecases": 2, "adapters": 3, "infrastructure": 4, "other": 5}
    layer_counts = {k: 0 for k in layer_positions}
    type_map = {
        "domain": "backend",
        "usecases": "backend",
        "adapters": "frontend",
        "infrastructure": "database",
        "other": "external",
    }

    components = []
    for n in nodes:
        ly = n["layer"]
        col = layer_positions.get(ly, 5)
        row = layer_counts.get(ly, 0)
        layer_counts[ly] = row + 1
        comp_id = n["id"].replace(".", "_").replace("/", "_")
        components.append({
            "id": comp_id,
            "type": type_map.get(ly, "external"),
            "label": n["name"],
            "sublabel": ly.upper(),
            "pos": [col * 220 - 160, row * 100 + 80],
            "size": [150, 55],
            "sources": [{"path": n["path"], "line": 1, "label": n["name"]}],
        })

    connections = []
    for idx, e in enumerate(edges):
        src_id = e["from"].replace(".", "_").replace("/", "_")
        tgt_id = e["to"].replace(".", "_").replace("/", "_")
        conn: dict = {
            "id": f"conn_{src_id}_{tgt_id}_{idx}",
            "from": src_id,
            "to": tgt_id,
            "label": f"VIOLATION: {e['ruleViolated']}" if e["isViolation"] else "imports",
        }
        if e["isViolation"]:
            conn["variant"] = "dashed"
        connections.append(conn)

    return {
        "schema_version": 1,
        "diagram_type": "architecture",
        "meta": {
            "title": f"Architecture - {package}",
            "subtitle": "0 Violations" if data["passed"] else f"{len(data['violations'])} Violations Detected",
            "output": "architecture.html",
            "animation": "trace",
            "quality_profile": "standard",
            "views": [
                {
                    "id": "all-modules",
                    "label": "All Modules",
                    "focus": [c["id"] for c in components],
                    "note": "Clean Architecture module dependency view.",
                }
            ],
        },
        "components": components,
        "connections": connections,
    }


def _build_nodes_and_edges(
    module_paths: dict[str, str],
    imports_map: dict[str, set[str]],
    layers: dict[str, list[str]],
    forbidden: dict[str, set[str]],
) -> tuple[list[dict], list[dict]]:
    nodes = []
    edges = []
    for mod in sorted(module_paths.keys()):
        layer = classify_layer(mod, layers, module_paths[mod])
        nodes.append({"id": mod, "name": mod.split(".")[-1], "layer": layer, "path": module_paths[mod]})
        for downstream in sorted(imports_map.get(mod, set())):
            downstream_layer = classify_layer(downstream, layers, module_paths.get(downstream, ""))
            is_violation = downstream_layer in forbidden.get(layer, set())
            rule_violated = (
                f"Layer '{layer}' ({mod}) cannot import '{downstream_layer}' ({downstream})"
                if is_violation
                else None
            )
            edges.append({"from": mod, "to": downstream, "isViolation": is_violation, "ruleViolated": rule_violated})
    return nodes, edges


def main() -> None:
    parser = argparse.ArgumentParser(description="Export Clean Architecture graph to JSON.")
    parser.add_argument("--package", "-p", required=True, help="Root Python package name (e.g. my_service)")
    parser.add_argument("--root-dir", type=Path, default=Path("."), help="Project root directory")
    parser.add_argument("--rules", type=Path, default=None, help="Optional JSON layer rules file")
    parser.add_argument("--story", "-s", default="story-01", help="Story ID")
    parser.add_argument("--output-dir", "-o", type=Path, default=None, help="Output directory")

    args = parser.parse_args()
    layers, forbidden = load_rules(args.rules)
    module_paths, imports_map = build_module_graph(args.package, args.root_dir.resolve())
    nodes, edges = _build_nodes_and_edges(module_paths, imports_map, layers, forbidden)

    out_dir = args.output_dir or Path(f".scratch/runs/{args.story}")
    out_dir.mkdir(parents=True, exist_ok=True)
    out_file = out_dir / "architecture-graph.json"

    data = {
        "passed": not any(e["isViolation"] for e in edges),
        "violations": [e for e in edges if e["isViolation"]],
        "graph": {"nodes": nodes, "edges": edges},
    }
    out_file.write_text(json.dumps(data, indent=2), encoding="utf-8")

    archify_data = build_archify_payload(args.package, data, nodes, edges)
    archify_file = out_dir / "architecture.json"
    archify_file.write_text(json.dumps(archify_data, indent=2), encoding="utf-8")

    print(f"Exported architecture graph with {len(nodes)} nodes and {len(edges)} edges to {out_file} and {archify_file}")


if __name__ == "__main__":
    main()
