// Razčlenjevanje besedila, ki ga OCR prebere z računa.
// Iz besedila poskusi dobiti: trgovino, datum, skupni znesek in postavke s cenami.
// Rezultat je vedno OSNUTEK – uporabnik ga pregleda in popravi.
import { MERCHANTS } from './merchants.js';
import { normalize, parseAmountToCents, toISODate } from './format.js';

// Vrstice, ki niso postavke (vsote, davki, plačilo ...). Normalizirano, brez šumnikov.
const NON_ITEM = /(skupaj|za placilo|placilo|placano|znesek|vsota|total|ukupno|za platiti|iznos|ddv|pdv|davek|porez|osnova|stopnja|gotovina|kartica|kartic|vracilo|povrat|kusur|maestro|visa|mastercard|debit|eft|pos|zoi|eor|tid|blagajn|racun st|racun:|stevilka|id za ddv|davcna|tel\.|www|hvala|obisk|d\.o\.o|d\.d\.|s\.p\.|popust skupaj|prihranek|tock|bon\b|gotovinsko|change|cash|card|subtotal|tax|vat)/;

// Ključne besede za skupni znesek po prioriteti (prva najdena zmaga).
const TOTAL_KEYS = [
  /za\s*placilo/, /za\s*platiti/, /skupaj\s*za\s*placilo/, /skupaj/, /ukupno/, /total/, /znesek/, /iznos/, /placano/,
];

// Ceno na koncu vrstice: "1,29", "12,50 A", "-0,40", "3.99 €", "2,49 B"
const PRICE_AT_END = /(-?\d{1,4}(?:[.,]\s?\d{2}))\s*(?:€|eur|[a-e]|[a-e]\d)?\s*$/i;
const ANY_PRICE = /-?\d{1,5}[.,]\s?\d{2}(?!\d)/g;

/** Popravi tipične OCR napake v številkah: "12, 50" -> "12,50", "O" med števkami -> "0". */
export function cleanOcrText(text) {
  return String(text || '')
    .replace(/\r/g, '')
    .replace(/(\d)\s*([.,])\s+(\d{2})(?!\d)/g, '$1$2$3')
    .replace(/(\d)[oO](\d)/g, '$10$2')
    .replace(/[ \t]+/g, ' ');
}

