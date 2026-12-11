# CDE INDEX Integration

The CDE public reader includes an INDEX reading companion backed by a committed
Q&A graph. This document is the maintainer view of the integration.

## Source layout

```text
content/idx-qa/
  CONTRACT.md          contract for authored fragments
  nodes.json           allowed node IDs and graph outline
  parts/ch01-03.json   authored fragments
  parts/ch04-06.json
  parts/ch07-09.json
  idx-qa.json          merged graph published by the build
idx_qa.py              graph validation
scripts/merge_idx_qa.py merge the fragments and validate
build.py               writes site/api/idx-qa.json
templates/base.html    INDEX script and first-paint eyes placeholder
```

The published graph is:

```text
https://cde.seekdepth.org/api/idx-qa.json?v=1
```

## Editing the graph

Edit the relevant fragment under `content/idx-qa/parts/`, then run:

```sh
python3 scripts/merge_idx_qa.py
python3 build.py
python3 -m http.server 8767 --directory site
```

Do not hand-edit `content/idx-qa/idx-qa.json`; it is generated from the
fragments. The merge step expects every child ID to exist and every answer level
to be present.

### Node shape

```json
{
  "label": "Short chip label",
  "title": "Question heading",
  "kind": "principle",
  "answers": {
    "simple": "...",
    "normal": "...",
    "deep": "..."
  },
  "children": ["other-node"],
  "sources": [
    { "label": "Chapter 1", "url": "/read/ch01/" },
    { "label": "Glossary: QSBA", "url": "/glossary/#qsba" }
  ]
}
```

See `content/idx-qa/CONTRACT.md` for the full authoring contract.

## Build behavior

`build.py` validates the graph and writes it to `site/api/idx-qa.json`. The site
is still fully static. No model, key, or network call is required at runtime.

The base template includes:

- a static eyes-only placeholder for first paint
- the shared INDEX script from `https://idx.getops.net/idx.js`

The INDEX module matches `cde.seekdepth.org`, starts eyes-only, and opens the CDE
intro when awakened.

## Deployment order

1. Merge and validate `content/idx-qa/idx-qa.json`.
2. Run `python3 build.py` locally.
3. Push the CDE repo; GitHub Pages publishes the site and graph.
4. Confirm `https://cde.seekdepth.org/api/idx-qa.json?v=1` returns the expected
   node count.
5. Confirm the live page loads the current `idx.js` script version.

The INDEX module may be deployed before or after the graph, but it must show a
friendly unavailable state if the graph is missing.

## Guidance for the next reading repo

Copy the pattern, not the content:

- keep a committed source graph and a separate published API artifact
- keep node answers at three depths
- use chapter/glossary/reference URLs as first-class source links
- use a graph of related questions rather than a flat FAQ
- keep authored fragments split by chapter range
- validate before deploy
- keep the entry quiet (eyes-only is a good default)
- add a network return path
- do not introduce a runtime LLM for v1

The shared INDEX guidance lives in `idx-getops-net/docs/reading-integration.md`.
