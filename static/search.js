(() => {
  const input = document.getElementById('site-search');
  const results = document.getElementById('search-results');
  const meta = document.getElementById('search-meta');
  if (!input || !results || !meta) return;

  let index = null;
  let loading = null;

  function esc(text) {
    const div = document.createElement('div');
    div.textContent = text;
    return div.innerHTML;
  }

  async function load() {
    if (index) return index;
    if (!loading) {
      loading = fetch('/search-index.json')
        .then((r) => {
          if (!r.ok) throw new Error('Search index failed');
          return r.json();
        })
        .then((data) => {
          index = data;
          return data;
        });
    }
    return loading;
  }

  function score(entry, terms) {
    const hay = (entry.title + ' ' + entry.heading + ' ' + entry.text).toLowerCase();
    let total = 0;
    for (const term of terms) {
      if (!hay.includes(term)) return 0;
      if (entry.title.toLowerCase().includes(term)) total += 8;
      if (entry.heading.toLowerCase().includes(term)) total += 4;
      total += 1;
    }
    return total;
  }

  function render(entries, terms) {
    results.replaceChildren();
    if (!entries.length) {
      meta.textContent = 'No matches.';
      return;
    }
    meta.textContent = `${entries.length} match${entries.length === 1 ? '' : 'es'}`;
    for (const entry of entries.slice(0, 80)) {
      const card = document.createElement('a');
      card.className = 'card search-hit';
      card.href = entry.url;
      const head = document.createElement('div');
      head.className = 'search-hit-head';
      const title = document.createElement('strong');
      title.textContent = entry.title;
      head.appendChild(title);
      if (entry.heading) {
        const where = document.createElement('span');
        where.className = 'muted small';
        where.textContent = entry.heading;
        head.appendChild(where);
      }
      card.appendChild(head);
      const snippet = document.createElement('div');
      snippet.className = 'snippet';
      let text = entry.text;
      const first = terms.find((t) => text.toLowerCase().includes(t));
      if (first) {
        const pos = text.toLowerCase().indexOf(first);
        text = (pos > 70 ? '…' : '') + text.slice(Math.max(0, pos - 60), pos + 180);
      }
      snippet.textContent = text;
      card.appendChild(snippet);
      results.appendChild(card);
    }
  }

  let timer = null;
  input.addEventListener('input', () => {
    clearTimeout(timer);
    timer = setTimeout(async () => {
      const query = input.value.trim().toLowerCase();
      if (query.length < 2) {
        results.replaceChildren();
        meta.textContent = 'Type at least two characters.';
        return;
      }
      meta.textContent = 'Searching…';
      const terms = query.split(/\s+/).filter(Boolean);
      try {
        const data = await load();
        const hits = data
          .map((entry) => ({ entry, score: score(entry, terms) }))
          .filter((x) => x.score > 0)
          .sort((a, b) => b.score - a.score)
          .map((x) => x.entry);
        render(hits, terms);
      } catch (err) {
        meta.textContent = 'Search index could not be loaded.';
      }
    }, 160);
  });
})();
