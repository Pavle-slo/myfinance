import test from 'node:test';
import assert from 'node:assert/strict';
import { parseSpokenExpense, extractDate } from '../js/parser.js';
import { parseAmountToCents, formatEUR } from '../js/format.js';
import { guessCategory } from '../js/categories.js';

const TODAY = new Date(2026, 11, 20); // 20. 12. 2026 (nedelja)

test('znesek: različni zapisi', () => {
  assert.equal(parseAmountToCents('42'), 4200);
  assert.equal(parseAmountToCents('42,8'), 4280);
  assert.equal(parseAmountToCents('42,80 €'), 4280);
  assert.equal(parseAmountToCents('42.80'), 4280);
  assert.equal(parseAmountToCents('1.234,56'), 123456);
  assert.equal(parseAmountToCents('1,234.56'), 123456);
  assert.equal(parseAmountToCents('1.800'), 180000);
  assert.equal(parseAmountToCents('abc'), null);
});

test('formatiranje evrov', () => {
  assert.match(formatEUR(180000), /1\.800,00\s€/);
});

test('»V Mercatorju sem porabil 42 evrov za hrano.«', () => {
  const r = parseSpokenExpense('V Mercatorju sem porabil 42 evrov za hrano.', TODAY);
  assert.equal(r.amountCents, 4200);
  assert.equal(r.merchant, 'Mercator');
  assert.equal(r.category, 'hrana');
  assert.equal(r.description, 'Hrana');
  assert.equal(r.date, '2026-12-20');
});

test('»Za bencin sem dal 65 evrov.«', () => {
  const r = parseSpokenExpense('Za bencin sem dal 65 evrov.', TODAY);
  assert.equal(r.amountCents, 6500);
  assert.equal(r.category, 'gorivo');
  assert.equal(r.description, 'Bencin');
});

test('»Včeraj sem plačal 18 evrov za kosilo.«', () => {
  const r = parseSpokenExpense('Včeraj sem plačal 18 evrov za kosilo.', TODAY);
  assert.equal(r.amountCents, 1800);
  assert.equal(r.date, '2026-12-19');
  assert.equal(r.category, 'restavracije');
  assert.equal(r.description, 'Kosilo');
});

test('decimalni znesek in centi', () => {
  assert.equal(parseSpokenExpense('Kava 2,40 €', TODAY).amountCents, 240);
  assert.equal(parseSpokenExpense('12 evrov in 50 centov za pico', TODAY).amountCents, 1250);
  assert.equal(parseSpokenExpense('€ 9.99 Netflix', TODAY).amountCents, 999);
});

test('bosanščina', () => {
  const r = parseSpokenExpense('Jučer sam platio 15 eura za ručak u Konzumu', TODAY);
  assert.equal(r.amountCents, 1500);
  assert.equal(r.date, '2026-12-19');
  assert.equal(r.category, 'restavracije');
  assert.equal(r.merchant, 'Konzum');
  const s = parseSpokenExpense('Platio sam struju 60 eura', TODAY);
  assert.equal(s.category, 'dom');
});

test('brez diakritike (prepoznavalnik včasih izpusti šumnike)', () => {
  const r = parseSpokenExpense('Vceraj 30 evrov v lekarni', TODAY);
  assert.equal(r.date, '2026-12-19');
  assert.equal(r.category, 'zdravje');
});

test('datumi', () => {
  assert.equal(extractDate('15. 12. sem kupil', TODAY), '2026-12-15');
  assert.equal(extractDate('dne 3.1.2026', TODAY), '2026-01-03');
  assert.equal(extractDate('v petek', TODAY), '2026-12-18');
  assert.equal(extractDate('predvčerajšnjim', TODAY), '2026-12-18');
  // datum brez leta v prihodnosti -> lani
  assert.equal(extractDate('28. 12.', TODAY), '2025-12-28');
});

test('datum v stavku ne zmede zneska', () => {
  const r = parseSpokenExpense('15. 12. sem dal 20 evrov za kino', TODAY);
  assert.equal(r.amountCents, 2000);
  assert.equal(r.date, '2026-12-15');
  assert.equal(r.category, 'prosti_cas');
});

test('kategorije', () => {
  assert.equal(guessCategory('Spotify naročnina').id, 'narocnine');
  assert.equal(guessCategory('najemnina za stanovanje').id, 'dom');
  assert.equal(guessCategory('nekaj čisto drugega').id, 'drugo');
});

