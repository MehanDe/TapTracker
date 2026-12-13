import { initializeApp } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js";
import { getAuth, onAuthStateChanged } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js";
import { initializeFirestore, persistentLocalCache, collection, doc, setDoc, getDoc, deleteDoc, onSnapshot, query, where, writeBatch } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";
import { firebaseConfig } from "../firebase-config.js";

const $ = id => document.getElementById(id);
const fmt = n => new Intl.NumberFormat('en-CA', { style: 'currency', currency: 'CAD' }).format(n);
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const r2 = n => Math.round(n * 100) / 100;
const DAY = 86400000;
function flash(msg, err){ const f = $('flash'); f.textContent = msg; f.className = 'toast' + (err ? ' err' : ''); f.hidden = false; clearTimeout(flash.t); flash.t = setTimeout(() => f.hidden = true, 4500); }

const shortDate = d => d.toLocaleDateString('en-CA', { month: 'short', day: 'numeric' });
const longDate = d => d.toLocaleDateString('en-CA', { month: 'short', day: 'numeric', year: 'numeric' });
const monthYear = d => d.toLocaleDateString('en-CA', { month: 'short', year: 'numeric' });
const ymd = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const fromYmd = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d, 12).getTime(); };
const startOfToday = () => { const d = new Date(); d.setHours(0, 0, 0, 0); return d; };

/* ---------- Firebase ---------- */
const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
let db;
try { db = initializeFirestore(app, { localCache: persistentLocalCache() }); }
catch { const m = await import("https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js"); db = m.getFirestore(app); }

let uid = null, plans = [], pays = [], fees = [], monthTx = [], cards = [], defaultCard = '', cycleDay = 23;
let unsubPlans = null, unsubPays = null, unsubFees = null, unsubTx = null;
let editingId = null, editingFee = null, payFor = null, openId = null, tab = 'plans';

const userDoc = () => doc(db, 'users', uid);
const plansCol = () => collection(db, 'users', uid, 'plans');
const payCol = () => collection(db, 'users', uid, 'pay');
const feeCol = () => collection(db, 'users', uid, 'fees');

onAuthStateChanged(auth, async user => {
  if (user) {
    uid = user.uid;
    $('needSignin').hidden = true; $('app').hidden = false; $('fab').hidden = false;
    try {
      const s = await getDoc(userDoc());
      const d = s.exists() ? s.data() : {};
      cards = Array.isArray(d.cards) ? d.cards : [];
      defaultCard = d.defaultCard || '';
      cycleDay = d.cycleDay || 23;
    } catch {}
    subscribe();
    setTab(location.hash === '#statements' ? 'statements' : location.hash === '#fees' ? 'fees' : 'plans');
  } else {
    uid = null; plans = []; pays = []; fees = []; monthTx = [];
    for (const u of [unsubPlans, unsubPays, unsubFees, unsubTx]) if (u) u();
    unsubPlans = unsubPays = unsubFees = unsubTx = null;
    for (const id of ['planSheet', 'paySheet', 'detail', 'feeSheet']) if ($(id).open) $(id).close();
    $('app').hidden = true; $('fab').hidden = true; $('needSignin').hidden = false;
  }
});

function subscribe(){
  for (const u of [unsubPlans, unsubPays, unsubFees, unsubTx]) if (u) u();
  const onErr = e => { $('status').textContent = 'Offline'; flash(e.message, true); };
  unsubPlans = onSnapshot(plansCol(), snap => {
    plans = snap.docs.map(d => ({ id: d.id, ...d.data() }));
    $('status').textContent = snap.metadata.fromCache ? 'Offline copy' : '';
    render();
  }, onErr);
  unsubPays = onSnapshot(payCol(), snap => {
    pays = snap.docs.map(d => ({ id: d.id, ...d.data() }));
    render();
  }, onErr);
  unsubFees = onSnapshot(feeCol(), snap => {
    fees = snap.docs.map(d => ({ id: d.id, ...d.data() }));
    render();
  }, onErr);
  // Only this billing period's purchases are needed for the expected statements.
  const [ps, pe] = currentPeriod();
  unsubTx = onSnapshot(query(collection(db, 'users', uid, 'tx'), where('t', '>=', ps.getTime()), where('t', '<', pe.getTime())), snap => {
    monthTx = snap.docs.map(d => d.data());
    render();
  }, onErr);
}

