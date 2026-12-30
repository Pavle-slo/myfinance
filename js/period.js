// Obdobje budgeta. Privzeto koledarski mesec (od 1.), lahko pa se začne na izbrani dan
// (npr. 15. – dan plače): obdobje "2026-12" je tedaj 15. 12. 2026 – 14. 1. 2027.
// Ključ obdobja je mesec, v katerem se obdobje ZAČNE. Brez DOM-a (testirljivo v Node).
import { toISODate, fromISODate, addMonths } from './format.js';

const MONTHS_SHORT = ['jan', 'feb', 'mar', 'apr', 'maj', 'jun', 'jul', 'avg', 'sep', 'okt', 'nov', 'dec'];

let startDay = 1;

export const getStartDay = () => startDay;

/** Nastavi dan začetka obdobja (1–31; v krajših mesecih se uporabi zadnji dan meseca). */
export function setStartDay(day) {
  const d = Math.round(Number(day));
  startDay = Number.isFinite(d) && d >= 1 && d <= 31 ? d : 1;
}

const daysIn = (y, m) => new Date(y, m, 0).getDate(); // m: 1–12

/** Prvi dan obdobja "YYYY-MM" (ISO). */
export function periodStart(key, sd = startDay) {
  const [y, m] = key.split('-').map(Number);
  return toISODate(new Date(y, m - 1, Math.min(sd, daysIn(y, m))));
}

/** { start, end, days } za obdobje (obe meji vključeni). */
export function periodRange(key, sd = startDay) {
  const start = periodStart(key, sd);
  const next = fromISODate(periodStart(addMonths(key, 1), sd));
  next.setDate(next.getDate() - 1);
  const end = toISODate(next);
  const days = Math.round((fromISODate(end) - fromISODate(start)) / 864e5) + 1;
  return { start, end, days };
}

/** Ključ obdobja za datum (Date ali "YYYY-MM-DD"). */
export function periodOf(date, sd = startDay) {
  const iso = typeof date === 'string' ? date : toISODate(date);
  const key = iso.slice(0, 7);
  return iso < periodStart(key, sd) ? addMonths(key, -1) : key;
}

export const inRange = (iso, r) => iso >= r.start && iso <= r.end;

/** Datum (ISO) i-tega dne obdobja (i od 0). */
export function periodDay(range, i) {
  const d = fromISODate(range.start);
  d.setDate(d.getDate() + i);
  return toISODate(d);
}

/** Indeks dneva v obdobju (0 = prvi dan) ali -1, če datum ni v obdobju. */
export function dayIndex(range, iso) {
  if (!inRange(iso, range)) return -1;
  return Math.round((fromISODate(iso) - fromISODate(range.start)) / 864e5);
}

/** "15. 12. – 14. 1. 2027" */
export function formatRange(r) {
  const [y1, m1, d1] = r.start.split('-').map(Number);
  const [y2, m2, d2] = r.end.split('-').map(Number);
  return y1 === y2 ? `${d1}. ${m1}. – ${d2}. ${m2}. ${y2}` : `${d1}. ${m1}. ${y1} – ${d2}. ${m2}. ${y2}`;
}

/** Kratko ime obdobja: pri začetku 1. "December 2026", sicer "15. dec – 14. jan". */
export function periodLabel(key, sd = startDay) {
  if (sd === 1) {
    const [y, m] = key.split('-').map(Number);
    const n = ['Januar', 'Februar', 'Marec', 'April', 'Maj', 'Junij', 'Julij', 'Avgust', 'September', 'Oktober', 'November', 'December'][m - 1];
    return `${n} ${y}`;
  }
  const r = periodRange(key, sd);
  const [, m1, d1] = r.start.split('-').map(Number);
  const [y2, m2, d2] = r.end.split('-').map(Number);
  return `${d1}. ${MONTHS_SHORT[m1 - 1]} – ${d2}. ${MONTHS_SHORT[m2 - 1]} ${y2}`;
}

/** Za stavke: "v mesecu december 2026" / "v obdobju 15. dec – 14. jan 2027". */
export function periodPhrase(key, sd = startDay) {
  return sd === 1 ? `v mesecu ${periodLabel(key, sd).toLowerCase()}` : `v obdobju ${periodLabel(key, sd)}`;
}
