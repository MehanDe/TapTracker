import { initializeApp } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js";
import { getAuth, onAuthStateChanged, signInWithEmailAndPassword, createUserWithEmailAndPassword, sendPasswordResetEmail, signOut } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js";
import { initializeFirestore, persistentLocalCache, collection, doc, setDoc, getDoc, getDocs, deleteDoc, onSnapshot, query, where, orderBy, limit, writeBatch } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";
import { firebaseConfig } from "./firebase-config.js";
import { createInsights } from "./insights.js";
import { createCardEditor, describeCard } from "./cards.js";

const $ = id => document.getElementById(id);
const fmt = n => new Intl.NumberFormat('en-CA',{style:'currency',currency:'CAD'}).format(n);
const esc = s => String(s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function flash(msg, err){ const f=$('flash'); f.textContent=msg; f.className='toast'+(err?' err':''); f.hidden=false; clearTimeout(flash.t); flash.t=setTimeout(()=>f.hidden=true,4500); }
const hash = s => { let h=5381; for (const c of s) h=((h<<5)+h+c.charCodeAt(0))|0; return (h>>>0).toString(36); };
const keyId = (t,a,m,c) => 't'+Math.floor(t/60000)+'_'+hash(a+'|'+m+'|'+c);   // same tap logged twice = same doc
function parseAmt(v){ const n = parseFloat(String(v).replace(/[^0-9.\-]/g,'')); return isFinite(n) ? Math.abs(n) : NaN; }

/* ---------- Categories ---------- */
const CATS = ['Groceries','Restaurants','Gas','Shopping','Bills','Transport','Health','Entertainment','Other'];
const kc = c => 'k-' + (CATS.includes(c) ? c : 'Other');   // colour class, defined in style.css
// Order matters: the first matching rule wins, so specific names come before general ones.
const DEFAULT_RULES = [
  ['costco gas','Gas'],['costco wholesale gas','Gas'],['canadian tire gas','Gas'],['esso','Gas'],['petro','Gas'],['shell','Gas'],['irving','Gas'],['ultramar','Gas'],['husky','Gas'],['circle k','Gas'],['mobil','Gas'],['gas bar','Gas'],['fuel','Gas'],['sunoco','Gas'],['pioneer','Gas'],
  ['uber eats','Restaurants'],['ubereats','Restaurants'],['doordash','Restaurants'],['skipthedishes','Restaurants'],['skip the dishes','Restaurants'],['tim hortons','Restaurants'],['mcdonald','Restaurants'],['starbucks','Restaurants'],['subway','Restaurants'],['a&w','Restaurants'],['wendy','Restaurants'],['burger king','Restaurants'],['pizza','Restaurants'],['kfc','Restaurants'],['harvey','Restaurants'],['dairy queen','Restaurants'],['domino','Restaurants'],['popeyes','Restaurants'],['taco bell','Restaurants'],['restaurant','Restaurants'],['cafe','Restaurants'],['coffee','Restaurants'],['sushi','Restaurants'],['grill','Restaurants'],['kitchen','Restaurants'],['bakery','Restaurants'],['pub','Restaurants'],
  ['costco','Groceries'],['sobeys','Groceries'],['loblaws','Groceries'],['superstore','Groceries'],['no frills','Groceries'],['safeway','Groceries'],['metro','Groceries'],['freshco','Groceries'],['save-on','Groceries'],['foodland','Groceries'],['dominion','Groceries'],['grocery','Groceries'],['market','Groceries'],['supermarket','Groceries'],
  ['amazon','Shopping'],['walmart','Shopping'],['canadian tire','Shopping'],['best buy','Shopping'],['winners','Shopping'],['marshalls','Shopping'],['dollarama','Shopping'],['ikea','Shopping'],['home depot','Shopping'],['lowe','Shopping'],['staples','Shopping'],['apple.com','Shopping'],['h&m','Shopping'],['zara','Shopping'],['old navy','Shopping'],['shein','Shopping'],['etsy','Shopping'],['ebay','Shopping'],['sport chek','Shopping'],['michaels','Shopping'],['indigo','Shopping'],
  ['rogers','Bills'],['bell mobility','Bills'],['bell canada','Bills'],['bell aliant','Bills'],['telus','Bills'],['eastlink','Bills'],['fido','Bills'],['koodo','Bills'],['virgin plus','Bills'],['freedom mobile','Bills'],['hydro','Bills'],['newfoundland power','Bills'],['insurance','Bills'],['cra','Bills'],['tax','Bills'],['rent','Bills'],['mortgage','Bills'],['utilit','Bills'],['internet','Bills'],
  ['air canada','Transport'],['westjet','Transport'],['porter','Transport'],['marine atlantic','Transport'],['via rail','Transport'],['uber','Transport'],['lyft','Transport'],['taxi','Transport'],['parking','Transport'],['transit','Transport'],['ferry','Transport'],['car wash','Transport'],['jiffy','Transport'],['midas','Transport'],['mr. lube','Transport'],['kal tire','Transport'],['autozone','Transport'],['napa','Transport'],
  ['shoppers drug','Health'],['shoppers','Health'],['lawtons','Health'],['pharmasave','Health'],['pharmacy','Health'],['drug mart','Health'],['jean coutu','Health'],['dental','Health'],['dentist','Health'],['clinic','Health'],['optical','Health'],['physio','Health'],['medical','Health'],
  ['netflix','Entertainment'],['spotify','Entertainment'],['disney','Entertainment'],['cineplex','Entertainment'],['cinema','Entertainment'],['steam','Entertainment'],['playstation','Entertainment'],['xbox','Entertainment'],['nintendo','Entertainment'],['apple music','Entertainment'],['youtube','Entertainment'],['crave','Entertainment'],['prime video','Entertainment'],['ticketmaster','Entertainment'],['twitch','Entertainment'],['audible','Entertainment'],['theatre','Entertainment'],['movie','Entertainment']
];
let userRules = [];   // [{k: 'keyword', c: 'Category'}] saved in your account, checked before the defaults
const hit = (m, k) => k.length <= 5 ? new RegExp('(^|[^a-z0-9])' + k.replace(/[.*+?^${}()|[\]\\]/g,'\\$&') + '([^a-z0-9]|$)').test(m) : m.includes(k);
function autoCat(merchant){
  const m = String(merchant).toLowerCase();
  for (const r of userRules) if (hit(m, r.k)) return r.c;
  for (const [k, c] of DEFAULT_RULES) if (hit(m, k)) return c;
  return 'Other';
}
const catOf = x => x.cat || autoCat(x.merchant);

/* ---------- Capture a tap from the Shortcut link, then clean the URL ---------- */
const PEND = 'taptracker.pending';
(() => {
  const q = new URLSearchParams(location.search);
  if (q.has('amt')) {
    try {
      const list = JSON.parse(localStorage.getItem(PEND) || '[]');
      list.push({ amt:q.get('amt'), merchant:q.get('merchant'), card:q.get('card'), date:q.get('date'), ts:Date.now() });
      localStorage.setItem(PEND, JSON.stringify(list));
    } catch {}
    history.replaceState(null, '', location.pathname);
  }
})();

/* ---------- Firebase ---------- */
const configured = firebaseConfig && firebaseConfig.apiKey && !String(firebaseConfig.apiKey).startsWith('YOUR_');
if (!configured) { $('setup').hidden = false; throw new Error('Firebase not configured'); }

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
let db;
try { db = initializeFirestore(app, { localCache: persistentLocalCache() }); }
catch { const m = await import("https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js"); db = m.getFirestore(app); }

let uid = null, tx = [], unsub = null, inboxUnsub = null, budget = 0, filterCat = null, editing = null;
let cards = [], defaultCard = '', cardInfo = {}, cardAlias = {};
const inboxBusy = new Set();
let known = new Map();            // merchant (lowercase) -> what you last did there, used for quick entry
let prevTx = [], prevToken = 0;   // purchases from the period before the one on screen
let sheetTouched = { card: false, cat: false };

// A "month" runs from cycleDay of one month to the day before cycleDay of the next (default 23rd to 22nd).
let cycleDay = 23;
const lastDayOf = (y, m) => new Date(y, m + 1, 0).getDate();
const cycleStart = (y, m) => new Date(y, m, Math.min(cycleDay, lastDayOf(y, m)));
const anchorFor = d => { let m = d.getMonth(); if (d < cycleStart(d.getFullYear(), m)) m--; return new Date(d.getFullYear(), m, 1); };
const periodRange = () => [cycleStart(view.getFullYear(), view.getMonth()), cycleStart(view.getFullYear(), view.getMonth() + 1)];
let view = anchorFor(new Date());

const txCol = () => collection(db, 'users', uid, 'tx');
const inboxCol = () => collection(db, 'users', uid, 'inbox');
const userDoc = () => doc(db, 'users', uid);

async function addTx({amt, merchant, card, t, id, cat, note}){
  const a = parseAmt(amt); if (isNaN(a) || a === 0) return null;
  const when = isNaN(t) ? Date.now() : t;
  const rec = {
    t: when, amt: a,
    merchant: ((merchant||'').trim() || 'Unknown').slice(0, 120),
    card: (cardAlias[(card||'').trim()] || (card||'').trim() || defaultCard || 'Card').slice(0, 60),
    cat: cat || '', note: (note||'').slice(0, 100)
  };
  await setDoc(doc(txCol(), id || keyId(when, a, rec.merchant, rec.card)), rec);
  ensureCard(rec.card);
  remember(rec);
  return rec;
}

/* ---------- Quick entry: remember merchants ---------- */
function remember(x){
  const k = x.merchant.toLowerCase();
  const old = known.get(k);
  if (!old || x.t >= old.t) known.set(k, { merchant: x.merchant, card: x.card, cat: x.cat || '', note: x.note || '', t: x.t, n: (old ? old.n : 0) + 1 });
  else old.n++;
  fillMerchantList();
}
function fillMerchantList(){
  const top = [...known.values()].sort((a, b) => b.n - a.n || b.t - a.t).slice(0, 150);
  $('merchants').innerHTML = top.map(m => `<option value="${esc(m.merchant)}"></option>`).join('');
}
async function loadHistory(){
  try {
    const snap = await getDocs(query(txCol(), orderBy('t', 'desc'), limit(300)));
    known = new Map();
    snap.docs.slice().reverse().forEach(d => { const x = d.data(); if (x.merchant) remember({ merchant: x.merchant, card: x.card, cat: x.cat, note: x.note, t: x.t }); });
  } catch {}
}

/* ---------- Cards ---------- */
async function saveCards(){ await setDoc(userDoc(), { cards, defaultCard }, { merge: true }); }
function ensureCard(name){
  if (!name || name === 'Card' || cards.includes(name) || cards.length >= 20) return;
  cards = cards.concat(name);
  if (!defaultCard) defaultCard = name;
  renderCards(); saveCards().catch(() => {});
}
function renderCards(){
  $('cardList').innerHTML = cards.map((c, i) =>
    `<div class="rule cardrow"><span class="cn">${esc(c)}<small>${esc(describeCard(cardInfo[c], c === defaultCard))}</small></span><button class="textbtn" data-edit="${i}" aria-label="Edit ${esc(c)}">Edit</button></div>`
  ).join('') || '<p class="empty-note">No cards yet. Add the ones you use.</p>';
}
$('addCard').onclick = async () => {
  const n = $('cardName').value.trim().slice(0, 60);
  if (!n) return flash('Type a card name first', true);
  if (cards.includes(n)) return flash('That card is already in the list', true);
  if (cards.length >= 20) return flash('You can save up to 20 cards', true);
  cards = cards.concat(n); if (!defaultCard) defaultCard = n;
  try { await saveCards(); $('cardName').value = ''; renderCards(); flash('Card added'); } catch (e) { flash(e.message, true); }
};
$('cardList').onclick = e => { const b = e.target.closest('[data-edit]'); if (b) cardEditor.open(cards[+b.dataset.edit]); };
// Rename, credit or debit, closing and due day, make default, remove: one shared editor (cards.js).
const cardEditor = createCardEditor({
  db, uid: () => uid,
  get: () => ({ cards, defaultCard, cardInfo, cardAlias }),
  set: s => { ({ cards, defaultCard, cardInfo, cardAlias } = s); },
  flash,
  done: () => { renderCards(); loadHistory().then(fillMerchantList); render(); }
});
function fillCardSelect(selected){
  const opts = cards.slice();
  if (selected && !opts.includes(selected)) opts.push(selected);
  $('fCard').innerHTML = opts.map(c => `<option>${esc(c)}</option>`).join('') + '<option value="__new">New card…</option>';
  $('fCard').value = selected || defaultCard || (opts[0] ?? '__new');
  if ($('fCard').value !== (selected || defaultCard || opts[0] || '__new')) $('fCard').value = '__new';
  $('newCardRow').hidden = $('fCard').value !== '__new';
}
$('fCard').onchange = () => { $('newCardRow').hidden = $('fCard').value !== '__new'; if (!$('newCardRow').hidden) $('fCardNew').focus(); };

/* ---------- Taps held on this phone (from the Shortcut link) ---------- */
async function flushPending(){
  let list = [];
  try { list = JSON.parse(localStorage.getItem(PEND) || '[]'); } catch {}
  if (!list.length) return;
  let ok = 0, last = null;
  for (const p of list) {
    const t = p.date ? new Date(p.date).getTime() : p.ts;
    try { const r = await addTx({amt:p.amt, merchant:p.merchant, card:p.card, t}); if (r) { ok++; last = r; } } catch (e) { flash('Could not save a tap: ' + e.message, true); return; }
  }
  try { localStorage.removeItem(PEND); } catch {}
  if (last) { flash(ok === 1 ? `Saved ${fmt(last.amt)} at ${last.merchant}` : `Saved ${ok} taps`); view = anchorFor(new Date(last.t)); subscribe(); }
}

/* ---------- Silent taps: the Shortcut drops them in "inbox", we move them into tx ---------- */
function watchInbox(){
  if (inboxUnsub) inboxUnsub();
  inboxUnsub = onSnapshot(inboxCol(), snap => {
    snap.docChanges().forEach(ch => { if (ch.type === 'added') processInbox(ch.doc); });
  }, () => {});
}
async function processInbox(d){
  if (inboxBusy.has(d.id)) return;
  inboxBusy.add(d.id);
  try {
    const x = d.data();
    const t = new Date(x.date).getTime();
    const r = await addTx({ amt: x.amt, merchant: x.merchant, card: x.card, t });
    await deleteDoc(d.ref);
    if (r) {
      flash(`Saved ${fmt(r.amt)} at ${r.merchant}`);
      view = anchorFor(new Date(r.t)); subscribe();
    }
  } catch (e) { inboxBusy.delete(d.id); }   // try again next time the app opens
}

function subscribe(){
  if (unsub) unsub();
  if (!uid) return;
  const [ps, pe] = periodRange();
  const start = ps.getTime(), end = pe.getTime();
  const q = query(txCol(), where('t','>=',start), where('t','<',end), orderBy('t','desc'));
  unsub = onSnapshot(q, snap => {
    tx = snap.docs.map(d => ({ id:d.id, ...d.data() }));
    $('status').textContent = snap.metadata.fromCache && snap.metadata.hasPendingWrites ? 'Offline, will sync' : 'Synced';
    render();
  }, e => flash('Sync problem: ' + e.message, true));
  loadPrev(ps);
}
async function loadPrev(ps){
  const mine = ++prevToken;
  const prevStart = cycleStart(view.getFullYear(), view.getMonth() - 1);
  try {
    const snap = await getDocs(query(txCol(), where('t', '>=', prevStart.getTime()), where('t', '<', ps.getTime())));
    if (mine !== prevToken) return;
    prevTx = snap.docs.map(d => ({ t: d.data().t, amt: d.data().amt }));
  } catch { prevTx = []; }
  if (mine === prevToken) render();
}

/* ---------- Render ---------- */
function dayLabel(t){
  const d = new Date(t), n = new Date(), y = new Date(n.getFullYear(), n.getMonth(), n.getDate() - 1);
  const same = (a, b) => a.toDateString() === b.toDateString();
  return same(d, n) ? 'Today' : same(d, y) ? 'Yesterday' : d.toLocaleDateString('en-CA', {weekday:'short', month:'short', day:'numeric'});
}
function group(list, key){ const m = {}; list.forEach(x => m[x[key]] = (m[x[key]]||0) + x.amt); return Object.entries(m).sort((a,b)=>b[1]-a[1]); }

function render(){
  const total = tx.reduce((s,x)=>s+x.amt,0);
  const [ps, pe] = periodRange();
  const lastDay = new Date(pe.getFullYear(), pe.getMonth(), pe.getDate() - 1);
  $('monthLabel').textContent = ps.toLocaleDateString('en-CA',{month:'short',day:'numeric'}) + ' – ' + lastDay.toLocaleDateString('en-CA',{month:'short',day:'numeric',year:'numeric'});

  const m = fmt(total).match(/^(.*?)(\.\d+)?$/);
  $('total').innerHTML = esc(m[1]) + (m[2] ? `<small>${esc(m[2])}</small>` : '');
  const now = new Date(), isCur = now >= ps && now < pe;
  const days = isCur ? Math.floor((now - ps) / 86400000) + 1 : Math.round((pe - ps) / 86400000);
  $('sub').textContent = tx.length ? `${tx.length} ${tx.length === 1 ? 'purchase' : 'purchases'}, about ${fmt(total/days)} a day` : (isCur ? 'Nothing spent yet this period' : 'Nothing spent in this period');

  // compare with the period before: at the same point if this one is still running, otherwise in full
  const cmp = $('compare');
  if (prevTx.length && tx.length) {
    const prevStart = cycleStart(view.getFullYear(), view.getMonth() - 1).getTime();
    const upTo = isCur ? now.getTime() - ps.getTime() : Infinity;
    const before = prevTx.filter(p => p.t - prevStart <= upTo).reduce((s, p) => s + p.amt, 0);
    const diff = total - before;
    cmp.hidden = false;
    cmp.textContent = Math.abs(diff) < 0.5 ? `About the same as ${isCur ? 'this point last period' : 'the period before'}`
      : `${fmt(Math.abs(diff))} ${diff > 0 ? 'more' : 'less'} than ${isCur ? 'this point last period' : 'the period before'}`;
  } else cmp.hidden = true;

  if (budget > 0) {
    $('budgetWrap').hidden = false;
    $('bar').style.width = Math.min(100, total/budget*100) + '%';
    $('bar').className = total > budget ? 'over' : '';
    $('budgetNote').textContent = total > budget ? `${fmt(total-budget)} over your ${fmt(budget)} budget` : `${fmt(budget-total)} left of ${fmt(budget)}`;
  } else $('budgetWrap').hidden = true;

  queueSummary(total, isCur, ps, lastDay);

  // categories
  const byCat = {};
  tx.forEach(x => { const c = catOf(x); byCat[c] = (byCat[c]||0) + x.amt; });
  const cats = Object.entries(byCat).sort((a,b) => b[1]-a[1]);
  if (filterCat && !byCat[filterCat]) filterCat = null;
  const stack = $('stack');
  stack.replaceChildren();
  stack.className = 'stack' + (cats.length ? '' : ' empty');
  if (cats.length) cats.forEach(([c, v]) => { const i = document.createElement('i'); i.className = kc(c); i.title = c; i.style.flex = v + ' 1 0'; stack.append(i); });
  else stack.append(document.createElement('i'));
  $('cats').innerHTML = cats.map(([c,v]) => `<button class="crow" data-cat="${esc(c)}" aria-pressed="${filterCat === c}"><span class="dot ${kc(c)}"></span><span class="cname">${esc(c)}</span><span class="pct">${Math.round(v/total*100)}%</span><span class="amt">${fmt(v)}</span></button>`).join('')
    || '<p class="empty-note">Categories show up here once you have purchases.</p>';

  // activity
  $('actTitle').textContent = filterCat ? `Activity: ${filterCat}` : 'Activity';
  $('clearFilter').hidden = !filterCat;
  let list = filterCat ? tx.filter(x => catOf(x) === filterCat) : tx;
  const term = $('search').value.trim().toLowerCase();
  if (term) list = list.filter(x => [x.merchant, catOf(x), x.note || '', x.card].join(' ').toLowerCase().includes(term));
  $('search').hidden = !tx.length;
  let html = '', lastLabel = '';
  list.forEach(x => {
    const lab = dayLabel(x.t);
    if (lab !== lastLabel) { html += `<div class="day">${esc(lab)}</div>`; lastLabel = lab; }
    const c = catOf(x);
    const what = c === 'Other' && x.note ? x.note : c;
    html += `<button class="row" data-id="${esc(x.id)}"><span class="dot ${kc(c)}"></span><span class="who"><b>${esc(x.merchant)}</b><span>${esc(what)}, ${esc(x.card)}</span></span><span class="amt">${fmt(x.amt)}</span></button>`;
  });
  $('list').innerHTML = html || (term ? '<p class="empty-note">No purchases match your search.</p>' : '<p class="empty-note">No purchases yet. Tap to pay with a watched card, or use the + button to add one.</p>');
}

// A tiny summary document the iPhone widget reads (see WIDGET.md). Only the current period is written.
let lastSummary = '', summaryTimer = 0;
function queueSummary(total, isCur, ps, lastDay){
  if (!uid || !isCur) return;
  const period = ps.toLocaleDateString('en-CA', { month: 'short', day: 'numeric' }) + ' to ' + lastDay.toLocaleDateString('en-CA', { month: 'short', day: 'numeric' });
  const spent = Math.round(total * 100) / 100;
  const key = spent + '|' + period;
  if (key === lastSummary) return;
  clearTimeout(summaryTimer);
  summaryTimer = setTimeout(() => {
    setDoc(doc(db, 'users', uid, 'summary', 'now'), { spent, period, spentAt: Date.now() }, { merge: true }).then(() => { lastSummary = key; }).catch(() => {});
  }, 1500);
}

function renderRules(){
  $('rules').innerHTML = userRules.map((r,i) => `<div class="rule"><span>${esc(r.k)}</span><span class="dot ${kc(r.c)}"></span><span>${esc(r.c)}</span><button class="textbtn" data-i="${i}" aria-label="Remove rule for ${esc(r.k)}">Remove</button></div>`).join('')
    || '<p class="empty-note">No rules yet.</p>';
}

/* ---------- Auth ---------- */
const optionsFor = (withAuto) => (withAuto ? '<option value="">Auto</option>' : '') + CATS.map(c => `<option value="${c}">${c}</option>`).join('');
$('ruleCat').innerHTML = optionsFor(false);
$('fCat').innerHTML = optionsFor(true);

onAuthStateChanged(auth, async user => {
  if (user) {
    uid = user.uid;
    $('auth').hidden = true; $('app').hidden = false; $('fab').hidden = false;
    maskUid();
    try {
      const s = await getDoc(userDoc());
      const d = s.exists() ? s.data() : {};
      budget = d.budget || 0; $('budget').value = budget || '';
      cycleDay = d.cycleDay || 23; $('cycleDay').value = cycleDay;
      userRules = Array.isArray(d.rules) ? d.rules : [];
      cards = Array.isArray(d.cards) ? d.cards : [];
      defaultCard = d.defaultCard || '';
      cardInfo = d.cardInfo && typeof d.cardInfo === 'object' ? d.cardInfo : {};
      cardAlias = d.cardAlias && typeof d.cardAlias === 'object' ? d.cardAlias : {};
      view = anchorFor(new Date());
    } catch {}
    renderRules(); renderCards();
    subscribe();
    loadHistory().then(fillMerchantList);
    watchInbox();
    await flushPending();
  } else {
    uid = null; tx = []; cards = []; defaultCard = ''; cardInfo = {}; cardAlias = {}; known = new Map(); prevTx = [];
    if ($('settings').open) $('settings').close();
    if (unsub) { unsub(); unsub = null; }
    if (inboxUnsub) { inboxUnsub(); inboxUnsub = null; }
    $('app').hidden = true; $('fab').hidden = true; $('auth').hidden = false;
  }
});
const authErr = e => flash((e.code || e.message || 'Something went wrong').replace('auth/','').replace(/-/g,' '), true);
$('signIn').onclick = () => signInWithEmailAndPassword(auth, $('email').value.trim(), $('password').value).catch(authErr);
$('signUp').onclick = () => createUserWithEmailAndPassword(auth, $('email').value.trim(), $('password').value).catch(authErr);
$('reset').onclick = () => { const e = $('email').value.trim(); if (!e) return flash('Enter your email first', true); sendPasswordResetEmail(auth, e).then(() => flash('Password reset email sent')).catch(authErr); };
$('signOut').onclick = () => signOut(auth);

/* ---------- Shortcut connection ---------- */
async function copy(text, msg){
  try { await navigator.clipboard.writeText(text); flash(msg); }
  catch { flash('Could not copy. Press and hold the user ID to select it instead.', true); }
}
// The user ID stays hidden. Copying it shows it for a few seconds, then hides it again.
const MASK = '\u2022'.repeat(14);
function maskUid(){ clearTimeout(maskUid.t); $('uidBox').value = MASK; }
$('copyUid').onclick = () => { $('uidBox').value = uid; clearTimeout(maskUid.t); maskUid.t = setTimeout(maskUid, 6000); copy(uid, 'User ID copied'); };
$('copyToken').onclick = () => { const t = auth.currentUser && auth.currentUser.refreshToken; if (t) copy(t, 'Token copied'); else flash('Sign in again to get a token', true); };

/* ---------- Insights (month over month) ---------- */
const insights = createInsights({
  $, fmt, kc, CATS, catOf, cycleStart: (y, m) => cycleStart(y, m), getBudget: () => budget,
  addBill: async ({ name, amt, card, match }) => {
    const dup = await getDocs(query(collection(db, 'users', uid, 'fees'), where('match', '==', match)));
    if (!dup.empty) return 'exists';
    await setDoc(doc(collection(db, 'users', uid, 'fees')), { name: name.slice(0, 60), card: (card || '').slice(0, 60), amt: Math.round(amt * 100) / 100, match: match.slice(0, 120), t: Date.now() });
    return 'added';
  },
  loadRange: async (from, to) => {
    const snap = await getDocs(query(txCol(), where('t', '>=', from), where('t', '<', to)));
    return snap.docs.map(d => ({ id: d.id, ...d.data() }));
  }
});
$('menuBtn').onclick = () => $('menu').showModal();
$('closeMenu').onclick = () => $('menu').close();
// Close the menu first (capture phase) so the page you picked opens on its own.
$('menu').addEventListener('click', e => { if (e.target.closest('.mrow')) $('menu').close(); }, true);
$('insBtn').onclick = () => insights.open();

/* ---------- Settings sheet ---------- */
$('gear').onclick = () => $('settings').showModal();
$('closeSettings').onclick = () => $('settings').close();
$('settings').addEventListener('click', e => { if (e.target === $('settings')) $('settings').close(); });
$('search').oninput = render;

/* ---------- Navigation, filter ---------- */
$('prev').onclick = () => { view = new Date(view.getFullYear(), view.getMonth()-1, 1); subscribe(); };
$('next').onclick = () => { view = new Date(view.getFullYear(), view.getMonth()+1, 1); subscribe(); };
$('cats').onclick = e => { const b = e.target.closest('[data-cat]'); if (!b) return; filterCat = filterCat === b.dataset.cat ? null : b.dataset.cat; render(); };
$('clearFilter').onclick = () => { filterCat = null; render(); };

/* ---------- Add / edit sheet ---------- */
const sheet = $('sheet');
function refreshSheet(){
  const sel = $('fCat'), cur = sel.value, merchant = $('fMerchant').value.trim();
  sel.options[0].textContent = merchant ? `Auto (${autoCat(merchant)})` : 'Auto';
  sel.value = cur;
  $('noteRow').hidden = cur !== 'Other';
  $('rememberRow').hidden = !(cur && cur !== 'Other' && merchant);
  $('rememberText').textContent = `Always file ${merchant || 'this merchant'} under ${cur || 'this category'}`;
}
function openSheet(x){
  editing = x || null;
  $('sheetTitle').textContent = x ? 'Edit purchase' : 'Add a purchase';
  $('fAmt').value = x ? x.amt.toFixed(2) : '';
  $('fMerchant').value = x ? x.merchant : '';
  sheetTouched = { card: !!x, cat: !!x };   // when adding, we may prefill from what you did last time
  fillCardSelect(x ? x.card : '');
  $('fCardNew').value = '';
  $('fCat').value = x ? (x.cat || '') : '';
  $('fNote').value = x ? (x.note || '') : '';
  $('fRemember').checked = false;
  $('delBtn').hidden = !x;
  refreshSheet();
  sheet.showModal();
}
$('fab').onclick = () => openSheet(null);
$('list').onclick = e => { const b = e.target.closest('[data-id]'); if (!b) return; const x = tx.find(t => t.id === b.dataset.id); if (x) openSheet(x); };
$('fMerchant').oninput = () => {
  // Known merchant: start with the card, category and note you used there last time (unless you've already chosen).
  const m = !editing && known.get($('fMerchant').value.trim().toLowerCase());
  if (m) {
    if (!sheetTouched.card && m.card && (cards.includes(m.card) || m.card !== 'Card')) fillCardSelect(m.card);
    if (!sheetTouched.cat && m.cat) { $('fCat').value = m.cat; $('fNote').value = m.cat === 'Other' ? m.note : ''; }
  }
  refreshSheet();
};
$('fCard').addEventListener('change', () => { sheetTouched.card = true; });
$('fCat').onchange = () => { sheetTouched.cat = true; refreshSheet(); if ($('fCat').value === 'Other') $('fNote').focus(); };
$('cancelBtn').onclick = () => sheet.close();
sheet.addEventListener('click', e => { if (e.target === sheet) sheet.close(); });

$('sheetForm').onsubmit = async e => {
  e.preventDefault();
  const amt = parseAmt($('fAmt').value);
  if (isNaN(amt) || amt === 0) return flash('Enter an amount above zero', true);
  const merchant = $('fMerchant').value.trim() || 'Unknown';
  let card = $('fCard').value;
  if (card === '__new') {
    card = $('fCardNew').value.trim().slice(0, 60) || defaultCard || 'Card';
  }
  let cat = $('fCat').value;
  const note = cat === 'Other' ? $('fNote').value.trim().slice(0, 100) : '';
  try {
    if (cat && cat !== 'Other' && $('fRemember').checked) {
      const k = merchant.toLowerCase();
      userRules = [{k, c:cat}].concat(userRules.filter(r => r.k !== k));
      await setDoc(userDoc(), { rules: userRules }, { merge: true });
      renderRules(); cat = '';   // the rule now does the sorting, for every purchase from this merchant
    }
    if (editing) { await setDoc(doc(txCol(), editing.id), { t: editing.t, amt, merchant: merchant.slice(0,120), card, cat, note }); ensureCard(card); }
    else await addTx({ amt, merchant, card, t: Date.now(), id: doc(txCol()).id, cat, note });
    sheet.close(); flash(editing ? 'Saved' : 'Added');
  } catch (err) { flash(err.message, true); }
};
$('delBtn').onclick = async () => {
  if (!editing || !confirm(`Delete ${editing.merchant}, ${fmt(editing.amt)}?`)) return;
  try { await deleteDoc(doc(txCol(), editing.id)); sheet.close(); flash('Deleted'); } catch (err) { flash(err.message, true); }
};

/* ---------- Settings ---------- */
$('saveBudget').onclick = async () => {
  const b = parseFloat($('budget').value) || 0;
  const c = Math.min(28, Math.max(1, parseInt($('cycleDay').value, 10) || 23));
  try {
    await setDoc(userDoc(), { budget: b, cycleDay: c }, { merge: true });
    budget = b; cycleDay = c; $('cycleDay').value = c; view = anchorFor(new Date()); subscribe(); flash('Saved');
  } catch (e) { flash(e.message, true); }
};
$('addRule').onclick = async () => {
  const k = $('ruleWord').value.trim().toLowerCase();
  if (!k) return flash('Type part of a merchant name first', true);
  userRules = [{k, c:$('ruleCat').value}].concat(userRules.filter(r => r.k !== k));
  try { await setDoc(userDoc(), { rules: userRules }, { merge: true }); $('ruleWord').value = ''; renderRules(); render(); flash('Rule added'); } catch (e) { flash(e.message, true); }
};
$('rules').onclick = async e => {
  const b = e.target.closest('[data-i]'); if (!b) return;
  userRules = userRules.filter((_, i) => i !== +b.dataset.i);
  try { await setDoc(userDoc(), { rules: userRules }, { merge: true }); renderRules(); render(); } catch (err) { flash(err.message, true); }
};

/* ---------- CSV backup (all periods) ---------- */
const csvCell = s => '"' + String(s).replace(/"/g,'""') + '"';
$('exportBtn').onclick = async () => {
  try {
    const snap = await getDocs(query(txCol(), orderBy('t')));
    const lines = ['date,amount,merchant,card,category,note'].concat(snap.docs.map(d => { const x = d.data(); return [new Date(x.t).toISOString(), x.amt.toFixed(2), csvCell(x.merchant), csvCell(x.card), csvCell(catOf(x)), csvCell(x.note || '')].join(','); }));
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([lines.join('\n')], {type:'text/csv'}));
    a.download = 'tap-tracker.csv'; a.click();
  } catch (e) { flash(e.message, true); }
};
$('importBtn').onclick = () => $('importFile').click();
$('importFile').onchange = async e => {
  const f = e.target.files[0]; if (!f) return;
  const lines = (await f.text()).split(/\r?\n/).slice(1).filter(Boolean);
  const recs = [];
  for (const l of lines) {
    const m = l.match(/^([^,]*),([^,]*),"((?:[^"]|"")*)","((?:[^"]|"")*)"(?:,"((?:[^"]|"")*)")?(?:,"((?:[^"]|"")*)")?$/);
    if (!m) continue;
    const a = parseAmt(m[2]), t = new Date(m[1]).getTime();
    if (isNaN(a) || a === 0 || isNaN(t)) continue;
    const un = s => (s || '').replace(/""/g,'"');
    const merchant = un(m[3]).slice(0,120), card = un(m[4]).slice(0,60), c = un(m[5]), note = un(m[6]).slice(0,100);
    recs.push({ id:keyId(t,a,merchant,card), data:{ t, amt:a, merchant, card, cat: c && c !== autoCat(merchant) && CATS.includes(c) ? c : '', note } });
  }
  try {
    for (let i = 0; i < recs.length; i += 400) {
      const b = writeBatch(db);
      recs.slice(i, i+400).forEach(r => b.set(doc(txCol(), r.id), r.data));
      await b.commit();
    }
    flash(`Imported ${recs.length} purchases`);
  } catch (err) { flash(err.message, true); }
  e.target.value = '';
};

/* ---------- Works offline and installs to the home screen ---------- */
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
