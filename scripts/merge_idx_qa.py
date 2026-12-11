#!/usr/bin/env python3
"""Merge authored CDE INDEX Q&A fragments into the published graph."""
from __future__ import annotations

import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
import idx_qa  # noqa: E402

PARTS = ROOT / "content" / "idx-qa" / "parts"
OUT = ROOT / "content" / "idx-qa" / "idx-qa.json"
MANIFEST = ROOT / "content" / "manifest.json"

def main() -> int:
    manifest = json.loads(MANIFEST.read_text(encoding="utf-8"))
    nodes: dict = {}
    for path in sorted(PARTS.glob("*.json")):
        fragment = json.loads(path.read_text(encoding="utf-8"))
        for node_id, node in fragment.get("nodes", {}).items():
            if node_id in nodes:
                raise SystemExit(f"duplicate node {node_id} in {path}")
            nodes[node_id] = node
    qa = {
        "version": 1,
        "source": {
            "title": "Compiled Domain Expertise",
            "edition": manifest.get("version_label", ""),
            "url": "https://cde.seekdepth.org/",
        },
        "levels": list(idx_qa.LEVELS),
        "levelLabels": {
            "simple": "Simple",
            "normal": "Normal",
            "deep": "Deep",
        },
        "defaultNode": "start",
        "nodes": dict(sorted(nodes.items())),
    }
    errors = idx_qa.validate(qa)
    if errors:
        raise SystemExit("Invalid CDE INDEX Q&A:\n" + "\n".join(errors))
    OUT.write_text(json.dumps(qa, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"wrote {OUT} ({len(nodes)} nodes)")
    return 0

if __name__ == "__main__":
    raise SystemExit(main())
