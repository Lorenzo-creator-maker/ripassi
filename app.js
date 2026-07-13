/* =====================================================================
   RIPASSI — spaced repetition personale
   Intervalli: +1 giorno, +1 settimana, +1 mese, +6 mesi (vedi core.js);
   se ripassi in ritardo le scadenze successive slittano di conseguenza.
   Persistenza: localStorage + sync opzionale su Pantry (stesso pattern CDF),
   con merge per item e cestino per non far risorgere gli item eliminati.
   ===================================================================== */

/* ===================== Costanti ===================== */
const PANTRY_KEY = "ripassiPantryId";
const DATA_KEY   = "ripassiData";
const BASKET     = "ripassi";
const HORIZON_GIORNI = 7; // "prossimi giorni" nella vista Oggi
const MAX_CESTINO = 200;  // id eliminati ricordati per la sync (tombstone)

/* ===================== Stato ===================== */
let data = loadLocal() || { items: [], trash: [], updatedAt: null };
let pantryId = "";
try { pantryId = localStorage.getItem(PANTRY_KEY) || ""; } catch(e){}
let view = "oggi";
let tagFilter = "";
let searchQ = "";
let editId = null; // item in modifica nel modal (null = nuovo)

function loadLocal(){
  try {
    const raw = localStorage.getItem(DATA_KEY);
    if (!raw) return null;
    const d = JSON.parse(raw);
    if (!d || !Array.isArray(d.items)) return null;
    if (!Array.isArray(d.trash)) d.trash = [];
    return d;
  } catch(e){ return null; }
}
function saveLocal(){
  try { localStorage.setItem(DATA_KEY, JSON.stringify(data)); } catch(e){}
}

/* ===================== Sync Pantry ===================== */
let syncState = pantryId ? "saving" : "off";
let saveTimer = null;

function pantryUrl(){
  return "https://getpantry.cloud/apiv1/pantry/" + encodeURIComponent(pantryId) + "/basket/" + BASKET;
}
function setSync(s){
  syncState = s;
  const dot = document.getElementById("syncDot");
  const lab = document.getElementById("syncLabel");
  if (!dot) return;
  dot.className = "dot " + s;
  lab.textContent = s === "ok" ? "sync" : s === "saving" ? "…" : s === "error" ? "errore" : "off";
}

/* Merge per item invece di last-write-wins sull'intero documento:
   unione per id; a parità di id vince il `mod` più recente. Gli id nel
   cestino (di entrambi i lati) restano eliminati. Ritorna true se il
   risultato differisce dal remoto e quindi va spinto su Pantry. */
function mergeRemote(remote){
  const remoteNewer = (Date.parse(remote.updatedAt) || 0) >= (Date.parse(data.updatedAt) || 0);
  const piuRecente = (l, r) => {
    if (l.mod || r.mod) return (l.mod || "") >= (r.mod || "") ? l : r;
    // item creati prima del campo mod: vince chi ha più ripassi fatti
    const fl = l.scadenze.filter(s => s.fatto).length;
    const fr = r.scadenze.filter(s => s.fatto).length;
    if (fl !== fr) return fl > fr ? l : r;
    return remoteNewer ? r : l;
  };
  const cestino = new Set([...(remote.trash || []), ...(data.trash || [])]);
  const locali = new Map(data.items.map(i => [i.id, i]));
  const items = [];
  (remote.items || []).forEach(r => {
    items.push(locali.has(r.id) ? piuRecente(locali.get(r.id), r) : r);
    locali.delete(r.id);
  });
  locali.forEach(l => items.push(l)); // item solo locali, in coda
  const vivi = items.filter(i => !cestino.has(i.id));
  const trash = [...cestino].slice(-MAX_CESTINO);
  const invariato =
    JSON.stringify(vivi)  === JSON.stringify(remote.items) &&
    JSON.stringify(trash) === JSON.stringify(remote.trash || []);
  data = {
    items: vivi,
    trash,
    notified: remote.notified || data.notified || undefined,
    updatedAt: invariato ? remote.updatedAt : new Date().toISOString(),
  };
  return !invariato;
}