/* ---------- Billing period (same rule as the spending page) ---------- */
const lastDayOf = (y, m) => new Date(y, m + 1, 0).getDate();
const cycleStart = (y, m) => new Date(y, m, Math.min(cycleDay, lastDayOf(y, m)));
function currentPeriod(){
  const n = new Date(); let m = n.getMonth();
  if (n < cycleStart(n.getFullYear(), m)) m--;
  return [cycleStart(n.getFullYear(), m), cycleStart(n.getFullYear(), m + 1)];
}

/* ---------- Numbers ---------- */
function nextDue(p){
  if (!p.dueDay) return null;
  const t = startOfToday();
  let d = new Date(t.getFullYear(), t.getMonth(), p.dueDay);
  if (d < t) d = new Date(t.getFullYear(), t.getMonth() + 1, p.dueDay);
  return d;
}
function stat(p){
  const mine = pays.filter(x => x.plan === p.id);
  const paidSince = mine.reduce((s, x) => s + x.amt, 0);
  const left = Math.max(0, r2(p.left0 - paidSince));
  const done = left < 0.005;
  const paid = Math.min(p.total, Math.max(0, r2(p.total - left)));
  const share = p.total > 0 ? paid / p.total : 0;
  const lastPay = mine.reduce((m, x) => Math.max(m, x.t), 0);
  const perMonth = Math.min(p.monthly || 0, left);
  const n = !done && p.monthly > 0 ? Math.ceil(left / p.monthly - 1e-9) : null;

  // A payment made in the three weeks before a due date counts as paying that date.
  let due = nextDue(p), paidForDue = false;
  if (due && lastPay && lastPay >= due.getTime() - 20 * DAY) {
    paidForDue = true;
    due = new Date(due.getFullYear(), due.getMonth() + 1, p.dueDay);
  }
  const days = due ? Math.round((due - startOfToday()) / DAY) : null;
  let finish = null;
  if (n) {
    const base = due || startOfToday();
    finish = due ? new Date(base.getFullYear(), base.getMonth() + n - 1, base.getDate()) : new Date(base.getFullYear(), base.getMonth() + n, base.getDate());
  }
  return { mine, left, done, paid, share, perMonth, n, due, days, paidForDue, finish, lastPay };
}

function dueText(p, s){
  if (s.done || !s.due) return '';
  const d = shortDate(s.due);
  const lead = s.paidForDue ? 'Paid. Next ' + d : s.days === 0 ? 'Due today' : s.days === 1 ? 'Due tomorrow' : `Due ${d}, in ${s.days} days`;
  return lead;
}

/* ---------- Render ---------- */
function planRow(p, s){
  const due = dueText(p, s);
  const urgent = !s.paidForDue && s.days != null && s.days <= 3;
  const second = [];
  if (s.n) second.push(s.n === 1 ? '1 payment left' : `${s.n} payments left`);
  return `<div class="plan" role="button" tabindex="0" data-id="${esc(p.id)}">
    <div class="ptop"><b class="pname">${esc(p.name)}</b><span class="pleft">${fmt(s.left)}</span></div>
    <div class="track"><i class="pbar" data-w="${(s.share * 100).toFixed(1)}"></i></div>
    <div class="ppaid">Paid ${fmt(s.paid)} of ${fmt(p.total)}</div>
    <div class="pbot">
      <div class="pmeta">
        ${second.length ? `<span>${esc(second.join(' · '))}</span>` : ''}
        ${due ? `<span class="${urgent ? 'urgent' : ''}">${esc(due)}</span>` : ''}
      </div>
      ${s.perMonth > 0 ? `<button class="btn small ghost quick" type="button" data-pay="${esc(p.id)}">Pay ${fmt(s.perMonth)}</button>` : `<button class="btn small ghost quick" type="button" data-pay="${esc(p.id)}">Add payment</button>`}
    </div>
  </div>`;
}

