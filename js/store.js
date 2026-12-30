// Poslovna plast nad IndexedDB: stroški, budget, nastavitve, izvoz/uvoz.
// UI uporablja samo te funkcije – tako lahko pozneje dodamo sinhronizacijo
// (npr. js/sync.js, ki bere zapise z updatedAt > zadnja sinhronizacija).
import { idb } from './db.js';
import { monthKey } from './format.js';
import { periodRange, periodOf, inRange, setStartDay, getStartDay } from './period.js';
import {
  DEFAULT_CATEGORY, getCategory, applyCategoryConfig, allCategories,
} from './categories.js';

const nowISO = () => new Date().toISOString();
const uuid = () => (crypto.randomUUID ? crypto.randomUUID()
  : 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (crypto.getRandomValues(new Uint8Array(1))[0] & 15);
    return (c === 'x' ? r : (r & 3) | 8).toString(16);
  }));

// ---------- Meta / nastavitve ----------

export async function getMeta(key, fallback = null) {
  const row = await idb.get('meta', key);
  return row ? row.value : fallback;
}

export async function setMeta(key, value) {
  await idb.put('meta', { key, value, updatedAt: nowISO() });
}

export async function getDeviceId() {
  let id = await getMeta('deviceId');
  if (!id) {
    id = uuid();
    await setMeta('deviceId', id);
  }
  return id;
}

// ---------- Obdobje budgeta ----------
// Dan v mesecu, ko se začne obdobje (npr. 15. = dan plače). 1 = koledarski mesec.
// "Mesec" v tej plasti pomeni ključ obdobja (js/period.js).

export async function loadPeriod() {
  setStartDay(await getMeta('periodStartDay', 1));
}

export const getPeriodStartDay = () => getStartDay();

export async function setPeriodStartDay(day) {
  setStartDay(day);
  await setMeta('periodStartDay', getStartDay());
}

/** Vrstice shrambe za obdobje (ali vse, če key ni podan), brez izbrisanih. */
async function rowsFor(store, key) {
  const rows = (await idb.getAll(store)).filter((r) => !r.deleted);
  if (!key) return rows;
  const r = periodRange(key);
  return rows.filter((x) => inRange(x.date, r));
}

// ---------- Kategorije (uporabniške nastavitve) ----------

/** Naloži nastavitve kategorij in jih uporabi. Pokliči ob zagonu, pred branjem/pisanjem stroškov. */
export async function loadCategories() {
  applyCategoryConfig(await getMeta('categories', []));
}

/** config: [{ id, label, icon, hidden, custom }] v želenem vrstnem redu. */
export async function saveCategories(config) {
  applyCategoryConfig(config);
  await setMeta('categories', allCategories());
}

// ---------- Budget ----------
// Budget se hrani kot zgodovina sprememb: { fromMonth, amountCents }.
// Budget za mesec M = zadnja sprememba s fromMonth <= M.
// Tako sprememba budgeta ne spremeni preteklih mesecev.

export async function hasBudget() {
  const all = (await idb.getAll('budgets')).filter((b) => !b.deleted);
  return all.length > 0;
}

export async function getBudgetFor(month) {
  const all = (await idb.getAll('budgets'))
    .filter((b) => !b.deleted)
    .sort((a, b) => (a.fromMonth === b.fromMonth
      ? a.updatedAt.localeCompare(b.updatedAt)
      : a.fromMonth.localeCompare(b.fromMonth)));
  let current = null;
  for (const b of all) if (b.fromMonth <= month) current = b;
  // Za mesece pred prvim vnosom uporabimo prvi budget
  if (!current && all.length) current = all[0];
  return current ? current.amountCents : 0;
}

/** Nastavi budget od danega meseca naprej. Obstoječi vnos za isti mesec se prepiše. */
export async function setBudget(amountCents, fromMonth = monthKey(new Date())) {
  const deviceId = await getDeviceId();
  const all = await idb.getAll('budgets');
  const existing = all.find((b) => b.fromMonth === fromMonth && !b.deleted);
  const ts = nowISO();
  const rec = existing
    ? { ...existing, amountCents, updatedAt: ts, deviceId }
    : { id: uuid(), fromMonth, amountCents, createdAt: ts, updatedAt: ts, deleted: false, deviceId };
  await idb.put('budgets', rec);
  return rec;
}

// ---------- Stroški ----------

/**
 * Oblika stroška:
 * {
 *   id, amountCents, description, merchant, category, date: "YYYY-MM-DD", month: "YYYY-MM",
 *   source: "voice" | "receipt" | "manual",
 *   items: [{ name, priceCents }],   // prepoznane postavke z računa (brez fotografije!)
 *   note,
 *   createdAt, updatedAt, deleted, deviceId
 * }
 */
