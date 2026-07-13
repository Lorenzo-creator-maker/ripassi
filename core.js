/* =====================================================================
   RIPASSI — core condiviso: date e pianificazione dei ripassi.
   Caricato come <script> classico prima di app.js; i test Node lo
   valutano con new Function (vedi test/core.test.mjs).
   ===================================================================== */

/* ===================== Intervalli ===================== */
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
  const opts = { weekday: "short", day: "numeric", month: "short" };
  if (d.getFullYear() !== new Date().getFullYear()) opts.year = "numeric";
  return d.toLocaleDateString("it-IT", opts);
}
function fmtLong(s){
  const d = parseYMD(s);
  return d.toLocaleDateString("it-IT", { day: "numeric", month: "long", year: "numeric" });
}

/* ===================== Riprogrammazione ===================== */
/* Se un ripasso è stato fatto in ritardo rispetto al piano, le scadenze
   successive non fatte slittano in avanti dello stesso numero di giorni
   (mai anticipate: chi ripassa in anticipo mantiene il piano originale).
   `extra` è il rinvio manuale per singola scadenza ("rimanda a domani").
   Invariante: data non fatta = pianificata + slittamento + extra. */
function riprogramma(item){
  let slitta = 0;
  item.scadenze.forEach(s => {
    const pianificata = INTERVALLI[s.n - 1].calc(item.dataStudio);
    if (s.fatto) {
      if (s.dataFatto) slitta = Math.max(slitta, diffDays(s.dataFatto, pianificata));
    } else {
      s.data = addDays(pianificata, slitta + (s.extra || 0));
    }
  });
}