// A small colour per card so the groups are easy to tell apart.
const hueOf = name => { let h = 0; for (const c of String(name)) h = (h * 31 + c.charCodeAt(0)) >>> 0; return 'hue' + (h % 6); };

function render(){
  if (!uid) return;
  const rows = plans.map(p => ({ p, s: stat(p) }));
  const active = rows.filter(r => !r.s.done), finished = rows.filter(r => r.s.done);

  const owed = r2(active.reduce((t, r) => t + r.s.left, 0));
  const monthly = r2(active.reduce((t, r) => t + r.s.perMonth, 0));
  $('owed').textContent = fmt(owed);
  $('owedSub').textContent = active.length
    ? `${active.length} ${active.length === 1 ? 'plan' : 'plans'}${monthly ? ' · ' + fmt(monthly) + ' a month' : ''}`
    : plans.length ? 'Everything is paid off.' : 'No plans yet. Tap + to add your first one.';

  const tot = active.reduce((t, r) => t + r.p.total, 0), pd = active.reduce((t, r) => t + r.s.paid, 0);
  $('overallWrap').hidden = !active.length;
  if (active.length) {
    $('overallBar').dataset.w = tot ? (pd / tot * 100).toFixed(1) : 0;
    $('overallNote').textContent = `${fmt(pd)} paid of ${fmt(tot)} (${tot ? Math.round(pd / tot * 100) : 0}%)`;
  }

  const soon = active.filter(r => r.s.due && !r.s.paidForDue).sort((a, b) => a.s.due - b.s.due)[0];
  $('nextDue').hidden = !soon;
  if (soon) $('nextDue').textContent = `Next payment: ${soon.p.name} on ${shortDate(soon.s.due)}${soon.s.perMonth ? ' · ' + fmt(soon.s.perMonth) : ''}`;

  // Group by the card each plan is on, biggest balance first.
  const by = new Map();
  active.forEach(r => { const c = r.p.card || 'No card'; if (!by.has(c)) by.set(c, []); by.get(c).push(r); });
  const groups = [...by.entries()].map(([card, list]) => ({
    card, list: list.sort((a, b) => b.s.left - a.s.left),
    left: r2(list.reduce((t, r) => t + r.s.left, 0)), mo: r2(list.reduce((t, r) => t + r.s.perMonth, 0))
  })).sort((a, b) => b.left - a.left);
  $('groups').innerHTML = groups.map(g => `
    <div class="pl-card ${hueOf(g.card)}"><h3><i class="dot"></i>${esc(g.card)}</h3><span>${fmt(g.left)} left${g.mo ? ' · ' + fmt(g.mo) + '/mo' : ''}</span></div>
    ${g.list.map(r => planRow(r.p, r.s)).join('')}`).join('');

  $('doneBox').hidden = !finished.length;
  $('doneList').innerHTML = finished.sort((a, b) => b.s.lastPay - a.s.lastPay).map(r =>
    `<div class="plan done" role="button" tabindex="0" data-id="${esc(r.p.id)}"><div class="ptop"><b class="pname">${esc(r.p.name)}</b><span class="pleft">${fmt(r.p.total)}</span></div><div class="pmeta">${esc(r.p.card || 'No card')} · paid off</div></div>`).join('');

  // Bar widths go through the style object because the page does not allow inline style attributes.
  document.querySelectorAll('.pbar').forEach(el => { el.style.width = el.dataset.w + '%'; });
  $('overallBar').style.width = ($('overallBar').dataset.w || 0) + '%';

  renderStatements();
  renderFees();
  if (openId && $('detail').open) renderDetail();
}

