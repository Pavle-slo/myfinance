import test from 'node:test';
import assert from 'node:assert/strict';
import {
  periodRange, periodOf, periodLabel, periodPhrase, formatRange, setStartDay, getStartDay, dayIndex, periodDay,
} from '../js/period.js';
import { dailyTotals, projection } from '../js/stats.js';

test('koledarski mesec (začetek 1.)', () => {
  assert.deepEqual(periodRange('2026-12', 1), { start: '2026-12-01', end: '2026-12-31', days: 31 });
  assert.equal(periodOf('2026-12-15', 1), '2026-12');
  assert.equal(periodLabel('2026-12', 1), 'December 2026');
  assert.equal(periodPhrase('2026-12', 1), 'v mesecu december 2026');
});

test('obdobje od 15. do 14.', () => {
  const r = periodRange('2026-12', 15);
  assert.deepEqual(r, { start: '2026-12-15', end: '2027-01-14', days: 31 });
  assert.equal(periodOf('2026-12-14', 15), '2026-11');
  assert.equal(periodOf('2026-12-15', 15), '2026-12');
  assert.equal(periodOf('2027-01-14', 15), '2026-12');
  assert.equal(periodOf('2027-01-15', 15), '2027-01');
  assert.equal(periodLabel('2026-12', 15), '15. dec – 14. jan 2027');
  assert.equal(formatRange(r), '15. 12. 2026 – 14. 1. 2027');
  assert.equal(dayIndex(r, '2027-01-01'), 17);
  assert.equal(periodDay(r, 17), '2027-01-01');
  assert.equal(dayIndex(r, '2026-12-14'), -1);
});

test('začetek 31. in kratki meseci', () => {
  assert.deepEqual(periodRange('2027-01', 31), { start: '2027-01-31', end: '2027-02-27', days: 28 });
  assert.deepEqual(periodRange('2027-02', 31), { start: '2027-02-28', end: '2027-03-30', days: 31 });
  assert.equal(periodOf('2027-02-28', 31), '2027-02');
  assert.equal(periodOf('2027-02-27', 31), '2027-01');
});

test('privzeti dan in grafi po obdobju', () => {
  setStartDay(15);
  assert.equal(getStartDay(), 15);
  assert.equal(periodOf('2026-12-20'), '2026-12');
  const r = periodRange('2026-12');
  const d = dailyTotals([{ date: '2026-12-15', amountCents: 100 }, { date: '2027-01-14', amountCents: 50 }, { date: '2026-12-01', amountCents: 999 }], r);
  assert.equal(d.length, 31);
  assert.equal(d[0], 100);
  assert.equal(d[30], 50);
  assert.equal(d.reduce((a, b) => a + b, 0), 150);
  const p = projection(3100, r, new Date(2026, 11, 24)); // 10. dan obdobja
  assert.equal(p.elapsed, 10);
  assert.equal(p.projected, 9610);
  setStartDay(99);
  assert.equal(getStartDay(), 1);
});
