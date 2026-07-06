/* =====================================================================
   RIPASSI — spaced repetition personale
   Intervalli fissi: +1 giorno, +1 settimana, +1 mese, +6 mesi.
   Persistenza: localStorage + sync opzionale su Pantry (stesso pattern CDF).
   ===================================================================== */

/* ===================== Costanti ===================== */
const PANTRY_KEY = "ripassiPantryId";
const DATA_KEY   = "ripassiData";
const BASKET     = "ripassi";
const HORIZON_GIORNI = 7; // "prossimi giorni" nella vista Oggi

const INTERVALLI = [
  { n: 1, label: "+1 giorno",     calc: d => addDays(d, 1)   },
  { n: 2, label: "+1 settimana",  calc: d => addDays(d, 7)   },
  { n: 3, label: "+1 mese",       calc: d => addMonths(d, 1) },
  { n: 4, label: "+6 mesi",       calc: d => addMonths(d, 6) },
];

/* ===================== Date utils (stringhe YYYY-MM-DD, fuso locale) ===================== */
function pad2(n){ return String(n).padStart(2, "0"); }
function fmtYMD(dt){ return dt.getFullYear() + "-" + pad2(dt.getMonth()+1) + "-" + pad2(dt.getDate()); }
function parseYMD(s){ const [y,m,d] = s.split("-").map(Number); return new Date(y, m-1, d); }
function todayYMD(){ return fmtYMD(new Date()); }
function addDays(s, n){ const d = parseYMD(s); d.setDate(d.getDate() + n); return fmtYMD(d); }
function addMonths(s, n){
  const d = parseYMD(s); const day = d.getDate();
  d.setDate(1); d.setMonth(d.getMonth() + n);
  const ultimo = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
  d.setDate(Math.min(day, ultimo));
  return fmtYMD(d);
}
function diffDays(a, b){ return Math.round((parseYMD(a) - parseYMD(b)) / 86400000); }
function fmtHuman(s){
  const d = parseYMD(s);
  return d.toLocaleDateString("it-IT", { weekday: "short", day: "numeric", month: "short" });
}
function fmtLong(s){
  const d = parseYMD(s);
  return d.toLocaleDateString("it-IT", { day: "numeric", month: "long", year: "numeric" });
}

/* ===================== Stato ===================== */
let data = loadLocal() || { items: [], updatedAt: null };
let pantryId = "";
try { pantryId = localStorage.getItem(PANTRY_KEY) || ""; } catch(e){}
let view = "oggi";
let tagFilter = "";