function renderStatements(){
  const by = new Map();
  const get = c => { c = c || 'No card'; if (!by.has(c)) by.set(c, { card: c, taps: 0, nTaps: 0, plans: [], fees: [] }); return by.get(c); };
  monthTx.forEach(x => { const g = get(x.card); g.taps += x.amt; g.nTaps++; });
  plans.forEach(pl => { const s = stat(pl); if (!s.done && s.perMonth > 0) get(pl.card).plans.push({ name: pl.name, amt: s.perMonth }); });
  fees.forEach(f => get(f.card).fees.push({ name: f.name, amt: f.amt }));
  const sum = list => r2(list.reduce((t, x) => t + x.amt, 0));
  const rows = [...by.values()].map(g => ({ ...g, taps: r2(g.taps), planSum: sum(g.plans), feeSum: sum(g.fees) }))
    .map(g => ({ ...g, total: r2(g.taps + g.planSum + g.feeSum) }))
    .filter(g => g.total > 0).sort((a, b) => b.total - a.total);
  const [ps, pe] = currentPeriod();
  $('stTotal').textContent = fmt(r2(rows.reduce((t, g) => t + g.total, 0)));
  $('stSub').textContent = `${shortDate(ps)} to ${shortDate(new Date(pe.getTime() - DAY))}`;
  const names = list => { const n = list.map(x => x.name); return n.length > 3 ? n.slice(0, 3).join(', ') + ` and ${n.length - 3} more` : n.join(', '); };
  const line = (label, sub, amt) => `<div class="stline"><span>${esc(label)}${sub ? `<small>${esc(sub)}</small>` : ''}</span><span>${fmt(amt)}</span></div>`;
  $('stCards').innerHTML = rows.map(g => `
    <div class="stcard ${hueOf(g.card)}">
      <div class="sthead"><h3><i class="dot"></i>${esc(g.card)}</h3><b>${fmt(g.total)}</b></div>
      ${g.taps > 0 ? line('Taps so far', g.nTaps === 1 ? '1 purchase' : `${g.nTaps} purchases`, g.taps) : ''}
      ${g.plans.length ? line('Plan installments', names(g.plans), g.planSum) : ''}
      ${g.fees.length ? line('Monthly fees', names(g.fees), g.feeSum) : ''}
    </div>`).join('') || '<p class="empty-note pad">Nothing yet. Taps, plan installments and monthly fees will add up here, card by card.</p>';
  $('stNote').textContent = 'An estimate. It uses your billing period (change the start day in Settings), your monthly plan amounts and your monthly fees. Your bank closes statements on its own dates, so the real bill can differ.';
}

function renderFees(){
  const list = fees.slice().sort((a, b) => (a.card || '').localeCompare(b.card || '') || b.amt - a.amt);
  const total = r2(list.reduce((t, f) => t + f.amt, 0));
  $('feeTotal').textContent = fmt(total);
  const nCards = new Set(list.map(f => f.card || 'No card')).size;
  $('feeSub').textContent = list.length ? `${list.length} ${list.length === 1 ? 'fee' : 'fees'} on ${nCards} ${nCards === 1 ? 'card' : 'cards'}` : 'No monthly fees yet. Tap + to add one.';
  $('feeList').innerHTML = list.map(f => `<div class="plan fee ${hueOf(f.card || 'No card')}" role="button" tabindex="0" data-fee="${esc(f.id)}">
      <div class="ptop"><b class="pname">${esc(f.name)}</b><span class="pleft">${fmt(f.amt)}</span></div>
      <div class="pmeta"><span><i class="dot"></i> ${esc(f.card || 'No card')}${f.day ? ' · charged on the ' + ordinal(f.day) : ''}</span></div>
    </div>`).join('');
}
const ordinal = n => n + (n % 10 === 1 && n !== 11 ? 'st' : n % 10 === 2 && n !== 12 ? 'nd' : n % 10 === 3 && n !== 13 ? 'rd' : 'th');

