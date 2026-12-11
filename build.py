#!/usr/bin/env python3
"""Build the static public CDE reader from the committed content snapshot."""
from __future__ import annotations

import hashlib
import json
import re
import shutil
from datetime import datetime, timezone
from pathlib import Path

from jinja2 import Environment, FileSystemLoader, select_autoescape

from public_extract import parse_blocks
from public_render import render_blocks
import idx_qa

ROOT = Path(__file__).resolve().parent
CONTENT = ROOT / "content"
SITE = ROOT / "site"
TEMPLATES = ROOT / "templates"
STATIC = ROOT / "static"


def sha256_text(text: str) -> str:
    return hashlib.sha256(text.encode("utf-8")).hexdigest()


def slugify(text: str) -> str:
    return re.sub(r"[^a-z0-9]+", "-", text.lower()).strip("-")


def plain_text(raw: str) -> str:
    text = re.sub(r"\[([^\]]+)\]\([^)]*\)", r"\1", raw)
    text = re.sub(r"`([^`]+)`", r"\1", text)
    text = re.sub(r"[*_]+", "", text)
    text = re.sub(r"\s+", " ", text)
    return text.strip()


def glossary_terms_for(raw: str, glossary: dict) -> list:
    body = plain_text(raw.split("## References")[0])
    found = []
    for term in glossary.get("terms", []):
        if term.get("status") == "retired":
            continue
        aliases = [term.get("term", ""), *term.get("aliases", [])]
        aliases = [alias for alias in aliases if alias]
        for alias in aliases:
            pattern = (
                r"(?<![\w-])"
                + re.escape(alias)
                + r"(?![\w-])"
            )
            if re.search(pattern, body, re.I):
                found.append(term)
                break
    found.sort(key=lambda x: x["term"].lower())
    return found


def write(path: Path, text: str):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(text, encoding="utf-8")