async function pullRemote(){
  if (!pantryId) return;
  setSync("saving");
  try {
    const r = await fetch(pantryUrl(), { method: "GET", cache: "no-store" });
    if (r.ok) {
      const remote = await r.json();
      delete remote._metadata;
      if (remote && Array.isArray(remote.items)) {
        if (mergeRemote(remote)) await pushRemote();
        saveLocal();
      } else {
        await pushRemote();
      }
    } else {
      // basket inesistente: primo avvio, spingiamo i dati locali
      await pushRemote();
    }
    setSync("ok");
  } catch(e){ setSync("error"); }
  render();
}
async function pushRemote(){
  if (!pantryId) return;
  const r = await fetch(pantryUrl(), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    keepalive: true,
    body: JSON.stringify(data),
  });
  if (!r.ok) throw new Error("pantry " + r.status);
}
function scheduleSave(){
  saveLocal();
  if (!pantryId) return;
  setSync("saving");
  clearTimeout(saveTimer);
  saveTimer = setTimeout(async () => {
    saveTimer = null;
    try { await pushRemote(); setSync("ok"); }
    catch(e){ setSync("error"); }
  }, 900);
}
/* push immediato del salvataggio in coda (chiusura app / passaggio in background) */
function flushSave(){
  if (!saveTimer) return;
  clearTimeout(saveTimer);
  saveTimer = null;
  if (!pantryId) return;
  pushRemote().then(() => setSync("ok")).catch(() => setSync("error"));
}
function touch(){
  data.updatedAt = new Date().toISOString();
  scheduleSave();
}

/* ===================== Operazioni sugli item ===================== */
function nuovoId(){ return Date.now().toString(36) + Math.random().toString(36).slice(2, 7); }
function nuovoItem(titolo, tag, dataStudio){
  const scadenze = INTERVALLI.map(iv => ({ n: iv.n, data: iv.calc(dataStudio), fatto: false, dataFatto: null }));
  data.items.push({ id: nuovoId(), titolo, tag: tag || "", dataStudio, scadenze, stato: "attivo", mod: new Date().toISOString() });
  touch();
}
function trovaItem(id){ return data.items.find(i => i.id === id); }
function prossimaScadenza(item){ return item.scadenze.find(s => !s.fatto); }
function aggiornaStato(item){
  item.stato = item.scadenze.every(s => s.fatto) ? "consolidato" : "attivo";
}
function toggleScadenza(itemId, n){
  const item = trovaItem(itemId);
  if (!item) return;
  const s = item.scadenze.find(x => x.n === n);
  if (!s) return;
  s.fatto = !s.fatto;
  s.dataFatto = s.fatto ? todayYMD() : null;
  riprogramma(item);
  const era = item.stato;
  aggiornaStato(item);
  item.mod = new Date().toISOString();
  touch();
  render();
  if (item.stato === "consolidato" && era !== "consolidato") {
    toast("🏆 «" + item.titolo + "» consolidato!");
  }
}
function rinviaScadenza(itemId, n){
  const item = trovaItem(itemId);
  if (!item) return;
  const s = item.scadenze.find(x => x.n === n);
  if (!s || s.fatto) return;
  const domani = addDays(todayYMD(), 1);
  s.extra = (s.extra || 0) + Math.max(0, diffDays(domani, s.data));
  riprogramma(item);
  item.mod = new Date().toISOString();
  touch();
  render();
  toast("⏭ «" + item.titolo + "» rimandato a domani");
}
function eliminaItem(id){
  const idx = data.items.findIndex(i => i.id === id);
  if (idx < 0) return;
  const item = data.items[idx];
  data.items.splice(idx, 1);
  data.trash = [...(data.trash || []), id].slice(-MAX_CESTINO);
  touch();
  render();
  toast('«' + item.titolo + '» eliminato', {
    label: "Annulla",
    ms: 6000,
    onClick(){
      item.id = nuovoId(); // l'id vecchio resta nel cestino come tombstone per la sync
      item.mod = new Date().toISOString();
      data.items.splice(Math.min(idx, data.items.length), 0, item);
      touch();
      render();
    },
  });
}

