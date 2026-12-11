"""Dependency-free Markdown rendering for the reading UI.

Reuses the existing block parser so that the same block ordinals used for
display also anchor post-it notes.
"""
from __future__ import annotations

import html
import re

from markupsafe import Markup

from public_extract import parse_blocks


def _inline(text: str) -> str:
    """Escape then apply the small set of inline Markdown the book uses."""
    out = html.escape(text, quote=False)

    def link(match):
        label, url = match.group(1), match.group(2)
        if not re.match(r"^(https?://|/|#)", url):
            return match.group(0)
        return f'<a href="{url}">{label}</a>'

    out = re.sub(r"\[([^\]]+)\]\(([^)\s]+)\)", link, out)
    out = re.sub(r"`([^`]+)`", r"<code>\1</code>", out)
    out = re.sub(r"\*\*(.+?)\*\*", r"<strong>\1</strong>", out)
    out = re.sub(r"(?<!\*)\*(?!\*)(.+?)(?<!\*)\*(?!\*)", r"<em>\1</em>", out)
    return out


def _list_block(raw: str) -> str:
    lines = [line for line in raw.splitlines() if line.strip()]
    if not lines:
        return ""
    ordered = bool(re.match(r"^\s*\d+[.)]\s+", lines[0]))
    items = []
    for line in lines:
        match = re.match(r"^\s*(?:[-*+]|\d+[.)])\s+(.*)$", line)
        text = match.group(1) if match else line.strip()
        items.append(f"<li>{_inline(text)}</li>")
    tag = "ol" if ordered else "ul"
    return f"<{tag}>{''.join(items)}</{tag}>"


def _table_block(raw: str) -> str:
    rows = [line.strip() for line in raw.splitlines() if line.strip().startswith("|")]
    if not rows:
        return _inline(raw)

    def cells(line):
        return [c.strip() for c in line.strip().strip("|").split("|")]

    header = cells(rows[0])
    body = [cells(r) for r in rows[2:]] if len(rows) > 2 else []
    head = "".join(f"<th>{_inline(c)}</th>" for c in header)
    body_html = "".join(
        "<tr>" + "".join(f"<td>{_inline(c)}</td>" for c in row) + "</tr>"
        for row in body
    )
    return (
        "<div class='table-wrap'><table class='book'>"
        f"<thead><tr>{head}</tr></thead><tbody>{body_html}</tbody>"
        "</table></div>"
    )


def _code_block(raw: str) -> str:
    lines = raw.splitlines()
    lang = ""
    if lines and lines[0].startswith("```"):
        lang = lines[0][3:].strip()
        lines = lines[1:]
    if lines and lines[-1].startswith("```"):
        lines = lines[:-1]
    code = html.escape("\n".join(lines))
    cls = f' class="language-{html.escape(lang)}"' if lang else ""
    return f"<pre class='code'><code{cls}>{code}</code></pre>"


def _quote_block(raw: str) -> str:
    text = "\n".join(re.sub(r"^>\s?", "", line) for line in raw.splitlines())
    return f"<blockquote>{_inline(text)}</blockquote>"


def render_blocks(content: str) -> list:
    """Return parsed blocks with an added `html` field for reading."""
    rendered = []
    for block in parse_blocks(content):
        kind = block["block_type"]
        raw = block["content"]
        if kind == "heading":
            level = min(max(block.get("heading_level") or 2, 1), 6)
            body = _inline(block.get("heading_title") or "")
            markup = f"<h{level}>{body}</h{level}>"
        elif kind == "paragraph":
            markup = f"<p>{_inline(raw)}</p>"
        elif kind == "list":
            markup = _list_block(raw)
        elif kind == "table":
            markup = _table_block(raw)
        elif kind == "code_fence":
            markup = _code_block(raw)
        elif kind == "blockquote":
            markup = _quote_block(raw)
        elif kind == "hr":
            markup = "<hr>"
        else:
            markup = f"<p>{_inline(raw)}</p>"
        block = dict(block)
        block["html"] = Markup(markup)
        rendered.append(block)
    return rendered