test('števniki z besedo (lokalni govorni model)', () => {
  const a = parseSpokenExpense('V Mercatorju sem porabil dvainštirideset evrov za hrano.', TODAY);
  assert.equal(a.amountCents, 4200);
  assert.equal(a.merchant, 'Mercator');
  assert.equal(a.category, 'hrana');
  assert.equal(parseSpokenExpense('z bencin sem dal petinšestdeset evrov.', TODAY).amountCents, 6500);
  assert.equal(parseSpokenExpense('včeraj sem plačal osemnajst evrov za kosilo.', TODAY).amountCents, 1800);
  assert.equal(parseSpokenExpense('v lekarni sem dal dvanajst evrov in petdeset centov.', TODAY).amountCents, 1250);
  assert.equal(parseSpokenExpense('najemnina sedemsto petdeset evrov', TODAY).amountCents, 75000);
  assert.equal(parseSpokenExpense('kava dva evra dvajset', TODAY).amountCents, 220);
  assert.equal(parseSpokenExpense('dvadeset i pet eura za ručak', TODAY).amountCents, 2500);
  assert.equal(parseSpokenExpense('v Merkatorju sem dal 10 evrov', TODAY).merchant, 'Mercator');
});

test('opis iz "z ..." (model včasih sliši "z" namesto "za")', () => {
  assert.equal(parseSpokenExpense('z bencin sem dal petinšestdeset evrov.', TODAY).description, 'Bencin');
  assert.equal(parseSpokenExpense('v lekarni sem dal dvanajst evrov in petdeset centov.', TODAY).description, 'Lekarna');
});

test('kratek opis (primeri uporabnika)', () => {
  const cases = [
    ['Jedel sem v restavraciji za 50 eur', 'Restavracija', 'restavracije', 5000],
    ['Za kavo sem dal 2 eur', 'Kava', 'kava', 200],
    ['Tankal sem bencin za 50 eur', 'Bencin', 'gorivo', 5000],
    // tipične napake prepoznave govora
    ['vedel samo restavraciji za petdeset evrov', 'Restavracija', 'restavracije', 5000],
    ['Zakavo sem dal dva evra', 'Kava', 'kava', 200],
    ['Tankal sem benfin za petdeset evrov', 'Bencin', 'gorivo', 5000],
    ['tankal sem za 40 evrov', 'Gorivo', 'gorivo', 4000],
  ];
  for (const [text, desc, cat, cents] of cases) {
    const r = parseSpokenExpense(text, TODAY);
    assert.equal(r.description, desc, text);
    assert.equal(r.category, cat, text);
    assert.equal(r.amountCents, cents, text);
  }
});

test('nerazumljiv stavek ne postane opis', () => {
  const r = parseSpokenExpense('lepo je nincen za petdeset evrov', TODAY);
  assert.equal(r.description, '');
  assert.ok(r.warnings.some((w) => w.includes('Opisa')));
});

test('angleščina', () => {
  const cases = [
    ['I spent 50 euros on fuel', 'Gorivo', 'gorivo', 5000, '2026-12-20'],
    ['Coffee 2 euros', 'Kava', 'kava', 200, '2026-12-20'],
    ['Yesterday I paid forty-two euros for groceries at Mercator', 'Hrana', 'hrana', 4200, '2026-12-19'],
    ['Gas 55 euros', 'Bencin', 'gorivo', 5500, '2026-12-20'],
    ['I bought a coffee for 2 euros 50', 'Kava', 'kava', 250, '2026-12-20'],
    ['Last Friday I went to the cinema for 9 euros', 'Kino', 'prosti_cas', 900, '2026-12-18'],
    ['Pharmacy 12 euros and 30 cents', 'Lekarna', 'zdravje', 1230, '2026-12-20'],
    ['one hundred twenty euros for rent', 'Najemnina', 'dom', 12000, '2026-12-20'],
  ];
  for (const [text, desc, cat, cents, date] of cases) {
    const r = parseSpokenExpense(text, TODAY);
    assert.equal(r.description, desc, text);
    assert.equal(r.category, cat, text);
    assert.equal(r.amountCents, cents, text);
    assert.equal(r.date, date, text);
  }
});