function renderDetail(){
  const p = plans.find(x => x.id === openId);
  if (!p) { if ($('detail').open) $('detail').close(); return; }
  const s = stat(p);
  $('dName').textContent = p.name;
  $('dCard').textContent = p.card ? 'On ' + p.card : '';
  $('dLeft').textContent = fmt(s.left);
  $('dBar').style.width = (s.share * 100).toFixed(1) + '%';
  const bits = [`Paid ${fmt(s.paid)} of ${fmt(p.total)}`];
  if (s.done) bits.push('paid off');
  else {
    if (s.n) bits.push(s.n === 1 ? '1 payment left' : `${s.n} payments left`);
    if (s.finish) bits.push('done around ' + monthYear(s.finish));
    const d = dueText(p, s); if (d) bits.push(d);
  }
  $('dNote').textContent = bits.join(' · ');
  $('dPay').hidden = s.done;

  const before = r2(p.total - p.left0);
  const list = s.mine.slice().sort((a, b) => b.t - a.t);
  let html = list.map(x => `<div class="prow"><div class="pwho"><b>${esc(fmt(x.amt))}</b><span>${esc(longDate(new Date(x.t)))}${x.note ? ' · ' + esc(x.note) : ''}</span></div><button class="textbtn danger" type="button" data-del="${esc(x.id)}" aria-label="Delete payment of ${esc(fmt(x.amt))}">Delete</button></div>`).join('');
  if (before > 0.004) html += `<div class="prow"><div class="pwho"><b>${esc(fmt(before))}</b><span>Already paid when you added this plan</span></div></div>`;
  $('dPays').innerHTML = html || '<p class="empty-note">No payments yet.</p>';
}

/* ---------- Card picker ---------- */
function fillCards(selId, rowId, selected){
  const sel = $(selId), opts = cards.slice();
  if (selected && !opts.includes(selected)) opts.push(selected);
  sel.innerHTML = opts.map(c => `<option>${esc(c)}</option>`).join('') + '<option value="__new">New card…</option>';
  const want = selected || defaultCard || opts[0] || '__new';
  sel.value = want;
  if (sel.value !== want) sel.value = '__new';
  $(rowId).hidden = sel.value !== '__new';
}
function wireCards(selId, rowId, newId){
  $(selId).onchange = () => { $(rowId).hidden = $(selId).value !== '__new'; if (!$(rowId).hidden) $(newId).focus(); };
}
const cardFrom = (selId, newId) => { const v = $(selId).value; return v === '__new' ? $(newId).value.trim().slice(0, 60) : v; };
function rememberCard(card){
  if (card && !cards.includes(card) && cards.length < 20) {
    cards = cards.concat(card);
    if (!defaultCard) defaultCard = card;
    setDoc(userDoc(), { cards, defaultCard }, { merge: true }).catch(() => {});
  }
}
wireCards('pCard', 'pNewCardRow', 'pCardNew');
wireCards('fCard', 'fNewCardRow', 'fCardNew');

/* ---------- Add or edit a plan ---------- */
function openPlan(p){
  letGo();
  editingId = p ? p.id : null;
  $('planTitle').textContent = p ? 'Edit plan' : 'Add a payment plan';
  $('pName').value = p ? p.name : '';
  fillCards('pCard', 'pNewCardRow', p ? p.card : '');
  $('pCardNew').value = '';
  $('pTotal').value = p ? p.total : '';
  $('pLeft').value = p ? stat(p).left : '';
  $('pLeftLabel').textContent = p ? 'Still owed now' : 'Still owed today';
  $('pMonthly').value = p && p.monthly ? p.monthly : '';
  $('pDue').value = p && p.dueDay ? p.dueDay : '';
  $('planSheet').showModal();
}
$('fab').onclick = () => (tab === 'fees' ? openFee(null) : openPlan(null));
$('planCancel').onclick = () => $('planSheet').close();

