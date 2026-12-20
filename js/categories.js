// Kategorije stroškov in ključne besede za samodejno razvrščanje.
// Ključne besede so "korenske" (brez šumnikov), ujemajo se z začetkom besede.
import { normalize } from './format.js';

export const CATEGORIES = [
  {
    id: 'hrana', label: 'Hrana', icon: 'cart',
    keywords: [
      'hran', 'kosil', 'vecerj', 'zajtrk', 'malic', 'namirnic', 'trgovin', 'kruh', 'mlek', 'sadj', 'zelenjav',
      'pic', 'burek', 'restavr', 'gostiln', 'kav', 'kafe', 'kafic', 'slascic', 'sendvic', 'pekarn',
      'mercator', 'merkator', 'spar', 'eurospar', 'interspar', 'tus', 'hofer', 'lidl', 'jager', 'konzum', 'bingo', 'amko',
      'mcdonald', 'wolt', 'glovo', 'rucak', 'rucka', 'vecer', 'dorucak', 'namirnice', 'hrane',
    ],
  },
  {
    id: 'prevoz', label: 'Prevoz', icon: 'fuel',
    keywords: [
      'benc', 'goriv', 'dizel', 'diesel', 'nafta', 'petrol', 'omv', 'mol', 'shell', 'parkir', 'avtobus', 'autobus',
      'vlak', 'voz', 'taksi', 'taxi', 'bolt', 'uber', 'cestnin', 'vinjet', 'avtomehan', 'servis', 'pnevmat', 'gume',
      'registracij', 'avto', 'auto', 'karta za', 'letalsk', 'urbana',
    ],
  },
  {
    id: 'dom', label: 'Dom', icon: 'home',
    keywords: [
      'najem', 'najemnin', 'stanarin', 'kirij', 'elektrik', 'struj', 'vod', 'ogrevan', 'plin', 'grijanj', 'rezij',
      'ikea', 'bauhaus', 'merkur', 'obi', 'jysk', 'pohistv', 'namjestaj', 'cistil', 'gospodinjsk', 'stanovanj',
      'stan', 'dom', 'kuhinj', 'popravil', 'smeti', 'komunal',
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
      'kino', 'koncert', 'izlet', 'fitnes', 'fitness', 'teretan', 'sport', 'igr', 'pijac', 'pice', 'bar', 'pub',
      'potovan', 'putovan', 'hotel', 'dopust', 'odmor', 'decathlon', 'hervis', 'knjig', 'muzej', 'gledalisc',
      'kazalisn', 'zabav', 'hobi', 'darilo', 'poklon', 'izlazak', 'izhod', 'pivo',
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

const byId = new Map(CATEGORIES.map((c) => [c.id, c]));

export function getCategory(id) {
  return byId.get(id) || byId.get(DEFAULT_CATEGORY);
}

function escapeRegExp(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

const matchers = CATEGORIES.map((c) => ({
  id: c.id,
  patterns: c.keywords.map((k) => new RegExp(`(^|[^a-z0-9])${escapeRegExp(k)}`)),
}));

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
