# MyFinance

Preprosta mobilna spletna aplikacija (PWA) za mesečni budget in stroške. Brez build koraka in brez odvisnosti med izvajanjem – samo statične datoteke.

## Zagon na računalniku

```bash
npm start          # ali: node scripts/serve.mjs 8080
```

Odpri <http://localhost:8080>. Teste zaženeš z `npm test` (Node 20+).

## Na iPhonu

Service worker (namestitev in delovanje brez povezave), mikrofon in prepoznava govora delujejo samo prek **HTTPS**. Naslov `http://192.168.x.x:8080` iz lokalnega omrežja se sicer odpre, vendar brez teh funkcij.

Najlažja možnost je, da mapo objaviš na brezplačnem statičnem gostovanju s HTTPS, na primer GitHub Pages, Netlify ali Cloudflare Pages. Objavi celotno mapo; mapa `tests/` ni potrebna. Nato:

1. Naslov odpri v **Safariju**.
2. Tapni Deli → **Dodaj na začetni zaslon**.
3. Ob prvem zagonu vpiši mesečni budget.

Podatki se shranjujejo samo v brskalniku na napravi, zato gostovanje ne vidi tvojih stroškov.

## Struktura

| Datoteka | Namen |
|---|---|
| `index.html`, `css/app.css` | Lupina aplikacije in slog |
| `js/app.js` | Zasloni, spodnji listi, tokovi vnosa |
| `js/store.js` | Poslovna plast: stroški, budget, izvoz in uvoz (UI uporablja samo to) |
| `js/db.js` | IndexedDB |
| `js/parser.js` | Govor ali besedilo → osnutek stroška |
| `js/receipt.js` | Besedilo z računa (OCR) → trgovina, datum, skupni znesek, postavke |
| `js/ocr.js` | Tesseract.js, lokalno v brskalniku |
| `js/speech.js` | Web Speech API (prepoznava brskalnika, izbirno) |
| `js/recorder.js` | Snemanje izjave z mikrofona (16 kHz, samodejni konec ob tišini) |
| `js/local-speech.js`, `js/whisper-worker.js` | Lokalna prepoznava govora (Whisper v Web Workerju) |
| `js/numberwords.js` | Števniki z besedo → številke ("dvainštirideset" → 42) |
| `js/categories.js`, `js/merchants.js` | Kategorije, ključne besede in znani trgovci |
| `vendor/tesseract/` | OCR knjižnica (Apache 2.0) in slovenski model |
| `vendor/transformers/` | Transformers.js + ONNX Runtime WASM (Apache 2.0 / MIT) |
| `models/whisper-small-sl/` | Slovenski govorni model small (privzeto), ~290 MB |
| `models/whisper-base-sl/` | Slovenski govorni model base, ~105 MB (manj natančen) |
| `models/whisper-base-en/` | Angleški govorni model base.en, ~78 MB |
| `sw.js`, `manifest.webmanifest` | PWA |

## Podatkovni model in poznejša sinhronizacija

- Zneski se hranijo kot celi centi.
- Vsak zapis ima `id` (UUID), `createdAt`, `updatedAt`, `deleted` (tombstone ob brisanju) in `deviceId`.
- Budget se hrani kot zgodovina `{ fromMonth, amountCents }`, zato sprememba ne vpliva na pretekle mesece.
- Sinhronizacijo bo mogoče dodati kot `js/sync.js`, ki pošlje zapise z `updatedAt` > zadnja sinhronizacija in pri sporih obdrži novejši zapis. Isto logiko že uporablja `importData`.

## Zasebnost

- **OCR:** poteka lokalno; fotografija ne zapusti naprave in se po obdelavi zavrže. Prebrano surovo besedilo se ne shrani.
- **Govor (privzeto):** lokalni model Whisper (slovenski small ~290 MB, slovenski base ~105 MB ali angleški base.en ~78 MB – izbira v Nastavitvah). Ob prvi uporabi se izbrani model enkrat prenese s strežnika aplikacije, nato prepoznava teče na napravi brez interneta. Zvok ne zapusti naprave in se ne shrani.
- **Govor (izbirno, v Nastavitvah):** brskalnikova prepoznava govora. V Safariju jo zagotavlja Apple, ki zvok obdela na svojih strežnikih. Na iPhonu pogosto deluje le enkrat, dokler Safarija ne zapreš.