/* ===================== Derivati per le viste ===================== */
function attivi(){ return data.items.filter(i => i.stato === "attivo"); }
function consolidati(){ return data.items.filter(i => i.stato === "consolidato"); }
function tuttiITag(){
  const set = new Set();
  data.items.forEach(i => { if (i.tag) set.add(i.tag); });
  return [...set].sort((a, b) => a.localeCompare(b, "it"));
}
function matchSearch(i){
  const q = searchQ.trim().toLowerCase();
  if (!q) return true;
  return i.titolo.toLowerCase().includes(q) || (i.tag || "").includes(q);
}
/* item attivi il cui prossimo ripasso è <= oggi */
function scaduti(oggi){
  const rit = [], due = [];
  attivi().forEach(item => {
    const s = prossimaScadenza(item);
    if (!s) return;
    if (s.data < oggi) rit.push({ item, s });
    else if (s.data === oggi) due.push({ item, s });
  });
  rit.sort((a, b) => a.s.data.localeCompare(b.s.data));
  return { rit, due };
}
function prossimi(oggi){
  const limite = addDays(oggi, HORIZON_GIORNI);
  const out = [];
  attivi().forEach(item => {
    const s = prossimaScadenza(item);
    if (s && s.data > oggi && s.data <= limite) out.push({ item, s });
  });
  out.sort((a, b) => a.s.data.localeCompare(b.s.data));
  return out;
}
function fattiOggi(oggi){
  const out = [];
  data.items.forEach(item => {
    item.scadenze.forEach(s => {
      if (s.fatto && s.dataFatto === oggi) out.push({ item, s });
    });
  });
  return out;
}

