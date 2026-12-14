// Insights: month-over-month summary. Reads the last six periods and draws everything with plain DOM/SVG.
export function createInsights(h){
  const { $, fmt, kc, CATS, catOf, loadRange, cycleStart, getBudget } = h;
  const DAY = 86400000, NS = 'http://www.w3.org/2000/svg';
  const money = new Intl.NumberFormat('en-CA', { style: 'currency', currency: 'CAD', maximumFractionDigits: 0 });
  const m0 = n => money.format(Math.round(n));
  const tickFmt = v => v >= 10000 ? '$' + Math.round(v / 1000) + 'K' : m0(v);
  const short = d => d.toLocaleDateString('en-CA', { month: 'short', day: 'numeric' });
  const range = p => `${short(p.start)} – ${short(new Date(p.end.getTime() - DAY))}`;
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
  const sum = list => list.reduce((s, x) => s + x.amt, 0);

  let periods = [], sel = 5, cat = '', asTable = false, status = 'idle';

  $('insCat').innerHTML = '<option value="">All categories</option>' + CATS.map(c => `<option value="${c}">${c}</option>`).join('');

  function buildPeriods(){
    const now = new Date();
    let y = now.getFullYear(), m = now.getMonth();
    if (now < cycleStart(y, m)) m--;
    periods = [];
    for (let i = 5; i >= 0; i--) periods.push({ start: cycleStart(y, m - i), end: cycleStart(y, m - i + 1), tx: [] });
  }
  const isCurrent = p => { const n = Date.now(); return n >= p.start.getTime() && n < p.end.getTime(); };
  const inCat = x => !cat || catOf(x) === cat;
  const totalWith = (p, pred) => sum(p.tx.filter(pred));
  // While a period is still running, compare it with the same stretch of the one before, not its full length.
  function prevSlice(cur, prev){
    if (!prev) return [];
    if (!isCurrent(cur)) return prev.tx;
    const upTo = Date.now() - cur.start.getTime();
    return prev.tx.filter(x => x.t - prev.start.getTime() <= upTo);
  }
  // Straight-line estimate of where the running period will end up. Too early (under 3 days) to say.
  function projWith(p, pred){
    if (!isCurrent(p)) return null;
    const elapsed = (Date.now() - p.start.getTime()) / DAY, days = (p.end - p.start) / DAY;
    return elapsed < 3 ? null : totalWith(p, pred) / elapsed * days;
  }

  async function open(){
    buildPeriods(); sel = 5; cat = ''; asTable = false; status = 'loading';
    $('insCat').value = '';
    $('insights').showModal();
    render();
    try {
      const rows = await loadRange(periods[0].start.getTime(), periods[5].end.getTime());
      rows.forEach(x => { const p = periods.find(q => x.t >= q.start.getTime() && x.t < q.end.getTime()); if (p) p.tx.push(x); });
      status = 'ready';
    } catch { status = 'error'; }
    render();
  }

  /* ---------- Takeaways (always about everything, not the filter) ---------- */
  function takeaways(){
    const all = () => true, out = [];
    const cur = periods[sel], prev = sel > 0 ? periods[sel - 1] : null;
    const curT = totalWith(cur, all), prevT = prev ? totalWith(prev, all) : 0, proj = projWith(cur, all);
    out.push(isCurrent(cur)
      ? `${m0(curT)} spent so far this period${proj ? `, on pace for about ${m0(proj)}` : ''}.`
      : `${range(cur)} came to ${m0(curT)}.`);
    if (prev && prevT > 0 && (proj || !isCurrent(cur))) {
      const d = (proj || curT) - prevT;
      if (Math.abs(d) >= 1) out.push(proj
        ? `That is ${m0(Math.abs(d))} ${d > 0 ? 'more' : 'less'} than last period's ${m0(prevT)}.`
        : `${m0(Math.abs(d))} ${d > 0 ? 'more' : 'less'} than the period before (${m0(prevT)}).`);
    }
    const budget = getBudget();
    if (budget > 0) {
      const base = proj || curT, d = base - budget;
      out.push(isCurrent(cur) && proj
        ? (d > 0 ? `That would put you ${m0(d)} over your ${m0(budget)} budget.` : `That would leave you ${m0(-d)} under your ${m0(budget)} budget.`)
        : (d > 0 ? `${m0(d)} over your ${m0(budget)} budget.` : `${m0(-d)} under your ${m0(budget)} budget.`));
    }
    if (prev) {
      const by = list => { const m = {}; list.forEach(x => { const c = catOf(x); m[c] = (m[c] || 0) + x.amt; }); return m; };
      const a = by(cur.tx), b = by(prevSlice(cur, prev));
      let best = null;
      Object.keys(a).forEach(c => { const d = a[c] - (b[c] || 0); if (d >= 20 && (!best || d > best.d)) best = { c, d }; });
      if (best) out.push(`${best.c} rose the most: up ${m0(best.d)} from ${isCurrent(cur) ? 'the same point in' : ''} the period before.`.replace('from  the', 'from the'));
    }
    const rec = findRecurring(all);
    if (rec.length) out.push(`About ${m0(sum(rec.map(r => ({ amt: r.amt }))))} repeats every period (${rec.length} ${rec.length === 1 ? 'charge' : 'charges'}, listed below).`);
    return out;
  }

  function findRecurring(pred){
    const m = new Map();
    periods.forEach((p, i) => p.tx.filter(pred).forEach(x => {
      const k = x.merchant.toLowerCase();
      let r = m.get(k); if (!r) { r = { key: k, name: x.merchant, per: new Map(), cnt: new Map(), cards: new Map() }; m.set(k, r); }
      r.cards.set(x.card || '', (r.cards.get(x.card || '') || 0) + 1);
      r.per.set(i, Math.max(r.per.get(i) || 0, x.amt));
      r.cnt.set(i, (r.cnt.get(i) || 0) + 1);
    }));
    const out = [];
    m.forEach(r => {
      if (r.per.size < 3) return;
      if (Math.max(...r.cnt.values()) > 2) return;   // a standing charge bills once a period, not every few days
      const vals = [...r.per.values()].sort((a, b) => a - b), med = vals[Math.floor(vals.length / 2)];
      if ((vals[vals.length - 1] - vals[0]) / med > 0.15) return;   // amounts too different to be a standing charge
      const card = [...r.cards.entries()].sort((a, b) => b[1] - a[1])[0][0];
      out.push({ name: r.name, amt: med, n: r.per.size, card, match: r.key });
    });
    return out.sort((a, b) => b.amt - a.amt).slice(0, 6);
  }

  /* ---------- Tooltip (one per chart, built with textContent) ---------- */
  function makeTip(wrap){
    let tip = wrap.querySelector('.tip');
    if (!tip) { tip = el('div', 'tip'); tip.hidden = true; tip.setAttribute('role', 'status'); wrap.append(tip); }
    return {
      show(cx, lines){
        tip.replaceChildren();
        lines.forEach(l => { const r = el('div', 'tl'); if (l.key) r.append(el('i', 'key ' + l.key)); r.append(el('span', l.strong ? 'val' : 'lab', l.text)); tip.append(r); });
        tip.hidden = false;
        const w = wrap.clientWidth, tw = tip.offsetWidth;
        tip.style.left = Math.max(2, Math.min(w - tw - 2, cx - tw / 2)) + 'px';
      },
      hide(){ tip.hidden = true; }
    };
  }

  /* ---------- Period columns ---------- */
  const barTip = makeTip($('insBarsWrap'));
  function renderBars(){
    const box = $('insBars'); box.replaceChildren();
    box.className = 'bars' + (cat ? ' ' + kc(cat) : '');
    const vals = periods.map(p => totalWith(p, inCat)), projs = periods.map(p => projWith(p, inCat));
    const max = Math.max(1, ...vals, ...projs.map(v => v || 0)), H = 140;
    periods.forEach((p, i) => {
      const b = el('button', 'bar' + (i === sel ? ' on' : '')); b.type = 'button'; b.dataset.i = i;
      b.setAttribute('aria-pressed', String(i === sel));
      b.setAttribute('aria-label', `${range(p)}: ${fmt(vals[i])}${projs[i] ? `, on pace for about ${fmt(projs[i])}` : ''}`);
      const top = Math.max(vals[i], projs[i] || 0);
      const stk = el('span', 'stk');
      stk.style.height = (top > 0 ? Math.max(3, Math.round(top / max * H)) : 0) + 'px';
      if (projs[i] && projs[i] > vals[i]) { const pr = el('i', 'proj'); pr.style.flex = (projs[i] - vals[i]) + ' 1 0'; stk.append(pr); }
      if (vals[i] > 0) { const ac = el('i', 'act'); ac.style.flex = vals[i] + ' 1 0'; stk.append(ac); }
      b.append(el('span', 'cap', i === sel ? m0(vals[i]) : ''), stk, el('span', 'xl', short(p.start)));
      const tipLines = () => [{ text: range(p) }, { strong: true, text: fmt(vals[i]) }].concat(projs[i] ? [{ text: `On pace for about ${fmt(projs[i])}` }] : []);
      const showT = () => barTip.show(b.offsetLeft + b.offsetWidth / 2, tipLines());
      b.addEventListener('pointerenter', showT); b.addEventListener('focus', showT);
      b.addEventListener('pointerleave', barTip.hide); b.addEventListener('blur', barTip.hide);
      box.append(b);
    });
  }

  function renderTable(){
    const box = $('insTable'); box.replaceChildren();
    const t = el('table', 'tbl'), head = el('tr');
    ['Period', 'Spent', 'Change'].forEach(x => head.append(el('th', null, x)));
    t.append(head);
    periods.forEach((p, i) => {
      const v = totalWith(p, inCat), pv = i ? totalWith(periods[i - 1], inCat) : null, r = el('tr');
      r.append(el('td', null, range(p)), el('td', 'num', fmt(v)), el('td', 'num', isCurrent(p) ? 'In progress' : pv == null || (!pv && !v) ? '–' : (v - pv >= 0 ? '+' : '−') + fmt(Math.abs(v - pv))));
      t.append(r);
    });
    box.append(t);
  }

  /* ---------- Pace through the period (cumulative, selected vs the one before) ---------- */
  function cum(p, upToToday){
    const days = Math.round((p.end - p.start) / DAY);
    const lim = upToToday ? Math.min(days, Math.floor((Date.now() - p.start.getTime()) / DAY) + 1) : days;
    const arr = new Array(Math.max(0, lim)).fill(0);
    p.tx.filter(inCat).forEach(x => { const d = Math.min(days - 1, Math.floor((x.t - p.start.getTime()) / DAY)); if (d >= 0 && d < lim) arr[d] += x.amt; });
    for (let i = 1; i < arr.length; i++) arr[i] += arr[i - 1];
    return arr;
  }
  const niceMax = v => { const pw = Math.pow(10, Math.floor(Math.log10(v))), n = v / pw; return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10) * pw; };

  function renderPace(){
    const box = $('insPace'), legend = $('insLegend');
    box.replaceChildren(); legend.replaceChildren();
    const cur = periods[sel], prev = sel > 0 ? periods[sel - 1] : null;
    const a = cum(cur, isCurrent(cur)), b = prev ? cum(prev, false) : null;
    const endA = a.length ? a[a.length - 1] : 0, endB = b && b.length ? b[b.length - 1] : 0;
    if (!endA && !endB) { box.append(el('p', 'empty-note', 'Nothing to chart for this selection yet.')); return; }
    if (b) {
      [['cur', `From ${short(cur.start)}`], ['prev', `From ${short(prev.start)}`]].forEach(([k, name]) => {
        const s = el('span', 'lg'); s.append(el('i', 'key ' + k), el('span', null, name)); legend.append(s);
      });
    }
    const N = Math.max(a.length, b ? b.length : 0), nm = niceMax(Math.max(endA, endB));
    const W = Math.max(260, box.clientWidth || 340), Ht = 170, pl = 46, pr = 14, pt = 12, pb = 24;
    const x = d => pl + (N <= 1 ? 0 : d / (N - 1) * (W - pl - pr));
    const y = v => pt + (1 - v / nm) * (Ht - pt - pb);
    const svg = document.createElementNS(NS, 'svg');
    [['width', W], ['height', Ht], ['viewBox', `0 0 ${W} ${Ht}`], ['role', 'img'],
     ['aria-label', `Running total through the period: ${fmt(endA)} so far${b ? `, against ${fmt(endB)} by the end of the period before` : ''}.`]].forEach(([k, v]) => svg.setAttribute(k, v));
    const add = (tag, attrs, text) => { const e = document.createElementNS(NS, tag); for (const k in attrs) e.setAttribute(k, attrs[k]); if (text != null) e.textContent = text; svg.append(e); return e; };
    [0, nm / 2, nm].forEach(v => { add('line', { x1: pl, x2: W - pr, y1: y(v), y2: y(v), class: v === 0 ? 'axis' : 'grid' }); add('text', { x: pl - 8, y: y(v) + 4, class: 'tick', 'text-anchor': 'end' }, tickFmt(v)); });
    add('text', { x: pl, y: Ht - 6, class: 'tick', 'text-anchor': 'start' }, short(cur.start));
    add('text', { x: W - pr, y: Ht - 6, class: 'tick', 'text-anchor': 'end' }, short(new Date(cur.end.getTime() - DAY)));
    const path = arr => arr.map((v, i) => (i ? 'L' : 'M') + x(i).toFixed(1) + ' ' + y(v).toFixed(1)).join('');
    if (b && b.length) add('path', { d: path(b), class: 'ln prev' });
    if (a.length) add('path', { d: path(a), class: 'ln cur' });
    if (b && b.length) add('circle', { cx: x(b.length - 1), cy: y(endB), r: 4, class: 'dot prev' });
    if (a.length) add('circle', { cx: x(a.length - 1), cy: y(endA), r: 4, class: 'dot cur' });
    const xh = add('line', { class: 'xh', y1: pt, y2: Ht - pb, x1: 0, x2: 0, visibility: 'hidden' });
    const hovA = add('circle', { r: 4, class: 'dot cur', visibility: 'hidden' }), hovB = add('circle', { r: 4, class: 'dot prev', visibility: 'hidden' });
    const hit = add('rect', { x: pl, y: pt, width: W - pl - pr, height: Ht - pt - pb, fill: 'transparent', class: 'hit', tabindex: 0 });
    box.append(svg);
    const tip = makeTip(box);
    let idx = Math.max(0, a.length - 1);
    const show = d => {
      idx = Math.max(0, Math.min(N - 1, d));
      const cx = x(idx), lines = [{ text: `${short(new Date(cur.start.getTime() + idx * DAY))}, day ${idx + 1}` }];
      xh.setAttribute('x1', cx); xh.setAttribute('x2', cx); xh.setAttribute('visibility', 'visible');
      if (idx < a.length) { hovA.setAttribute('cx', cx); hovA.setAttribute('cy', y(a[idx])); hovA.setAttribute('visibility', 'visible'); lines.push({ key: 'cur', strong: true, text: fmt(a[idx]) }); } else hovA.setAttribute('visibility', 'hidden');
      if (b && idx < b.length) { hovB.setAttribute('cx', cx); hovB.setAttribute('cy', y(b[idx])); hovB.setAttribute('visibility', 'visible'); lines.push({ key: 'prev', strong: true, text: fmt(b[idx]) }); } else hovB.setAttribute('visibility', 'hidden');
      tip.show(cx, lines);
    };
    const hide = () => { [xh, hovA, hovB].forEach(e => e.setAttribute('visibility', 'hidden')); tip.hide(); };
    const fromPointer = e => { const r = svg.getBoundingClientRect(); return Math.round(((e.clientX - r.left) * (W / r.width) - pl) / (W - pl - pr) * (N - 1)); };
    hit.addEventListener('pointermove', e => show(fromPointer(e)));
    hit.addEventListener('pointerdown', e => show(fromPointer(e)));
    hit.addEventListener('pointerleave', hide);
    hit.addEventListener('focus', () => show(idx));
    hit.addEventListener('blur', hide);
    hit.addEventListener('keydown', e => { if (e.key === 'ArrowLeft') { e.preventDefault(); show(idx - 1); } if (e.key === 'ArrowRight') { e.preventDefault(); show(idx + 1); } });
  }

  /* ---------- Categories, merchants, repeating charges ---------- */
  function rowBar(share, k){ const t = el('span', 'mini ' + (k || '')), f = el('i'); f.style.width = Math.max(2, share * 100) + '%'; t.append(f); return t; }

  function renderCats(){
    const box = $('insCats'); box.replaceChildren();
    const cur = periods[sel], prev = sel > 0 ? periods[sel - 1] : null;
    const by = list => { const m = {}; list.forEach(x => { const c = catOf(x); m[c] = (m[c] || 0) + x.amt; }); return m; };
    const a = by(cur.tx), b = by(prevSlice(cur, prev));
    $('insCatsHint').textContent = `Change from ${isCurrent(cur) ? 'the same point in ' : ''}the period before. Tap one to focus the charts on it.`;
    const names = [...new Set([...Object.keys(a), ...Object.keys(b)])].sort((p, q) => (a[q] || 0) - (a[p] || 0));
    if (!names.length) { box.append(el('p', 'empty-note', 'No spending in this period.')); return; }
    const top = Math.max(1, ...names.map(n => a[n] || 0));
    names.forEach(n => {
      const r = el('button', 'irow ' + kc(n)); r.type = 'button'; r.dataset.cat = n; r.setAttribute('aria-pressed', String(cat === n));
      const mid = el('span', 'mid'); mid.append(el('span', 'nm', n), rowBar((a[n] || 0) / top, kc(n)));
      const right = el('span', 'rt'); right.append(el('span', 'amt', fmt(a[n] || 0)));
      if (prev) {
        const d = (a[n] || 0) - (b[n] || 0), dl = el('span', 'delta', Math.abs(d) < 1 ? 'No change' : `${d > 0 ? '▲' : '▼'} ${fmt(Math.abs(d))}`);
        dl.setAttribute('aria-label', Math.abs(d) < 1 ? 'No change from the period before' : `${d > 0 ? 'Up' : 'Down'} ${fmt(Math.abs(d))} from the period before`);
        right.append(dl);
      }
      r.append(el('span', 'dot'), mid, right);
      box.append(r);
    });
  }

  function renderMerchants(){
    const box = $('insMerchants'); box.replaceChildren();
    const m = new Map();
    periods[sel].tx.filter(inCat).forEach(x => { const k = x.merchant.toLowerCase(), r = m.get(k) || { name: x.merchant, total: 0, n: 0 }; r.total += x.amt; r.n++; m.set(k, r); });
    const list = [...m.values()].sort((p, q) => q.total - p.total).slice(0, 6);
    if (!list.length) { box.append(el('p', 'empty-note', 'No purchases for this selection.')); return; }
    const top = list[0].total;
    list.forEach(r => {
      const row = el('div', 'irow plain'), mid = el('span', 'mid'), right = el('span', 'rt');
      mid.append(el('span', 'nm', r.name), rowBar(r.total / top, ''));
      right.append(el('span', 'amt', fmt(r.total)), el('span', 'delta', `${r.n} ${r.n === 1 ? 'purchase' : 'purchases'}`));
      row.append(mid, right); box.append(row);
    });
  }

  function renderRecurring(){
    const box = $('insRecurring'); box.replaceChildren();
    const list = findRecurring(inCat);
    if (!list.length) { box.append(el('p', 'empty-note', 'Nothing yet. A charge shows here once the same merchant bills about the same amount in three or more periods.')); return; }
    list.forEach(r => {
      const row = el('div', 'irow plain'), mid = el('span', 'mid'), right = el('span', 'rt');
      mid.append(el('span', 'nm', r.name), el('span', 'sub2', `Seen in ${r.n} of the last 6 periods${r.card ? ', on ' + r.card : ''}`));
      if (h.addBill) {
        const b = el('button', 'textbtn addbill', 'Add as monthly bill'); b.type = 'button';
        b.onclick = async () => {
          b.disabled = true;
          try {
            const res = await h.addBill({ name: r.name, amt: r.amt, card: r.card, match: r.match });
            b.textContent = res === 'exists' ? 'Already in Bills' : 'Added to Bills';
          } catch { b.disabled = false; b.textContent = 'Could not add. Try again'; }
        };
        mid.append(b);
      }
      right.append(el('span', 'amt', fmt(r.amt)), el('span', 'delta', 'each period'));
      row.append(mid, right); box.append(row);
    });
  }

  /* ---------- Whole view ---------- */
  function render(){
    const list = $('insSummary'); list.replaceChildren();
    if (status === 'loading') { list.append(el('li', null, 'Loading your history…')); }
    else if (status === 'error') { list.append(el('li', null, 'Could not load your history. Check your connection and try again.')); }
    else takeaways().forEach(t => list.append(el('li', null, t)));
    const ready = status === 'ready';
    $('insTable').hidden = !asTable; $('insBarsWrap').hidden = asTable;
    $('insTableBtn').textContent = asTable ? 'View as chart' : 'View as table';
    $('insBody').classList.toggle('dim', !ready);
    renderBars();
    if (asTable) renderTable();
    renderPace(); renderCats(); renderMerchants(); renderRecurring();
  }

  /* ---------- Wiring ---------- */
  $('insBars').addEventListener('click', e => { const b = e.target.closest('.bar'); if (!b) return; sel = +b.dataset.i; render(); });
  $('insCats').addEventListener('click', e => { const r = e.target.closest('[data-cat]'); if (!r) return; cat = cat === r.dataset.cat ? '' : r.dataset.cat; $('insCat').value = cat; render(); });
  $('insCat').onchange = () => { cat = $('insCat').value; render(); };
  $('insTableBtn').onclick = () => { asTable = !asTable; render(); };
  $('closeInsights').onclick = () => $('insights').close();
  $('insights').addEventListener('click', e => { if (e.target === $('insights')) $('insights').close(); });
  window.addEventListener('resize', () => { if ($('insights').open && status === 'ready') renderPace(); });

  return { open };
}
