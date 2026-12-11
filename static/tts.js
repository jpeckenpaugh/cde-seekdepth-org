/* Minimal browser text-to-speech for the reader, using the Web Speech API.
   Controls live in the top nav; the current section comes from <body> data
   attributes. Only prose blocks are sent by the server (no tables/code). */
(() => {
  const synth = window.speechSynthesis;
  const playBtn = document.getElementById('tts-play');
  const pauseBtn = document.getElementById('tts-pause');
  const stopBtn = document.getElementById('tts-stop');
  const rateSel = document.getElementById('tts-rate');
  const voiceSel = document.getElementById('tts-voice');
  const statusEl = document.getElementById('tts-status');

  if (!playBtn || !pauseBtn || !stopBtn) return;

  if (!synth || typeof SpeechSynthesisUtterance === 'undefined') {
    if (statusEl) statusEl.textContent = 'This browser does not support speech synthesis.';
    [playBtn, pauseBtn, stopBtn].forEach((b) => { b.disabled = true; });
    return;
  }

  const versionKey = document.body.dataset.versionKey || '';
  const docId = document.body.dataset.docId || '';
  const hasContext = Boolean(versionKey && docId);
  const VOICE_KEY = 'cde-tts-voice-v2';

  // The requested default. Chrome exposes this as a network voice; if it is
  // missing we fall back to the best local English voice.
  function isGoogleUS(v) {
    return /google\s+us\s+english/i.test(v.name || '') && /^en[-_]us/i.test(v.lang || '');
  }

  const PREFERRED = [
    'alex', 'daniel', 'reed', 'rocko', 'tom', 'aaron', 'evan', 'nathan',
    'rishi', 'aman', 'fred', 'ralph', 'albert', 'oliver', 'arthur',
    'david', 'mark', 'guy', 'google uk english male'
  ];
  const FEMALE = /(samantha|victoria|karen|moira|tessa|fiona|susan|allison|ava|zoe|serena|veena|kate|stephanie|paulina|amelie|anna|ellen|kathy|sandy|shelley|flo|grandma)/;
  const NOVELTY = /(bad news|good news|bells|boing|bubbles|cellos|jester|organ|superstar|trinoids|whisper|zarvox|bahh|wobble|junior)/;

  let queue = [];
  let index = 0;
  let state = 'idle'; // idle | playing | paused
  let loading = false;
  let voices = [];
  let chosenVoice = null;
  let selectedLang = 'en-US';
  let lastVoiceCount = -1;
  let currentOrdinal = null;
  let currentBlock = null;

  const storedRate = parseFloat(localStorage.getItem('cde-tts-rate') || '1');
  if (rateSel) rateSel.value = Number.isFinite(storedRate) ? String(storedRate) : '1';

  function voiceKey(v) {
    return [v.name, v.lang, v.voiceURI || ''].join(' | ');
  }

  function scoreVoice(v) {
    const name = (v.name || '').toLowerCase();
    const lang = (v.lang || '').toLowerCase().replace('_', '-');
    if (!lang.startsWith('en')) return -1000;

    let score = 0;
    if (lang.startsWith('en-us')) score += 20;
    else if (lang.startsWith('en-gb')) score += 18;
    else score += 10;

    const rank = PREFERRED.findIndex((p) => name.includes(p));
    if (rank >= 0) score += 100 - rank * 2;

    if (FEMALE.test(name)) score -= 80;
    if (NOVELTY.test(name)) score -= 200;
    if (/google/.test(name)) score -= /male/.test(name) ? 0 : 150;
    if (v.localService) score += 15;
    return score;
  }

  function refreshVoices(force = false) {
    const all = synth.getVoices();
    if (!all.length) return;
    if (!force && all.length === lastVoiceCount) return;
    lastVoiceCount = all.length;

    const english = all.filter((v) => /^en/i.test(v.lang));
    voices = (english.length ? english : all)
      .slice()
      .sort((a, b) => scoreVoice(b) - scoreVoice(a));

    if (!voiceSel) {
      chosenVoice = voices.find(isGoogleUS) || voices[0] || null;
      selectedLang = chosenVoice ? chosenVoice.lang : 'en-US';
      return;
    }

    const stored = localStorage.getItem(VOICE_KEY);
    voiceSel.innerHTML = '';
    let selectedKey = null;

    for (const v of voices) {
      const opt = document.createElement('option');
      opt.value = voiceKey(v);
      opt.textContent = `${v.name} (${v.lang})`;
      voiceSel.appendChild(opt);
      if (stored && voiceKey(v) === stored) selectedKey = opt.value;
    }

    if (!selectedKey) {
      const preferred = voices.find(isGoogleUS) || voices[0] || null;
      selectedKey = preferred ? voiceKey(preferred) : null;
    }
    if (selectedKey) {
      voiceSel.value = selectedKey;
      localStorage.setItem(VOICE_KEY, selectedKey);
    }

    chosenVoice = voices.find((v) => voiceKey(v) === selectedKey) || voices[0] || null;
    selectedLang = chosenVoice ? chosenVoice.lang : 'en-US';
  }

  function waitForVoices(timeoutMs = 2000) {
    if (synth.getVoices().length) return Promise.resolve();
    return new Promise((resolve) => {
      let done = false;
      const finish = () => {
        if (done) return;
        done = true;
        if (typeof synth.removeEventListener === 'function') {
          synth.removeEventListener('voiceschanged', finish);
        }
        resolve();
      };
      if (typeof synth.addEventListener === 'function') {
        synth.addEventListener('voiceschanged', finish);
      }
      setTimeout(finish, timeoutMs);
    });
  }

  refreshVoices(true);
  if (typeof synth.addEventListener === 'function') {
    synth.addEventListener('voiceschanged', () => refreshVoices());
    setTimeout(() => refreshVoices(), 300);
    setTimeout(() => refreshVoices(), 1200);
  }

  function isSectionLabel(label) {
    const parts = label.split('.');
    return parts.length > 0 && parts.every((p) => /^\d+$/.test(p) && Number(p) <= 99);
  }

  function sentenceSegments(text, isHeading) {
    const segments = [];
    const n = text.length;
    if (!n) return segments;
    let start = 0;

    // Headings like "1.1 The Conflation…" have no punctuation after the label.
    // Treat the label as its own segment so "1.1" is never split into "1." + "1…".
    if (isHeading) {
      const label = text.match(/^(\d+(?:\.\d+)*)(\.?)(\s+)/);
      if (label && isSectionLabel(label[1])) {
        const labelEnd = label[1].length + label[2].length;
        segments.push({ start: 0, end: labelEnd });
        start = labelEnd + label[3].length;
      }
    }

    let i = start;
    while (i < n) {
      const ch = text[i];
      if (ch !== '.' && ch !== '!' && ch !== '?') {
        i += 1;
        continue;
      }
      let j = i;
      while (j < n && (text[j] === '.' || text[j] === '!' || text[j] === '?')) j += 1;
      let k = j;
      while (k < n && /["')\]]/.test(text[k])) k += 1;

      const atEnd = k >= n;
      const spaced = atEnd || /\s/.test(text[k]);
      if (!spaced) {
        i = j;
        continue;
      }

      if (ch === '.') {
        const prev = i > 0 ? text[i - 1] : '';
        const next = k < n ? text[k] : '';
        // Never split inside a number/version token, e.g. 1.1, 1.3.0, 1798.105.
        if (/\d/.test(prev) && /\d/.test(next)) {
          i = j;
          continue;
        }
        const before = text.slice(Math.max(0, i - 10), k);
        if (/(?:^|[\s(])(?:e\.g|i\.e|etc|vs|Mr|Mrs|Ms|Dr|Prof|Fig|No|St|Jr|Sr|cf)\.$/i.test(before)) {
          i = j;
          continue;
        }
      }

      segments.push({ start, end: k });
      start = k;
      i = k;
    }
    if (start < n) segments.push({ start, end: n });

    return segments
      .map(({ start: a, end: b }) => {
        while (a < b && /\s/.test(text[a])) a += 1;
        while (b > a && /\s/.test(text[b - 1])) b -= 1;
        return { start: a, end: b };
      })
      .filter((segment) => segment.end > segment.start);
  }

  function splitSentences(text) {
    return sentenceSegments(text, false)
      .map((segment) => text.slice(segment.start, segment.end).trim())
      .filter(Boolean);
  }

  function sentenceSpanOffsets(text, isHeading) {
    return sentenceSegments(text, Boolean(isHeading));
  }

  function collectTextNodes(root) {
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
      acceptNode(node) {
        if (!node.nodeValue || !node.nodeValue.trim()) return NodeFilter.FILTER_REJECT;
        const parent = node.parentElement;
        if (!parent || parent.closest('.addnote, .notecount')) return NodeFilter.FILTER_REJECT;
        return NodeFilter.FILTER_ACCEPT;
      }
    });
    const nodes = [];
    let full = '';
    let node;
    while ((node = walker.nextNode())) {
      const start = full.length;
      full += node.nodeValue;
      nodes.push({ node, start, end: full.length });
    }
    return { full, nodes };
  }

  function pointAt(nodes, offset) {
    for (const rec of nodes) {
      if (offset <= rec.end) {
        return { node: rec.node, offset: Math.max(0, offset - rec.start) };
      }
    }
    const last = nodes[nodes.length - 1];
    return last ? { node: last.node, offset: last.node.nodeValue.length } : null;
  }

  function makeRange(nodes, start, end) {
    if (!nodes.length || end <= start) return null;
    const first = pointAt(nodes, start);
    const last = pointAt(nodes, end);
    if (!first || !last) return null;
    try {
      const range = document.createRange();
      range.setStart(first.node, first.offset);
      range.setEnd(last.node, last.offset);
      return range;
    } catch (err) {
      return null;
    }
  }

  function clearSentenceHighlight() {
    if (window.CSS && CSS.highlights) CSS.highlights.delete('tts-sentence');
  }

  function highlightSentence(range) {
    clearSentenceHighlight();
    if (!range || !(window.CSS && CSS.highlights) || typeof Highlight === 'undefined') {
      return;
    }
    try {
      CSS.highlights.set('tts-sentence', new Highlight(range));
    } catch (err) {
      // Older browsers: the block-level highlight remains.
    }
  }

  function getRate() {
    const value = rateSel ? parseFloat(rateSel.value) : 1;
    return Number.isFinite(value) ? value : 1;
  }

  function setStatus(text) {
    if (statusEl) statusEl.textContent = text;
  }

  function updateButtons() {
    const label = state === 'paused' ? 'Resume' : 'Listen';
    playBtn.setAttribute('aria-label', label);
    playBtn.title = label;
    playBtn.disabled = !hasContext || state === 'playing' || loading;
    pauseBtn.disabled = !hasContext || state !== 'playing';
    stopBtn.disabled = !hasContext || (state === 'idle' && !loading);
  }

  function clearHighlight() {
    if (currentBlock) currentBlock.classList.remove('speaking');
    currentBlock = null;
    currentOrdinal = null;
    clearSentenceHighlight();
  }

  function highlight(ordinal) {
    if (ordinal === currentOrdinal) return;
    if (currentBlock) currentBlock.classList.remove('speaking');
    const el = document.getElementById('b-' + ordinal);
    currentBlock = el;
    currentOrdinal = ordinal;
    if (el) {
      el.classList.add('speaking');
      el.scrollIntoView({ block: 'center', behavior: 'smooth' });
    }
  }

  async function ensureQueue() {
    if (queue.length) return;
    if (window.__glossaryReady) {
      try {
        await Promise.race([
          window.__glossaryReady,
          new Promise((resolve) => setTimeout(resolve, 1500))
        ]);
      } catch (err) {
        // Glossary failure should not block reading.
      }
    }
    loading = true;
    updateButtons();
    setStatus('Loading prose…');
    try {
      const res = await fetch(
        `/api/speech/${encodeURIComponent(versionKey)}/${encodeURIComponent(docId)}.json`
      );
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      queue = [];
      for (const block of data.blocks || []) {
        const speechSentences = splitSentences(block.text);
        let ranges = null;
        if (block.kind !== 'list') {
          const blockEl = document.getElementById('b-' + block.ordinal);
          if (blockEl) {
            const { full, nodes } = collectTextNodes(blockEl);
            const displaySpans = sentenceSpanOffsets(full, block.kind === 'heading');
            if (displaySpans.length === speechSentences.length) {
              ranges = displaySpans.map((span) => makeRange(nodes, span.start, span.end));
            }
          }
        }
        speechSentences.forEach((sentence, i) => {
          queue.push({
            ordinal: block.ordinal,
            text: sentence,
            range: ranges ? ranges[i] : null
          });
        });
      }
      if (!queue.length) throw new Error('No prose found in this section.');
      setStatus(`${queue.length} sentences ready.`);
    } finally {
      loading = false;
      updateButtons();
    }
  }

  function speakCurrent() {
    if (state !== 'playing') return;
    if (index >= queue.length) {
      state = 'idle';
      index = 0;
      clearHighlight();
      setStatus('Finished.');
      updateButtons();
      return;
    }
    const item = queue[index];
    highlight(item.ordinal);
    highlightSentence(item.range);
    const utterance = new SpeechSynthesisUtterance(item.text);
    utterance.rate = getRate();
    // Keep the selected voice and its language across every block.
    utterance.lang = selectedLang || (chosenVoice ? chosenVoice.lang : 'en-US');
    if (chosenVoice) utterance.voice = chosenVoice;
    utterance.onend = () => {
      if (state !== 'playing') return;
      index += 1;
      speakCurrent();
    };
    utterance.onerror = (event) => {
      if (event.error === 'interrupted' || event.error === 'canceled') return;
      if (state !== 'playing') return;
      setStatus(`Speech error: ${event.error}. Skipping.`);
      index += 1;
      speakCurrent();
    };
    synth.speak(utterance);
  }

  async function startAt(ordinal) {
    if (!hasContext) return;
    await waitForVoices();
    refreshVoices(true);
    try {
      await ensureQueue();
    } catch (err) {
      setStatus(`Could not load text: ${err.message}`);
      return;
    }
    if (!queue.length) return;

    let target = queue.findIndex((item) => item.ordinal >= ordinal);
    if (target < 0) target = queue.length - 1;

    // Stop any current utterance before seeking.
    synth.cancel();
    state = 'idle';
    index = target;
    clearHighlight();
    highlight(queue[index].ordinal);
    highlightSentence(queue[index].range);
    state = 'playing';
    setStatus('Reading…');
    updateButtons();
    setTimeout(() => { if (state === 'playing') speakCurrent(); }, 60);
  }

  async function start() {
    if (!hasContext) return;
    if (state === 'paused') {
      synth.resume();
      state = 'playing';
      setStatus('Reading…');
      updateButtons();
      return;
    }
    if (state === 'playing') return;
    await startAt(0);
  }

  function pause() {
    if (state !== 'playing') return;
    synth.pause();
    state = 'paused';
    setStatus('Paused.');
    updateButtons();
  }

  function stop() {
    synth.cancel();
    state = 'idle';
    index = 0;
    clearHighlight();
    setStatus('Stopped.');
    updateButtons();
  }

  playBtn.addEventListener('click', start);
  pauseBtn.addEventListener('click', pause);
  stopBtn.addEventListener('click', stop);

  if (rateSel) {
    rateSel.addEventListener('change', () => {
      localStorage.setItem('cde-tts-rate', String(getRate()));
    });
  }

  if (voiceSel) {
    voiceSel.addEventListener('change', () => {
      localStorage.setItem(VOICE_KEY, voiceSel.value);
      chosenVoice = voices.find((v) => voiceKey(v) === voiceSel.value) || null;
      selectedLang = chosenVoice ? chosenVoice.lang : 'en-US';
      if (state === 'playing') {
        // Restart the current sentence in the new voice.
        synth.cancel();
        setTimeout(() => { if (state === 'playing') speakCurrent(); }, 80);
      }
    });
  }

  document.querySelectorAll('.book .block').forEach((block) => {
    block.classList.add('tts-clickable');
    block.title = 'Click to read from here';
    block.addEventListener('click', (event) => {
      if (!hasContext) return;
      const target = event.target;
      if (target && typeof target.closest === 'function' &&
          target.closest('a, button, input, select, textarea, label, .gloss, .gloss-pop')) {
        return;
      }
      const selection = window.getSelection ? String(window.getSelection()).trim() : '';
      if (selection) return;
      const ordinal = parseInt(
        block.dataset.ordinal || block.id.replace(/^b-/, ''), 10
      );
      if (!Number.isFinite(ordinal)) return;
      startAt(ordinal);
    });
  });

  document.addEventListener('cde:tts-start', (event) => {
    if (!hasContext) return;
    const ordinal = Number(event.detail && event.detail.ordinal);
    if (Number.isFinite(ordinal)) startAt(ordinal);
  });

  window.addEventListener('beforeunload', () => synth.cancel());

  updateButtons();
  if (!hasContext) {
    setStatus('Open a section to listen.');
  } else {
    setStatus('Click a paragraph or press Listen.');
    const autoplay = new URLSearchParams(location.search).get('autoplay') === '1';
    if (autoplay) {
      start();
      // If the browser blocked autoplay, offer the manual button.
      setTimeout(() => {
        if (state === 'playing' && !synth.speaking && !synth.pending) {
          state = 'idle';
          updateButtons();
          setStatus('Press Listen to start.');
        }
      }, 1500);
    }
  }
})();
