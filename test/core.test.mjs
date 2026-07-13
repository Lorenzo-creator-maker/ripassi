// Test di core.js (date + riprogrammazione). Esecuzione: node --test test/
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const src = readFileSync(new URL("../core.js", import.meta.url), "utf8");
const { fmtYMD, parseYMD, addDays, addMonths, diffDays, INTERVALLI, riprogramma } =
  new Function(src + "\nreturn { fmtYMD, parseYMD, addDays, addMonths, diffDays, INTERVALLI, riprogramma };")();

/* ---------- date utils ---------- */
test("parseYMD/fmtYMD roundtrip", () => {
  for (const s of ["2026-01-01", "2026-02-28", "2024-02-29", "2026-12-31"]) {
    assert.equal(fmtYMD(parseYMD(s)), s);
  }
});

test("addDays attraversa mese e anno", () => {
  assert.equal(addDays("2026-12-30", 5), "2027-01-04");
  assert.equal(addDays("2026-07-31", 1), "2026-08-01");
  assert.equal(addDays("2026-01-01", -1), "2025-12-31");
});

test("addMonths gestisce il fine mese", () => {
  assert.equal(addMonths("2026-01-31", 1), "2026-02-28"); // febbraio corto
  assert.equal(addMonths("2024-01-31", 1), "2024-02-29"); // bisestile
  assert.equal(addMonths("2026-08-31", 6), "2027-02-28"); // +6 mesi oltre l'anno
  assert.equal(addMonths("2026-10-31", 1), "2026-11-30"); // novembre da 30
  assert.equal(addMonths("2026-07-13", 1), "2026-08-13"); // caso normale
});

test("diffDays è stabile attraverso il cambio d'ora", () => {
  // in Italia l'ora legale 2026 scatta il 29/3 e finisce il 25/10
  assert.equal(diffDays("2026-03-30", "2026-03-28"), 2);
  assert.equal(diffDays("2026-10-26", "2026-10-24"), 2);
  assert.equal(diffDays("2026-07-13", "2026-07-13"), 0);
  assert.equal(diffDays("2026-07-10", "2026-07-13"), -3);
});

test("INTERVALLI produce il piano atteso", () => {
  const piano = INTERVALLI.map(iv => iv.calc("2026-07-13"));
  assert.deepEqual(piano, ["2026-07-14", "2026-07-20", "2026-08-13", "2027-01-13"]);
});

/* ---------- riprogramma ---------- */
function mkItem(dataStudio) {
  return {
    dataStudio,
    scadenze: INTERVALLI.map(iv => ({ n: iv.n, data: iv.calc(dataStudio), fatto: false, dataFatto: null })),
  };
}
const date = item => item.scadenze.map(s => s.data);

test("riprogramma: ripassi puntuali non spostano nulla", () => {
  const item = mkItem("2026-01-15"); // piano: 01-16, 01-22, 02-15, 07-15
  item.scadenze[0].fatto = true;
  item.scadenze[0].dataFatto = "2026-01-16";
  riprogramma(item);
  assert.deepEqual(date(item), ["2026-01-16", "2026-01-22", "2026-02-15", "2026-07-15"]);
});

test("riprogramma: un ripasso in ritardo fa slittare i successivi", () => {
  const item = mkItem("2026-01-15");
  item.scadenze[0].fatto = true;
  item.scadenze[0].dataFatto = "2026-01-26"; // 10 giorni tardi
  riprogramma(item);
  assert.deepEqual(date(item).slice(1), ["2026-02-01", "2026-02-25", "2026-07-25"]);
});

test("riprogramma: vale il ritardo massimo accumulato, non l'ultimo", () => {
  const item = mkItem("2026-01-15");
  item.scadenze[0].fatto = true;
  item.scadenze[0].dataFatto = "2026-01-26"; // +10
  item.scadenze[1].fatto = true;
  item.scadenze[1].dataFatto = "2026-02-01"; // puntuale sul piano slittato (= +10 sull'originale)
  riprogramma(item);
  assert.deepEqual(date(item).slice(2), ["2026-02-25", "2026-07-25"]);
  // un ritardo ulteriore su R2 aumenta lo slittamento
  item.scadenze[1].dataFatto = "2026-02-08"; // +17 sull'originale
  riprogramma(item);
  assert.deepEqual(date(item).slice(2), ["2026-03-04", "2026-08-01"]);
});

test("riprogramma: ripassare in anticipo non anticipa il piano", () => {
  const item = mkItem("2026-01-15");
  item.scadenze[0].fatto = true;
  item.scadenze[0].dataFatto = "2026-01-15"; // un giorno prima del previsto
  riprogramma(item);
  assert.deepEqual(date(item).slice(1), ["2026-01-22", "2026-02-15", "2026-07-15"]);
});

test("riprogramma: annullare una spunta ripristina il piano", () => {
  const item = mkItem("2026-01-15");
  item.scadenze[0].fatto = true;
  item.scadenze[0].dataFatto = "2026-01-26";
  riprogramma(item);
  item.scadenze[0].fatto = false;
  item.scadenze[0].dataFatto = null;
  riprogramma(item);
  assert.deepEqual(date(item), ["2026-01-16", "2026-01-22", "2026-02-15", "2026-07-15"]);
});

test("riprogramma: il rinvio manuale (extra) si somma allo slittamento", () => {
  const item = mkItem("2026-01-15");
  item.scadenze[1].extra = 2;
  riprogramma(item);
  assert.equal(item.scadenze[1].data, "2026-01-24");
  item.scadenze[0].fatto = true;
  item.scadenze[0].dataFatto = "2026-01-26"; // +10
  riprogramma(item);
  assert.equal(item.scadenze[1].data, "2026-02-03"); // piano+10+2
});
