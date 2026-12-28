# MyFinance

Preprosta mobilna spletna aplikacija (PWA) za mesečni budget in stroške. Brez build koraka in brez odvisnosti med izvajanjem – samo statične datoteke.

## Zagon na računalniku

```bash
npm start          # ali: node scripts/serve.mjs 8080
```

Odpri <http://localhost:8080>. Teste zaženeš z `npm test` (Node 20+).

## Na iPhonu

Service worker (namestitev in delovanje brez povezave) deluje samo prek **HTTPS**. Naslov `http://192.168.x.x:8080` iz lokalnega omrežja se sicer odpre, vendar brez teh funkcij.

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
| `js/parser.js` | Opis z besedami (»kava 2,50«) → osnutek stroška |
| `js/stats.js`, `js/charts.js` | Izračuni in SVG grafi (brez knjižnic) |
| `js/receipt.js` | Besedilo z računa (OCR) → trgovina, datum, skupni znesek, postavke |
| `js/ocr.js` | Tesseract.js, lokalno v brskalniku |
| `js/numberwords.js` | Števniki z besedo → številke ("dvainštirideset" → 42) |
| `js/categories.js`, `js/merchants.js` | Kategorije, ključne besede in znani trgovci |
| `vendor/tesseract/` | OCR knjižnica (Apache 2.0) in slovenski model |
| `sw.js`, `manifest.webmanifest` | PWA |

## Podatkovni model in poznejša sinhronizacija

- Zneski se hranijo kot celi centi.
- Vsak zapis ima `id` (UUID), `createdAt`, `updatedAt`, `deleted` (tombstone ob brisanju) in `deviceId`.
- Budget se hrani kot zgodovina `{ fromMonth, amountCents }`, zato sprememba ne vpliva na pretekle mesece.
- Sinhronizacijo bo mogoče dodati kot `js/sync.js`, ki pošlje zapise z `updatedAt` > zadnja sinhronizacija in pri sporih obdrži novejši zapis. Isto logiko že uporablja `importData`.

## Zasebnost

- **OCR:** poteka lokalno; fotografija ne zapusti naprave in se po obdelavi zavrže. Prebrano surovo besedilo se ne shrani.
- **Opis stroška:** strošek opišeš z besedami (npr. »kava 2,50«, »včeraj Lidl 42 €«); znesek, kategorijo, opis in datum prebere `js/parser.js` lokalno na napravi. Besedilo se nikamor ne pošilja.