/* ===================== Render ===================== */
function esc(s){
  return String(s).replace(/[&<>"']/g, c => ({ "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;" }[c]));
}
function render(){
  const oggi = todayYMD();
  const { rit, due } = scaduti(oggi);

  const head = document.getElementById("headCount");
  const nDaFare = rit.length + due.length;
  head.textContent = nDaFare > 0 ? "da ripassare: " : "";
  if (nDaFare > 0) { const b = document.createElement("b"); b.textContent = nDaFare; head.appendChild(b); }

  const badge = document.getElementById("tabBadge");
  badge.classList.toggle("hidden", nDaFare === 0);
  badge.textContent = nDaFare;

  document.querySelectorAll(".tab").forEach(t => t.classList.toggle("active", t.dataset.view === view));
  document.getElementById("fabAdd").classList.toggle("hidden", view === "opzioni");

  const main = document.getElementById("main");
  if (view === "oggi")          main.innerHTML = renderOggi(oggi, rit, due);
  else if (view === "tutti")    main.innerHTML = renderTutti(oggi);
  else if (view === "archivio") main.innerHTML = renderArchivio();
  else                          main.innerHTML = renderOpzioni();
}

function rigaRipasso({ item, s }, oggi, tipo){
  const late = tipo === "ritardo" ? diffDays(oggi, s.data) : 0;
  const sub = tipo === "ritardo"
    ? 'era il ' + fmtHuman(s.data) + ' · <span class="late">' + late + (late === 1 ? " giorno" : " giorni") + ' fa</span>'
    : (INTERVALLI[s.n - 1].label + " · studiato il " + fmtHuman(item.dataStudio));
  return '<div class="row">' +
    '<button class="check" type="button" data-act="toggle" data-id="' + item.id + '" data-n="' + s.n + '" aria-label="Segna fatto"></button>' +
    '<div class="row-main"><div class="row-title">' + esc(item.titolo) +
      (item.tag ? '<span class="tagchip">' + esc(item.tag) + '</span>' : "") +
    '</div><div class="row-sub">' + sub + '</div></div>' +
    '<button class="mini-btn snooze" type="button" data-act="snooze" data-id="' + item.id + '" data-n="' + s.n + '" title="Rimanda a domani" aria-label="Rimanda a domani">⏭</button>' +
    '<span class="rbadge ' + tipo + '">R' + s.n + '/4</span>' +
  '</div>';
}

function renderOggi(oggi, rit, due){
  let h = "";
  if (rit.length) {
    h += '<div class="section ritardo"><div class="sec-head"><span class="sec-emoji">⏰</span>' +
      '<span class="sec-name">In ritardo</span><span class="sec-count">' + rit.length + '</span></div>' +
      rit.map(x => rigaRipasso(x, oggi, "ritardo")).join("") + '</div>';
  }
  if (due.length) {
    h += '<div class="section oggi"><div class="sec-head"><span class="sec-emoji">📖</span>' +
      '<span class="sec-name">Oggi da ripassare</span><span class="sec-count">' + due.length + '</span></div>' +
      due.map(x => rigaRipasso(x, oggi, "oggi")).join("") + '</div>';
  }
  if (!rit.length && !due.length) {
    h += '<div class="section"><div class="empty"><div class="big">🎉</div>' +
      '<p><b>Nessun ripasso oggi</b></p><p>Aggiungi quello che studi con il tasto +</p></div></div>';
  }

  const fatti = fattiOggi(oggi);
  if (fatti.length) {
    h += '<div class="section fatti"><div class="sec-head"><span class="sec-emoji">✅</span>' +
      '<span class="sec-name">Fatti oggi</span><span class="sec-count">' + fatti.length + '</span></div>' +
      fatti.map(({ item, s }) =>
        '<div class="row">' +
        '<button class="check done" type="button" data-act="toggle" data-id="' + item.id + '" data-n="' + s.n + '" aria-label="Annulla">✓</button>' +
        '<div class="row-main"><div class="row-title done">' + esc(item.titolo) + '</div>' +
        '<div class="row-sub">' + (s.n < 4 ? "prossimo: " + fmtHuman(item.scadenze[s.n].data) : "era l'ultimo — consolidato 🏆") + '</div></div>' +
        '<span class="rbadge ok">R' + s.n + '/4</span></div>'
      ).join("") + '</div>';
  }

  const next = prossimi(oggi);
  if (next.length) {
    let rows = "", lastDate = "";
    next.forEach(x => {
      if (x.s.data !== lastDate) {
        lastDate = x.s.data;
        const d = diffDays(x.s.data, oggi);
        rows += '<div class="datechip">' + fmtHuman(x.s.data) + (d === 1 ? " · domani" : " · tra " + d + " giorni") + '</div>';
      }
      rows += '<div class="row">' +
        '<div class="row-main"><div class="row-title">' + esc(x.item.titolo) +
        (x.item.tag ? '<span class="tagchip">' + esc(x.item.tag) + '</span>' : "") +
        '</div></div><span class="rbadge futuro">R' + x.s.n + '/4</span></div>';
    });
    h += '<div class="section futuro"><div class="sec-head"><span class="sec-emoji">📅</span>' +
      '<span class="sec-name">Prossimi ' + HORIZON_GIORNI + ' giorni</span><span class="sec-count">' + next.length + '</span></div>' +
      rows + '</div>';
  }
  return h;
}

function cardItem(item, oggi){
  const steps = item.scadenze.map(s => {
    let cls = "step";
    if (s.fatto) cls += " done";
    else if (s.data <= oggi && prossimaScadenza(item) === s) cls += " due";
    else if (prossimaScadenza(item) === s) cls += " next";
    return '<div class="' + cls + '" data-act="toggle" data-id="' + item.id + '" data-n="' + s.n + '" role="button">' +
      '<div class="s-n">' + (s.fatto ? "✓ " : "") + 'R' + s.n + '</div>' +
      '<div class="s-d">' + fmtHuman(s.fatto ? (s.dataFatto || s.data) : s.data) + '</div></div>';
  }).join("");
  return '<div class="item-card">' +
    '<div class="item-head"><div class="item-title">' + esc(item.titolo) +
      (item.tag ? '<span class="tagchip">' + esc(item.tag) + '</span>' : "") + '</div>' +
    '<div class="item-actions">' +
      '<button class="mini-btn" type="button" data-act="edit" data-id="' + item.id + '" title="Modifica" aria-label="Modifica">✏️</button>' +
      '<button class="mini-btn" type="button" data-act="ics" data-id="' + item.id + '" title="Esporta .ics" aria-label="Esporta calendario">📅</button>' +
      '<button class="mini-btn" type="button" data-act="del" data-id="' + item.id + '" title="Elimina" aria-label="Elimina">🗑</button>' +
    '</div></div>' +
    '<div class="item-sub">studiato il ' + fmtLong(item.dataStudio) + '</div>' +
    '<div class="steps">' + steps + '</div></div>';
}

function searchBar(){
  return '<div class="searchwrap"><input type="search" id="searchBox" placeholder="Cerca titolo o tag…" ' +
    'value="' + esc(searchQ) + '" autocomplete="off" autocapitalize="off" spellcheck="false"></div>';
}

function chipsFiltro(){
  const tags = tuttiITag();
  if (!tags.length) return "";
  let h = '<div class="chips"><button class="chip' + (tagFilter === "" ? " active" : "") + '" data-act="filter" data-tag="" type="button">tutti</button>';
  tags.forEach(t => {
    h += '<button class="chip' + (tagFilter === t ? " active" : "") + '" data-act="filter" data-tag="' + esc(t) + '" type="button">' + esc(t) + '</button>';
  });
  return h + '</div>';
}

function renderTutti(oggi){
  const base = attivi();
  const list = base.filter(i => (!tagFilter || i.tag === tagFilter) && matchSearch(i));
  list.sort((a, b) => {
    const sa = prossimaScadenza(a), sb = prossimaScadenza(b);
    return (sa ? sa.data : "9999").localeCompare(sb ? sb.data : "9999");
  });
  let h = base.length ? searchBar() : "";
  h += chipsFiltro();
  if (!list.length) {
    h += base.length
      ? '<div class="section"><div class="empty"><div class="big">🔍</div><p><b>Nessun risultato</b></p></div></div>'
      : '<div class="section"><div class="empty"><div class="big">📚</div><p><b>Nessun item attivo</b></p>' +
        '<p>Aggiungi quello che studi con il tasto +</p></div></div>';
  } else {
    h += '<div class="section"><div class="sec-head"><span class="sec-emoji">📚</span>' +
      '<span class="sec-name">Item attivi</span><span class="sec-count">' + list.length + '</span></div>' +
      list.map(i => cardItem(i, oggi)).join("") + '</div>';
    h += '<button class="wide-btn" type="button" data-act="icsAll">📅 Esporta .ics di tutti (' + list.length + ')</button>';
  }
  return h;
}

function renderArchivio(){
  const base = consolidati();
  const list = base.filter(i => (!tagFilter || i.tag === tagFilter) && matchSearch(i));
  list.sort((a, b) => b.dataStudio.localeCompare(a.dataStudio));
  let h = base.length ? searchBar() : "";
  h += chipsFiltro();
  if (!list.length) {
    h += base.length
      ? '<div class="section"><div class="empty"><div class="big">🔍</div><p><b>Nessun risultato</b></p></div></div>'
      : '<div class="section"><div class="empty"><div class="big">🏆</div><p><b>Archivio vuoto</b></p>' +
        '<p>Qui finiscono gli item dopo il 4° ripasso</p></div></div>';
    return h;
  }
  h += '<div class="section fatti"><div class="sec-head"><span class="sec-emoji">🏆</span>' +
    '<span class="sec-name">Consolidati</span><span class="sec-count">' + list.length + '</span></div>' +
    list.map(item => {
      const fine = item.scadenze[3].dataFatto || item.scadenze[3].data;
      return '<div class="item-card">' +
        '<div class="item-head"><div class="item-title">' + esc(item.titolo) +
          (item.tag ? '<span class="tagchip">' + esc(item.tag) + '</span>' : "") + '</div>' +
        '<div class="item-actions">' +
          '<button class="mini-btn" type="button" data-act="edit" data-id="' + item.id + '" title="Modifica" aria-label="Modifica">✏️</button>' +
          '<button class="mini-btn" type="button" data-act="del" data-id="' + item.id + '" title="Elimina" aria-label="Elimina">🗑</button>' +
        '</div></div>' +
        '<div class="item-sub">studiato il ' + fmtLong(item.dataStudio) + ' · consolidato il ' + fmtLong(fine) + '</div>' +
        '<div class="steps">' + item.scadenze.map(s =>
          '<div class="step done" data-act="toggle" data-id="' + item.id + '" data-n="' + s.n + '" role="button">' +
          '<div class="s-n">✓ R' + s.n + '</div><div class="s-d">' + fmtHuman(s.dataFatto || s.data) + '</div></div>'
        ).join("") + '</div></div>';
    }).join("") + '</div>';
  return h;
}

function renderOpzioni(){
  let h = '<div class="section"><div class="sec-head"><span class="sec-emoji">🔄</span><span class="sec-name">Sincronizzazione (Pantry)</span></div>';
  h += '<div class="opt-block">';
  if (!pantryId) {
    h += '<p>Con Pantry i dati si sincronizzano tra iPhone e Mac (stesso sistema del CDF Tracker — puoi usare lo stesso Pantry ID).</p>' +
      '<ol><li>Apri <a class="link" href="https://getpantry.cloud" target="_blank" rel="noopener">getpantry.cloud</a></li>' +
      '<li>Inserisci la tua email e premi <b>Get a Pantry</b> (o recupera l’ID che usi già)</li>' +
      '<li>Copia il <b>Pantry ID</b> e incollalo qui sotto</li></ol>';
  } else {
    h += '<p>Connesso. I dati si salvano su Pantry ad ogni modifica ed è da lì che le notifiche ntfy leggono i ripassi del giorno.</p>';
  }
  h += '<div class="field"><label for="pantryInput">Pantry ID</label>' +
    '<input type="text" id="pantryInput" placeholder="incolla qui il codice…" value="' + esc(pantryId) + '" autocapitalize="off" autocorrect="off" spellcheck="false"></div>' +
    '<button class="wide-btn primary" type="button" data-act="pantrySave">' + (pantryId ? "Aggiorna" : "Connetti") + '</button>' +
    (pantryId ? '<button class="wide-btn" type="button" data-act="pantryOff">Disconnetti</button>' : "") +
    '</div></div>';

  h += '<div class="section"><div class="sec-head"><span class="sec-emoji">🔔</span><span class="sec-name">Notifiche sul telefono (ntfy)</span></div>' +
    '<div class="opt-block">' +
    '<p>Un job automatico legge i dati da Pantry e manda un riepilogo alle <b>7:00</b> e alle <b>20:00</b> nei giorni in cui c’è qualcosa da ripassare.</p>' +
    '<ol><li>Installa l’app gratuita <a class="link" href="https://apps.apple.com/app/ntfy/id1625396347" target="_blank" rel="noopener">ntfy</a> su iPhone</li>' +
    '<li>Tocca <b>+</b> e iscriviti al topic indicato nel README del progetto</li>' +
    '<li>Fine: le notifiche arrivano anche ad app chiusa</li></ol>' +
    '</div></div>';

  h += '<div class="section"><div class="sec-head"><span class="sec-emoji">💾</span><span class="sec-name">Backup</span></div>' +
    '<div class="opt-block">' +
    '<p>Pantry e la memoria del browser non sono eterni: ogni tanto scarica una copia dei dati. L’import <b>unisce</b> il file con i dati presenti, non cancella nulla.</p>' +
    '<button class="wide-btn" type="button" data-act="backup">💾 Scarica backup (JSON)</button>' +
    '<button class="wide-btn" type="button" data-act="importa">📥 Importa backup</button>' +
    '<input type="file" id="importFile" accept=".json,application/json" class="hidden">' +
    '</div></div>';

  h += '<div class="section"><div class="sec-head"><span class="sec-emoji">📅</span><span class="sec-name">Calendario Apple (.ics)</span></div>' +
    '<div class="opt-block">' +
    '<p>In alternativa (o in aggiunta) puoi importare i ripassi come eventi con avviso nel Calendario. Consiglio: crea prima un calendario dedicato <b>“Ripassi”</b> così li tieni separati.</p>' +
    '<button class="wide-btn" type="button" data-act="icsAll">📅 Esporta .ics degli item attivi</button>' +
    '</div></div>';
  return h;
}

/* ===================== Toast ===================== */
let toastTimer = null;
function toast(msg, opts){
  document.querySelectorAll(".toast").forEach(t => t.remove());
  const el = document.createElement("div");
  el.className = "toast" + (opts && opts.onClick ? " with-action" : "");
  const span = document.createElement("span");
  span.textContent = msg;
  el.appendChild(span);
  if (opts && opts.onClick) {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "toast-btn";
    b.textContent = opts.label || "Annulla";
    b.addEventListener("click", () => { el.remove(); opts.onClick(); });
    el.appendChild(b);
  }
  document.body.appendChild(el);
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.remove(), (opts && opts.ms) || 2600);
}

/* ===================== Backup JSON ===================== */
function scaricaFile(contenuto, nomeFile, mime){
  const blob = new Blob([contenuto], { type: mime });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = nomeFile;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500);
}
function scaricaBackup(){
  scaricaFile(JSON.stringify(data, null, 2), "ripassi-backup-" + todayYMD() + ".json", "application/json");
  toast("💾 Backup scaricato (" + data.items.length + " item)");
}
function importaBackup(file){
  file.text().then(txt => {
    const imp = JSON.parse(txt);
    if (!imp || !Array.isArray(imp.items)) throw new Error("formato non valido");
    imp.notified = data.notified; // il marcatore notifiche resta quello corrente
    mergeRemote(imp);
    touch();
    render();
    toast("📥 Import completato: ora " + data.items.length + " item");
  }).catch(() => toast("⚠️ File di backup non valido"));
}