$('planForm').onsubmit = async e => {
  e.preventDefault();
  const name = $('pName').value.trim().slice(0, 60);
  if (!name) return flash('Give the plan a name', true);
  const card = cardFrom('pCard', 'pCardNew');
  const total = r2(parseFloat($('pTotal').value));
  if (!(total > 0)) return flash('Enter the total amount of the plan', true);
  const leftRaw = $('pLeft').value.trim();
  const left = leftRaw === '' ? total : r2(parseFloat(leftRaw));
  if (!(left >= 0)) return flash('Still owed must be zero or more', true);
  if (left > total) return flash('Still owed cannot be more than the total', true);
  const monthly = $('pMonthly').value.trim() === '' ? 0 : r2(parseFloat($('pMonthly').value));
  if (!(monthly >= 0)) return flash('Monthly payment must be zero or more', true);
  const dueRaw = $('pDue').value.trim();
  const dueDay = dueRaw === '' ? null : parseInt(dueRaw, 10);
  if (dueDay != null && !(dueDay >= 1 && dueDay <= 28)) return flash('Due day must be between 1 and 28', true);

  const old = editingId ? plans.find(x => x.id === editingId) : null;
  // The stored "left0" is what was owed before any payment logged here, so changing "still owed now"
  // keeps every logged payment intact.
  const paidSince = old ? stat(old).mine.reduce((t, x) => t + x.amt, 0) : 0;
  const data = { name, card, total, left0: r2(left + paidSince), monthly, t: old ? old.t : Date.now() };
  if (dueDay != null) data.dueDay = dueDay;

  try {
    const ref = old ? doc(db, 'users', uid, 'plans', old.id) : doc(plansCol());
    await setDoc(ref, data);
    rememberCard(card);
    $('planSheet').close();
    flash(old ? 'Plan updated' : 'Plan added');
  } catch (err) { flash(err.message, true); }
};

/* ---------- Record a payment ---------- */
const letGo = () => { const a = document.activeElement; if (a && a !== document.body) a.blur(); };
function openPay(id){
  const p = plans.find(x => x.id === id); if (!p) return;
  const s = stat(p);
  payFor = id;
  letGo();
  $('payTitle').textContent = 'Payment on ' + p.name;
  $('yAmt').value = s.perMonth > 0 ? s.perMonth : s.left;
  $('yDate').value = ymd(new Date());
  $('yNote').value = '';
  $('paySheet').showModal();
}
$('payCancel').onclick = () => $('paySheet').close();
$('payForm').onsubmit = async e => {
  e.preventDefault();
  const p = plans.find(x => x.id === payFor); if (!p) return;
  const amt = r2(parseFloat($('yAmt').value));
  if (!(amt > 0)) return flash('Enter the amount you paid', true);
  const left = stat(p).left;
  if (amt > left + 0.004) return flash(`That is more than what is left (${fmt(left)})`, true);
  if (!$('yDate').value) return flash('Pick the date', true);
  const data = { plan: p.id, t: fromYmd($('yDate').value), amt };
  const note = $('yNote').value.trim().slice(0, 100);
  if (note) data.note = note;
  try {
    await setDoc(doc(payCol()), data);
    $('paySheet').close();
    flash(amt >= left - 0.004 ? 'Paid off. Nice work.' : 'Payment saved');
  } catch (err) { flash(err.message, true); }
};

/* ---------- Detail ---------- */
function openDetail(id){ letGo(); openId = id; renderDetail(); $('detail').showModal(); }
$('dClose').onclick = () => $('detail').close();
$('detail').addEventListener('close', () => { openId = null; });
$('dPay').onclick = () => openPay(openId);
$('dEdit').onclick = () => { const p = plans.find(x => x.id === openId); if (p) openPlan(p); };
$('dPays').onclick = async e => {
  const b = e.target.closest('[data-del]'); if (!b) return;
  try { await deleteDoc(doc(db, 'users', uid, 'pay', b.dataset.del)); flash('Payment deleted'); } catch (err) { flash(err.message, true); }
};
$('dDelete').onclick = async () => {
  const p = plans.find(x => x.id === openId); if (!p) return;
  if (!confirm(`Delete "${p.name}" and all its payments?`)) return;
  try {
    const batch = writeBatch(db);
    pays.filter(x => x.plan === p.id).forEach(x => batch.delete(doc(db, 'users', uid, 'pay', x.id)));
    batch.delete(doc(db, 'users', uid, 'plans', p.id));
    await batch.commit();
    $('detail').close();
    flash('Plan deleted');
  } catch (err) { flash(err.message, true); }
};

