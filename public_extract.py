import re
import hashlib
from datetime import datetime, timezone


def sha256_text(text: str) -> str:
    return hashlib.sha256(text.encode("utf-8")).hexdigest()


def now_iso():
    return datetime.now(timezone.utc).replace(microsecond=0).isoformat()


ASSET_BLOCK_TYPES = {"table", "code_fence"}


def _is_hr(line):
    s = line.strip()
    return bool(re.match(r'^([-*_])(\s*\1){2,}\s*$', s)) and not s.startswith('|')


def _is_heading(line):
    return bool(re.match(r'^(#{1,6})\s+.*', line))


def _is_table_line(line):
    return line.strip().startswith('|') and line.strip().endswith('|')


def _is_table_sep(line):
    # | --- | --- |
    s = line.strip()
    if not (s.startswith('|') and s.endswith('|')):
        return False
    cells = [c.strip() for c in s.strip('|').split('|')]
    return len(cells) > 0 and all(re.match(r'^:?-{3,}:?$', c) for c in cells if c)


def _is_blockquote(line):
    return line.startswith('> ' ) or line.strip() == '>'


def _is_list_line(line):
    return bool(re.match(r'^(\s*([-*+]|\d+[.)])\s+)', line))


def classify_code_fence(content: str, lang: str) -> str:
    text = content
    # box-drawing / structural diagram heuristics
    score = 0
    if re.search(r'[+\-|]{3,}', text):
        score += 1
    if re.search(r'\+[-+]+\+', text):
        score += 2
    if re.search(r'[│┌┐└┘├┤┬┴┼─▶◀▲▼]', text):
        score += 3
    if re.search(r'[-=]{4,}', text):
        score += 1
    if re.search(r'(^|\n)\s*[|]\s', text):
        score += 1
    if re.search(r'--+>|<--+|==+>', text):
        score += 2
    if re.search(r'\b(v|V)\b\s*$', text, re.MULTILINE) and ('|' in text or '+' in text):
        score += 1
    # common diagram/layout keywords
    if any(tok in text for tok in ['---->', '<----', '┌', '└', '│']):
        score += 2
    lang_l = (lang or '').strip().lower()
    if lang_l in ('text', '') and score >= 2:
        return 'ascii_diagram'
    if score >= 3:
        return 'ascii_diagram'
    # if it's a plain text fence but looks like structured layout
    if lang_l in ('text', '') and score >= 1 and len(text.splitlines()) >= 2:
        return 'ascii_diagram'
    return 'code_block'


def parse_blocks(content: str):
    lines = content.splitlines()
    n = len(lines)
    i = 0
    blocks = []
    heading_stack = []  # list of (level, title)

    def heading_path():
        return ' > '.join(t for _, t in heading_stack)

    def emit(block_type, start, end, text, heading_level=None, heading_title=None):
        blocks.append({
            'ordinal': len(blocks) + 1,
            'block_type': block_type,
            'heading_path': heading_path(),
            'heading_level': heading_level,
            'heading_title': heading_title,
            'start_line': start,
            'end_line': end,
            'content': text,
            'content_hash': sha256_text(text),
        })

    while i < n:
        line = lines[i]
        # skip blank lines
        if line.strip() == '':
            i += 1
            continue

        # fenced code block
        if line.startswith('```'):
            start = i + 1
            lang = line.strip()[3:].strip()
            j = i + 1
            while j < n and not lines[j].startswith('```'):
                j += 1
            end = j + 1 if j < n else n  # include closing fence line if present
            text = '\n'.join(lines[i:end])
            emit('code_fence', start, end, text, None, None)
            blocks[-1]['lang'] = lang
            i = end
            continue

        # heading
        m = re.match(r'^(#{1,6})\s+(.*)$', line)
        if m:
            level = len(m.group(1))
            title = m.group(2).strip()
            # update heading stack
            while heading_stack and heading_stack[-1][0] >= level:
                heading_stack.pop()
            # heading_path for heading block is parent path
            parent_path = ' > '.join(t for _, t in heading_stack)
            heading_stack.append((level, title))
            emit('heading', i + 1, i + 1, line, heading_level=level, heading_title=title)
            blocks[-1]['heading_path'] = parent_path
            i += 1
            continue

        # horizontal rule
        if _is_hr(line):
            emit('hr', i + 1, i + 1, line)
            i += 1
            continue

        # table
        if _is_table_line(line) and i + 1 < n and _is_table_sep(lines[i + 1]):
            start = i + 1
            j = i
            while j < n and _is_table_line(lines[j]):
                j += 1
            end = j
            emit('table', start, end, '\n'.join(lines[i:j]))
            i = j
            continue

        # blockquote
        if _is_blockquote(line):
            start = i + 1
            j = i
            while j < n and (lines[j].startswith('>') or (lines[j].strip() != '' and not _is_heading(lines[j]) and not lines[j].startswith('```') and not _is_table_line(lines[j]) and not _is_list_line(lines[j]) and not _is_hr(lines[j]) and j > i)):
                # keep contiguous blockquote lines; stop at blank line
                if lines[j].startswith('>'):
                    j += 1
                    continue
                break
            # simpler: contiguous > lines
            j = i
            while j < n and (lines[j].startswith('>') or lines[j].strip() == '>'):
                j += 1
            emit('blockquote', start, j, '\n'.join(lines[i:j]))
            i = j
            continue

        # list
        if _is_list_line(line):
            start = i + 1
            j = i
            while j < n:
                if lines[j].strip() == '':
                    # allow one blank line inside list if next is list/indented
                    if j + 1 < n and (re.match(r'^\s+', lines[j + 1]) or _is_list_line(lines[j + 1])):
                        j += 1
                        continue
                    break
                if _is_list_line(lines[j]) or re.match(r'^\s{2,}', lines[j]):
                    j += 1
                    continue
                break
            emit('list', start, j, '\n'.join(lines[i:j]))
            i = j
            continue

        # paragraph (default)
        start = i + 1
        j = i
        while j < n:
            if lines[j].strip() == '':
                break
            if lines[j].startswith('```') or _is_heading(lines[j]) or _is_hr(lines[j]) or (_is_table_line(lines[j]) and j + 1 < n and _is_table_sep(lines[j + 1])) or _is_blockquote(lines[j]) or _is_list_line(lines[j]):
                break
            j += 1
        emit('paragraph', start, j, '\n'.join(lines[i:j]))
        i = j

    # cleanup lang helper field not in schema
    for b in blocks:
        b.pop('lang', None)
    return blocks