/* ===================== Export .ics ===================== */
function icsEscape(s){
  return String(s).replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\n/g, "\\n");
}
function icsForItems(items){
  const oggi = todayYMD();
  const stamp = new Date().toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
  const L = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Ripassi//IT",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    "X-WR-CALNAME:Ripassi",
  ];
  let count = 0;
  items.forEach(item => {
    item.scadenze.forEach(s => {
      if (s.fatto || s.data < oggi) return; // solo scadenze future non fatte
      count++;
      const d = s.data.replace(/-/g, "");
      L.push(
        "BEGIN:VEVENT",
        "UID:" + item.id + "-r" + s.n + "@ripassi",
        "DTSTAMP:" + stamp,
        "DTSTART:" + d + "T070000",
        "DTEND:" + d + "T073000",
        "SUMMARY:" + icsEscape("📚 Ripasso " + s.n + "/4 — " + item.titolo),
        "DESCRIPTION:" + icsEscape((item.tag ? "[" + item.tag + "] " : "") + "Studiato il " + item.dataStudio + ". Intervallo: " + INTERVALLI[s.n - 1].label + "."),
        "BEGIN:VALARM",
        "ACTION:DISPLAY",
        "DESCRIPTION:" + icsEscape("Ripasso: " + item.titolo),
        "TRIGGER:-PT0M",
        "END:VALARM",
        "BEGIN:VALARM",
        "ACTION:DISPLAY",
        "DESCRIPTION:" + icsEscape("Ripasso (sera): " + item.titolo),
        "TRIGGER;RELATED=START:PT13H",
        "END:VALARM",
        "END:VEVENT"
      );
    });
  });
  L.push("END:VCALENDAR");
  return { text: L.join("\r\n") + "\r\n", count };
}
function scaricaIcs(items, nomeFile){
  const { text, count } = icsForItems(items);
  if (!count) { toast("Nessuna scadenza futura da esportare"); return; }
  scaricaFile(text, nomeFile, "text/calendar;charset=utf-8");
  toast("📅 " + count + (count === 1 ? " evento esportato" : " eventi esportati"));
}

