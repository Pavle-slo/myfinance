import test from 'node:test';
import assert from 'node:assert/strict';
import {
  daysInMonth, dailyTotals, cumulative, projection, weekdayTotals, groupByLabel, lastMonths, niceScale, formatEURShort, topExpenses,
} from '../js/stats.js';
import { barChart, cumulativeChart, sparkBars } from '../js/charts.js';

const ex = [
  { date: '2026-12-01', amountCents: 500, category: 'kava', description: 'Kava' },
  { date: '2026-12-01', amountCents: 1500, category: 'hrana', description: '' , merchant: 'Lidl' },
  { date: '2026-12-07', amountCents: 5000, category: 'gorivo', description: 'Bencin' },
  { date: '2026-12-14', amountCents: 300, category: 'kava', description: 'kava' },
];

test('dnevi in dnevne vsote', () => {
  assert.equal(daysInMonth('2026-02'), 28);
  assert.equal(daysInMonth('2028-02'), 29);
  const d = dailyTotals(ex, '2026-12');
  assert.equal(d.length, 31);
  assert.equal(d[0], 2000);
  assert.equal(d[6], 5000);
  assert.deepEqual(cumulative([1, 2, 3]), [1, 3, 6]);
});

test('napoved porabe', () => {
  const p = projection(10000, '2026-12', new Date(2026, 11, 10));
  assert.equal(p.elapsed, 10);
  assert.equal(p.perDay, 1000);
  assert.equal(p.projected, 31000);
  assert.equal(projection(10000, '2026-11', new Date(2026, 11, 10)).projected, 10000);
  assert.equal(projection(0, '2027-01', new Date(2026, 11, 10)).elapsed, 0);
});

test('dnevi v tednu, skupine, top', () => {
  const w = weekdayTotals(ex); // 1.12.2026 je torek, 7.12. ponedeljek
  assert.equal(w.sum[1], 2000);
  assert.equal(w.sum[0], 5300);
  const g = groupByLabel(ex.filter((e) => e.category === 'kava'));
  assert.equal(g.length, 1);
  assert.equal(g[0].cents, 800);
  assert.equal(g[0].count, 2);
  assert.equal(groupByLabel([ex[1]])[0].label, 'Lidl');
  assert.equal(topExpenses(ex, 1)[0].amountCents, 5000);
});

test('zadnji meseci in os', () => {
  const l = lastMonths([{ month: '2026-11', spentCents: 5, budgetCents: 1, count: 1, byCategory: {} }], '2026-12', 3);
  assert.deepEqual(l.map((m) => m.month), ['2026-10', '2026-11', '2026-12']);
  assert.equal(l[1].spentCents, 5);
  assert.equal(l[0].spentCents, 0);
  const s = niceScale(173000);
  assert.equal(s.max, 200000);
  assert.deepEqual(s.ticks, [0, 50000, 100000, 150000, 200000]);
  assert.equal(formatEURShort(250000), '2,5k €');
  assert.equal(formatEURShort(4500), '45 €');
});

test('grafi so veljaven SVG brez NaN', () => {
  const svgs = [
    barChart([{ label: 'a', value: 0, tip: 'x' }, { label: 'b', value: 1200, tip: 'y<z', active: true }], { refValue: 500, refLabel: 'budget' }),
    barChart([], {}),
    cumulativeChart([0, 100, 400], 31, 180000, ['a', 'b', 'c']),
    cumulativeChart([], 30, 0, []),
    sparkBars([0, 0, 3, 5, 0, 1]),
  ];
  for (const s of svgs) {
    assert.match(s, /^<svg/);
    assert.doesNotMatch(s, /NaN|undefined|Infinity/);
  }
  assert.match(svgs[0], /y&lt;z/);
});

test('tortni graf: največjih 5 + Ostalo', async () => {
  const { pieParts } = await import('../js/stats.js');
  const { donutChart } = await import('../js/charts.js');
  const by = { a: 600, b: 500, c: 400, d: 300, e: 200, f: 100, g: 50, h: 0 };
  const p = pieParts(by);
  assert.equal(p.length, 6);
  assert.equal(p[5].id, 'ostalo');
  assert.equal(p[5].cents, 150);
  assert.deepEqual(p[5].ids, ['f', 'g']);
  assert.ok(Math.abs(p.reduce((s, x) => s + x.share, 0) - 1) < 1e-9);
  assert.equal(pieParts({ a: 100, b: 50 }).length, 2);
  assert.deepEqual(pieParts({}), []);
  const svg = donutChart(p.map((x) => ({ share: x.share, color: '#000', tip: x.id })), { value: '21,50 €' });
  assert.doesNotMatch(svg, /NaN|undefined/);
  assert.match(donutChart([{ share: 1, color: '#000', tip: 'x' }]), /<circle/);
});

test('hitri zneski in iskanje', async () => {
  const { frequentAmounts, filterExpenses } = await import('../js/stats.js');
  const { groupedBarChart } = await import('../js/charts.js');
  const list = [
    { date: '2026-12-01', amountCents: 200, category: 'kava', description: 'Kava' },
    { date: '2026-12-03', amountCents: 250, category: 'kava', description: 'Kapučino' },
    { date: '2026-12-05', amountCents: 200, category: 'kava', description: 'Espresso' },
    { date: '2026-12-06', amountCents: 1250, category: 'hrana', description: '', merchant: 'Lidl', items: [{ name: 'MLEKO 1L', priceCents: 99 }] },
    { date: '2026-12-07', amountCents: 1299, category: 'restavracije', description: 'Pica' },
  ];
  const f = frequentAmounts(list, 'kava');
  assert.deepEqual(f.map((x) => x.amountCents), [200, 250]);
  assert.equal(f[0].description, 'Espresso');
  assert.equal(f[0].count, 2);
  const labels = { hrana: 'Hrana', kava: 'Kava in pijača', restavracije: 'Restavracije' };
  const lab = (id) => labels[id];
  assert.equal(filterExpenses(list, { q: 'lidl' }, lab).length, 1);
  assert.equal(filterExpenses(list, { q: 'mleko' }, lab).length, 1);
  assert.equal(filterExpenses(list, { q: 'pijaca' }, lab).length, 3);
  assert.equal(filterExpenses(list, { q: '12' }, lab).length, 2);
  assert.equal(filterExpenses(list, { q: '12,50' }, lab).length, 1);
  assert.equal(filterExpenses(list, { category: 'kava' }, lab).length, 3);
  assert.equal(filterExpenses(list, { q: 'kava', category: 'hrana' }, lab).length, 0);
  assert.equal(filterExpenses(list, {}, lab).length, 5);
  const svg = groupedBarChart([{ label: 'dec', values: [100000, 50000], tip: 'x', active: true }, { label: 'jan', values: [0, 0], tip: 'y' }], ['#00f', '#f00']);
  assert.doesNotMatch(svg, /NaN|undefined/);
});
