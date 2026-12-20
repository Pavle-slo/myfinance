import test from 'node:test';
import assert from 'node:assert/strict';
import { parseReceiptText } from '../js/receipt.js';

const TODAY = new Date(2026, 11, 20);

test('tipičen račun iz trgovine', () => {
  const text = `MERCATOR d.o.o.
Dunajska cesta 107, Ljubljana
ID za DDV: SI12345678
MLEKO 3.5% 1L          1,29 B
KRUH BELI              2, 15 B
2 x 0,89
JOGURT NAVADNI         1,78 B
BANANE                 1,94 B
SKUPAJ EUR             7,16
GOTOVINA              10,00
VRAČILO                2,84
DDV 9,5%  osnova 6,54  0,62
19.12.2026 18:42  Blag: 3`;
  const r = parseReceiptText(text, TODAY);
  assert.equal(r.merchant, 'Mercator');
  assert.equal(r.date, '2026-12-19');
  assert.equal(r.totalCents, 716);
  assert.deepEqual(r.items.map((i) => i.priceCents), [129, 215, 178, 194]);
  assert.equal(r.items[1].name, 'KRUH BELI');
  assert.equal(r.items[2].name, 'JOGURT NAVADNI');
  assert.equal(r.warnings.length, 0);
});

test('neznana trgovina, "ZA PLAČILO" in znesek v naslednji vrstici', () => {
  const text = `Pekarna Zrno s.p.
Burek sir    3,20
Jogurt       1,10
ZA PLAČILO
4,30
Datum: 05.12.26`;
  const r = parseReceiptText(text, TODAY);
  assert.equal(r.merchant, 'Pekarna Zrno');
  assert.equal(r.totalCents, 430);
  assert.equal(r.date, '2026-12-05');
  assert.equal(r.items.length, 2);
});

test('brez ključne besede – uporabi največji znesek in opozori', () => {
  const r = parseReceiptText('Trgovina X\nA 1,00\nB 2,50', TODAY);
  assert.equal(r.totalCents, 250);
  assert.ok(r.totalGuessed);
  assert.ok(r.warnings.length > 0);
});