/* ===================== Modal nuovo/modifica item ===================== */
function apriModal(item){
  editId = item ? item.id : null;
  document.getElementById("modalTitle").textContent = item ? "Modifica item" : "Nuovo item studiato";
  document.getElementById("btnSave").textContent = item ? "Salva" : "Aggiungi";
  document.getElementById("fTitolo").value = item ? item.titolo : "";
  document.getElementById("fTag").value = item ? item.tag : "";
  document.getElementById("fData").value = item ? item.dataStudio : todayYMD();
  const dl = document.getElementById("tagList");
  dl.innerHTML = tuttiITag().map(t => '<option value="' + esc(t) + '">').join("");
  aggiornaPreview();
  document.getElementById("modalOverlay").classList.remove("hidden");
  setTimeout(() => document.getElementById("fTitolo").focus(), 60);
}
function chiudiModal(){
  editId = null;
  document.getElementById("modalOverlay").classList.add("hidden");
}
function aggiornaPreview(){
  const d = document.getElementById("fData").value || todayYMD();
  document.getElementById("datePreview").innerHTML =
    "Ripassi in programma:<br>" +
    INTERVALLI.map(iv => "<b>R" + iv.n + "</b> " + fmtHuman(iv.calc(d)) + " <small>(" + iv.label + ")</small>").join(" · ");
}
function salvaModal(){
  const titolo = document.getElementById("fTitolo").value.trim();
  if (!titolo) { document.getElementById("fTitolo").focus(); return; }
  const tag = document.getElementById("fTag").value.trim().toLowerCase();
  const dataStudio = document.getElementById("fData").value || todayYMD();
  if (editId) {
    const item = trovaItem(editId);
    if (item) {
      item.titolo = titolo;
      item.tag = tag;
      item.dataStudio = dataStudio;
      riprogramma(item);
      item.mod = new Date().toISOString();
      touch();
      toast("✏️ Salvato");
    }
  } else {
    nuovoItem(titolo, tag, dataStudio);
    toast("Aggiunto — primo ripasso " + fmtHuman(addDays(dataStudio, 1)));
  }
  chiudiModal();
  render();
}

