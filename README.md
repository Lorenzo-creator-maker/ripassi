# 📚 Ripassi — spaced repetition personale

App per ripassare a intervalli fissi quello che studi: inserisci un item e il sistema
programma 4 ripassi — **+1 giorno, +1 settimana, +1 mese, +6 mesi**. Dopo il quarto
l'item è "consolidato" e finisce in archivio.

## Come funziona

```
┌─────────────┐   salva su    ┌────────┐   legge     ┌────────────────┐
│  App (web)   │ ───────────▶ │ Pantry │ ◀────────── │ GitHub Action  │
│ GitHub Pages │               └────────┘   7 e 20    │  (cron 2×/dì)  │
└─────────────┘                                       └───────┬────────┘
      ▲                                                       │ digest
      │ tocco sulla notifica                                  ▼
      └──────────────────────────────────────────────  ntfy → iPhone 🔔
```

- **App** (`index.html` + `app.js` + `style.css`): dashboard con viste *Oggi / Tutti / Archivio*,
  spunta dei ripassi, filtri per tag, export `.ics`. Dati in `localStorage` + sync su Pantry.
- **Notifiche**: il workflow [notify.yml](.github/workflows/notify.yml) gira alle 7:00 e alle 20:00
  (ora italiana), legge il basket `ripassi` su Pantry e — solo se c'è qualcosa in scadenza —
  manda un riepilogo via [ntfy](https://ntfy.sh) all'iPhone. La sera arriva solo ciò che non hai ancora spuntato.
- **.ics di riserva**: dal tab ⚙️ (o dal singolo item) esporti eventi con doppio avviso (7:00 e 20:00)
  da importare nel calendario Apple dedicato "Ripassi".

## Setup (una tantum)

1. **Pantry** — apri l'app → ⚙️ → incolla il tuo Pantry ID (va bene quello del CDF Tracker).
2. **Secrets del repo** — in *Settings → Secrets and variables → Actions* devono esistere:
   - `PANTRY_ID` — lo stesso ID incollato nell'app
   - `NTFY_TOPIC` — il topic segreto per le notifiche
   e in *Variables*: `APP_URL` — l'URL dell'app su GitHub Pages (aperto toccando la notifica).
3. **iPhone** — installa [ntfy](https://apps.apple.com/app/ntfy/id1625396347), tocca **+**
   e iscriviti al topic `NTFY_TOPIC`. Fine: notifiche anche ad app chiusa.
4. (Facoltativo) crea nel Calendario Apple un calendario "Ripassi" per gli import `.ics`.

## Test manuale delle notifiche

*Actions → Notifiche ripassi → Run workflow* (invia subito il digest, se c'è qualcosa in scadenza).

In locale:

```bash
MOCK_FILE=test/mock-data.json NTFY_TOPIC=il-tuo-topic FORCE_MODE=morning node scripts/notify.mjs
```

## Note tecniche

- Le date sono stringhe `YYYY-MM-DD` in ora locale (niente UTC, niente sorprese a mezzanotte).
- Il cron gira alle 5, 6, 18 e 19 UTC; lo script invia solo quando a Roma sono le 7 o le 20,
  così l'ora legale non sposta l'orario delle notifiche.
- Un commit "heartbeat" automatico ogni ~25 giorni evita che GitHub disattivi i cron
  per inattività del repo (succede dopo 60 giorni senza commit).
- Il topic ntfy è di fatto una password: chi lo conosce può leggere le notifiche. Tienilo segreto.
