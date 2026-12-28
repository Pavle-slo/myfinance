// Razčlenjevanje izgovorjenega (ali natipkanega) stavka v osnutek stroška.
// Primeri:
//   "V Mercatorju sem porabil 42 evrov za hrano."
//   "Za bencin sem dal 65 evrov."
//   "Včeraj sem plačal 18 evrov za kosilo."
//   "Jučer sam platio 12,50 KM za ručak"  (bosanščina – valuta se prikaže kot EUR)
import { guessCategory, describeExpense, getCategory, CATEGORIES } from './categories.js';
import { MERCHANTS } from './merchants.js';
import { normalize, parseAmountToCents, toISODate } from './format.js';
import { wordsToDigits } from './numberwords.js';

const CURRENCY = '(?:€|euros|eur(?:o|a|ov|i|ih)?|evr(?:o|a|ov|i|ih|e)?|euro?|e)';

// Števniki z besedo (prepoznavalnik govora običajno vrne števke, to je le rezerva).
const NUMBER_WORDS = {
  nic: 0, nula: 0, ena: 1, en: 1, eno: 1, jedan: 1, jedna: 1, dva: 2, dve: 2, dvije: 2, tri: 3,
  stiri: 4, cetiri: 4, pet: 5, sest: 6, sedem: 7, sedam: 7, osem: 8, osam: 8, devet: 9,
  deset: 10, enajst: 11, jedanaest: 11, dvanajst: 12, dvanaest: 12, petnajst: 15, petnaest: 15,
  dvajset: 20, dvadeset: 20, trideset: 30, stirideset: 40, cetrdeset: 40, petdeset: 50, pedeset: 50,
  sto: 100,
};

/** Najde znesek v besedilu. Vrne { cents, index } ali null. */
export function extractAmount(text) {
  const t = String(text);
  // "42 evrov in 80 centov" / "42 eura i 80 centi"
  const withCents = new RegExp(
    `(\\d+)\\s*${CURRENCY}\\s*(?:in|i|and|,)?\\s*(\\d{1,2})\\s*(?:cent|centov|centa|centi)`, 'i',
  );
  let m = t.match(withCents);
  if (m) return { cents: Number(m[1]) * 100 + Number(m[2]), index: m.index };

  // "15 evrov 20" (govorjeno: evri in centi brez besede "centov")
  m = t.match(new RegExp(`(\\d+)\\s*${CURRENCY}\\s+(?:in\\s+|i\\s+)?(\\d{1,2})(?=\\s*(?:[.,!?]|$|za\\b|v\\b|pri\\b|u\\b|for\\b|at\\b|on\\b|in\\b))`, 'i'));
  if (m) return { cents: Number(m[1]) * 100 + Number(m[2].padEnd(2, '0')), index: m.index };

  // Število z valuto: "42,80 €", "42 evrov", "€ 42", "65 eura"
  const numberRe = '(\\d{1,3}(?:[.\\s]\\d{3})+(?:,\\d{1,2})?|\\d+(?:[.,]\\d{1,2})?)';
  m = t.match(new RegExp(`${numberRe}\\s*${CURRENCY}(?![a-zčšž])`, 'i'));
  if (m) return { cents: parseAmountToCents(m[1]), index: m.index };
  m = t.match(new RegExp(`€\\s*${numberRe}`, 'i'));
  if (m) return { cents: parseAmountToCents(m[1]), index: m.index };
  // Konvertibilne marke (BiH) – znesek vzamemo, uporabnik naj ga preveri.
  m = t.match(new RegExp(`${numberRe}\\s*(?:km|maraka|marke)\\b`, 'i'));
  if (m) return { cents: parseAmountToCents(m[1]), index: m.index, currencyWarning: 'KM' };

  // Katerokoli število, ki ni del datuma (npr. "15. 12.")
  const anyNum = /(\d+(?:[.,]\d{1,2})?)(?!\s*\.\s*\d)(?!\d)/g;
  let found;
  while ((found = anyNum.exec(t))) {
    const after = t.slice(found.index + found[0].length, found.index + found[0].length + 2);
    if (/^\s*\./.test(after) && /^\d{1,2}$/.test(found[1])) continue; // "15." – dan
    return { cents: parseAmountToCents(found[1]), index: found.index };
  }

  // Števniki z besedo: "dvajset evrov", "pet eura"
  const n = normalize(t);
  const wordRe = new RegExp(`\\b([a-z]+)\\s+${CURRENCY}\\b`);
  m = n.match(wordRe);
  if (m && NUMBER_WORDS[m[1]] != null) return { cents: NUMBER_WORDS[m[1]] * 100, index: m.index };
  return null;
}

const WEEKDAYS = [
  ['nedelj', 'nedjelj', 'sunday'],
  ['ponedeljek', 'ponedeljk', 'ponedjeljak', 'ponedjeljk', 'monday'],
  ['torek', 'tork', 'utorak', 'utork', 'tuesday'],
  ['sredo', 'sreda', 'sredu', 'srijed', 'wednesday'],
  ['cetrtek', 'cetrtk', 'cetvrtak', 'cetvrtk', 'thursday'],
  ['petek', 'petk', 'petak', 'friday'],
  ['soboto', 'sobota', 'subot', 'saturday'],
];

