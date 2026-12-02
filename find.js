// Site search: instant, typo-tolerant, ranked. Data comes from search-data.json (built by build.py).
// Each record: [type, title, text, meta, url, sortDate, dateLabel]
(function () {
  const $ = id => document.getElementById(id);
  const input = $('q'), list = $('results'), chipsBox = $('chips'), status = $('status'), intro = $('intro');
  const ZH = (document.documentElement.lang || '').startsWith('zh');   // Chinese page: Chinese labels and data
  const TYPES = ZH ? { topic: '主题', meeting: '会议', decision: '决定', vote: '非一致表决', also: '会议其他事项',
                       project: '项目', supplier: '供应商', grant: '补助金' }
                   : { topic: 'Topic', meeting: 'Meeting', decision: 'Decision', vote: 'Split vote', also: 'Also at meeting',
                       project: 'Project', supplier: 'Supplier', grant: 'Grant' };
  const GROUPS = ZH ? [['all', '全部'], ['meetings', '会议'], ['projects', '项目'], ['spending', '支出']]
                    : [['all', 'All'], ['meetings', 'Meetings'], ['projects', 'Projects'], ['spending', 'Spending']];
  const GROUP_OF = { topic: 'meetings', meeting: 'meetings', decision: 'meetings', vote: 'meetings', also: 'meetings',
                     project: 'projects', supplier: 'spending', grant: 'spending' };
  const BOOST = { topic: 1.25, meeting: 1.3, decision: 1, vote: 1.15, also: 0.8, project: 1.05, supplier: 0.95, grant: 0.95 };
  const STOP = new Set('a an the of and or to in on at by for with from is are was were be what who how did does do about into it its this that these those there their my me i we you any all much many'.split(' '));
  const SYN = [
    ['tax', 'taxation', 'levy'], ['bike', 'bikeway', 'cycling', 'bicycle', 'cyclist'], ['rental', 'rent', 'renter', 'tenant'],
    ['housing', 'home', 'unit', 'residential'], ['shelter', 'supportive', 'homeless', 'homelessness'], ['park', 'playground'],
    ['rezoning', 'rez', 'zoning'], ['tower', 'highrise', 'storey'], ['transit', 'skytrain'], ['police', 'rcmp'],
    ['budget', 'financial'], ['contract', 'award'], ['fire', 'firefighter'], ['grant', 'funding'], ['water', 'meter'],
  ];

  const PHRASES = [[/\bbike\s+lanes?\b/g, 'bikeway'], [/\bbicycle\s+lanes?\b/g, 'bikeway'], [/\bcycling\s+lanes?\b/g, 'bikeway'],
                   [/\bhigh[\s-]rises?\b/g, 'tower'], [/\bcity\s+hall\b/g, 'city hall'], [/\bpay\s+parking\b/g, 'pay parking']];
  const rephrase = q => PHRASES.reduce((s, [re, to]) => s.replace(re, to), fold(q));

  // ---------- text helpers ----------
  const fold = s => s.normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[’']/g, '');
  function stem(w) {
    if (w.length <= 3 || /\d/.test(w)) return w;
    if (w.endsWith('ies') && w.length > 4) return w.slice(0, -3) + 'y';
    if (w.endsWith('ing') && w.length > 5) return w.slice(0, -3);
    if (w.endsWith('ed') && w.length > 4) return w.slice(0, -2);
    if (w.endsWith('es') && /(ss|sh|ch|x|z)es$/.test(w)) return w.slice(0, -2);
    if (w.endsWith('s') && !w.endsWith('ss')) return w.slice(0, -1);
    return w;
  }
  function words(s) {               // raw words: keeps numbers like 24-19 together, also adds their parts
    const out = [];
    for (const w of fold(s).split(/[^a-z0-9#-]+/)) {
      const t = w.replace(/^[#-]+|[#-]+$/g, '');
      if (!t) continue;
      out.push(t);
      if (t.includes('-')) for (const p of t.split('-')) if (p && !/^\d+$/.test(t.replace(/-/g, ''))) out.push(p);
    }
    // Chinese has no spaces: index every character and every pair of characters, so 物业税 matches 物业 + 业税
    for (const run of fold(s).match(/[\u3400-\u9fff]+/g) || []) {
      for (let i = 0; i < run.length; i++) { out.push(run[i]); if (i + 1 < run.length) out.push(run.slice(i, i + 2)); }
    }
    return out;
  }
  const terms = s => words(s).map(stem);

  function lev(a, b, max) {         // edit distance with early exit
    if (Math.abs(a.length - b.length) > max) return max + 1;
    let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
    for (let i = 1; i <= a.length; i++) {
      const cur = [i]; let best = i;
      for (let j = 1; j <= b.length; j++) {
        cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
        if (cur[j] < best) best = cur[j];
      }
      if (best > max) return max + 1;
      prev = cur;
    }
    return prev[b.length];
  }

  // ---------- index ----------
  let docs = [], inv = new Map(), vocab = [], N = 0, newest = 0;
  function build(data) {
    docs = data.map(r => ({ type: r[0], title: r[1], text: r[2], meta: r[3], url: r[4], sort: r[5], date: r[6],
                            flat: fold(r[1] + ' ' + r[2] + ' ' + r[3]) }));
    N = docs.length;
    newest = Math.max(0, ...docs.map(d => d.sort || 0));
    const clean = t => t.replace(/\b(?:including|incl\.?|plus|excluding)\s+(?:all\s+|applicable\s+)?(?:gst|pst|taxes|tax)\b/gi, ' ');
    docs.forEach((d, i) => {
      for (const [field, w] of [[clean(d.title), 3], [d.meta, 1.5], [clean(d.text), 1]]) {
        for (const t of terms(field)) {
          let m = inv.get(t); if (!m) { m = new Map(); inv.set(t, m); }
          if ((m.get(i) || 0) < w) m.set(i, w);
        }
      }
    });
    vocab = [...inv.keys()];
  }
  const synOf = new Map();
  for (const g of SYN) for (const w of g) synOf.set(stem(w), g.map(stem).filter(x => x !== stem(w)));

  function expand(q, isLast) {      // vocabulary terms that count as a match for one query term, with a strength
    const found = new Map();
    const add = (t, f) => { if (inv.has(t) && (found.get(t) || 0) < f) found.set(t, f); };
    add(q, 1);
    for (const s of synOf.get(q) || []) add(s, 0.8);
    const isNum = /\d/.test(q);
    if (q.length >= 2) for (const t of vocab) if (t !== q && t.startsWith(q)) add(t, isNum ? 0.9 : (isLast ? 0.85 : 0.6));
    if (!isNum && q.length >= 4) {
      const max = q.length >= 8 ? 2 : 1;
      for (const t of vocab) if (Math.abs(t.length - q.length) <= max && t[0] === q[0]) {
        const dist = lev(q, t, max);
        if (dist > 0 && dist <= max) add(t, dist === 1 ? 0.55 : 0.4);
      }
    }
    return found;
  }

  function search(raw) {
    raw = rephrase(raw);
    let qs = words(raw).map(stem);
    const content = qs.filter(t => !STOP.has(t));
    if (content.length) qs = content;
    qs = [...new Set(qs)];
    if (!qs.length) return { hits: [], terms: new Set(), partial: false };
    const per = qs.map((q, k) => expand(q, k === qs.length - 1));
    const score = new Map(), cover = new Map(), matched = new Set();
    per.forEach(found => {
      const best = new Map();
      for (const [t, f] of found) {
        matched.add(t);
        const postings = inv.get(t), idf = Math.log(1 + N / postings.size);
        for (const [i, w] of postings) { const v = w * f * idf; if ((best.get(i) || 0) < v) best.set(i, v); }
      }
      for (const [i, v] of best) { score.set(i, (score.get(i) || 0) + v); cover.set(i, (cover.get(i) || 0) + 1); }
    });
    const phrase = fold(raw).trim();
    let ids = [...score.keys()].filter(i => cover.get(i) === qs.length);
    let partial = false;
    if (!ids.length && qs.length > 1) { partial = true; const most = Math.max(...cover.values()); ids = [...score.keys()].filter(i => cover.get(i) === most); }
    const hits = ids.map(i => {
      const d = docs[i];
      let s = score.get(i) * (BOOST[d.type] || 1);
      if (phrase.length > 3 && d.flat.includes(phrase)) s *= 1.6;
      if (fold(d.title).startsWith(phrase)) s *= 1.3;
      if (d.sort) s *= 1 + 0.25 * Math.max(0, 1 - (newest - d.sort) / 365);   // gently prefer recent meetings (sort = day number)
      return { d, s };
    }).sort((a, b) => b.s - a.s);
    return { hits, terms: matched, partial };
  }

  function didYouMean(raw) {
    const fixed = words(raw).map(w => {
      const t = stem(w); if (inv.has(t) || STOP.has(t) || t.length < 4) return w;
      let best = null, bd = 3;
      for (const v of vocab) if (Math.abs(v.length - t.length) <= 2) { const dd = lev(t, v, 2); if (dd < bd) { bd = dd; best = v; } }
      return best || w;
    }).join(' ');
    return fixed !== fold(raw).trim() ? fixed : null;
  }

  // ---------- display ----------
  const esc = s => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  function mark(text, matched) {
    const words_ = t => t.replace(/[A-Za-z0-9#][A-Za-z0-9#'’-]*/g, w => {
      const parts = words(w).map(stem);
      return parts.some(p => matched.has(p)) ? `<mark>${w}</mark>` : w;
    });
    if (!ZH) return words_(esc(text));
    // Chinese page: English words as above, plus Chinese characters covered by a matched pair or single character
    return esc(text).split(/([\u3400-\u9fff]+)/).map((part, k) => {
      if (k % 2 === 0) return words_(part);
      let o = '';
      for (let i = 0; i < part.length; i++) {
        const hit = matched.has(part.slice(i, i + 2)) || (i > 0 && matched.has(part.slice(i - 1, i + 1))) || matched.has(part[i]);
        o += hit ? `<mark>${part[i]}</mark>` : part[i];
      }
      return o.replace(/<\/mark><mark>/g, '');
    }).join('');
  }

  function snippet(text, matched, len = 190) {
    if (text.length <= len) return mark(text, matched);
    const lower = fold(text); let at = -1;
    for (const t of matched) { const k = lower.indexOf(t); if (k >= 0 && (at < 0 || k < at)) at = k; }
    let start = Math.max(0, (at < 0 ? 0 : at) - 50);
    if (start > 0) start = text.indexOf(' ', start) + 1;
    const cut = text.slice(start, start + len);
    return (start > 0 ? '… ' : '') + mark(cut.slice(0, cut.lastIndexOf(' ') > len * 0.7 ? cut.lastIndexOf(' ') : len), matched) + ' …';
  }

  let group = 'all', last = { hits: [] }, active = -1;
  function render() {
    const raw = input.value;
    const q = raw.trim();
    const url = new URL(location); q ? url.searchParams.set('q', q) : url.searchParams.delete('q'); history.replaceState(null, '', url);
    intro.hidden = !!q;
    if (q.length < 2) { list.innerHTML = ''; chipsBox.hidden = true; status.textContent = ''; return; }
    last = search(q);
    const counts = { all: last.hits.length, meetings: 0, projects: 0, spending: 0 };
    for (const h of last.hits) counts[GROUP_OF[h.d.type]]++;
    if (group !== 'all' && !counts[group]) group = 'all';
    chipsBox.hidden = !last.hits.length;
    chipsBox.innerHTML = GROUPS.filter(([k]) => k === 'all' || counts[k]).map(([k, n]) =>
      `<button type="button" class="chip${k === group ? ' on' : ''}" data-g="${k}">${n} <b>${counts[k]}</b></button>`).join('');
    const shown = last.hits.filter(h => group === 'all' || GROUP_OF[h.d.type] === group).slice(0, 40);
    active = -1;
    if (!shown.length) {
      const dym = didYouMean(q);
      list.innerHTML = ZH
        ? `<li class="none">没有找到“${esc(q)}”的结果。` + (dym ? `您是不是要找 <button type="button" class="dym">${esc(dym)}</button>？` : '请尝试更少或不同的字词。') + '</li>'
        : `<li class="none">No results for “${esc(q)}”.` +
          (dym ? ` Did you mean <button type="button" class="dym">${esc(dym)}</button>?` : ' Try fewer or different words.') + '</li>';
      status.textContent = ZH ? '没有结果' : 'No results';
      const b = list.querySelector('.dym'); if (b) b.onclick = () => { input.value = b.textContent; render(); input.focus(); };
      return;
    }
    status.textContent = ZH ? (last.partial ? '没有结果包含所有字词。最接近的结果：' : '') + `${last.hits.length} 个结果`
                            : (last.partial ? 'No result has every word. Closest matches: ' : '') + `${last.hits.length} result${last.hits.length === 1 ? '' : 's'}`;
    list.innerHTML = shown.map((h, k) => {
      const d = h.d;
      return `<li><a class="res t-${d.type}" id="r${k}" href="${d.url}">` +
        `<span class="rmeta"><span class="rtype">${TYPES[d.type]}</span>${d.date ? `<span>${esc(d.date)}</span>` : ''}${d.meta && d.type !== 'decision' && d.type !== 'vote' && d.type !== 'also' ? `<span>${mark(d.meta, last.terms)}</span>` : ''}</span>` +
        `<span class="rtitle">${snippet(d.title, last.terms, 150)}</span>` +
        (d.text ? `<span class="rtext">${snippet(d.text, last.terms)}</span>` : '') + '</a></li>';
    }).join('');
  }
  function move(k) {
    const items = [...list.querySelectorAll('a.res')];
    if (!items.length) return;
    active = Math.max(-1, Math.min(items.length - 1, active + k));
    items.forEach((a, i) => a.classList.toggle('active', i === active));
    if (active >= 0) items[active].scrollIntoView({ block: 'nearest' });
  }

  let timer;
  input.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(render, 60); });
  input.addEventListener('keydown', ev => {
    if (ev.key === 'ArrowDown') { ev.preventDefault(); move(1); }
    else if (ev.key === 'ArrowUp') { ev.preventDefault(); move(-1); }
    else if (ev.key === 'Enter') {
      const a = list.querySelector('a.res.active') || list.querySelector('a.res');
      if (a) { ev.preventDefault(); location.href = a.href; }
    } else if (ev.key === 'Escape') { input.value = ''; render(); }
  });
  chipsBox.addEventListener('click', ev => { const b = ev.target.closest('.chip'); if (b) { group = b.dataset.g; render(); } });
  document.querySelectorAll('.try').forEach(b => b.addEventListener('click', () => { input.value = b.textContent; render(); input.focus(); }));

  fetch(document.getElementById('searchapp').dataset.src).then(r => r.json()).then(data => {
    build(data);
    const q0 = new URL(location).searchParams.get('q');
    if (q0) input.value = q0;
    input.disabled = false; input.placeholder = ZH ? '搜索会议、表决、项目、供应商…' : (innerWidth < 560 ? 'Search everything…' : 'Search meetings, votes, projects, suppliers…'); input.focus();
    render();
  }).catch(() => { status.textContent = ZH ? '搜索无法加载，请刷新页面。' : 'Search couldn’t load. Please refresh the page.'; });
})();
