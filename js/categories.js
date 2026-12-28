// Kategorije stroškov in ključne besede za samodejno razvrščanje.
// Ključne besede so "korenske" (brez šumnikov), ujemajo se z začetkom besede.
import { normalize } from './format.js';

// Vgrajene kategorije. Uporabnik jih lahko preimenuje, skrije, razvrsti in doda svoje
// (applyCategoryConfig). CATEGORIES vsebuje samo vidne, v izbranem vrstnem redu.
export const BUILTIN_CATEGORIES = [
  {
    id: 'hrana', label: 'Hrana', icon: 'cart',
    keywords: [
      'hran', 'namirnic', 'trgovin', 'kruh', 'mlek', 'sadj', 'zelenjav', 'slascic', 'sendvic', 'pekarn',
      'mercator', 'merkator', 'spar', 'eurospar', 'interspar', 'tus', 'hofer', 'lidl', 'jager', 'konzum', 'bingo', 'amko',
      'namirnice', 'hrane',
    ],
  },
  {
    id: 'restavracije', label: 'Restavracije', icon: 'food',
    keywords: [
      'restavr', 'restaur', 'restoran', 'gostiln', 'pic', 'pizz', 'burek', 'kosil', 'vecerj', 'zajtrk', 'malic',
      'mcdonald', 'wolt', 'glovo', 'rucak', 'rucka', 'dorucak', 'kebab', 'hamburg',
    ],
  },
  {
    id: 'kava', label: 'Kava in pijača', icon: 'cup',
    keywords: ['kav', 'kafe', 'kafic', 'pijac', 'pice', 'pivo', 'piva', 'vino', 'bar', 'pub', 'sok', 'coffee'],
  },
  {
    id: 'gorivo', label: 'Gorivo', icon: 'fuel',
    keywords: ['benc', 'benz', 'goriv', 'dizel', 'diesel', 'nafta', 'petrol', 'omv', 'mol', 'shell', 'tankal', 'natankal', 'polnjenj'],
  },
  {
    id: 'prevoz', label: 'Prevoz', icon: 'car',
    keywords: [
      'parkir', 'avtobus', 'autobus', 'vlak', 'voz', 'taksi', 'taxi', 'bolt', 'uber', 'cestnin', 'vinjet', 'avtomehan',
      'servis', 'pnevmat', 'gume', 'registracij', 'avto', 'auto', 'karta za', 'letalsk', 'urbana',
    ],
  },
  {
    id: 'dom', label: 'Dom in položnice', icon: 'home',
    keywords: [
      'najem', 'najemnin', 'stanarin', 'kirij', 'elektrik', 'struj', 'vod', 'ogrevan', 'plin', 'grijanj', 'rezij',
      'ikea', 'bauhaus', 'merkur', 'obi', 'jysk', 'pohistv', 'namjestaj', 'cistil', 'gospodinjsk', 'stanovanj',
      'stan', 'dom', 'kuhinj', 'popravil', 'smeti', 'komunal', 'polozn',
    ],
  },
  {
    id: 'zdravje', label: 'Zdravje', icon: 'heart',
    keywords: [
      'lekarn', 'apotek', 'ljekarn', 'zdravil', 'lijek', 'zdravnik', 'doktor', 'ljekar', 'zobozdrav', 'zubar',
      'bolnisnic', 'pregled', 'vitamin', 'fizioterap', 'ocal', 'naocal', 'dopolnilno', 'zdravj', 'zdravl',
    ],
  },
  {
    id: 'prosti_cas', label: 'Prosti čas', icon: 'ticket',
    keywords: [
      'kino', 'koncert', 'izlet', 'fitnes', 'fitness', 'teretan', 'sport', 'igr',
      'potovan', 'putovan', 'hotel', 'dopust', 'odmor', 'decathlon', 'hervis', 'knjig', 'muzej', 'gledalisc',
      'kazalisn', 'zabav', 'hobi', 'darilo', 'poklon', 'izlazak', 'izhod',
    ],
  },
  {
    id: 'narocnine', label: 'Naročnine', icon: 'repeat',
    keywords: [
      'narocnin', 'pretplat', 'clanarin', 'netflix', 'spotify', 'hbo', 'max', 'disney', 'youtube', 'icloud',
      'apple', 'google one', 'chatgpt', 'claude', 'telemach', 'a1', 'telekom', 'mobitel', 'internet', 'telefon',
      'mobiln', 'voyo', 'deezer', 'prime', 'adobe', 'microsoft',
    ],
  },
  { id: 'drugo', label: 'Drugo', icon: 'dots', keywords: [] },
];