/** Najde datum v besedilu. Vrne "YYYY-MM-DD" ali null. */
export function extractDate(text, today = new Date()) {
  const n = normalize(text);
  const shift = (days) => {
    const d = new Date(today.getFullYear(), today.getMonth(), today.getDate());
    d.setDate(d.getDate() + days);
    return toISODate(d);
  };
  if (/\b(predvcerajsnjim|prekjucer|prekjuce|prekvcerajsnjim)\b|day before yesterday/.test(n)) return shift(-2);
  if (/\b(vceraj|jucer|juce|jucerj|yesterday)\b/.test(n)) return shift(-1);
  if (/\b(danes|danas|nocoj|veceras|zjutraj|jutros|today|tonight|this morning)\b/.test(n)) return shift(0);

  // "15. 12.", "15.12.2026", "15/12"
  const m = n.match(/\b(\d{1,2})\s*[./]\s*(\d{1,2})\s*\.?\s*(\d{4}|\d{2})?\b/);
  if (m) {
    const day = Number(m[1]);
    const month = Number(m[2]);
    if (day >= 1 && day <= 31 && month >= 1 && month <= 12) {
      let year = m[3] ? Number(m[3]) : today.getFullYear();
      if (year < 100) year += 2000;
      const d = new Date(year, month - 1, day);
      // Brez letnice in v prihodnosti -> verjetno lansko leto
      if (!m[3] && d > today) d.setFullYear(year - 1);
      return toISODate(d);
    }
  }

  // "v ponedeljek", "u petak" -> zadnji tak dan (ne danes)
  for (let wd = 0; wd < 7; wd++) {
    if (WEEKDAYS[wd].some((w) => new RegExp(`\\b${w}`).test(n))) {
      let diff = today.getDay() - wd;
      if (diff <= 0) diff += 7;
      return shift(-diff);
    }
  }
  return null;
}

/** Najde znanega trgovca v besedilu. */
export function extractMerchant(text) {
  const n = ` ${normalize(text)} `;
  for (const mer of MERCHANTS) {
    for (const key of mer.match) {
      if (new RegExp(`[^a-z0-9]${key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`).test(n)) return mer.name;
    }
  }
  // "v/pri/u <Ime>" z veliko začetnico – odrežemo sklonsko končnico
  const m = String(text).match(/\b(?:v|pri|u|kod)\s+([A-ZČŠŽĆĐ][\p{L}'&-]{2,})/u);
  if (m) return stripCaseEnding(m[1]);
  // angleško: "at Lidl", "in Spar" (brez sklonov)
  const en = String(text).match(/\b(?:at|in)\s+(?:the\s+)?([A-Z][\p{L}'&-]{2,})/u);
  if (en) return en[1];
  return null;
}

function stripCaseEnding(word) {
  for (const end of ['ju', 'u', 'em', 'i', 'a']) {
    if (word.length > end.length + 3 && word.toLowerCase().endsWith(end)) return word.slice(0, -end.length);
  }
  return word;
}

/** "za hrano" -> "Hrana"; "za kosilo" -> "Kosilo" */
export function extractPurpose(text) {
  const m = String(text).match(/\bz(?:a)?\s+([\p{L}][\p{L}\s]{1,40}?)(?=\s+(?:sem|smo|v|pri|u|in|i|včeraj|danes|\d)|[.,!?]|$)/iu);
  if (!m) return null;
  let phrase = m[1].trim();
  if (/^(evr|eur|cent)/i.test(phrase)) return null;
  phrase = lemmatizeSimple(phrase);
  return phrase.charAt(0).toUpperCase() + phrase.slice(1);
}

// Zelo preprosta pretvorba tožilnika v imenovalnik za pogoste primere:
// sl. "hrano" -> "hrana", "malico" -> "malica"; bs. "hranu" -> "hrana", "struju" -> "struja".
// Samostalniki srednjega spola na -o (kosilo, gorivo ...) ostanejo nespremenjeni.
const NEUTER_O = /(kosilo|vino|kino|pivo|mleko|meso|gorivo|perilo|darilo|jabolko|sadje|kolo|okno|zdravilo|potovanje)$/i;
function lemmatizeSimple(phrase) {
  const words = phrase.split(/\s+/);
  const last = words[words.length - 1];
  if (last.length > 3 && !NEUTER_O.test(last)) {
    if (/(n|c|k|j|č|v|d)o$/i.test(last)) words[words.length - 1] = last.replace(/o$/i, 'a');
    else if (/(n|c|k|j|č|ć|v|d|f|r)u$/i.test(last)) words[words.length - 1] = last.replace(/u$/i, 'a');
  }
  return words.join(' ');
}

/**
 * Glavna funkcija: besedilo -> osnutek stroška.
 * Vrne { amountCents, merchant, description, date, category, categoryConfident, warnings[] }.
 */
export function parseSpokenExpense(input, today = new Date()) {
  const warnings = [];
  const text = wordsToDigits(input);
  const amount = extractAmount(text);
  if (!amount || amount.cents == null) warnings.push('Zneska nisem prepoznal – vpiši ga ročno.');
  if (amount?.currencyWarning === 'KM') warnings.push('Znesek je bil izgovorjen v KM – preveri pretvorbo v evre.');

  const date = extractDate(text, today);
  const merchant = extractMerchant(text);
  const purpose = extractPurpose(text);
  const described = describeExpense(text);
  const guessed = guessCategory(`${text} ${merchant || ''}`);
  // Skrita kategorija se ne predlaga
  const cat = described && CATEGORIES.some((c) => c.id === described.cat) ? { id: described.cat, confident: true } : guessed;

  // Kratek opis: "Bencin", "Kava", "Restavracija" – ne cel stavek
  let description = described?.label || merchant || (purpose && purpose.split(' ').length <= 2 ? purpose : '')
    || (cat.confident ? getCategory(cat.id).label : '');
  if (!description) warnings.push('Opisa nisem prepoznal – vpiši ga (npr. Bencin, Kava).');

  return {
    amountCents: amount?.cents ?? null,
    merchant: merchant || '',
    description,
    date: date || toISODate(today),
    category: cat.id,
    categoryConfident: cat.confident,
    warnings,
  };
}