def main() -> int:
    manifest = json.loads((CONTENT / "manifest.json").read_text(encoding="utf-8"))
    glossary = json.loads((CONTENT / "glossary.json").read_text(encoding="utf-8"))
    pdf_release = json.loads((ROOT / "pdf-release.json").read_text(encoding="utf-8"))
    pdf_manifest_path = ROOT / "downloads" / pdf_release["manifest"]
    pdf = None
    if pdf_manifest_path.exists():
        prepared = json.loads(pdf_manifest_path.read_text(encoding="utf-8"))
        if prepared.get("version") != pdf_release.get("version"):
            raise SystemExit(
                f"PDF version mismatch: {prepared.get('version')} != "
                f"{pdf_release.get('version')}"
            )
        asset = ROOT / "downloads" / pdf_release["asset"]
        if not asset.exists():
            raise SystemExit(f"PDF manifest exists but asset is missing: {asset}")
        expected = prepared.get("pdf", {}).get("sha256")
        import hashlib as _hashlib
        actual = _hashlib.sha256(asset.read_bytes()).hexdigest()
        if expected and actual != expected:
            raise SystemExit(
                f"PDF hash mismatch: expected {expected}, got {actual}"
            )
        pdf = {
            **prepared,
            "asset": pdf_release["asset"],
            "download_url": f"/downloads/{pdf_release['asset']}",
            "release_url": (
                f"https://github.com/{pdf_release['repo']}"
                f"/releases/tag/{pdf_release['tag']}"
            ),
        }
    docs = []
    search_index = []
    all_refs = {}

    for item in manifest["documents"]:
        doc = dict(item)
        raw = (ROOT / item["path"]).read_text(encoding="utf-8")
        blocks = render_blocks(raw)
        doc["raw"] = raw
        doc["blocks"] = blocks
        doc["url"] = f"/read/{doc['doc_id']}/"
        doc["headings"] = [
            {**h, "url": f"/read/{doc['doc_id']}/#b-{h['ordinal']}"}
            for h in item["headings"]
        ]
        doc["glossary_terms"] = glossary_terms_for(raw, glossary)
        for block in blocks:
            if block["block_type"] not in ("heading", "paragraph", "list", "blockquote"):
                continue
            text = plain_text(block["content"])
            if not text:
                continue
            search_index.append(
                {
                    "doc_id": doc["doc_id"],
                    "title": doc["title"],
                    "ordinal": block["ordinal"],
                    "kind": block["block_type"],
                    "heading": block["heading_path"],
                    "text": text,
                    "url": f"/read/{doc['doc_id']}/#b-{block['ordinal']}",
                }
            )
        for ref in item.get("references", []):
            entry = all_refs.setdefault(
                ref["key"],
                {
                    "key": ref["key"],
                    "title": ref["title"],
                    "authors": ref.get("authors", ""),
                    "year": ref.get("year", ""),
                    "container": ref.get("container", ""),
                    "publisher": ref.get("publisher", ""),
                    "doi": ref.get("doi", ""),
                    "url": ref.get("url", ""),
                    "source_type": ref.get("source_type", "source"),
                    "docs": [],
                },
            )
            entry["docs"].append(
                {
                    "doc_id": doc["doc_id"],
                    "title": doc["title"],
                    "url": doc["url"],
                    "block_ordinal": ref["links"][0]["block_ordinal"]
                    if ref.get("links")
                    else None,
                }
            )
        docs.append(doc)

    references = sorted(all_refs.values(), key=lambda x: x["title"].lower())
    for index, doc in enumerate(docs):
        doc["prev"] = docs[index - 1] if index > 0 else None
        doc["next"] = docs[index + 1] if index + 1 < len(docs) else None

    env = Environment(
        loader=FileSystemLoader(str(TEMPLATES)),
        autoescape=select_autoescape(["html", "xml"]),
    )
    env.globals.update(
        site={
            "title": manifest["title"],
            "subtitle": manifest["subtitle"],
            "version_key": manifest["version_key"],
            "version_label": manifest["version_label"],
            "version_description": manifest["version_description"],
            "source_version": manifest.get("source_version"),
            "release_note": manifest["release_note"],
            "generated_at": manifest["generated_at"],
        },
        docs=docs,
        references=references,
        glossary=glossary,
        pdf=pdf,
    )

    if SITE.exists():
        shutil.rmtree(SITE)
    SITE.mkdir(parents=True)

    write(
        SITE / "index.html",
        env.get_template("index.html").render(
            page_title=manifest["title"],
            doc_count=len(docs),
            ref_count=len(references),
            gloss_count=len(glossary["terms"]),
        ),
    )
    for doc in docs:
        write(
            SITE / "read" / doc["doc_id"] / "index.html",
            env.get_template("reader.html").render(
                page_title=doc["title"],
                doc=doc,
                page_url=doc["url"],
            ),
        )
    write(
        SITE / "glossary" / "index.html",
        env.get_template("glossary.html").render(
            page_title="Glossary",
            page_url="/glossary/",
        ),
    )
    write(
        SITE / "references" / "index.html",
        env.get_template("references.html").render(
            page_title="References",
            page_url="/references/",
        ),
    )
    write(
        SITE / "search" / "index.html",
        env.get_template("search.html").render(
            page_title="Search",
            page_url="/search/",
        ),
    )
    write(
        SITE / "about" / "index.html",
        env.get_template("about.html").render(
            page_title="About this edition",
            page_url="/about/",
            ref_count=len(references),
            gloss_count=len(glossary["terms"]),
        ),
    )
    write(
        SITE / "404.html",
        env.get_template("404.html").render(page_title="Not found"),
    )

    shutil.copytree(STATIC, SITE / "static")
    write(SITE / "api" / "glossary.json", json.dumps(glossary, ensure_ascii=False, indent=2))
    qa = idx_qa.load_validated(CONTENT / "idx-qa" / "idx-qa.json")
    write(SITE / "api" / "idx-qa.json", json.dumps(qa, ensure_ascii=False, indent=2))
    for doc in docs:
        speech = CONTENT / "speech" / f"{doc['doc_id']}.json"
        (SITE / "api" / "speech" / manifest["version_key"]).mkdir(
            parents=True, exist_ok=True
        )
        shutil.copy2(
            speech,
            SITE / "api" / "speech" / manifest["version_key"] / f"{doc['doc_id']}.json",
        )

    if pdf:
        download_dir = SITE / "downloads"
        download_dir.mkdir(parents=True, exist_ok=True)
        shutil.copy2(
            ROOT / "downloads" / pdf_release["asset"],
            download_dir / pdf_release["asset"],
        )
        shutil.copy2(
            ROOT / "downloads" / pdf_release["manifest"],
            download_dir / pdf_release["manifest"],
        )

    write(
        SITE / "search-index.json",
        json.dumps(search_index, ensure_ascii=False, separators=(",", ":")),
    )
    write(SITE / ".nojekyll", "")
    write(SITE / "CNAME", "cde.seekdepth.org\n")
    write(SITE / "robots.txt", "User-agent: *\nAllow: /\n")
    write(
        SITE / "sitemap.xml",
        '<?xml version="1.0" encoding="UTF-8"?>\n'
        '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n'
        + "".join(
            f"  <url><loc>https://cde.seekdepth.org{p}</loc></url>\n"
            for p in [
                "/",
                "/glossary/",
                "/references/",
                "/search/",
                "/about/",
                *([pdf["download_url"]] if pdf else []),
                *[d["url"] for d in docs],
            ]
        )
        + "</urlset>\n",
    )
    write(
        SITE / "release.json",
        json.dumps(
            {
                "site": "cde.seekdepth.org",
                "version": manifest["version_key"],
                "generated_at": datetime.now(timezone.utc)
                .replace(microsecond=0)
                .isoformat(),
                "source_version": manifest.get("source_version"),
                "documents": [
                    {
                        "doc_id": d["doc_id"],
                        "title": d["title"],
                        "content_hash": sha256_text(d["raw"]),
                    }
                    for d in docs
                ],
                "reference_count": len(references),
                "glossary_count": len(glossary["terms"]),
                "pdf": (
                    {
                        "url": pdf["download_url"],
                        "sha256": pdf["pdf"]["sha256"],
                        "pages": pdf["pdf"]["pages"],
                        "release": pdf["release_url"],
                    }
                    if pdf
                    else None
                ),
            },
            indent=2,
            ensure_ascii=False,
        )
        + "\n",
    )

    print(f"Built {SITE}")
    print(f"  documents: {len(docs)}")
    print(f"  references: {len(references)}")
    print(f"  glossary:   {len(glossary['terms'])}")
    print(f"  INDEX Q&A:  {len(qa['nodes'])} nodes")
    print(f"  search:     {len(search_index)} blocks")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