export const DEFAULT_CATEGORY = 'drugo';

/** Ikone, med katerimi lahko uporabnik izbira za svojo kategorijo. */
export const ICON_CHOICES = [
  'cart', 'food', 'cup', 'fuel', 'car', 'home', 'heart', 'ticket', 'repeat', 'dots',
  'gift', 'paw', 'child', 'plane', 'shirt', 'book', 'phone', 'dumbbell', 'sparkle', 'tool',
];

/** Vidne kategorije v vrstnem redu uporabnika (polje se posodablja na mestu). */
export const CATEGORIES = BUILTIN_CATEGORIES.map((c) => ({ ...c }));
/** Vse znane kategorije, tudi skrite – da stari stroški obdržijo ime. */
const byId = new Map(CATEGORIES.map((c) => [c.id, c]));

export function getCategory(id) {
  return byId.get(id) || byId.get(DEFAULT_CATEGORY);
}

export function isKnownCategory(id) {
  return byId.has(id);
}

/** Vse kategorije (tudi skrite) za urejanje: [{ id, label, icon, hidden, custom }]. */
export function allCategories() {
  return [...byId.values()].map((c) => ({ id: c.id, label: c.label, icon: c.icon, hidden: Boolean(c.hidden), custom: Boolean(c.custom) }));
}

/**
 * Uporabi nastavitve kategorij. config: [{ id, label, icon, hidden, custom }] v želenem vrstnem redu.
 * Vgrajene, ki jih v config ni (npr. nove v posodobitvi), se dodajo na konec. "Drugo" ne more biti skrita.
 */
export function applyCategoryConfig(config) {
  const builtins = new Map(BUILTIN_CATEGORIES.map((c) => [c.id, c]));
  const list = [];
  const seen = new Set();
  for (const item of Array.isArray(config) ? config : []) {
    if (!item || typeof item.id !== 'string' || seen.has(item.id)) continue;
    const base = builtins.get(item.id);
    if (!base && !item.custom) continue;
    const label = String(item.label || base?.label || '').trim().slice(0, 30) || base?.label || 'Kategorija';
    const icon = ICON_CHOICES.includes(item.icon) ? item.icon : (base?.icon || 'dots');
    const keywords = base ? base.keywords : [normalize(label).replace(/[^a-z0-9 ]/g, '').slice(0, Math.max(3, normalize(label).length - 1))].filter((k) => k.length >= 3);
    list.push({ id: item.id, label, icon, keywords, hidden: item.id !== DEFAULT_CATEGORY && Boolean(item.hidden), custom: !base });
    seen.add(item.id);
  }
  for (const c of BUILTIN_CATEGORIES) if (!seen.has(c.id)) list.push({ ...c, hidden: false, custom: false });
  byId.clear();
  for (const c of list) byId.set(c.id, c);
  CATEGORIES.splice(0, CATEGORIES.length, ...list.filter((c) => !c.hidden));
  rebuildMatchers();
}

/** Nov id za lastno kategorijo iz imena (unikaten). */
export function newCategoryId(label) {
  const base = `c_${normalize(label).replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 20) || 'kat'}`;
  let id = base;
  for (let i = 2; byId.has(id); i++) id = `${base}_${i}`;
  return id;
}

