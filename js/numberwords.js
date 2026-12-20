// Pretvorba števnikov, zapisanih z besedami, v številke.
// Lokalni govorni model zapiše zneske z besedo: "dvainštirideset evrov" -> "42 evrov".
// Podpira slovenščino ("petinšestdeset", "sto dvajset", "dva tisoč") in
// bosanščino/hrvaščino ("četrdeset dva", "dvadeset i pet", "hiljadu").
import { normalize } from './format.js';

const UNITS = {
  nic: 0, nula: 0,
  ena: 1, en: 1, eno: 1, eden: 1, enega: 1, jedan: 1, jedna: 1, jedno: 1, jednu: 1,
  dva: 2, dve: 2, dvije: 2, dvema: 2,
  tri: 3, stiri: 4, cetiri: 4, pet: 5, sest: 6, sedem: 7, sedam: 7, osem: 8, osam: 8, devet: 9,
  // angleško
  zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9,
};
const TEENS = {
  deset: 10, enajst: 11, jedanaest: 11, dvanajst: 12, dvanaest: 12, trinajst: 13, trinaest: 13,
  stirinajst: 14, cetrnaest: 14, petnajst: 15, petnaest: 15, sestnajst: 16, sesnaest: 16, sestnaest: 16,
  sedemnajst: 17, sedamnaest: 17, osemnajst: 18, osamnaest: 18, devetnajst: 19, devetnaest: 19,
  ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17,
  eighteen: 18, nineteen: 19,
};
const TENS = {
  dvajset: 20, dvadeset: 20, trideset: 30, stirideset: 40, cetrdeset: 40,
  petdeset: 50, pedeset: 50, sestdeset: 60, sezdeset: 60, sesdeset: 60, sedemdeset: 70, sedamdeset: 70,
  osemdeset: 80, osamdeset: 80, devetdeset: 90, devedeset: 90,
  twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90,
};
const HUNDREDS = {
  sto: 100, dvesto: 200, dvjesto: 200, dvjesta: 200, tristo: 300, trista: 300, stiristo: 400, cetiristo: 400,
  petsto: 500, seststo: 600, sedemsto: 700, sedamsto: 700, osemsto: 800, osamsto: 800, devetsto: 900,
};
const THOUSAND = new Set(['thousand', 'tisoc', 'tisoca', 'tisuca', 'tisucu', 'tisuce', 'hiljada', 'hiljadu', 'hiljade']);
const CONNECT = new Set(['in', 'i', 'and']);

const UNIT_STEMS = ['ena', 'dva', 'tri', 'stiri', 'pet', 'sest', 'sedem', 'osem', 'devet'];
const TEN_STEMS = ['dvajset', 'trideset', 'stirideset', 'petdeset', 'sestdeset', 'sedemdeset', 'osemdeset', 'devetdeset'];
// Slovenske sestavljenke: "dvainštirideset" -> dva + in + štirideset
const COMPOUND = new RegExp(`^(${UNIT_STEMS.join('|')})in(${TEN_STEMS.join('|')})$`);

/** Vrednost ene besede ali null. Vrne { value, kind } (kind: unit|teen|ten|hundred|thousand). */
function wordValue(w) {
  if (w in UNITS) return { value: UNITS[w], kind: 'unit' };
  if (w in TEENS) return { value: TEENS[w], kind: 'teen' };
  if (TENS[w] != null) return { value: TENS[w], kind: 'ten' };
  if (w in HUNDREDS) return { value: HUNDREDS[w], kind: 'hundred' };
  if (w === 'hundred') return { value: 100, kind: 'hundredMul' }; // "one hundred twenty"
  if (THOUSAND.has(w)) return { value: 1000, kind: 'thousand' };
  const m = w.match(COMPOUND);
  if (m) return { value: UNIT_STEMS.indexOf(m[1]) + 1 + TENS[m[2]], kind: 'ten' };
  return null;
}

/**
 * Zamenja zaporedja števnikov s števkami.
 * "dvanajst evrov in petdeset centov" -> "12 evrov in 50 centov"
 * Posamezni "en/ena" brez nadaljevanja ostane beseda (npr. "en kruh").
 */
export function wordsToDigits(text) {
  const tokens = String(text).match(/\p{L}+|[^\p{L}]+/gu) || [];
  const out = [];
  let i = 0;
  while (i < tokens.length) {
    const norm = normalize(tokens[i]);
    const first = /\p{L}/u.test(tokens[i]) ? wordValue(norm) : null;
    if (!first) { out.push(tokens[i]); i += 1; continue; }

    // Zberi zaporedje: besede števnikov, ločene s presledki (in "in"/"i" med njimi)
    let total = 0;
    let current = 0;
    let lastKind = null;
    let j = i;
    let consumedWords = 0;
    let end = i; // indeks za zadnjim porabljenim žetonom
    while (j < tokens.length) {
      const tok = tokens[j];
      if (!/\p{L}/u.test(tok)) {
        if (/^[\s-]+$/.test(tok)) { j += 1; continue; } // tudi "forty-two"
        break;
      }
      const n = normalize(tok);
      if (CONNECT.has(n) && consumedWords > 0) {
        // "dvadeset i pet" / "dva in štirideset" – le če sledi števnik
        const next = tokens.slice(j + 1).find((t) => /\p{L}/u.test(t));
        const nv = next ? wordValue(normalize(next)) : null;
        if (nv && !['thousand', 'hundred', 'hundredMul'].includes(nv.kind)) { j += 1; continue; }
        break;
      }
      const v = wordValue(n);
      if (!v) break;
      // Pravilo: novo število lahko zapolni samo še prazno mesto (enice, desetice, stotice).
      if (v.kind === 'thousand') {
        total += (current || 1) * 1000;
        current = 0;
      } else if (v.kind === 'unit') {
        if (current % 10 !== 0 || (lastKind === 'teen')) break;
        current += v.value;
      } else if (v.kind === 'teen' || v.kind === 'ten') {
        const low = current % 100;
        // sl. "dva in štirideset": enica pred desetico
        const unitFirst = lastKind === 'unit' && low < 10 && v.kind === 'ten' && v.value % 10 === 0;
        if (low !== 0 && !unitFirst) break;
        current += v.value;
      } else if (v.kind === 'hundredMul') {
        const low = current % 1000;
        if (low >= 10) break;
        current = current - low + (low || 1) * 100;
      } else if (v.kind === 'hundred') {
        if (current % 1000 !== 0) break;
        current += v.value;
      }
      lastKind = v.kind;
      consumedWords += 1;
      j += 1;
      end = j;
    }
    const value = total + current;
    const singleArticle = consumedWords === 1 && ['en', 'ena', 'eno', 'eden', 'enega', 'jedan', 'jedna', 'jedno', 'jednu', 'one'].includes(norm);
    if (consumedWords === 0 || singleArticle) {
      out.push(tokens[i]);
      i += 1;
      continue;
    }
    out.push(String(value));
    i = end;
  }
  return out.join('');
}