function sanitizeExpense(input) {
  const amountCents = Math.round(Number(input.amountCents));
  if (!Number.isFinite(amountCents) || amountCents <= 0) throw new Error('Znesek mora biti večji od 0.');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.date || '')) throw new Error('Neveljaven datum.');
  return {
    amountCents,
    description: String(input.description || '').trim().slice(0, 120),
    merchant: String(input.merchant || '').trim().slice(0, 80),
    category: getCategory(input.category || DEFAULT_CATEGORY).id,
    date: input.date,
    month: monthKey(input.date),
    source: ['voice', 'receipt', 'manual'].includes(input.source) ? input.source : 'manual',
    items: Array.isArray(input.items)
      ? input.items
        .filter((it) => it && String(it.name || '').trim())
        .map((it) => ({ name: String(it.name).trim().slice(0, 80), priceCents: Math.round(Number(it.priceCents) || 0) }))
      : [],
    note: String(input.note || '').trim().slice(0, 500),
  };
}

export async function addExpense(input) {
  const ts = nowISO();
  const rec = {
    id: uuid(),
    ...sanitizeExpense(input),
    createdAt: ts,
    updatedAt: ts,
    deleted: false,
    deviceId: await getDeviceId(),
  };
  await idb.put('expenses', rec);
  return rec;
}

export async function updateExpense(id, changes) {
  const existing = await idb.get('expenses', id);
  if (!existing) throw new Error('Strošek ne obstaja.');
  const rec = {
    ...existing,
    ...sanitizeExpense({ ...existing, ...changes }),
    updatedAt: nowISO(),
    deviceId: await getDeviceId(),
  };
  await idb.put('expenses', rec);
  return rec;
}

/** "Mehko" brisanje – zapis ostane kot tombstone, da ga bo sinhronizacija lahko prenesla. */
export async function deleteExpense(id) {
  const existing = await idb.get('expenses', id);
  if (!existing) return;
  await idb.put('expenses', { ...existing, deleted: true, updatedAt: nowISO(), deviceId: await getDeviceId() });
}

/** Izbriše (tombstone) vse stroške obdobja ali – pri month=null – vse stroške. Vrne število izbrisanih. */
export async function deleteExpenses(month = null) {
  const rows = await rowsFor('expenses', month);
  const ts = nowISO();
  const deviceId = await getDeviceId();
  if (rows.length) await idb.putMany('expenses', rows.map((e) => ({ ...e, deleted: true, updatedAt: ts, deviceId })));
  return rows.length;
}

export async function getExpense(id) {
  const e = await idb.get('expenses', id);
  return e && !e.deleted ? e : null;
}

const byDateDesc = (a, b) => (b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt));

export async function listExpenses(month) {
  return (await rowsFor('expenses', month)).sort(byDateDesc);
}

// ---------- Prihodki ----------
// { id, amountCents, description, date, month, createdAt, updatedAt, deleted, deviceId }

function sanitizeIncome(input) {
  const amountCents = Math.round(Number(input.amountCents));
  if (!Number.isFinite(amountCents) || amountCents <= 0) throw new Error('Znesek mora biti večji od 0.');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.date || '')) throw new Error('Neveljaven datum.');
  return {
    amountCents,
    description: String(input.description || '').trim().slice(0, 80) || 'Prihodek',
    date: input.date,
    month: monthKey(input.date),
  };
}

export async function addIncome(input) {
  const ts = nowISO();
  const rec = { id: uuid(), ...sanitizeIncome(input), createdAt: ts, updatedAt: ts, deleted: false, deviceId: await getDeviceId() };
  await idb.put('incomes', rec);
  return rec;
}

export async function updateIncome(id, changes) {
  const existing = await idb.get('incomes', id);
  if (!existing) throw new Error('Prihodek ne obstaja.');
  const rec = { ...existing, ...sanitizeIncome({ ...existing, ...changes }), updatedAt: nowISO(), deviceId: await getDeviceId() };
  await idb.put('incomes', rec);
  return rec;
}

export async function deleteIncome(id) {
  const existing = await idb.get('incomes', id);
  if (!existing) return;
  await idb.put('incomes', { ...existing, deleted: true, updatedAt: nowISO(), deviceId: await getDeviceId() });
}

export async function getIncome(id) {
  const r = await idb.get('incomes', id);
  return r && !r.deleted ? r : null;
}

export async function listIncomes(month) {
  return (await rowsFor('incomes', month)).sort(byDateDesc);
}

/** Povzetek meseca za glavni zaslon. */
export async function getMonthSummary(month) {
  const [expenses, budgetCents, incomes] = await Promise.all([listExpenses(month), getBudgetFor(month), listIncomes(month)]);
  const spentCents = expenses.reduce((s, e) => s + e.amountCents, 0);
  const incomeCents = incomes.reduce((s, e) => s + e.amountCents, 0);
  const byCategory = {};
  for (const e of expenses) byCategory[e.category] = (byCategory[e.category] || 0) + e.amountCents;
  return {
    month,
    budgetCents,
    spentCents,
    remainingCents: budgetCents - spentCents,
    ratio: budgetCents > 0 ? spentCents / budgetCents : 0,
    byCategory,
    expenses,
    incomes,
    incomeCents,
  };
}

