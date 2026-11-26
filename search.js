// Tiny in-browser search over the meeting summaries (no server, no third-party code).
(async () => {
  const q = document.getElementById('q');
  const out = document.getElementById('results');
  const list = document.getElementById('browse');
  const status = document.getElementById('search-status');
  const index = await (await fetch('search-index.json')).json();

  const esc = (s) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const mark = (text, words) => {
    let h = esc(text);
    words.forEach((w) => { h = h.replace(new RegExp('(' + w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + ')', 'gi'), '<mark>$1</mark>'); });
    return h;
  };

  const run = () => {
    const words = q.value.toLowerCase().split(/\s+/).filter((w) => w.length > 1);
    if (!words.length) { out.hidden = true; if (list) list.hidden = false; status.textContent = ''; return; }
    const hits = [];
    for (const m of index) {
      const lines = m.lines.filter((l) => words.every((w) => l.toLowerCase().includes(w)));
      const all = m.lines.join(' ').toLowerCase();
      if (lines.length || words.every((w) => all.includes(w))) hits.push({ m, lines: lines.length ? lines : m.lines.slice(0, 1) });
    }
    hits.sort((a, b) => (a.m.kind === 'project') - (b.m.kind === 'project') || b.lines.length - a.lines.length);
    const nm = hits.filter((h) => h.m.kind !== 'project').length, np = hits.length - nm;
    status.textContent = hits.length ? [nm && `${nm} meeting${nm > 1 ? 's' : ''}`, np && `${np} project${np > 1 ? 's' : ''}`].filter(Boolean).join(' and ') + ' found' : 'Nothing found yet.';
    out.innerHTML = hits.map(({ m, lines }) =>
      `<li><div class="when">${esc(m.date)}${m.kind === 'project' ? '<span class="kind">Project</span>' : ''}</div><a href="${m.url}">${esc(m.meeting)}</a>` +
      `<ul>${lines.slice(0, 4).map((l) => `<li>${mark(l, words)}</li>`).join('')}</ul></li>`).join('');
    out.hidden = false; if (list) list.hidden = true;
  };
  q.addEventListener('input', run);
  const pre = new URLSearchParams(location.search).get('q');
  if (pre) { q.value = pre; run(); }
})();
