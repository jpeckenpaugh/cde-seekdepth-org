# CDE INDEX Q&A contract

Output fragments are JSON objects shaped like:

```json
{
  "nodes": {
    "node-id": {
      "label": "Short chip label",
      "title": "Question / heading",
      "kind": "intro|principle|mechanism|evidence|limitation|operation|comparison",
      "answers": {
        "simple": "1-2 plain sentences.",
        "normal": "2-4 sentences with the key mechanism.",
        "deep": "4-6 sentences with distinctions, caveats, and implementation status."
      },
      "children": ["other-node-id"],
      "sources": [
        { "label": "Chapter 1", "url": "/read/ch01/" },
        { "label": "Glossary: QSBA", "url": "/glossary/#qsba" }
      ]
    }
  }
}
```

Rules:

- Every node must have all three answer levels.
- `children` must reference IDs from the full node list below.
- `sources` should point to the relevant CDE chapter and, where useful, a glossary entry or `/references/`.
- Prefer the book's own claims. Explicitly distinguish implemented prototypes from proposed/design-target work.
- Do not invent quotations, numbers, or repository claims.
- Keep answers synthesis-oriented; this is a guide into the book, not a replacement for it.
- No source code, HTML, or markdown inside answer strings.