/* ===================== Eventi ===================== */
document.addEventListener("click", e => {
  const t = e.target.closest("[data-act],[data-view]");
  if (!t) return;
  if (t.dataset.view) { view = t.dataset.view; render(); return; }
  const act = t.dataset.act;
  if (act === "toggle")      toggleScadenza(t.dataset.id, Number(t.dataset.n));
  else if (act === "snooze") rinviaScadenza(t.dataset.id, Number(t.dataset.n));
  else if (act === "del")    eliminaItem(t.dataset.id);
  else if (act === "edit")   { const i = trovaItem(t.dataset.id); if (i) apriModal(i); }
  else if (act === "ics")    { const i = trovaItem(t.dataset.id); if (i) scaricaIcs([i], "ripasso-" + i.titolo.toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0, 30) + ".ics"); }
  else if (act === "icsAll") scaricaIcs(attivi(), "ripassi.ics");
  else if (act === "backup") scaricaBackup();
  else if (act === "importa") document.getElementById("importFile").click();
  else if (act === "filter") { tagFilter = t.dataset.tag; render(); }
  else if (act === "pantrySave") {
    const v = document.getElementById("pantryInput").value.trim();
    if (!v) return;
    pantryId = v;
    try { localStorage.setItem(PANTRY_KEY, v); } catch(err){}
    toast("Connessione a Pantry…");
    pullRemote();
  }
  else if (act === "pantryOff") {
    pantryId = "";
    try { localStorage.removeItem(PANTRY_KEY); } catch(err){}
    setSync("off");
    render();
    toast("Sync disattivata (i dati restano sul dispositivo)");
  }
});
document.addEventListener("input", e => {
  if (e.target.id !== "searchBox") return;
  searchQ = e.target.value;
  const pos = e.target.selectionStart;
  render(); // ricrea anche il campo: ripristina focus e cursore
  const box = document.getElementById("searchBox");
  if (box) { box.focus(); try { box.setSelectionRange(pos, pos); } catch(err){} }
});
document.addEventListener("change", e => {
  if (e.target.id === "importFile" && e.target.files && e.target.files[0]) {
    importaBackup(e.target.files[0]);
    e.target.value = "";
  }
});
document.getElementById("fabAdd").addEventListener("click", () => apriModal());
document.getElementById("btnCancel").addEventListener("click", chiudiModal);
document.getElementById("btnSave").addEventListener("click", salvaModal);
document.getElementById("fData").addEventListener("change", aggiornaPreview);
document.getElementById("modalOverlay").addEventListener("click", e => {
  if (e.target === document.getElementById("modalOverlay")) chiudiModal();
});
document.getElementById("fTitolo").addEventListener("keydown", e => { if (e.key === "Enter") salvaModal(); });
document.getElementById("syncPill").addEventListener("click", () => { view = "opzioni"; render(); });

/* ===================== Avvio ===================== */
render();
setSync(syncState);
if (pantryId) pullRemote();
if ("serviceWorker" in navigator && location.protocol !== "file:") {
  navigator.serviceWorker.register("sw.js").catch(() => {});
}
/* ricarica quando l'app torna in primo piano; spinge i salvataggi in coda quando va in background */
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "hidden") flushSave();
  else if (pantryId) pullRemote();
});
window.addEventListener("pagehide", flushSave);