function findMerchant(lines, fullNormalized) {
  const padded = ` ${fullNormalized} `;
  for (const mer of MERCHANTS) {
    for (const key of mer.match) {
      if (padded.includes(key.trim().length < 4 ? ` ${key.trim()} ` : key.trim())) return mer.name;
    }
  }
  // Prva vrstica z vsaj tremi črkami, ki ni datum/številka
  for (const line of lines.slice(0, 6)) {
    const letters = (line.match(/\p{L}/gu) || []).length;
    if (letters >= 3 && !/\d{2}[./]\d{2}/.test(line)) {
      return line
        .replace(/(^|\s)(d\.\s?o\.\s?o\.?|d\.o\.o|doo|d\.\s?d\.?|s\.\s?p\.?)(?=\s|,|$)/gi, ' ')
        .replace(/[^\p{L}\d &'.-]/gu, '')
        .replace(/[\s.,-]+$/, '')
        .trim()
        .slice(0, 40);
    }
  }
  return '';
}

function findDate(text, today) {
  const candidates = [];
  const re = /\b(\d{1,2})\s?[./-]\s?(\d{1,2})\s?[./-]\s?(\d{4}|\d{2})\b/g;
  let m;
  while ((m = re.exec(text))) {
    let [, d, mo, y] = m;
    d = Number(d); mo = Number(mo); y = Number(y);
    if (y < 100) y += 2000;
    if (d >= 1 && d <= 31 && mo >= 1 && mo <= 12 && y >= 2000 && y <= today.getFullYear() + 1) {
      candidates.push(new Date(y, mo - 1, d));
    }
  }
  const iso = text.match(/\b(20\d{2})-(\d{2})-(\d{2})\b/);
  if (iso) candidates.push(new Date(Number(iso[1]), Number(iso[2]) - 1, Number(iso[3])));
  const valid = candidates.filter((d) => d <= new Date(today.getFullYear(), today.getMonth(), today.getDate() + 1));
  return valid.length ? toISODate(valid[0]) : null;
}

function lastPriceInLine(line) {
  const all = line.match(ANY_PRICE);
  if (!all) return null;
  return parseAmountToCents(all[all.length - 1].replace(/\s/g, ''));
}

function findTotal(lines) {
  const norm = lines.map(normalize);
  for (const key of TOTAL_KEYS) {
    for (let i = 0; i < lines.length; i++) {
      if (!key.test(norm[i])) continue;
      if (/osnova|ddv|pdv|davek|porez|popust|prihranek/.test(norm[i])) continue;
      let cents = lastPriceInLine(lines[i]);
      // Znesek je včasih v naslednji vrstici
      if (cents == null && i + 1 < lines.length) cents = lastPriceInLine(lines[i + 1]);
      if (cents != null && cents > 0) return { cents, lineIndex: i };
    }
  }
  // Rezerva: največji znesek na računu
  let max = null;
  let idx = -1;
  lines.forEach((line, i) => {
    const all = line.match(ANY_PRICE) || [];
    for (const p of all) {
      const c = parseAmountToCents(p.replace(/\s/g, ''));
      if (c != null && (max == null || c > max)) { max = c; idx = i; }
    }
  });
  return max != null ? { cents: max, lineIndex: idx, guessed: true } : null;
}

function findItems(lines, totalLineIndex) {
  const items = [];
  const end = totalLineIndex >= 0 ? totalLineIndex : lines.length;
  for (let i = 0; i < end; i++) {
    const line = lines[i];
    const n = normalize(line);
    if (NON_ITEM.test(n)) continue;
    const m = line.match(PRICE_AT_END);
    if (!m) continue;
    const priceCents = parseAmountToCents(m[1].replace(/\s/g, ''));
    if (priceCents == null || priceCents === 0) continue;
    let name = line.slice(0, m.index)
      .replace(/\s\d+([.,]\d+)?\s*(x|kom|kos)\s*(\d+[.,]\d{2})?\s*$/gi, '') // količine "2 x 1,29"
      .replace(/[*#_=|]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    const letters = (name.match(/\p{L}/gu) || []).length;
    if (letters < 2) {
      // Vrstica s samo količino in ceno – ime je v prejšnji vrstici
      const prev = lines[i - 1];
      if (prev && !PRICE_AT_END.test(prev) && (prev.match(/\p{L}/gu) || []).length >= 2 && !NON_ITEM.test(normalize(prev))) {
        name = prev.trim();
      } else continue;
    }
    items.push({ name: name.slice(0, 60), priceCents });
  }
  return items;
}

/**
 * Glavna funkcija. Vrne:
 * { merchant, date, totalCents, totalGuessed, items: [{name, priceCents}], warnings: [] }
 */
export function parseReceiptText(rawText, today = new Date()) {
  const text = cleanOcrText(rawText);
  const lines = text.split('\n').map((l) => l.trim()).filter(Boolean);
  const warnings = [];

  const merchant = findMerchant(lines, normalize(text));
  const date = findDate(text, today);
  const total = findTotal(lines);
  const items = findItems(lines, total ? total.lineIndex : -1);

  if (!total) warnings.push('Skupnega zneska nisem našel – vpiši ga ročno.');
  else if (total.guessed) warnings.push('Skupni znesek je ocenjen (največji znesek na računu) – preveri ga.');
  if (!date) warnings.push('Datuma nisem prepoznal – nastavljen je današnji.');

  const itemsSum = items.reduce((s, it) => s + it.priceCents, 0);
  if (total && items.length && Math.abs(itemsSum - total.cents) > 1) {
    warnings.push('Vsota postavk se ne ujema s skupnim zneskom – preveri postavke.');
  }

  return {
    merchant,
    date: date || toISODate(today),
    totalCents: total ? total.cents : null,
    totalGuessed: Boolean(total?.guessed),
    items,
    warnings,
  };
}