/** Povzetki za vse mesece s stroški (za primerjavo med meseci), od najnovejšega. */
export async function getMonthlyTotals() {
  const all = await listExpenses();
  const map = new Map();
  for (const e of all) {
    const key = periodOf(e.date);
    const m = map.get(key) || { month: key, spentCents: 0, count: 0, byCategory: {} };
    m.spentCents += e.amountCents;
    m.count += 1;
    m.byCategory[e.category] = (m.byCategory[e.category] || 0) + e.amountCents;
    map.set(key, m);
  }
  for (const i of await listIncomes()) {
    const key = periodOf(i.date);
    const m = map.get(key) || { month: key, spentCents: 0, count: 0, byCategory: {} };
    m.incomeCents = (m.incomeCents || 0) + i.amountCents;
    map.set(key, m);
  }
  const months = [...map.values()].sort((a, b) => b.month.localeCompare(a.month));
  for (const m of months) { m.budgetCents = await getBudgetFor(m.month); m.incomeCents ||= 0; }
  return months;
}

// ---------- Izvoz / uvoz (varnostna kopija) ----------

export async function exportData() {
  return {
    app: 'MyFinance',
    format: 1,
    exportedAt: nowISO(),
    expenses: await idb.getAll('expenses'),
    budgets: await idb.getAll('budgets'),
    incomes: await idb.getAll('incomes'),
    categories: await idb.get('meta', 'categories') || null,
    settings: { periodStartDay: getStartDay() },
  };
}

/** Uvozi varnostno kopijo; pri enakem id obdrži novejši zapis (updatedAt). */
export async function importData(data) {
  if (!data || data.app !== 'MyFinance' || !Array.isArray(data.expenses)) {
    throw new Error('Datoteka ni veljavna varnostna kopija MyFinance.');
  }
  const merge = async (store, incoming) => {
    const existing = new Map((await idb.getAll(store)).map((r) => [r.id, r]));
    const toWrite = incoming.filter((r) => r && r.id && (!existing.has(r.id) || existing.get(r.id).updatedAt < r.updatedAt));
    await idb.putMany(store, toWrite);
    return toWrite.length;
  };
  if (data.settings?.periodStartDay && !(await idb.get('meta', 'periodStartDay'))) await setPeriodStartDay(data.settings.periodStartDay);
  // Kategorije najprej – da stroški z lastnimi kategorijami ne padejo v "Drugo".
  const cat = data.categories;
  if (cat && Array.isArray(cat.value)) {
    const mine = await idb.get('meta', 'categories');
    if (!mine || (cat.updatedAt && mine.updatedAt < cat.updatedAt)) await saveCategories(cat.value);
    else {
      // obdrži svoje, dodaj manjkajoče lastne kategorije iz kopije
      const have = new Set(allCategories().map((c) => c.id));
      const extra = cat.value.filter((c) => c?.custom && !have.has(c.id));
      if (extra.length) await saveCategories([...allCategories(), ...extra]);
    }
  }
  // Uvožene stroške preverimo enako kot nove vnose; neveljavne preskočimo.
  const validExpenses = [];
  for (const r of data.expenses) {
    try {
      if (!r?.id || !r.updatedAt) continue;
      validExpenses.push({
        id: String(r.id), createdAt: r.createdAt || r.updatedAt, updatedAt: String(r.updatedAt),
        deleted: Boolean(r.deleted), deviceId: r.deviceId || null, ...sanitizeExpense(r),
      });
    } catch { /* neveljaven zapis */ }
  }
  const validBudgets = (data.budgets || []).filter((b) => b?.id && /^\d{4}-\d{2}$/.test(b.fromMonth)
    && Number.isFinite(b.amountCents) && b.updatedAt);
  const validIncomes = [];
  for (const r of data.incomes || []) {
    try {
      if (!r?.id || !r.updatedAt) continue;
      validIncomes.push({
        id: String(r.id), createdAt: r.createdAt || r.updatedAt, updatedAt: String(r.updatedAt),
        deleted: Boolean(r.deleted), deviceId: r.deviceId || null, ...sanitizeIncome(r),
      });
    } catch { /* neveljaven zapis */ }
  }
  const e = await merge('expenses', validExpenses);
  const b = await merge('budgets', validBudgets);
  const i = await merge('incomes', validIncomes);
  return { expenses: e, budgets: b, incomes: i };
}

export async function wipeAll() {
  await idb.clear('expenses');
  await idb.clear('budgets');
  await idb.clear('incomes');
  await idb.clear('meta');
  applyCategoryConfig([]);
  setStartDay(1);
}