function escapeRegExp(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

let matchers = [];
function rebuildMatchers() {
  matchers = CATEGORIES.map((c) => ({
    id: c.id,
    // Dovoli zlepljen predlog: "zakavo", "zabencin", "vlekarni" (prepoznava govora jih včasih zlepi)
    patterns: (c.keywords || []).map((k) => new RegExp(`(^|[^a-z0-9])(?:za|z|v|u)?${escapeRegExp(k)}`)),
  }));
}
rebuildMatchers();

/**
 * Ugane kategorijo iz besedila. Vrne { id, confident } – confident=false pomeni,
 * da ni bilo nobenega ujemanja in je uporabljena kategorija "drugo".
 */
export function guessCategory(text) {
  const n = normalize(text);
  let best = null;
  let bestScore = 0;
  for (const m of matchers) {
    let score = 0;
    for (const p of m.patterns) if (p.test(n)) score += 1;
    if (score > bestScore) {
      best = m.id;
      bestScore = score;
    }
  }
  return best ? { id: best, confident: true } : { id: DEFAULT_CATEGORY, confident: false };
}

// ---------------- Kratek opis stroška ----------------
// Slovar pogostih stroškov: iz stavka naredi kratek opis ("Bencin", "Kava", "Restavracija").
// "full" je cela beseda za približno ujemanje (napake prepoznave govora, npr. "benfin").
export const VOCAB = [
  { label: 'Bencin', cat: 'gorivo', stems: ['bencin', 'benzin', 'gasoline'], words: ['gas', 'petrol'], full: 'bencin' },
  { label: 'Dizel', cat: 'gorivo', stems: ['dizel', 'diesel'], full: 'dizel' },
  { label: 'Gorivo', cat: 'gorivo', stems: ['goriv', 'fuel'], full: 'gorivo' },
  { label: 'Parkiranje', cat: 'prevoz', stems: ['parkir', 'parking'], full: 'parkiranje' },
  { label: 'Avtobus', cat: 'prevoz', stems: ['avtobus', 'autobus'], words: ['bus'], full: 'avtobus' },
  { label: 'Vlak', cat: 'prevoz', stems: ['vlak'], words: ['train'] },
  { label: 'Taksi', cat: 'prevoz', stems: ['taksi', 'taxi'] },
  { label: 'Vinjeta', cat: 'prevoz', stems: ['vinjet', 'vignette'], full: 'vinjeta' },
  { label: 'Cestnina', cat: 'prevoz', stems: ['cestnin'], words: ['toll', 'tolls'], full: 'cestnina' },
  { label: 'Servis avta', cat: 'prevoz', stems: ['servis', 'car service', 'mechanic'] },
  { label: 'Restavracija', cat: 'restavracije', stems: ['restavr', 'restaur', 'gostiln', 'restoran'], full: 'restavracija' },
  { label: 'Kava', cat: 'kava', stems: ['kav', 'kafe', 'kafic', 'coffee', 'cappuccino', 'espresso', 'latte'] },
  { label: 'Kosilo', cat: 'restavracije', stems: ['kosil', 'rucak', 'rucka', 'lunch'], full: 'kosilo' },
  { label: 'Večerja', cat: 'restavracije', stems: ['vecerj', 'vecera', 'dinner', 'supper'], full: 'vecerja' },
  { label: 'Zajtrk', cat: 'restavracije', stems: ['zajtrk', 'dorucak', 'breakfast'], full: 'zajtrk' },
  { label: 'Malica', cat: 'restavracije', stems: ['malic'], full: 'malica' },
  { label: 'Pica', cat: 'restavracije', stems: ['pica', 'pico', 'pizz'] },
  { label: 'Burek', cat: 'restavracije', stems: ['burek'] },
  { label: 'Pekarna', cat: 'hrana', stems: ['pekarn', 'kruh', 'bakery', 'bread'], full: 'pekarna' },
  { label: 'Hrana', cat: 'hrana', stems: ['hran', 'namirnic', 'trgovin', 'nakup', 'food', 'grocer', 'supermarket', 'shopping', 'snack'], weak: true },
  { label: 'Gorivo', cat: 'gorivo', stems: ['tankal', 'natankal', 'natocil', 'tocil', 'filled up', 'refuel'], words: ['tank'], full: 'tankal', weak: true },
  { label: 'Pijača', cat: 'kava', stems: ['pijac', 'pice', 'pivo', 'piva', 'vino', 'drink', 'beer', 'cocktail'], words: ['wine'], full: 'pijaca' },
  { label: 'Kino', cat: 'prosti_cas', stems: ['kino', 'cinema', 'movie'] },
  { label: 'Koncert', cat: 'prosti_cas', stems: ['koncert', 'concert'], full: 'koncert' },
  { label: 'Fitnes', cat: 'prosti_cas', stems: ['fitnes', 'fitness', 'teretan'], words: ['gym'], full: 'fitnes' },
  { label: 'Izlet', cat: 'prosti_cas', stems: ['izlet'], words: ['trip'] },
  { label: 'Elektrika', cat: 'dom', stems: ['elektrik', 'struj', 'electric'], full: 'elektrika' },
  { label: 'Najemnina', cat: 'dom', stems: ['najem', 'stanarin', 'kirij'], words: ['rent'], full: 'najemnina' },
  { label: 'Voda', cat: 'dom', stems: ['vodo', 'voda', 'vodu'], words: ['water'] },
  { label: 'Ogrevanje', cat: 'dom', stems: ['ogrevan', 'grijanj', 'plin', 'heating'], full: 'ogrevanje' },
  { label: 'Lekarna', cat: 'zdravje', stems: ['lekarn', 'apotek', 'ljekarn', 'pharmac'], full: 'lekarna' },
  { label: 'Zdravila', cat: 'zdravje', stems: ['zdravil', 'lijek', 'medicine', 'medication'], words: ['pills'], full: 'zdravila' },
  { label: 'Zdravnik', cat: 'zdravje', stems: ['zdravnik', 'doktor', 'zobozdrav', 'doctor', 'dentist'], full: 'zdravnik' },
  { label: 'Naročnina', cat: 'narocnine', stems: ['narocnin', 'pretplat', 'subscription'], full: 'narocnina' },
  { label: 'Telefon', cat: 'narocnine', stems: ['telefon', 'mobitel', 'phone bill'], words: ['phone'], full: 'telefon' },
  { label: 'Internet', cat: 'narocnine', stems: ['internet'], full: 'internet' },
  { label: 'Frizer', cat: 'drugo', stems: ['frizer', 'haircut', 'hairdresser', 'barber'], full: 'frizer' },
  { label: 'Oblačila', cat: 'drugo', stems: ['oblacil', 'obleko', 'cevlj', 'majic', 'hlace', 'clothes', 'shirt', 'shoes', 'jacket', 'jeans'], full: 'oblacila' },
];

const vocabPatterns = VOCAB.map((v) => ({
  ...v,
  re: new RegExp(`(^|[^a-z0-9])(?:za|z|v|u)?(${v.stems.map(escapeRegExp).join('|')})`),
  // kratke angleške besede samo kot cele besede ("gas", "bus", "rent")
  wordRe: v.words ? new RegExp(`(^|[^a-z0-9])(${v.words.map(escapeRegExp).join('|')})(?![a-z])`) : null,
}));

function levenshtein(a, b) {
  const dp = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) dp[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
  }
  return dp[a.length][b.length];
}

