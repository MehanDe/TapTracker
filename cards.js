// Shared card editor used by the spending page (Settings) and the Payment plans page.
// Lets you rename a card, say whether it is a credit or debit card, and set the statement closing day
// and payment due day. Renaming also updates every purchase, plan and bill that uses the old name.
import { collection, doc, setDoc, getDocs, query, where, writeBatch } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";

export function createCardEditor(h){
  // h: { db, uid(), get(), set(state), flash(msg, isError), done() }
  const dlg = document.createElement('dialog');
  dlg.id = 'cardSheet';
  dlg.innerHTML = `
    <form id="ceForm" method="dialog">
      <h2>Edit card</h2>
      <label for="ceName">Card name</label>
      <input id="ceName" maxlength="60" autocomplete="off" required>
      <label for="ceKind">Type</label>
      <select id="ceKind"><option value="credit">Credit card</option><option value="debit">Debit card or bank account</option></select>
      <div id="ceCredit">
        <label for="ceClose">Statement closes on day</label>
        <input id="ceClose" type="number" inputmode="numeric" min="1" max="31" placeholder="e.g. 22">
        <label for="ceDue">Payment due on day</label>
        <input id="ceDue" type="number" inputmode="numeric" min="1" max="28" placeholder="e.g. 15">
        <p class="fine">Both are printed on your statement. The expected statement on the Payment plans page uses them.</p>
      </div>
      <p class="fine" id="ceDebit" hidden>Money leaves a debit card right away, so it has no statement. Its monthly bills show on the Payment plans page.</p>
      <button class="btn" type="submit">Save</button>
      <button class="btn ghost" type="button" id="ceDefault">Make default card</button>
      <button class="btn ghost" type="button" id="ceCancel">Cancel</button>
      <button class="btn danger" type="button" id="ceRemove">Remove from list</button>
    </form>`;
  document.body.append(dlg);
  const $ = id => dlg.querySelector('#' + id);
  let current = '';

  const intIn = (el, lo, hi) => { const v = el.value.trim(); if (v === '') return null; const n = Number(v); return Number.isInteger(n) && n >= lo && n <= hi ? n : NaN; };
  const syncKind = () => { const debit = $('ceKind').value === 'debit'; $('ceCredit').hidden = debit; $('ceDebit').hidden = !debit; };
  $('ceKind').onchange = syncKind;
  $('ceCancel').onclick = () => dlg.close();
  dlg.addEventListener('click', e => { if (e.target === dlg) dlg.close(); });
  dlg.addEventListener('close', () => { const a = document.activeElement; if (a && a !== document.body) a.blur(); });

  const userRef = () => doc(h.db, 'users', h.uid());
  const FIELDS = ['cards', 'defaultCard', 'cardInfo', 'cardAlias'];
  const saveState = s => setDoc(userRef(), { cards: s.cards, defaultCard: s.defaultCard, cardInfo: s.cardInfo, cardAlias: s.cardAlias }, { mergeFields: FIELDS });

  async function renameInData(from, to){
    for (const sub of ['tx', 'plans', 'fees']) {
      const snap = await getDocs(query(collection(h.db, 'users', h.uid(), sub), where('card', '==', from)));
      for (let i = 0; i < snap.docs.length; i += 400) {
        const b = writeBatch(h.db);
        snap.docs.slice(i, i + 400).forEach(d => b.update(d.ref, { card: to }));
        await b.commit();
      }
    }
  }

  function open(name){
    const s = h.get();
    current = name;
    const info = s.cardInfo[name] || {};
    $('ceName').value = name;
    $('ceKind').value = info.kind === 'debit' ? 'debit' : 'credit';
    $('ceClose').value = info.close || '';
    $('ceDue').value = info.due || '';
    $('ceDefault').hidden = s.defaultCard === name;
    $('ceRemove').hidden = !s.cards.includes(name);
    syncKind();
    dlg.showModal();
  }

  $('ceForm').onsubmit = async e => {
    e.preventDefault();
    const s = h.get();
    const name = $('ceName').value.trim().slice(0, 60);
    if (!name) return h.flash('Give the card a name', true);
    if (name !== current && s.cards.includes(name)) return h.flash('You already have a card with that name', true);
    const kind = $('ceKind').value;
    const close = kind === 'credit' ? intIn($('ceClose'), 1, 31) : null;
    const due = kind === 'credit' ? intIn($('ceDue'), 1, 28) : null;
    if (Number.isNaN(close)) return h.flash('Closing day must be between 1 and 31', true);
    if (Number.isNaN(due)) return h.flash('Due day must be between 1 and 28', true);

    const renamed = name !== current;
    let cards = s.cards.includes(current) ? s.cards.map(c => (c === current ? name : c)) : s.cards.concat(name);
    if (!cards.includes(name)) cards = cards.concat(name);
    const defaultCard = s.defaultCard === current ? name : s.defaultCard;
    const cardInfo = { ...s.cardInfo }; delete cardInfo[current];
    cardInfo[name] = { kind, ...(close ? { close } : {}), ...(due ? { due } : {}) };
    const cardAlias = { ...s.cardAlias };
    if (renamed) {
      // Taps that still arrive from the Shortcut under the old name keep landing on the new one.
      Object.keys(cardAlias).forEach(k => { if (cardAlias[k] === current) cardAlias[k] = name; });
      cardAlias[current] = name;
    }
    delete cardAlias[name];
    const state = { cards, defaultCard, cardInfo, cardAlias };
    try {
      await saveState(state);
      h.set(state);
      if (renamed) await renameInData(current, name);
      dlg.close();
      h.done();
      h.flash(renamed ? `Renamed to ${name}` : 'Card saved');
    } catch (err) { h.flash(err.message, true); }
  };

  $('ceDefault').onclick = async () => {
    const s = h.get();
    const state = { ...s, defaultCard: current };
    try { await saveState(state); h.set(state); dlg.close(); h.done(); h.flash('Default card changed'); } catch (err) { h.flash(err.message, true); }
  };

  $('ceRemove').onclick = async () => {
    if (!confirm(`Remove "${current}" from your card list? Past purchases keep their card name.`)) return;
    const s = h.get();
    const cards = s.cards.filter(c => c !== current);
    const cardInfo = { ...s.cardInfo }; delete cardInfo[current];
    const state = { ...s, cards, cardInfo, defaultCard: s.defaultCard === current ? (cards[0] || '') : s.defaultCard };
    try { await saveState(state); h.set(state); dlg.close(); h.done(); h.flash('Card removed'); } catch (err) { h.flash(err.message, true); }
  };

  return { open };
}

// One line that says what is set for a card, for lists.
export function describeCard(info, isDefault){
  const i = info || {};
  const bits = [];
  if (i.kind === 'debit') bits.push('Debit');
  else {
    bits.push('Credit');
    if (i.close) bits.push('closes on the ' + i.close);
    if (i.due) bits.push('due on the ' + i.due);
  }
  if (isDefault) bits.push('default');
  return bits.join(' · ');
}