/* ---------- List clicks ---------- */
function onList(e){
  const q = e.target.closest('[data-pay]');
  if (q) return openPay(q.dataset.pay);
  const row = e.target.closest('.plan');
  if (row) openDetail(row.dataset.id);
}
$('groups').onclick = onList;
$('doneList').onclick = onList;
for (const id of ['groups', 'doneList']) $(id).onkeydown = e => {
  if ((e.key === 'Enter' || e.key === ' ') && e.target.classList.contains('plan')) { e.preventDefault(); onList(e); }
};

// When any sheet closes, make sure nothing keeps a focus ring.
for (const id of ['planSheet', 'paySheet', 'detail']) $(id).addEventListener('close', () => letGo());

/* ---------- Monthly fees ---------- */
function openFee(f){
  letGo();
  editingFee = f ? f.id : null;
  $('feeTitle').textContent = f ? 'Edit monthly fee' : 'Add a monthly fee';
  $('fName').value = f ? f.name : '';
  fillCards('fCard', 'fNewCardRow', f ? f.card : '');
  $('fCardNew').value = '';
  $('fAmt').value = f ? f.amt : '';
  $('fDay').value = f && f.day ? f.day : '';
  $('feeDelete').hidden = !f;
  $('feeSheet').showModal();
}
$('feeCancel').onclick = () => $('feeSheet').close();
$('feeForm').onsubmit = async e => {
  e.preventDefault();
  const name = $('fName').value.trim().slice(0, 60);
  if (!name) return flash('Give the fee a name', true);
  const card = cardFrom('fCard', 'fCardNew');
  const amt = r2(parseFloat($('fAmt').value));
  if (!(amt > 0)) return flash('Enter the monthly amount', true);
  const dayRaw = $('fDay').value.trim();
  const day = dayRaw === '' ? null : parseInt(dayRaw, 10);
  if (day != null && !(day >= 1 && day <= 28)) return flash('Day must be between 1 and 28', true);
  const old = editingFee ? fees.find(x => x.id === editingFee) : null;
  const data = { name, card, amt, t: old ? old.t : Date.now() };
  if (day != null) data.day = day;
  try {
    await setDoc(old ? doc(db, 'users', uid, 'fees', old.id) : doc(feeCol()), data);
    rememberCard(card);
    $('feeSheet').close();
    flash(old ? 'Fee updated' : 'Fee added');
  } catch (err) { flash(err.message, true); }
};
$('feeDelete').onclick = async () => {
  const f = fees.find(x => x.id === editingFee); if (!f) return;
  if (!confirm(`Delete "${f.name}"?`)) return;
  try { await deleteDoc(doc(db, 'users', uid, 'fees', f.id)); $('feeSheet').close(); flash('Fee deleted'); } catch (err) { flash(err.message, true); }
};
$('feeList').onclick = e => { const row = e.target.closest('[data-fee]'); if (row) openFee(fees.find(x => x.id === row.dataset.fee)); };
$('feeList').onkeydown = e => { if ((e.key === 'Enter' || e.key === ' ') && e.target.dataset.fee) { e.preventDefault(); openFee(fees.find(x => x.id === e.target.dataset.fee)); } };
$('feeSheet').addEventListener('close', () => letGo());

/* ---------- Tabs ---------- */
function setTab(t){
  tab = t;
  document.querySelectorAll('.seg button').forEach(b => b.setAttribute('aria-selected', String(b.dataset.tab === t)));
  $('panelPlans').hidden = t !== 'plans';
  $('panelStatements').hidden = t !== 'statements';
  $('panelFees').hidden = t !== 'fees';
  $('fab').hidden = !uid || t === 'statements';
  $('fab').setAttribute('aria-label', t === 'fees' ? 'Add a monthly fee' : 'Add a payment plan');
  try { history.replaceState(null, '', t === 'plans' ? location.pathname : '#' + t); } catch {}
}
document.querySelector('.seg').onclick = e => { const b = e.target.closest('button[data-tab]'); if (b) { letGo(); setTab(b.dataset.tab); } };

