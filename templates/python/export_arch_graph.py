#!/usr/bin/env python3
"""Export Clean Architecture graph for Uncle Bob Visualizer from Python AST using Grimp."""

import argparse
import json
from pathlib import Path

try:
    import grimp
except ImportError:
    print("Error: grimp not installed. Run 'uv add --dev grimp'")
    exit(1)


def classify_layer(module: str) -> str:
    if ".models" in module or module.endswith(".models") or ".domain" in module:
        return "domain"
    if any(k in module for k in [".enrich", ".pipeline", ".usecases", ".application"]):
        return "usecases"
    if any(k in module for k in [".gemini", ".sidecars", ".scraper", ".db", ".translator", ".adapters"]):
        return "adapters"
    if any(k in module for k in [".cli", ".web", ".viewer", ".legacy", ".infrastructure"]):
        return "infrastructure"
    return "other"


def main():
    parser = argparse.ArgumentParser(description="Export Clean Architecture graph to JSON.")
    parser.add_argument("--package", "-p", required=True, help="Root package name (e.g. save_instagram)")
    parser.add_argument("--story", "-s", default="story-01", help="Story ID")
    parser.add_argument("--output-dir", "-o", type=Path, default=None, help="Output directory")

    args = parser.parse_args()
    graph = grimp.build_graph(args.package)
    nodes = []
    edges = []

    for mod in sorted(graph.modules):
        layer = classify_layer(mod)
        rel_path = "src/" + mod.replace(".", "/") + ".py"
        nodes.append({
            "id": mod,
            "name": mod.split(".")[-1],
            "layer": layer,
            "path": rel_path,
        })

        for downstream in graph.find_modules_directly_imported_by(mod):
            downstream_layer = classify_layer(downstream)
            is_violation = False
            rule_violated = None

            if layer == "domain" and downstream_layer in ("usecases", "adapters", "infrastructure"):
                is_violation = True
                rule_violated = f"Domain {mod} cannot import outer layer {downstream}"

            edges.append({
                "from": mod,
                "to": downstream,
                "isViolation": is_violation,
                "ruleViolated": rule_violated,
            })

    out_dir = args.output_dir or Path(f".scratch/runs/{args.story}")
    out_dir.mkdir(parents=True, exist_ok=True)
    out_file = out_dir / "architecture-graph.json"

    data = {
        "passed": not any(e["isViolation"] for e in edges),
        "violations": [e for e in edges if e["isViolation"]],
        "graph": {
            "nodes": nodes,
            "edges": edges,
        },
    }

    with open(out_file, "w", encoding="utf-8") as f:
        json.dump(data, f, indent=2)

    # Export Archify specification
    archify_components = []
    layer_positions = {"domain": 1, "usecases": 2, "adapters": 3, "infrastructure": 4, "other": 5}
    layer_counts = {"domain": 0, "usecases": 0, "adapters": 0, "infrastructure": 0, "other": 0}
    type_map = {
        "domain": "backend",
        "usecases": "backend",
        "adapters": "frontend",
        "infrastructure": "database",
        "other": "external",
    }

    for n in nodes:
        ly = n["layer"]
        col = layer_positions.get(ly, 3)
        row = layer_counts.get(ly, 0)
        layer_counts[ly] = row + 1
        comp_id = n["id"].replace(".", "_").replace("/", "_")
        archify_components.append({
            "id": comp_id,
            "type": type_map.get(ly, "backend"),
            "label": n["name"],
            "sublabel": ly.upper(),
            "pos": [col * 220 - 160, row * 100 + 80],
            "size": [150, 55],
            "sources": [{"path": n["path"], "line": 1, "label": n["name"]}]
        })

    archify_connections = []
    for idx, e in enumerate(edges):
        src_id = e["from"].replace(".", "_").replace("/", "_")
        tgt_id = e["to"].replace(".", "_").replace("/", "_")
        conn = {
            "id": f"conn_{src_id}_{tgt_id}_{idx}",
            "from": src_id,
            "to": tgt_id,
            "label": f"VIOLATION: {e['ruleViolated']}" if e["isViolation"] else "imports"
        }
        if e["isViolation"]:
            conn["variant"] = "dashed"
        archify_connections.append(conn)

    archify_data = {
        "schema_version": 1,
        "diagram_type": "architecture",
        "meta": {
            "title": f"Uncle Bob Architecture - {args.package}",
            "subtitle": "0 Violations" if data["passed"] else f"{len(data['violations'])} Violations Detected",
            "animation": "trace",
            "quality_profile": "standard",
            "views": [
                {
                    "id": "all-modules",
                    "label": "All Modules",
                    "focus": [c["id"] for c in archify_components],
                    "note": "Clean Architecture module dependency view."
                }
            ]
        },
        "components": archify_components,
        "connections": archify_connections
    }

    archify_file = out_dir / "architecture.json"
    with open(archify_file, "w", encoding="utf-8") as f:
        json.dump(archify_data, f, indent=2)

    print(f"Exported architecture graph with {len(nodes)} nodes and {len(edges)} edges to {out_file} and {archify_file}")


if __name__ == "__main__":
    main()