def extract_assets(doc_row, blocks):
    assets = []
    type_ord = {}
    for b in blocks:
        if b['block_type'] not in ASSET_BLOCK_TYPES:
            continue
        if b['block_type'] == 'table':
            asset_type = 'table'
        else:
            # code fence
            # detect lang from content
            first = b['content'].splitlines()[0] if b['content'] else ''
            lang = first.strip()[3:].strip() if first.startswith('```') else ''
            asset_type = classify_code_fence(b['content'], lang)
        type_ord.setdefault(asset_type, 0)
        type_ord[asset_type] += 1
        ordinal = type_ord[asset_type]
        heading = b['heading_path'] or doc_row['doc_id']
        label = f"{doc_row['doc_id']} / {heading} / {asset_type} #{ordinal}"
        assets.append({
            'doc_id': doc_row['doc_id'],
            'version': doc_row['version'],
            'asset_type': asset_type,
            'ordinal': ordinal,
            'block_ordinal': b['ordinal'],
            'heading_path': b['heading_path'],
            'label': label,
            'start_line': b['start_line'],
            'end_line': b['end_line'],
            'content': b['content'],
            'content_hash': b['content_hash'],
        })
    return assets


def extract_version(conn, version='v1.1', doc_id=None):
    q = "SELECT * FROM documents WHERE version=?"
    params = [version]
    if doc_id:
        q += " AND doc_id=?"
        params.append(doc_id)
    q += " ORDER BY sort_order"
    docs = conn.execute(q, params).fetchall()
    if not docs:
        raise ValueError(f"No documents found for version {version}" + (f" doc_id={doc_id}" if doc_id else ""))

    total_blocks = 0
    total_assets = 0
    per_doc = []
    for doc in docs:
        blocks = parse_blocks(doc['content'])
        assets = extract_assets(doc, blocks)

        # rebuild blocks for this doc/version
        conn.execute("DELETE FROM blocks WHERE doc_id=? AND version=?", (doc['doc_id'], version))
        for b in blocks:
            conn.execute(
                """
                INSERT INTO blocks(doc_id,version,ordinal,block_type,heading_path,heading_level,heading_title,start_line,end_line,content,content_hash)
                VALUES(?,?,?,?,?,?,?,?,?,?,?)
                """,
                (doc['doc_id'], version, b['ordinal'], b['block_type'], b['heading_path'], b['heading_level'], b['heading_title'], b['start_line'], b['end_line'], b['content'], b['content_hash']),
            )

        # upsert assets preserving review state when unchanged
        existing = conn.execute(
            "SELECT * FROM assets WHERE doc_id=? AND version=?", (doc['doc_id'], version)
        ).fetchall()
        existing_by_key = {(r['asset_type'], r['ordinal']): r for r in existing}
        seen_keys = set()
        for a in assets:
            key = (a['asset_type'], a['ordinal'])
            seen_keys.add(key)
            old = existing_by_key.get(key)
            if old:
                status = old['status']
                notes = old['notes']
                if old['content_hash'] != a['content_hash'] and status != 'changed':
                    status = 'changed'
                    notes = ((notes + "\n") if notes else "") + f"[auto] content changed during re-extract at {now_iso()}"
                conn.execute(
                    """
                    UPDATE assets SET block_ordinal=?, heading_path=?, label=?, start_line=?, end_line=?, content=?, content_hash=?, status=?, notes=?, updated_at=?
                    WHERE doc_id=? AND version=? AND asset_type=? AND ordinal=?
                    """,
                    (a['block_ordinal'], a['heading_path'], a['label'], a['start_line'], a['end_line'], a['content'], a['content_hash'], status, notes, now_iso(), doc['doc_id'], version, a['asset_type'], a['ordinal']),
                )
            else:
                conn.execute(
                    """
                    INSERT INTO assets(doc_id,version,asset_type,ordinal,block_ordinal,heading_path,label,start_line,end_line,content,content_hash,status,notes,updated_at)
                    VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)
                    """,
                    (a['doc_id'], version, a['asset_type'], a['ordinal'], a['block_ordinal'], a['heading_path'], a['label'], a['start_line'], a['end_line'], a['content'], a['content_hash'], 'unreviewed', None, now_iso()),
                )
        # remove stale assets no longer present
        for key, old in existing_by_key.items():
            if key not in seen_keys:
                conn.execute("DELETE FROM assets WHERE id=?", (old['id'],))

        total_blocks += len(blocks)
        total_assets += len(assets)
        per_doc.append({"doc_id": doc['doc_id'], "blocks": len(blocks), "assets": len(assets)})

    conn.commit()
    return {"version": version, "docs": len(docs), "blocks": total_blocks, "assets": total_assets, "per_doc": per_doc}
