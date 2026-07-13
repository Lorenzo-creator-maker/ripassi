/**
 * notify.mjs — digest ripassi via ntfy.
 * Gira su GitHub Actions (cron 5,6,18,19 UTC). Le finestre valide sono
 * 7–9 (mattina) e 20–22 (sera) ora di Roma: così anche un run partito in
 * ritardo — i cron di Actions spesso non sono puntuali — invia comunque.
 * Un campo `notified` salvato nel basket Pantry evita i doppioni quando
 * due run cadono nella stessa finestra.
 *
 * Env richieste:  PANTRY_ID, NTFY_TOPIC
 * Env opzionali:  APP_URL (link aperto toccando la notifica),
 *                 FORCE_MODE=morning|evening (bypassa finestra e dedup, per test),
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
const mode = FORCE_MODE ||
  (hour >= 7 && hour <= 9 ? "morning" : hour >= 20 && hour <= 22 ? "evening" : "");
if (!mode) {
  console.log(`Ora a Roma: ${hour} — fuori dalle finestre 7–9 / 20–22, esco.`);
  process.exit(0);
}

/* ---------- dati ---------- */
const pantryUrl = PANTRY_ID
  ? `https://getpantry.cloud/apiv1/pantry/${encodeURIComponent(PANTRY_ID)}/basket/ripassi`
  : "";

async function loadData() {
  if (MOCK_FILE) {
    const { readFileSync } = await import("node:fs");
    return JSON.parse(readFileSync(MOCK_FILE, "utf8"));
  }
  if (!PANTRY_ID) { console.error("PANTRY_ID mancante"); process.exit(1); }
  const r = await fetch(pantryUrl, { cache: "no-store" });
  if (!r.ok) {
    // basket non ancora creato (nessun dato salvato dall'app): niente da notificare
    console.log(`Pantry ${r.status}: basket assente o non raggiungibile, esco.`);
    process.exit(0);
  }
  return r.json();
}

const data = await loadData();
const items = Array.isArray(data.items) ? data.items : [];
const notified = (data.notified && typeof data.notified === "object") ? data.notified : {};

/* dedup: se il digest di questa finestra è già partito oggi, non duplicare */
if (!FORCE_MODE && notified[mode] === today) {
  console.log(`Digest ${mode} già inviato oggi (${today}): esco.`);
  process.exit(0);
}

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
const message = righe.join("\n");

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

/* ---------- marcatore dedup su Pantry ----------
   PUT fa il merge con il contenuto esistente, quindi non tocca items/trash.
   Nei test (FORCE_MODE o MOCK_FILE) non scriviamo nulla, per non bloccare
   il run schedulato successivo. */
if (!MOCK_FILE && !FORCE_MODE) {
  const marker = await fetch(pantryUrl, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ notified: { ...notified, [mode]: today } }),
  });
  if (!marker.ok) console.error(`Avviso: marcatore dedup non salvato (Pantry ${marker.status}).`);
}
