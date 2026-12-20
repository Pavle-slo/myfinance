// Pomožne funkcije za zneske in datume. Brez odvisnosti od DOM-a (testirljivo v Node).
// Zneski se v aplikaciji hranijo kot CELI CENTI (integer), da ni napak pri zaokroževanju.

/**
 * 4280 -> "42,80 €", 180000 -> "1.800,00 €".
 * Ročno formatiranje, ker Intl za sl-SI ne loči tisočic pri štirimestnih številih.
 */
export function formatEUR(cents) {
  const c = Math.round(cents || 0);
  const sign = c < 0 ? '−' : '';
  const abs = Math.abs(c);
  const euros = Math.floor(abs / 100).toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  const dec = String(abs % 100).padStart(2, '0');
  return `${sign}${euros},${dec}\u00a0€`;
}

/** 4280 -> "42,80" (za vnosna polja) */
export function centsToInput(cents) {
  if (cents == null || Number.isNaN(cents)) return '';
  return (cents / 100).toFixed(2).replace('.', ',');
}

/**
 * Pretvori besedilo zneska v cente.
 * Podpira "42", "42,8", "42,80", "42.80", "1.234,56", "1,234.56", "1 234,56", "42,80 €".
 * Vrne null, če zneska ni mogoče prebrati.
 */
export function parseAmountToCents(input) {
  if (input == null) return null;
  let s = String(input).trim().replace(/[€\s\u00a0]|eur(?:o|a|ov)?/gi, '');
  s = s.replace(/^[^\d-]+|[^\d]+$/g, '');
  if (!s || !/\d/.test(s)) return null;
  const negative = s.startsWith('-');
  s = s.replace(/^-/, '');

  const lastComma = s.lastIndexOf(',');
  const lastDot = s.lastIndexOf('.');
  let intPart = s;
  let decPart = '';
  const sepIndex = Math.max(lastComma, lastDot);
  if (sepIndex !== -1) {
    const after = s.slice(sepIndex + 1);
    // Ločilo je decimalno, če mu sledita 1–2 števki; sicer je ločilo tisočic.
    if (after.length >= 1 && after.length <= 2) {
      intPart = s.slice(0, sepIndex);
      decPart = after;
    }
  }
  intPart = intPart.replace(/[.,]/g, '');
  if (!/^\d*$/.test(intPart) || !/^\d*$/.test(decPart)) return null;
  const cents = Number(intPart || '0') * 100 + Number((decPart + '00').slice(0, 2));
  if (!Number.isFinite(cents)) return null;
  return negative ? -cents : cents;
}

const pad = (n) => String(n).padStart(2, '0');

/** Date -> "YYYY-MM-DD" po lokalnem času */
export function toISODate(date) {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** "YYYY-MM-DD" -> Date (lokalna polnoč) */
export function fromISODate(iso) {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, m - 1, d);
}

/** "YYYY-MM-DD" ali Date -> "YYYY-MM" */
export function monthKey(dateOrIso) {
  if (typeof dateOrIso === 'string') return dateOrIso.slice(0, 7);
  return `${dateOrIso.getFullYear()}-${pad(dateOrIso.getMonth() + 1)}`;
}

export function addMonths(month, delta) {
  const [y, m] = month.split('-').map(Number);
  const d = new Date(y, m - 1 + delta, 1);
  return monthKey(d);
}

const MONTHS_SL = [
  'januar', 'februar', 'marec', 'april', 'maj', 'junij',
  'julij', 'avgust', 'september', 'oktober', 'november', 'december',
];

/** "2026-12" -> "December 2026" */
export function formatMonth(month) {
  const [y, m] = month.split('-').map(Number);
  const name = MONTHS_SL[m - 1];
  return `${name.charAt(0).toUpperCase()}${name.slice(1)} ${y}`;
}

/** "2026-12" -> "dec" */
export function formatMonthShort(month) {
  const m = Number(month.split('-')[1]);
  return MONTHS_SL[m - 1].slice(0, 3);
}

/** "2026-12-19" -> "19. 12. 2026" */
export function formatDate(iso) {
  const [y, m, d] = iso.split('-').map(Number);
  return `${d}. ${m}. ${y}`;
}

/** Relativen prikaz datuma za sezname: Danes / Včeraj / 19. 12. */
export function formatDateShort(iso, today = new Date()) {
  const t = toISODate(today);
  const yd = new Date(today);
  yd.setDate(yd.getDate() - 1);
  if (iso === t) return 'Danes';
  if (iso === toISODate(yd)) return 'Včeraj';
  const [y, m, d] = iso.split('-').map(Number);
  return y === today.getFullYear() ? `${d}. ${m}.` : `${d}. ${m}. ${y}`;
}

/** Odstrani šumnike in naglasna znamenja ter spremeni v male črke – za primerjanje besed. */
export function normalize(text) {
  return String(text || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd');
}