/* ---------- Backup ---------- */
const OK_ID = /^[A-Za-z0-9_-]{1,40}$/;
const num = (v, lo, hi, loOpen) => typeof v === 'number' && isFinite(v) && (loOpen ? v > lo : v >= lo) && v < hi;
const str = (v, max, min = 0) => typeof v === 'string' && v.length >= min && v.length <= max;
const day = v => v === undefined || (Number.isInteger(v) && v >= 1 && v <= 28);
function cleanPlan(x){
  if (!x || !OK_ID.test(x.id) || !str(x.name, 60, 1) || !str(x.card ?? '', 60) || !num(x.total, 0, 1e7, true) || !num(x.left0, 0, 1e7) || !num(x.monthly ?? 0, 0, 1e7) || !day(x.dueDay)) return null;
  const d = { name: x.name, card: x.card ?? '', total: x.total, left0: x.left0, monthly: x.monthly ?? 0, t: typeof x.t === 'number' ? x.t : Date.now() };
  if (x.dueDay !== undefined) d.dueDay = x.dueDay;
  return [x.id, d];
}
function cleanPay(x){
  if (!x || !OK_ID.test(x.id) || !str(x.plan, 40, 1) || typeof x.t !== 'number' || !num(x.amt, 0, 1e7, true) || !(x.note === undefined || str(x.note, 100))) return null;
  const d = { plan: x.plan, t: x.t, amt: x.amt };
  if (x.note) d.note = x.note;
  return [x.id, d];
}
function cleanFee(x){
  if (!x || !OK_ID.test(x.id) || !str(x.name, 60, 1) || !str(x.card ?? '', 60) || !num(x.amt, 0, 1e7, true) || !day(x.day)) return null;
  const d = { name: x.name, card: x.card ?? '', amt: x.amt, t: typeof x.t === 'number' ? x.t : Date.now() };
  if (x.day !== undefined) d.day = x.day;
  return [x.id, d];
}
$('bkExport').onclick = () => {
  const data = { app: 'tap-tracker', version: 1, exported: new Date().toISOString(), plans, payments: pays, fees };
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([JSON.stringify(data, null, 1)], { type: 'application/json' }));
  a.download = `tap-tracker-plans-${ymd(new Date())}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 3000);
  flash('Backup downloaded');
};
$('bkImport').onclick = () => $('bkFile').click();
$('bkFile').onchange = async () => {
  const file = $('bkFile').files[0]; $('bkFile').value = '';
  if (!file) return;
  let data;
  try { data = JSON.parse(await file.text()); } catch { return flash('That file is not a backup', true); }
  if (!data || data.app !== 'tap-tracker' || data.version !== 1) return flash('That file is not a Tap Tracker backup', true);
  const take = (list, fn) => (Array.isArray(list) ? list : []).map(fn);
  const P = take(data.plans, cleanPlan), Y = take(data.payments, cleanPay), F = take(data.fees, cleanFee);
  const good = a => a.filter(Boolean), bad = [P, Y, F].reduce((t, a) => t + a.filter(x => !x).length, 0);
  const total = good(P).length + good(Y).length + good(F).length;
  if (!total) return flash('Nothing usable in that file', true);
  const msg = `Restore ${good(P).length} plans, ${good(Y).length} payments and ${good(F).length} fees?\nItems with the same ID are replaced. Nothing else is deleted.` + (bad ? `\n${bad} damaged items will be skipped.` : '');
  if (!confirm(msg)) return;
  try {
    const writes = [...good(P).map(([id, d]) => [doc(db, 'users', uid, 'plans', id), d]), ...good(Y).map(([id, d]) => [doc(db, 'users', uid, 'pay', id), d]), ...good(F).map(([id, d]) => [doc(db, 'users', uid, 'fees', id), d])];
    for (let i = 0; i < writes.length; i += 400) {
      const b = writeBatch(db);
      writes.slice(i, i + 400).forEach(([ref, d]) => b.set(ref, d));
      await b.commit();
    }
    flash(`Restored ${total} items`);
  } catch (err) { flash(err.message, true); }
};

if ('serviceWorker' in navigator) navigator.serviceWorker.register('../sw.js').catch(() => {});
