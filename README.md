# cde-seekdepth-org

Public, browser-only CDE reader for **https://cde.seekdepth.org/**.

This repository is a staged public edition, not the editorial ledger. It contains
only the reader UI, reference lists, glossary, browser narration, search, and a
print/PDF view. Proposals, internal notes, citation-pool management, diffs, and
edit controls stay in the private ledger.

## Current preview

- Source variant: `v1.2a (references)`
- Chapters **1–9** only
- Front matter, appendices, and postmortem are intentionally excluded
- 39 linked references / 64 glossary terms
- Browser TTS, click-a-paragraph narration, glossary tooltips, search, and print

The build is generated from a committed content snapshot:

```text
content/
  manifest.json
  chapters/*.md
  speech/*.json
  glossary.json
```

## Local build

```sh
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
python3 build.py
python3 -m http.server 8767 --directory site
```

Open <http://127.0.0.1:8767/>.

The generated `site/` directory is intentionally ignored by git. GitHub Actions
builds and deploys it.

## Deployment

`.github/workflows/pages.yml` builds the site and deploys it through GitHub
Pages. The workflow uses current Node 24 action releases:

- `actions/checkout@v7.0.1`
- `actions/setup-python@v7.1.0`
- `actions/configure-pages@v6.0.0`
- `actions/upload-pages-artifact@v5.0.0`
- `actions/deploy-pages@v5.0.1`

The site is published at `cde.seekdepth.org` via the `CNAME` file and the
repository Pages configuration.

## Public routes

- `/` — contents and preview landing page
- `/read/ch01/` … `/read/ch09/`
- `/glossary/`
- `/references/`
- `/search/`
- `/print/` — browser print / save-as-PDF view
- `/about/`
- `/release.json` — machine-readable release manifest
- `/api/glossary.json` and `/api/speech/v1.2a/*.json`

## Publication status

This is a staging build. References, glossary definitions, licensing, and final
citation verification are not yet publication-final. The private editorial
ledger remains the source of truth.