/**
 * Najde, kaj je bil strošek (prvo ujemanje v stavku). Vrne { label, cat } ali null.
 * Najprej natančno (koren besede), nato približno (1 napaka pri besedah z 5+ črkami).
 */
export function describeExpense(text) {
  const n = normalize(text);
  const exact = (weak) => {
    let best = null;
    for (const v of vocabPatterns) {
      if (Boolean(v.weak) !== weak) continue;
      for (const re of [v.re, v.wordRe]) {
        const m = re?.exec(n);
        if (m && (!best || m.index < best.index)) best = { index: m.index, label: v.label, cat: v.cat };
      }
    }
    return best ? { label: best.label, cat: best.cat } : null;
  };
  const fuzzy = () => {
    const words = n.split(/[^a-z]+/).filter((w) => w.length >= 5);
    for (const w of words) {
      for (const v of VOCAB) {
        if (!v.full || v.weak) continue;
        // primerjaj z začetkom besede iste dolžine (sklon: "restavraciji" ~ "restavracija")
        const target = v.full;
        const cand = w.slice(0, target.length);
        const maxErr = target.length >= 8 ? 2 : 1;
        if (Math.abs(w.length - target.length) <= 3 && levenshtein(cand, target) <= maxErr) return { label: v.label, cat: v.cat };
      }
    }
    return null;
  };
  // 1) konkretna beseda (bencin, kava), 2) ista z napako (benfin), 3) splošna (hrana, tankal)
  return exact(false) || fuzzy() || exact(true);
}
