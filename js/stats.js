// Izračuni za grafe. Brez DOM-a (testirljivo v Node). Vsi zneski so v centih.
import { addMonths, fromISODate, toISODate, normalize, parseAmountToCents } from './format.js';
import { periodRange, dayIndex } from './period.js';

/** "2026-02" -> 28 */
export function daysInMonth(month) {
  const [y, m] = month.split('-').map(Number);
  return new Date(y, m, 0).getDate();
}

/** Obdobje: { start, end, days }. Za združljivost sprejme tudi koledarski mesec "YYYY-MM". */
const asRange = (r) => (typeof r === 'string' ? periodRange(r, 1) : r);

/** Vsota po dnevih obdobja: tabela dolžine days (indeks 0 = prvi dan obdobja). */
export function dailyTotals(expenses, range) {
  const r = asRange(range);
  const out = new Array(r.days).fill(0);
  for (const e of expenses) {
    const i = dayIndex(r, e.date);
    if (i >= 0) out[i] += e.amountCents;
  }
  return out;
}

export function cumulative(values) {
  let s = 0;
  return values.map((v) => (s += v));
}

/** Koliko dni obdobja je že minilo (tekoče do danes, preteklo v celoti, prihodnje 0). */
export function daysElapsed(range, today = new Date()) {
  const r = asRange(range);
  const t = toISODate(today);
  if (t > r.end) return r.days;
  if (t < r.start) return 0;
  return dayIndex(r, t) + 1;
}

/** Povprečje na dan in napoved porabe do konca obdobja. */
export function projection(spentCents, range, today = new Date()) {
  const r = asRange(range);
  const total = r.days;
  const elapsed = daysElapsed(r, today);
  const perDay = elapsed > 0 ? Math.round(spentCents / elapsed) : 0;
  const projected = elapsed >= total ? spentCents : Math.round(perDay * total);
  return { elapsed, total, perDay, projected, finished: elapsed >= total };
}

export const WEEKDAYS = ['Pon', 'Tor', 'Sre', 'Čet', 'Pet', 'Sob', 'Ned'];

/** Vsota in število po dnevih v tednu (0 = ponedeljek). */
export function weekdayTotals(expenses) {
  const sum = new Array(7).fill(0);
  const count = new Array(7).fill(0);
  for (const e of expenses) {
    const wd = (fromISODate(e.date).getDay() + 6) % 7;
    sum[wd] += e.amountCents;
    count[wd] += 1;
  }
  return { sum, count };
}

export function topExpenses(expenses, n = 5) {
  return [...expenses].sort((a, b) => b.amountCents - a.amountCents || b.date.localeCompare(a.date)).slice(0, n);
}

/** Združi po opisu (ali trgovini), npr. znotraj kategorije: "Kava" 12 €, "Pivo" 8 €. */
export function groupByLabel(expenses, fallback = 'Brez opisa') {
  const map = new Map();
  for (const e of expenses) {
    const label = (e.description || e.merchant || '').trim() || fallback;
    const key = label.toLocaleLowerCase('sl');
    const g = map.get(key) || { label, cents: 0, count: 0 };
    g.cents += e.amountCents;
    g.count += 1;
    map.set(key, g);
  }
  return [...map.values()].sort((a, b) => b.cents - a.cents);
}

/** Zadnjih n mesecev do vključno endMonth (najstarejši prvi), manjkajoči meseci z ničlami. */
export function lastMonths(monthTotals, endMonth, n) {
  const out = [];
  for (let i = n - 1; i >= 0; i--) {
    const mk = addMonths(endMonth, -i);
    const f = monthTotals.find((m) => m.month === mk);
    out.push(f || { month: mk, spentCents: 0, budgetCents: 0, count: 0, byCategory: {} });
  }
  return out;
}

/** Lepa zgornja meja osi in razdelki (v centih), npr. 1730 € -> 2000 € s koraki po 500 €. */
export function niceScale(maxCents, ticks = 4) {
  const max = Math.max(maxCents, 100);
  const rough = max / ticks;
  const pow = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 2.5, 5, 10].map((f) => f * pow).find((s) => s >= rough);
  const top = Math.ceil(max / step) * step;
  const out = [];
  for (let v = 0; v <= top + 1e-9; v += step) out.push(Math.round(v));
  return { max: top, ticks: out };
}

/** Kratek zapis za osi: 250000 -> "2,5k €", 4500 -> "45 €". */
export function formatEURShort(cents) {
  const e = cents / 100;
  if (Math.abs(e) >= 1000) {
    const k = e / 1000;
    return `${(Math.round(k * 10) / 10).toString().replace('.', ',')}k €`;
  }
  return `${Math.round(e)} €`;
}


/**
 * Deli za tortni graf: največjih (maxParts-1) kategorij + "Ostalo" za preostanek.
 * byCategory: { id: cents }. Vrne [{ id, cents, share }] (id 'ostalo' za združene).
 */
export function pieParts(byCategory, maxParts = 6) {
  const rows = Object.entries(byCategory).filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]);
  const total = rows.reduce((s, [, v]) => s + v, 0);
  if (!total) return [];
  const keep = rows.length > maxParts ? rows.slice(0, maxParts - 1) : rows;
  const parts = keep.map(([id, cents]) => ({ id, cents }));
  if (rows.length > maxParts) {
    const rest = rows.slice(maxParts - 1);
    parts.push({ id: 'ostalo', cents: rest.reduce((s, [, v]) => s + v, 0), ids: rest.map(([id]) => id) });
  }
  return parts.map((p) => ({ ...p, share: p.cents / total }));
}

/**
 * Hitri zneski za kategorijo: najpogostejši zneski (ob enakem številu novejši prvi),
 * z opisom zadnjega takega stroška. Vrne [{ amountCents, description, count }].
 */
export function frequentAmounts(expenses, categoryId, n = 4) {
  const map = new Map();
  for (const e of expenses) {
    if (e.category !== categoryId) continue;
    const g = map.get(e.amountCents) || { amountCents: e.amountCents, description: '', count: 0, last: '' };
    g.count += 1;
    if (e.date >= g.last) { g.last = e.date; g.description = e.description || e.merchant || ''; }
    map.set(e.amountCents, g);
  }
  return [...map.values()]
    .sort((a, b) => b.count - a.count || b.last.localeCompare(a.last))
    .slice(0, n)
    .map(({ amountCents, description, count }) => ({ amountCents, description, count }));
}

/**
 * Iskanje in filtri. q: besede (vse se morajo ujemati z opisom, trgovino, kategorijo ali postavko)
 * ali znesek ("12,50" = točno, "12" = 12,00–12,99). category: id ali ''. labelOf(id) -> ime kategorije.
 */
export function filterExpenses(expenses, { q = '', category = '' } = {}, labelOf = (id) => id) {
  const query = normalize(String(q).trim());
  const isAmount = /^\d+([.,]\d{1,2})?$/.test(query);
  const cents = isAmount ? parseAmountToCents(query) : null;
  const exactCents = isAmount && /[.,]/.test(query);
  const words = isAmount ? [] : query.split(/\s+/).filter(Boolean);
  return expenses.filter((e) => {
    if (category && e.category !== category) return false;
    if (isAmount) {
      return exactCents ? e.amountCents === cents : Math.floor(e.amountCents / 100) === cents / 100;
    }
    if (!words.length) return true;
    const hay = normalize([e.description, e.merchant, labelOf(e.category), ...(e.items || []).map((i) => i.name)].join(' '));
    return words.every((w) => hay.includes(w));
  });
}
