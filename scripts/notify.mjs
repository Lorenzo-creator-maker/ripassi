/**
 * notify.mjs — digest ripassi via ntfy.
 * Gira su GitHub Actions (cron 5,6,18,19 UTC): manda la notifica solo quando
 * a Roma sono le 7 o le 20, così l'orario resta giusto con ora legale e solare.
 *
 * Env richieste:  PANTRY_ID, NTFY_TOPIC
 * Env opzionali:  APP_URL (link aperto toccando la notifica),
 *                 FORCE_MODE=morning|evening (bypassa il controllo orario, per test),
 *                 MOCK_FILE (path a un JSON locale al posto di Pantry, per test)
 */

const PANTRY_ID  = process.env.PANTRY_ID || "";
const NTFY_TOPIC = process.env.NTFY_TOPIC || "";
const APP_URL    = process.env.APP_URL || "";
const FORCE_MODE = process.env.FORCE_MODE || "";
const MOCK_FILE  = process.env.MOCK_FILE || "";

/* ---------- ora e data a Roma ---------- */
function romeNow() {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Rome", hour12: false,
    year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit",
  }).formatToParts(new Date());
  const get = t => parts.find(p => p.type === t).value;
  return { today: `${get("year")}-${get("month")}-${get("day")}`, hour: Number(get("hour")) % 24 };
}

const { today, hour } = romeNow();
const mode = FORCE_MODE || (hour === 7 ? "morning" : hour === 20 ? "evening" : "");
if (!mode) {
  console.log(`Ora a Roma: ${hour} — fuori dalle finestre 7/20, esco.`);
  process.exit(0);
}

/* ---------- dati ---------- */
async function loadData() {
  if (MOCK_FILE) {
    const { readFileSync } = await import("node:fs");
    return JSON.parse(readFileSync(MOCK_FILE, "utf8"));
  }
  if (!PANTRY_ID) { console.error("PANTRY_ID mancante"); process.exit(1); }
  const url = `https://getpantry.cloud/apiv1/pantry/${encodeURIComponent(PANTRY_ID)}/basket/ripassi`;
  const r = await fetch(url, { cache: "no-store" });
  if (!r.ok) {
    // basket non ancora creato (nessun dato salvato dall'app): niente da notificare
    console.log(`Pantry ${r.status}: basket assente o non raggiungibile, esco.`);
    process.exit(0);
  }
  return r.json();
}

const data = await loadData();
const items = Array.isArray(data.items) ? data.items : [];

/* prossima scadenza non fatta per ogni item attivo, se <= oggi */
const due = [];
for (const item of items) {
  if (item.stato !== "attivo") continue;
  const s = (item.scadenze || []).find(x => !x.fatto);
  if (s && s.data <= today) {
    const late = Math.round((Date.parse(today) - Date.parse(s.data)) / 86400000);
    due.push({ titolo: item.titolo, tag: item.tag, n: s.n, late });
  }
}

if (!due.length) {
  console.log("Nessun ripasso in scadenza: nessuna notifica.");
  process.exit(0);
}

due.sort((a, b) => b.late - a.late);
const righe = due.map(d =>
  `• ${d.titolo} (R${d.n}/4${d.late > 0 ? `, in ritardo di ${d.late}g` : ""})${d.tag ? ` · ${d.tag}` : ""}`
);
const nRitardo = due.filter(d => d.late > 0).length;

const title = mode === "morning"
  ? `Ripassi di oggi: ${due.length}`
  : `Ancora da ripassare: ${due.length}`;
const message = righe.join("\n") + (APP_URL ? "" : "");

/* ---------- invio ntfy ---------- */
if (!NTFY_TOPIC) { console.error("NTFY_TOPIC mancante"); process.exit(1); }
const payload = {
  topic: NTFY_TOPIC,
  title,
  message,
  tags: [mode === "morning" ? "books" : "crescent_moon"],
  priority: nRitardo > 0 ? 4 : 3,
};
if (APP_URL) payload.click = APP_URL;

const res = await fetch("https://ntfy.sh", {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(payload),
});
if (!res.ok) {
  console.error(`ntfy ha risposto ${res.status}: ${await res.text()}`);
  process.exit(1);
}
console.log(`Notifica inviata (${mode}): ${due.length} ripassi, ${nRitardo} in ritardo.`);
