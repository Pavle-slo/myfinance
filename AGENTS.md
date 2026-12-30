# Navodila za razvoj MyFinance

- Komunikacija z uporabnikom in besedila v aplikaciji so v slovenščini.
- Brez build koraka: čisti ES moduli v `js/`. Ne dodajaj ogrodij brez dogovora.
- UI dostopa do podatkov samo prek `js/store.js`. Zneske hrani v centih, brisanje izvajaj kot tombstone (`deleted: true`), ob vsaki spremembi posodobi `updatedAt`.
- Fotografij računov ne shranjuj. Ne dodajaj zunanjih storitev (OCR, govor, sinhronizacija), ne da bi prej pojasnil, kateri podatki zapustijo napravo in ali je storitev plačljiva.
- Ob spremembi datotek lupine povečaj `VERSION` v `sw.js` in posodobi seznam `SHELL`.
- Logika brez DOM-a (`format`, `parser`, `receipt`, `categories`, `stats`, `charts`, `period`) mora imeti teste: `npm test`.
- „Mesec" v store.js in app.js je ključ obdobja budgeta (`js/period.js`): obdobje se lahko začne na izbrani dan (npr. 15.). Stroške po obdobju filtriraj po datumu, ne po polju `month`.
- Prva faza namerno ne vključuje N26 in bančnih povezav.
- Glasovni vnos (Whisper, Web Speech) je bil odstranjen na željo uporabnika (prepočasen na iPhonu); namesto njega je »Opiši strošek« z besedilom (`js/parser.js`). Starejša izvedba je v zgodovini gita.