function loadLocal(){
  try {
    const raw = localStorage.getItem(DATA_KEY);
    if (!raw) return null;
    const d = JSON.parse(raw);
    if (!d || !Array.isArray(d.items)) return null;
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
async function pullRemote(){
  if (!pantryId) return;
  setSync("saving");
  try {
    const r = await fetch(pantryUrl(), { method: "GET", cache: "no-store" });
    if (r.ok) {
      const remote = await r.json();
      delete remote._metadata;
      const remoteT = remote && remote.updatedAt ? Date.parse(remote.updatedAt) : 0;
      const localT  = data.updatedAt ? Date.parse(data.updatedAt) : 0;
      if (remote && Array.isArray(remote.items) && remoteT > localT) {
        data = remote;
        saveLocal();
      } else if (localT > remoteT) {
        await pushRemote();
      }
      setSync("ok");
    } else {
      // basket inesistente: primo avvio, spingiamo i dati locali
      await pushRemote();
      setSync("ok");
    }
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
    try { await pushRemote(); setSync("ok"); }
    catch(e){ setSync("error"); }
  }, 900);
}
function touch(){
  data.updatedAt = new Date().toISOString();
  scheduleSave();
}

/* ===================== Operazioni sugli item ===================== */
function nuovoItem(titolo, tag, dataStudio){
  const id = Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  const scadenze = INTERVALLI.map(iv => ({ n: iv.n, data: iv.calc(dataStudio), fatto: false, dataFatto: null }));
  data.items.push({ id, titolo, tag: tag || "", dataStudio, scadenze, stato: "attivo" });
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
  const era = item.stato;
  aggiornaStato(item);
  touch();
  render();
  if (item.stato === "consolidato" && era !== "consolidato") {
    toast("🏆 «" + item.titolo + "» consolidato!");
  }
}
function eliminaItem(id){
  const item = trovaItem(id);
  if (!item) return;
  if (!confirm("Eliminare «" + item.titolo + "»?")) return;
  data.items = data.items.filter(i => i.id !== id);
  touch();
  render();
}

/* ===================== Derivati per le viste ===================== */
function attivi(){ return data.items.filter(i => i.stato === "attivo"); }
function consolidati(){ return data.items.filter(i => i.stato === "consolidato"); }
function tuttiITag(){
  const set = new Set();
  data.items.forEach(i => { if (i.tag) set.add(i.tag); });
  return [...set].sort((a, b) => a.localeCompare(b, "it"));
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
      '<button class="mini-btn" type="button" data-act="ics" data-id="' + item.id + '" title="Esporta .ics" aria-label="Esporta calendario">📅</button>' +
      '<button class="mini-btn" type="button" data-act="del" data-id="' + item.id + '" title="Elimina" aria-label="Elimina">🗑</button>' +
    '</div></div>' +
    '<div class="item-sub">studiato il ' + fmtLong(item.dataStudio) + '</div>' +
    '<div class="steps">' + steps + '</div></div>';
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
  const list = attivi().filter(i => !tagFilter || i.tag === tagFilter);
  list.sort((a, b) => {
    const sa = prossimaScadenza(a), sb = prossimaScadenza(b);
    return (sa ? sa.data : "9999").localeCompare(sb ? sb.data : "9999");
  });
  let h = chipsFiltro();
  if (!list.length) {
    h += '<div class="section"><div class="empty"><div class="big">📚</div><p><b>Nessun item attivo</b></p>' +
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
  const list = consolidati().filter(i => !tagFilter || i.tag === tagFilter);
  list.sort((a, b) => b.dataStudio.localeCompare(a.dataStudio));
  let h = chipsFiltro();
  if (!list.length) {
    h += '<div class="section"><div class="empty"><div class="big">🏆</div><p><b>Archivio vuoto</b></p>' +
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

  h += '<div class="section"><div class="sec-head"><span class="sec-emoji">📅</span><span class="sec-name">Calendario Apple (.ics)</span></div>' +
    '<div class="opt-block">' +
    '<p>In alternativa (o in aggiunta) puoi importare i ripassi come eventi con avviso nel Calendario. Consiglio: crea prima un calendario dedicato <b>“Ripassi”</b> così li tieni separati.</p>' +
    '<button class="wide-btn" type="button" data-act="icsAll">📅 Esporta .ics degli item attivi</button>' +
    '</div></div>';
  return h;
}

/* ===================== Toast ===================== */
let toastTimer = null;
function toast(msg){
  document.querySelectorAll(".toast").forEach(t => t.remove());
  const el = document.createElement("div");
  el.className = "toast";
  el.textContent = msg;
  document.body.appendChild(el);
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.remove(), 2600);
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
  const blob = new Blob([text], { type: "text/calendar;charset=utf-8" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = nomeFile;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500);
  toast("📅 " + count + (count === 1 ? " evento esportato" : " eventi esportati"));
}

/* ===================== Modal nuovo item ===================== */
function apriModal(){
  document.getElementById("fTitolo").value = "";
  document.getElementById("fTag").value = "";
  document.getElementById("fData").value = todayYMD();
  const dl = document.getElementById("tagList");
  dl.innerHTML = tuttiITag().map(t => '<option value="' + esc(t) + '">').join("");
  aggiornaPreview();
  document.getElementById("modalOverlay").classList.remove("hidden");
  setTimeout(() => document.getElementById("fTitolo").focus(), 60);
}
function chiudiModal(){
  document.getElementById("modalOverlay").classList.add("hidden");
}
function aggiornaPreview(){
  const d = document.getElementById("fData").value || todayYMD();
  document.getElementById("datePreview").innerHTML =
    "Ripassi in programma:<br>" +
    INTERVALLI.map(iv => "<b>R" + iv.n + "</b> " + fmtHuman(iv.calc(d)) + " <small>(" + iv.label + ")</small>").join(" · ");
}
function salvaNuovo(){
  const titolo = document.getElementById("fTitolo").value.trim();
  if (!titolo) { document.getElementById("fTitolo").focus(); return; }
  const tag = document.getElementById("fTag").value.trim().toLowerCase();
  const dataStudio = document.getElementById("fData").value || todayYMD();
  nuovoItem(titolo, tag, dataStudio);
  chiudiModal();
  render();
  toast("Aggiunto — primo ripasso " + fmtHuman(addDays(dataStudio, 1)));
}

/* ===================== Eventi ===================== */
document.addEventListener("click", e => {
  const t = e.target.closest("[data-act],[data-view]");
  if (!t) return;
  if (t.dataset.view) { view = t.dataset.view; render(); return; }
  const act = t.dataset.act;
  if (act === "toggle")      toggleScadenza(t.dataset.id, Number(t.dataset.n));
  else if (act === "del")    eliminaItem(t.dataset.id);
  else if (act === "ics")    { const i = trovaItem(t.dataset.id); if (i) scaricaIcs([i], "ripasso-" + i.titolo.toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0, 30) + ".ics"); }
  else if (act === "icsAll") scaricaIcs(attivi(), "ripassi.ics");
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
document.getElementById("fabAdd").addEventListener("click", apriModal);
document.getElementById("btnCancel").addEventListener("click", chiudiModal);
document.getElementById("btnSave").addEventListener("click", salvaNuovo);
document.getElementById("fData").addEventListener("change", aggiornaPreview);
document.getElementById("modalOverlay").addEventListener("click", e => {
  if (e.target === document.getElementById("modalOverlay")) chiudiModal();
});
document.getElementById("fTitolo").addEventListener("keydown", e => { if (e.key === "Enter") salvaNuovo(); });
document.getElementById("syncPill").addEventListener("click", () => { view = "opzioni"; render(); });

/* ===================== Avvio ===================== */
render();
setSync(syncState);
if (pantryId) pullRemote();
/* ricarica i dati quando l'app torna in primo piano (es. da Home iPhone) */
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible" && pantryId) pullRemote();
});
