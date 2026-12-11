"""Validation and build support for the CDE INDEX question graph."""
from __future__ import annotations

import json
import re
from pathlib import Path

LEVELS = ("simple", "normal", "deep")
NODE_ID = re.compile(r"^[a-z0-9]+(?:-[a-z0-9]+)*$")


def load(path: Path) -> dict:
    return json.loads(path.read_text(encoding="utf-8"))


def validate(qa: dict) -> list[str]:
    errors: list[str] = []
    if not isinstance(qa, dict):
        return ["root must be an object"]
    if not isinstance(qa.get("version"), int) or qa["version"] < 1:
        errors.append("version must be a positive integer")
    nodes = qa.get("nodes")
    if not isinstance(nodes, dict) or not nodes:
        return errors + ["nodes must be a non-empty object"]
    levels = qa.get("levels")
    if levels != list(LEVELS):
        errors.append(f"levels must be {list(LEVELS)}")
    default_node = qa.get("defaultNode")
    if not isinstance(default_node, str) or default_node not in nodes:
        errors.append("defaultNode must reference a node")
    if "start" not in nodes:
        errors.append("start node is required")

    for node_id, node in nodes.items():
        prefix = f"{node_id}: "
        if not NODE_ID.match(node_id):
            errors.append(prefix + "invalid node id")
        if not isinstance(node, dict):
            errors.append(prefix + "must be an object")
            continue
        for field in ("label", "title", "kind"):
            if not isinstance(node.get(field), str) or not node[field].strip():
                errors.append(prefix + f"{field} must be a non-empty string")
        answers = node.get("answers")
        if not isinstance(answers, dict):
            errors.append(prefix + "answers must be an object")
        else:
            for level in LEVELS:
                text = answers.get(level)
                if not isinstance(text, str) or not text.strip():
                    errors.append(prefix + f"answers.{level} must be non-empty")
        children = node.get("children")
        if children is None:
            children = []
        if not isinstance(children, list):
            errors.append(prefix + "children must be an array")
        else:
            for child in children:
                if not isinstance(child, str) or child not in nodes:
                    errors.append(prefix + f"dangling child {child!r}")
                elif child == node_id:
                    errors.append(prefix + "node cannot reference itself as a child")
        sources = node.get("sources")
        if not isinstance(sources, list) or not sources:
            errors.append(prefix + "sources must be a non-empty array")
        else:
            for source in sources:
                if not isinstance(source, dict):
                    errors.append(prefix + "source must be an object")
                    continue
                if not isinstance(source.get("label"), str) or not source["label"].strip():
                    errors.append(prefix + "source.label must be non-empty")
                url = source.get("url")
                if not isinstance(url, str) or not (url.startswith("/") or url.startswith("https://")):
                    errors.append(prefix + "source.url must be site-relative or https")
    return errors


def load_validated(path: Path) -> dict:
    qa = load(path)
    errors = validate(qa)
    if errors:
        raise SystemExit("Invalid CDE INDEX Q&A:\n" + "\n".join(errors))
    return qa
