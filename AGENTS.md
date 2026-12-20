# Navodila za razvoj MyFinance

- Komunikacija z uporabnikom in besedila v aplikaciji so v slovenščini.
- Brez build koraka: čisti ES moduli v `js/`. Ne dodajaj ogrodij brez dogovora.
- UI dostopa do podatkov samo prek `js/store.js`. Zneske hrani v centih, brisanje izvajaj kot tombstone (`deleted: true`), ob vsaki spremembi posodobi `updatedAt`.
- Fotografij računov ne shranjuj. Ne dodajaj zunanjih storitev (OCR, govor, sinhronizacija), ne da bi prej pojasnil, kateri podatki zapustijo napravo in ali je storitev plačljiva.
- Ob spremembi datotek lupine povečaj `VERSION` v `sw.js` in posodobi seznam `SHELL`.
- Logika brez DOM-a (`format`, `parser`, `receipt`, `categories`) mora imeti teste: `npm test`.
- Prva faza namerno ne vključuje N26 in bančnih povezav.
- Govorni model v `models/whisper-base-sl/` je pretvorjen iz PyTorch (postopek v README mape). Transformers.js nalaga model s strežnika aplikacije (`env.remoteHost`), nikoli s Hugging Face.
