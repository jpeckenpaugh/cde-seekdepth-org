/* Glossary tooltips and three reading modes. */
(() => {
  const LEVEL_KEY = 'cde-gloss-level';
  const levelSel = document.getElementById('gloss-level');
  let level = localStorage.getItem(LEVEL_KEY) || 'normal';
  if (!['simple', 'normal', 'deep'].includes(level)) level = 'normal';
  if (levelSel) levelSel.value = level;

  let glossary = null;
  let activeSpan = null;
  let hideTimer = null;

  const pop = document.createElement('div');
  pop.className = 'gloss-pop';
  pop.setAttribute('role', 'dialog');
  pop.setAttribute('aria-label', 'Glossary definition');
  pop.hidden = true;
  document.body.appendChild(pop);

  function escape(text) {
    const node = document.createTextNode(text == null ? '' : String(text));
    return node.nodeValue;
  }

  function getTerm(slug) {
    if (!glossary) return null;
    return (glossary.terms || []).find((t) => t.slug === slug) || null;
  }

  function setLevel(next) {
    if (!['simple', 'normal', 'deep'].includes(next)) return;
    level = next;
    if (levelSel) levelSel.value = level;
    localStorage.setItem(LEVEL_KEY, level);
    if (activeSpan) showPop(activeSpan);
  }

  function showPop(span) {
    if (hideTimer) { clearTimeout(hideTimer); hideTimer = null; }
    const term = getTerm(span.dataset.slug);
    if (!term) return;
    activeSpan = span;
    const definition = (term.definitions && (term.definitions[level] || term.definitions.normal)) || null;

    pop.textContent = '';
    const title = document.createElement('div');
    title.className = 'gloss-pop-title';
    const strong = document.createElement('strong');
    strong.textContent = term.term;
    title.appendChild(strong);
    pop.appendChild(title);

    const modes = document.createElement('div');
    modes.className = 'gloss-pop-modes';
    const shortLabels = { simple: 'Simple', normal: 'Normal', deep: 'Deep' };
    for (const key of ['simple', 'normal', 'deep']) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'gloss-mode' + (key === level ? ' active' : '');
      button.textContent = shortLabels[key];
      button.title = (glossary.labels && glossary.labels[key]) || key;
      button.setAttribute('aria-label', (glossary.labels && glossary.labels[key]) || key);
      button.setAttribute('aria-pressed', key === level ? 'true' : 'false');
      button.addEventListener('click', (event) => {
        event.stopPropagation();
        setLevel(key);
      });
      modes.appendChild(button);
    }
    pop.appendChild(modes);

    const body = document.createElement('p');
    body.className = 'gloss-pop-body';
    body.textContent = definition ? definition.body : 'No definition yet.';
    pop.appendChild(body);

    if (definition && definition.sources && definition.sources.length) {
      const list = document.createElement('ul');
      list.className = 'gloss-pop-sources';
      for (const source of definition.sources) {
        const li = document.createElement('li');
        const link = document.createElement('a');
        link.href = source.url;
        link.target = '_blank';
        link.rel = 'noopener noreferrer';
        link.textContent = source.label || source.url;
        li.appendChild(link);
        list.appendChild(li);
      }
      pop.appendChild(list);
    }

    const actions = document.createElement('div');
    actions.className = 'gloss-pop-actions';
    if (window.speechSynthesis) {
      const read = document.createElement('button');
      read.type = 'button';
      read.className = 'btn small';
      read.textContent = '\u25b6 Read from here';
      read.addEventListener('click', (event) => {
        event.stopPropagation();
        const block = span.closest('.book .block');
        if (!block) return;
        const ordinal = parseInt(
          block.dataset.ordinal || block.id.replace(/^b-/, ''), 10
        );
        if (Number.isFinite(ordinal)) {
          document.dispatchEvent(
            new CustomEvent('cde:tts-start', { detail: { ordinal } })
          );
          hidePop();
        }
      });
      actions.appendChild(read);
    }

    const more = document.createElement('a');
    more.className = 'gloss-pop-more';
    more.href = '/glossary/#' + encodeURIComponent(term.slug);
    more.textContent = 'Open glossary entry';
    actions.appendChild(more);
    pop.appendChild(actions);

    pop.hidden = false;
    pop.style.visibility = 'hidden';
    const rect = span.getBoundingClientRect();
    const width = pop.offsetWidth;
    const height = pop.offsetHeight;
    let left = Math.min(Math.max(8, rect.left), window.innerWidth - width - 8);
    let top = rect.bottom + 8;
    if (top + height > window.innerHeight - 8) top = rect.top - height - 8;
    pop.style.left = Math.max(8, left) + 'px';
    pop.style.top = Math.max(8, top) + 'px';
    pop.style.visibility = 'visible';
    span.setAttribute('aria-expanded', 'true');
  }

  function hidePop() {
    if (hideTimer) { clearTimeout(hideTimer); hideTimer = null; }
    pop.hidden = true;
    if (activeSpan) activeSpan.setAttribute('aria-expanded', 'false');
    activeSpan = null;
  }

  function scheduleHide() {
    if (hideTimer) clearTimeout(hideTimer);
    hideTimer = setTimeout(hidePop, 160);
  }

  pop.addEventListener('mouseenter', () => {
    if (hideTimer) { clearTimeout(hideTimer); hideTimer = null; }
  });
  pop.addEventListener('mouseleave', scheduleHide);

  function bindSpan(span) {
    span.addEventListener('mouseenter', () => showPop(span));
    span.addEventListener('mouseleave', scheduleHide);
    span.addEventListener('focus', () => showPop(span));
    span.addEventListener('blur', scheduleHide);
    span.addEventListener('click', (event) => {
      event.stopPropagation();
      if (activeSpan === span && !pop.hidden) hidePop();
      else showPop(span);
    });
    span.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        if (activeSpan === span && !pop.hidden) hidePop();
        else showPop(span);
      }
      if (event.key === 'Escape') hidePop();
    });
  }

  function collectTextNodes(root) {
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
      acceptNode(node) {
        if (!node.nodeValue || !node.nodeValue.trim()) return NodeFilter.FILTER_REJECT;
        const parent = node.parentElement;
        if (!parent) return NodeFilter.FILTER_REJECT;
        if (parent.closest('code, pre, a, button, input, select, textarea, .gloss, .notecount, .addnote, .gloss-pop')) {
          return NodeFilter.FILTER_REJECT;
        }
        return NodeFilter.FILTER_ACCEPT;
      }
    });
    const nodes = [];
    let node;
    while ((node = walker.nextNode())) nodes.push(node);
    return nodes;
  }

  function buildMatcher(terms) {
    const pairs = [];
    for (const term of terms) {
      for (const alias of [term.term, ...(term.aliases || [])]) {
        if (alias) pairs.push([alias, term]);
      }
    }
    if (!pairs.length) return null;
    pairs.sort((a, b) => b[0].length - a[0].length);
    const byAlias = new Map();
    for (const [alias, term] of pairs) {
      byAlias.set(alias.toLowerCase(), term);
    }
    const pattern = new RegExp(
      '(?<![\\w-])(' + pairs.map(([alias]) =>
        alias.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
      ).join('|') + ')(?![\\w-])',
      'gi'
    );
    return { pattern, byAlias };
  }

  function wrapTerms(matcher) {
    const blocks = document.querySelectorAll('.book .block');
    if (!blocks.length) return;
    for (const block of blocks) {
      if (block.querySelector('table')) continue;
      const seen = new Set();
      for (const node of collectTextNodes(block)) {
        const text = node.nodeValue;
        matcher.pattern.lastIndex = 0;
        let match;
        let last = 0;
        let fragment = null;
        while ((match = matcher.pattern.exec(text))) {
          const term = matcher.byAlias.get(match[1].toLowerCase());
          if (!term) continue;
          // One inline affordance per term per paragraph keeps the page readable.
          if (seen.has(term.slug)) continue;
          seen.add(term.slug);
          if (!fragment) fragment = document.createDocumentFragment();
          if (match.index > last) {
            fragment.appendChild(document.createTextNode(text.slice(last, match.index)));
          }
          const span = document.createElement('span');
          span.className = 'gloss';
          span.dataset.slug = term.slug;
          span.tabIndex = 0;
          span.setAttribute('role', 'button');
          span.setAttribute('aria-haspopup', 'dialog');
          span.setAttribute('aria-expanded', 'false');
          span.textContent = match[0];
          bindSpan(span);
          fragment.appendChild(span);
          last = match.index + match[0].length;
        }
        if (fragment) {
          if (last < text.length) {
            fragment.appendChild(document.createTextNode(text.slice(last)));
          }
          node.parentNode.replaceChild(fragment, node);
        }
      }
    }
  }

  async function initGlossary() {
    try {
      const response = await fetch('/api/glossary.json');
      if (!response.ok) return;
      glossary = await response.json();
    } catch (err) {
      return;
    }
    if (!glossary || !glossary.terms || !glossary.terms.length) return;
    const activeTerms = glossary.terms.filter((term) => term.status !== 'retired');
    if (!activeTerms.length) return;
    const matcher = buildMatcher(activeTerms);
    if (matcher) wrapTerms(matcher);
  }

  if (levelSel) {
    levelSel.addEventListener('change', () => {
      setLevel(levelSel.value);
    });
  }

  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') hidePop();
  });

  const search = document.getElementById('gloss-search');
  if (search) {
    search.addEventListener('input', () => {
      const query = search.value.trim().toLowerCase();
      document.querySelectorAll('.gloss-entry').forEach((entry) => {
        const haystack = (entry.dataset.search || entry.textContent).toLowerCase();
        entry.hidden = Boolean(query) && !haystack.includes(query);
      });
    });
  }

  window.__glossaryReady = initGlossary();
})();
