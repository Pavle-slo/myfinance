// MyFinance – uporabniški vmesnik (zasloni, spodnji listi, tokovi vnosa).
import {
  formatEUR, formatMonth, formatMonthShort, formatDate, formatDateShort, monthKey, addMonths,
  toISODate, parseAmountToCents, centsToInput,
} from './format.js';
import {
  CATEGORIES, getCategory, guessCategory, allCategories, ICON_CHOICES, newCategoryId, DEFAULT_CATEGORY,
} from './categories.js';
import {
  dailyTotals, cumulative, projection, weekdayTotals, WEEKDAYS, topExpenses, groupByLabel, lastMonths, daysInMonth, pieParts,
  frequentAmounts, filterExpenses,
} from './stats.js';
import {
  barChart, cumulativeChart, sparkBars, donutChart, PIE_COLORS, PIE_OTHER, groupedBarChart, INCOME_COLOR, EXPENSE_COLOR,
} from './charts.js';
import * as store from './store.js';
import { requestPersistence } from './db.js';
import { parseSpokenExpense } from './parser.js';
import { parseReceiptText } from './receipt.js';
import { SPEECH_LANGS, isSpeechSupported, speechUnsupportedReason, startListening } from './speech.js';
import { startRecording, isRecordingSupported } from './recorder.js';
import {
  isLocalSpeechSupported, isModelDownloaded, loadModel, transcribe, deleteModel, SPEECH_MODELS, DEFAULT_SPEECH_MODEL,
} from './local-speech.js';

const $ = (sel, root = document) => root.querySelector(sel);
const view = $('#view');
const sheet = $('#sheet');
const backdrop = $('#sheet-backdrop');
const tabbar = $('.tabbar');

const APP_VERSION = '0.8';
const CURRENT_MONTH = () => monthKey(new Date());
const state = { month: CURRENT_MONTH(), route: 'pregled', filter: { q: '', category: '', all: false } };

function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
const icon = (name) => `<svg aria-hidden="true"><use href="#i-${name}"/></svg>`;

let toastTimer;
function toast(msg) {
  const t = $('#toast');
  t.textContent = msg;
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.hidden = true; }, 2600);
}

// ====================== Usmerjanje ======================

function currentRoute() {
  const [r, sub] = location.hash.replace(/^#\/?/, '').split('/');
  const catId = r === 'grafi' && sub ? decodeURIComponent(sub) : null;
  if (catId !== state.catId) state.catAll = false;
  state.catId = catId;
  return ['pregled', 'stroski', 'grafi', 'nastavitve'].includes(r) ? r : 'pregled';
}

async function render() {
  if (!(await store.hasBudget())) {
    tabbar.hidden = true;
    renderOnboarding();
    return;
  }
  tabbar.hidden = false;
  state.route = currentRoute();
  document.querySelectorAll('.tab').forEach((t) => t.classList.toggle('active', t.dataset.tab === state.route));
  if (state.route === 'pregled') await renderOverview();
  else if (state.route === 'stroski') await renderExpenses();
  else if (state.route === 'grafi') await (state.catId ? renderCategory(state.catId) : renderCharts());
  else await renderSettings();
}

window.addEventListener('hashchange', () => { render(); window.scrollTo(0, 0); });

// ====================== Prvi zagon ======================

function renderOnboarding() {
  view.classList.remove('has-actions');
  view.innerHTML = `
    <div class="onboarding">
      <div class="logo">${icon('logo')}</div>
      <h1>Dobrodošel v MyFinance</h1>
      <p>Kolikšen je tvoj mesečni budget? Znesek lahko pozneje kadarkoli spremeniš v nastavitvah.</p>
      <form id="onb-form" novalidate>
        <label class="field">
          <span>Mesečni budget</span>
          <div class="amount-wrap"><input class="input input-amount num" name="amount" inputmode="decimal" autocomplete="off" placeholder="0,00" required></div>
        </label>
        <div id="onb-err"></div>
        <div class="sheet-foot"><button class="btn btn-primary btn-block" type="submit">Začni</button></div>
      </form>
      <p class="small muted" style="margin-top:18px">Podatki se shranjujejo samo lokalno v tej napravi.</p>
    </div>`;
  $('#onb-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const cents = parseAmountToCents(e.target.amount.value);
    if (!cents || cents <= 0) {
      $('#onb-err').innerHTML = '<div class="notice err">Vpiši znesek, večji od 0 (npr. 1800).</div>';
      return;
    }
    await store.setBudget(cents, CURRENT_MONTH());
    requestPersistence();
    location.hash = '#/pregled';
    render();
  });
}

// ====================== Pregled ======================

function monthSwitch() {
  const isCurrent = state.month >= CURRENT_MONTH();
  return `
    <div class="month-switch">
      <button class="icon-btn" data-action="prev-month" aria-label="Prejšnji mesec">${icon('chev-l')}</button>
      <span class="label">${esc(formatMonth(state.month))}</span>
      <button class="icon-btn" data-action="next-month" aria-label="Naslednji mesec" ${isCurrent ? 'disabled' : ''}>${icon('chev-r')}</button>
    </div>`;
}

function expenseRow(e) {
  const cat = getCategory(e.category);
  const title = e.description && e.merchant && e.description !== e.merchant
    ? `${e.merchant} · ${e.description}` : (e.description || e.merchant || cat.label);
  return `
    <button class="row" data-action="edit-expense" data-id="${esc(e.id)}">
      <span class="ic">${icon(cat.icon)}</span>
      <span class="txt">
        <div class="t1">${esc(title)}</div>
        <div class="t2">${title === cat.label ? '' : `${esc(cat.label)} · `}${esc(formatDateShort(e.date))}${e.items?.length ? ` · ${e.items.length} postavk` : ''}</div>
      </span>
      <span class="amt num">${formatEUR(e.amountCents)}</span>
    </button>`;
}

function categoryTiles() {
  return `<div class="tiles">${CATEGORIES.map((c) => `
    <button class="tile" type="button" data-action="quick-cat" data-cat="${c.id}">
      <span class="ic">${icon(c.icon)}</span><span>${esc(c.label)}</span>
    </button>`).join('')}</div>`;
}

/** Tortni graf kategorij z legendo (ime, delež, znesek). Vrstice vodijo na podrobnosti kategorije. */
function categoryPie(byCategory, spentCents) {
  const parts = pieParts(byCategory);
  if (!parts.length) return '<div class="empty">V tem mesecu še ni stroškov.</div>';
  const pct = (sh) => `${Math.round(sh * 100)} %`;
  const items = parts.map((p, i) => {
    const color = p.id === 'ostalo' ? PIE_OTHER : PIE_COLORS[i];
    const label = p.id === 'ostalo' ? `Ostalo (${p.ids.length})` : getCategory(p.id).label;
    const tipNames = p.id === 'ostalo' ? `: ${p.ids.map((id) => getCategory(id).label).join(', ')}` : '';
    return { ...p, color, label, tip: `${label}${tipNames} · ${formatEUR(p.cents)} · ${pct(p.share)}` };
  });
  const svg = donutChart(items, { value: formatEUR(spentCents).replace(/,\d\d/, ''), label: 'skupaj' });
  const legend = items.map((it) => `
    <a class="pie-row" href="${it.id === 'ostalo' ? '#/grafi' : `#/grafi/${encodeURIComponent(it.id)}`}">
      <i class="sw" style="background:${it.color}"></i>
      <span class="pl"><span class="pn">${esc(it.label)}</span><span class="pa num">${formatEUR(it.cents)}</span></span>
      <span class="pp num">${pct(it.share)}</span>
    </a>`).join('');
  return `<div class="pie">${svg}<div class="pie-legend">${legend}</div></div>`;
}

async function renderOverview() {
  const s = await store.getMonthSummary(state.month);
  const over = s.remainingCents < 0;
  const pct = s.budgetCents > 0 ? Math.round(s.ratio * 100) : 0;
  const recent = s.expenses.slice(0, 5);
  view.classList.add('has-actions');
  view.innerHTML = `
    <header class="header">
      <div class="logo">${icon('logo')}</div>
      <div><h1>MyFinance</h1>${monthSwitch()}</div>
    </header>

    <section class="budget-card" aria-label="Mesečni budget">
      <div class="kicker">Mesečni budget</div>
      <div class="big num">${formatEUR(s.budgetCents)}</div>
      <div class="split">
        <div><div class="sub">Porabljeno</div><div class="val num">${formatEUR(s.spentCents)}</div></div>
        <div class="divider"></div>
        <div><div class="sub">${over ? 'Prekoračeno' : 'Na voljo'}</div><div class="val num ${over ? 'over' : ''}">${formatEUR(Math.abs(s.remainingCents))}</div></div>
      </div>
      <div class="progress ${over ? 'over' : ''}" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${pct}">
        <span style="width:${Math.min(100, s.ratio * 100)}%"></span>
      </div>
      <div class="ratio"><span>${pct} % porabljeno</span><span>${s.expenses.length} ${plural(s.expenses.length, 'strošek', 'stroška', 'stroški', 'stroškov')}</span></div>
    </section>

    ${incomeCard(s)}

    <section class="card">
      <div class="quick-head"><h2>Dodaj strošek</h2><span class="small muted">izberi kategorijo</span></div>
      ${categoryTiles()}
    </section>

    <section class="card">
      <h2>Poraba po kategorijah</h2>
      ${categoryPie(s.byCategory, s.spentCents)}
    </section>

    <h2 class="section-title">Nedavni stroški</h2>
    ${recent.length
    ? `<div class="list">${recent.map(expenseRow).join('')}</div>`
    : '<div class="list"><div class="empty" style="padding:14px 0">Še ni stroškov. Dodaj prvega z gumbom spodaj.</div></div>'}
    <div style="display:flex;justify-content:space-between;margin-top:6px">
      <button class="link-btn" data-action="voice">${icon('mic')} Povej strošek</button>
      ${s.expenses.length > 5 ? '<a class="link-btn" href="#/stroski" style="text-decoration:none">Vsi stroški →</a>' : ''}
    </div>

    <div class="actions">
      <button class="btn btn-primary" data-action="quick-add">${icon('plus')}Dodaj strošek</button>
      <button class="btn btn-outline" data-action="receipt">${icon('camera')}Slikaj račun</button>
    </div>`;
}

/** Prihodki, stroški in prihranek meseca (na prvi strani). */
function incomeCard(s) {
  if (!s.incomes.length) {
    return `<button class="income-cta" data-action="add-income">${icon('income')}<span><strong>Dodaj prihodek</strong><span class="small muted">plača, honorar … – da vidiš, koliko privarčuješ</span></span>${icon('chev-r')}</button>`;
  }
  const save = s.incomeCents - s.spentCents;
  const rate = s.incomeCents ? Math.round((save / s.incomeCents) * 100) : 0;
  return `
    <section class="card">
      <div class="quick-head"><h2>Prihodki in prihranek</h2><button class="link-btn" data-action="add-income">+ Prihodek</button></div>
      <div class="money3">
        <div><span class="small muted">Prihodki</span><strong class="num">${formatEUR(s.incomeCents)}</strong></div>
        <div><span class="small muted">Stroški</span><strong class="num">${formatEUR(s.spentCents)}</strong></div>
        <div><span class="small muted">${save < 0 ? 'Primanjkljaj' : 'Prihranek'}</span><strong class="num ${save < 0 ? 'neg' : 'pos'}">${formatEUR(Math.abs(save))}</strong></div>
      </div>
      <p class="small muted" style="margin:10px 0 0">${save >= 0 ? `Privarčuješ <strong>${rate} %</strong> prihodkov.` : `<span class="warn-txt">▲ Porabil si ${formatEUR(-save)} več, kot si zaslužil.</span>`}</p>
      <div class="inc-list">${s.incomes.map(incomeRow).join('')}</div>
    </section>`;
}

function incomeRow(i) {
  return `
    <div class="inc-wrap">
      <button class="row" data-action="edit-income" data-id="${esc(i.id)}">
        <span class="ic inc">${icon('income')}</span>
        <span class="txt"><div class="t1">${esc(i.description)}</div><div class="t2">${esc(formatDateShort(i.date))}</div></span>
        <span class="amt num pos">+${formatEUR(i.amountCents)}</span>
      </button>
      <button class="icon-btn inc-del" data-action="delete-income" data-id="${esc(i.id)}" aria-label="Izbriši prihodek ${esc(i.description)}">${icon('trash')}</button>
    </div>`;
}

function plural(n, one, two, few, many) {
  const m = n % 100;
  if (m === 1) return one;
  if (m === 2) return two;
  if (m === 3 || m === 4) return few;
  return many;
}

// ====================== Stroški + primerjava ======================

function dayGroups(expenses) {
  const groups = [];
  for (const e of expenses) {
    const last = groups[groups.length - 1];
    if (last && last.date === e.date) last.items.push(e);
    else groups.push({ date: e.date, items: [e] });
  }
  return groups.map((g) => {
    const short = formatDateShort(g.date);
    const sum = g.items.reduce((a, e) => a + e.amountCents, 0);
    return `<div class="day-head"><span>${esc(short)}${short.includes('.') ? '' : ` · ${esc(formatDate(g.date))}`}</span><span class="num">${formatEUR(sum)}</span></div>
      <div class="list">${g.items.map(expenseRow).join('')}</div>`;
  }).join('');
}

const filterActive = () => Boolean(state.filter.q.trim() || state.filter.category || state.filter.all);

async function renderExpenses() {
  const [s, months, all] = await Promise.all([store.getMonthSummary(state.month), store.getMonthlyTotals(), store.listExpenses()]);
  view.classList.remove('has-actions');
  const f = state.filter;

  view.innerHTML = `
    <header class="header" style="justify-content:space-between">
      <div><h1>Stroški</h1>${monthSwitch()}</div>
      <button class="btn btn-soft" data-action="add-manual" style="min-height:44px">${icon('plus')}Dodaj</button>
    </header>

    <div class="search-bar">${icon('search')}<input type="search" id="exp-q" class="input" placeholder="Išči: Lidl, pica, 12,50 …" value="${esc(f.q)}" autocomplete="off" enterkeyhint="search"></div>
    <div class="chips scroll" id="exp-cats">
      <button type="button" class="chip" data-fcat="" aria-pressed="${!f.category}">Vse</button>
      ${CATEGORIES.map((c) => `<button type="button" class="chip" data-fcat="${c.id}" aria-pressed="${f.category === c.id}">${icon(c.icon)}${esc(c.label)}</button>`).join('')}
    </div>
    <div class="seg" role="group" aria-label="Obdobje">
      <button type="button" data-fall="0" aria-pressed="${!f.all}">${esc(formatMonth(state.month))}</button>
      <button type="button" data-fall="1" aria-pressed="${f.all}">Vsi meseci</button>
    </div>

    <div id="exp-results"></div>

    <div id="exp-month-extra" ${filterActive() ? 'hidden' : ''}>
    <section class="card" style="margin-top:0">
      <div class="setting-row" style="padding-top:0"><span class="muted">Porabljeno</span><strong class="num">${formatEUR(s.spentCents)}</strong></div>
      <div class="setting-row"><span class="muted">Budget</span><span class="num">${formatEUR(s.budgetCents)}</span></div>
      <div class="setting-row" style="padding-bottom:0"><span class="muted">${s.remainingCents < 0 ? 'Prekoračeno' : 'Na voljo'}</span><span class="num" style="${s.remainingCents < 0 ? 'color:var(--red);font-weight:700' : ''}">${formatEUR(Math.abs(s.remainingCents))}</span></div>
    </section>

    ${s.expenses.length ? dayGroups(s.expenses) : '<div class="card"><div class="empty">V tem mesecu ni stroškov.</div></div>'}

    <div class="section-title" style="display:flex;justify-content:space-between;align-items:center"><h2 style="margin:0;font-size:21px">Prihodki</h2>
      <button class="btn btn-soft" data-action="add-income" style="min-height:40px">${icon('plus')}Prihodek</button></div>
    ${s.incomes.length
    ? `<div class="list">${s.incomes.map(incomeRow).join('')}</div>
       <p class="small muted" style="margin:8px 6px 0">Skupaj ${formatEUR(s.incomeCents)} · ${s.incomeCents >= s.spentCents ? `prihranek ${formatEUR(s.incomeCents - s.spentCents)}` : `<span class="warn-txt">primanjkljaj ${formatEUR(s.spentCents - s.incomeCents)}</span>`}</p>`
    : '<div class="card" style="margin-top:0"><div class="empty">V tem mesecu ni vnesenih prihodkov.</div></div>'}

    <h2 class="section-title">Primerjava mesecev</h2>
    ${renderComparison(months, s)}

    ${months.some((m) => m.count > 0) ? `
    <h2 class="section-title">Brisanje</h2>
    <section class="card" style="margin-top:0;display:grid;gap:10px">
      ${s.expenses.length ? `<button class="btn btn-soft btn-block" data-action="delete-month">${icon('trash')}Izbriši vse stroške v mesecu ${esc(formatMonth(state.month).toLowerCase())}</button>` : ''}
      <button class="btn btn-danger btn-block" data-action="delete-all-expenses">${icon('trash')}Izbriši vse stroške (vsi meseci)</button>
      <p class="small muted" style="margin:0">Budget in nastavitve ostanejo. Priporočamo, da prej v nastavitvah izvoziš varnostno kopijo.</p>
    </section>` : ''}
    </div>`;

  // Iskanje: posodobi samo rezultate, da polje obdrži fokus.
  const results = $('#exp-results');
  const extra = $('#exp-month-extra');
  const update = () => {
    const active = filterActive();
    extra.hidden = active;
    if (!active) { results.innerHTML = ''; return; }
    const base = f.all ? all : s.expenses;
    const found = filterExpenses(base, { q: f.q, category: f.category }, (id) => getCategory(id).label);
    const sum = found.reduce((a, e) => a + e.amountCents, 0);
    results.innerHTML = `
      <section class="card found" style="margin-top:0">
        <div><strong>${found.length}</strong> ${plural(found.length, 'strošek', 'stroška', 'stroški', 'stroškov')} · ${f.all ? 'vsi meseci' : esc(formatMonth(state.month).toLowerCase())}</div>
        <strong class="num">${formatEUR(sum)}</strong>
      </section>
      ${found.length ? dayGroups(found) : '<div class="card"><div class="empty">Ni zadetkov. Poskusi z drugo besedo ali kategorijo.</div></div>'}
      <button class="link-btn" data-action="clear-filter" style="margin-top:8px">Počisti iskanje</button>`;
  };
  update();
  $('#exp-q').addEventListener('input', (e) => { f.q = e.target.value; update(); });
  $('#exp-cats').addEventListener('click', (e) => {
    const b = e.target.closest('[data-fcat]');
    if (!b) return;
    f.category = b.dataset.fcat;
    document.querySelectorAll('[data-fcat]').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
    update();
  });
  document.querySelectorAll('[data-fall]').forEach((b) => b.addEventListener('click', () => {
    f.all = b.dataset.fall === '1';
    document.querySelectorAll('[data-fall]').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
    update();
  }));
}

function renderComparison(months, current) {
  const withData = months.filter((m) => m.count > 0);
  if (withData.length < 2) {
    return `<div class="card" style="margin-top:0"><div class="empty">Primerjava bo na voljo, ko boš imel stroške v vsaj dveh mesecih.</div></div>`;
  }
  // Zadnjih 6 mesecev do izbranega (vključno s praznimi vmes)
  const list = [];
  for (let i = 5; i >= 0; i--) {
    const mk = addMonths(state.month, -i);
    const found = months.find((m) => m.month === mk);
    list.push(found || { month: mk, spentCents: 0, budgetCents: 0, count: 0, byCategory: {} });
  }
  const firstIdx = list.findIndex((m) => m.count > 0);
  const shown = list.slice(Math.max(0, firstIdx));
  const max = Math.max(1, ...shown.map((m) => Math.max(m.spentCents, m.budgetCents)));
  const rows = shown.map((m) => `
    <div class="cmp-row">
      <span class="m">${esc(formatMonthShort(m.month))}</span>
      <span class="bar">
        <span style="width:${(m.spentCents / max) * 100}%;background:${m.month === state.month ? 'var(--green-700)' : 'var(--green-400)'}"></span>
        ${m.budgetCents ? `<i class="budget-mark" style="left:calc(${(m.budgetCents / max) * 100}% - 1px)"></i>` : ''}
      </span>
      <span class="v num">${formatEUR(m.spentCents)}</span>
    </div>`).join('');

  const prevMonth = addMonths(state.month, -1);
  const prev = months.find((m) => m.month === prevMonth);
  let deltaHtml = '';
  if (prev && prev.count > 0) {
    const d = current.spentCents - prev.spentCents;
    const pctTxt = prev.spentCents ? ` (${d > 0 ? '+' : d < 0 ? '−' : ''}${Math.abs(Math.round((d / prev.spentCents) * 100))} %)` : '';
    deltaHtml = `<p class="small" style="margin:12px 0 4px">Glede na ${esc(formatMonth(prevMonth).toLowerCase())}:
      <span class="delta ${d > 0 ? 'up' : 'down'}">${d > 0 ? '+' : d < 0 ? '−' : ''}${formatEUR(Math.abs(d))}${pctTxt}</span></p>`;
    const cats = CATEGORIES.filter((c) => (current.byCategory[c.id] || 0) || (prev.byCategory[c.id] || 0));
    deltaHtml += cats.map((c) => {
      const a = prev.byCategory[c.id] || 0;
      const b = current.byCategory[c.id] || 0;
      const dd = b - a;
      return `<div class="setting-row" style="padding:8px 0"><span>${esc(c.label)}</span>
        <span class="small num"><span class="muted">${formatEUR(a)} → </span>${formatEUR(b)}
        <span class="delta ${dd > 0 ? 'up' : 'down'}">${dd === 0 ? '' : `${dd > 0 ? '+' : '−'}${formatEUR(Math.abs(dd))}`}</span></span></div>`;
    }).join('');
  }
  return `<div class="card" style="margin-top:0">${rows}
    <div class="cmp-legend"><span>▬ poraba</span><span>| budget</span></div>${deltaHtml}</div>`;
}

// ====================== Grafi ======================

const pctOf = (a, b) => (b > 0 ? Math.round((a / b) * 100) : 0);

function kpi(label, value, sub = '') {
  return `<div class="kpi"><div class="k-label">${esc(label)}</div><div class="k-val num">${value}</div>${sub ? `<div class="k-sub">${sub}</div>` : ''}</div>`;
}

function chartCard(title, body, note = '') {
  return `<section class="card chart-card"><h2>${esc(title)}</h2>${note ? `<p class="small muted chart-note">${note}</p>` : ''}${body}</section>`;
}

function dailyBars(expenses, month, refValue) {
  const daily = dailyTotals(expenses, month);
  const todayIdx = month === CURRENT_MONTH() ? new Date().getDate() - 1 : -1;
  return barChart(daily.map((v, i) => ({
    label: `${i + 1}.`, value: v, active: i === todayIdx,
    tip: `${i + 1}. ${formatMonthShort(month)}: ${formatEUR(v)}`,
  })), { height: 170, labelEvery: 5, refValue, refLabel: refValue ? 'dnevni budget' : '' });
}

function weekdayBars(expenses) {
  const { sum, count } = weekdayTotals(expenses);
  const maxI = sum.indexOf(Math.max(...sum));
  return barChart(sum.map((v, i) => ({
    label: WEEKDAYS[i], value: v, active: v > 0 && i === maxI,
    tip: `${WEEKDAYS[i]}: ${formatEUR(v)} · ${count[i]} ${plural(count[i], 'strošek', 'stroška', 'stroški', 'stroškov')}`,
  })), { height: 160 });
}

function monthBars(list, valueOf, refOf) {
  return barChart(list.map((m) => ({
    label: formatMonthShort(m.month).slice(0, 3), value: valueOf(m), active: m.month === state.month,
    tip: `${formatMonth(m.month)}: ${formatEUR(valueOf(m))}${refOf && m.budgetCents ? ` od ${formatEUR(m.budgetCents)} (${pctOf(m.spentCents, m.budgetCents)} %)` : ''}`,
  })), { height: 170 });
}

function incomeChart(six) {
  if (!six.some((m) => m.incomeCents)) return '';
  const groups = six.map((m) => {
    const inc = m.incomeCents || 0;
    const save = inc - m.spentCents;
    return {
      label: formatMonthShort(m.month).slice(0, 3), values: [inc, m.spentCents], active: m.month === state.month,
      tip: `${formatMonth(m.month)}: prihodki ${formatEUR(inc)}, stroški ${formatEUR(m.spentCents)} · ${save >= 0 ? `prihranek ${formatEUR(save)}` : `primanjkljaj ${formatEUR(-save)}`}`,
    };
  });
  const saved = six.reduce((a, m) => a + (m.incomeCents || 0) - m.spentCents, 0);
  return chartCard('Prihodki in stroški', groupedBarChart(groups, [INCOME_COLOR, EXPENSE_COLOR])
    + `<div class="legend"><span><i class="sw box" style="background:${INCOME_COLOR}"></i>prihodki</span><span><i class="sw box" style="background:${EXPENSE_COLOR}"></i>stroški</span></div>`,
  `Zadnjih 6 mesecev: ${saved >= 0 ? `privarčevano <strong>${formatEUR(saved)}</strong>` : `<span class="warn-txt">primanjkljaj ${formatEUR(-saved)}</span>`}.`);
}

async function renderCharts() {
  const [s, months] = await Promise.all([store.getMonthSummary(state.month), store.getMonthlyTotals()]);
  view.classList.remove('has-actions');
  const days = daysInMonth(state.month);
  const proj = projection(s.spentCents, state.month);
  const isCurrent = state.month === CURRENT_MONTH();
  const has = s.expenses.length > 0;
  const biggest = topExpenses(s.expenses, 1)[0];

  // Kumulativa do danes (tekoči mesec) oz. do konca meseca
  const daily = dailyTotals(s.expenses, state.month);
  const shownDays = Math.max(1, proj.elapsed || days);
  const cum = cumulative(daily).slice(0, shownDays);
  const tips = cum.map((v, i) => `${i + 1}. dan: skupaj ${formatEUR(v)}${daily[i] ? ` (+${formatEUR(daily[i])})` : ''}`
    + (s.budgetCents ? ` · tempo ${formatEUR(Math.round((s.budgetCents * (i + 1)) / days))}` : ''));
  const paceNow = s.budgetCents ? Math.round((s.budgetCents * shownDays) / days) : 0;
  const paceDiff = s.spentCents - paceNow;
  const paceNote = s.budgetCents && has
    ? (paceDiff > 0
      ? `Si <strong>${formatEUR(paceDiff)} nad</strong> enakomernim tempom.`
      : `Si <strong>${formatEUR(-paceDiff)} pod</strong> enakomernim tempom.`)
    : '';

  // Kategorije – delež
  const cats = Object.entries(s.byCategory).filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]);
  const catMax = cats.length ? cats[0][1] : 1;
  const catRows = cats.map(([id, cents]) => {
    const c = getCategory(id);
    const n = s.expenses.filter((e) => e.category === id).length;
    return `<a class="cat-link" href="#/grafi/${encodeURIComponent(id)}">
      <span class="ic">${icon(c.icon)}</span>
      <span class="mid"><span class="top"><span class="name">${esc(c.label)}</span><span class="amt num">${formatEUR(cents)}</span></span>
        <span class="bar"><span style="width:${Math.max(3, (cents / catMax) * 100)}%"></span></span>
        <span class="small muted">${pctOf(cents, s.spentCents)} % porabe · ${n} ${plural(n, 'strošek', 'stroška', 'stroški', 'stroškov')}</span></span>
      <span class="chev">${icon('chev-r')}</span></a>`;
  }).join('');

  // Male večkratnice: vsaka kategorija skozi zadnjih 6 mesecev
  const six = lastMonths(months, state.month, 6);
  const multiples = CATEGORIES.filter((c) => six.some((m) => m.byCategory[c.id])).map((c) => {
    const vals = six.map((m) => m.byCategory[c.id] || 0);
    const prev = vals[4];
    const curV = vals[5];
    const d = curV - prev;
    return `<a class="mult-row" href="#/grafi/${encodeURIComponent(c.id)}">
      <span class="name">${esc(c.label)}</span>${sparkBars(vals)}
      <span class="num amt">${formatEUR(curV)}${prev || curV ? `<span class="delta ${d > 0 ? 'up' : 'down'}">${d === 0 ? '±0' : `${d > 0 ? '+' : '−'}${formatEUR(Math.abs(d)).replace(/,\d\d/, '')}`}</span>` : ''}</span></a>`;
  }).join('');

  const twelve = lastMonths(months, state.month, 12);
  const firstData = twelve.findIndex((m) => m.count > 0);
  const trend = twelve.slice(Math.max(0, Math.min(firstData === -1 ? 6 : firstData, 6)));

  view.innerHTML = `
    <header class="header"><div><h1>Grafi</h1>${monthSwitch()}</div></header>

    <div class="kpis">
      ${kpi('Porabljeno', formatEUR(s.spentCents), s.budgetCents ? `${pctOf(s.spentCents, s.budgetCents)} % budgeta` : '')}
      ${kpi('Povprečno na dan', formatEUR(proj.perDay), `${proj.elapsed} od ${days} dni`)}
      ${isCurrent && !proj.finished
    ? kpi('Napoved za mesec', formatEUR(proj.projected), s.budgetCents ? (proj.projected > s.budgetCents ? `<span class="warn-txt">▲ ${formatEUR(proj.projected - s.budgetCents)} čez budget</span>` : `▼ ${formatEUR(s.budgetCents - proj.projected)} pod budgetom`) : '')
    : kpi(s.remainingCents < 0 ? 'Prekoračeno' : 'Ostalo', formatEUR(Math.abs(s.remainingCents)), s.remainingCents < 0 ? '<span class="warn-txt">▲ čez budget</span>' : '')}
      ${s.incomeCents ? kpi(s.incomeCents >= s.spentCents ? 'Prihranek' : 'Primanjkljaj', formatEUR(Math.abs(s.incomeCents - s.spentCents)),
    s.incomeCents >= s.spentCents ? `${pctOf(s.incomeCents - s.spentCents, s.incomeCents)} % prihodkov` : '<span class="warn-txt">▲ več stroškov kot prihodkov</span>') : ''}
      ${s.incomeCents ? kpi('Prihodki', formatEUR(s.incomeCents), `${s.incomes.length} ${plural(s.incomes.length, 'vnos', 'vnosa', 'vnosi', 'vnosov')}`) : ''}
      ${kpi('Največji strošek', biggest ? formatEUR(biggest.amountCents) : '–', biggest ? esc(biggest.description || biggest.merchant || getCategory(biggest.category).label) : '')}
    </div>

    ${has ? chartCard('Poraba skozi mesec', cumulativeChart(cum, days, s.budgetCents, tips)
      + `<div class="legend"><span><i class="sw line"></i>poraba</span><span><i class="sw dash"></i>enakomeren tempo do budgeta</span></div>`, paceNote) : ''}

    ${has ? chartCard('Razdelitev po kategorijah', categoryPie(s.byCategory, s.spentCents), 'Tapni del torte za znesek ali kategorijo za podrobnosti.') : ''}

    <section class="card chart-card">
      <h2>Po kategorijah</h2>
      ${cats.length ? `<p class="small muted chart-note">Tapni kategorijo za vse njene stroške in grafe.</p><div class="cat-links">${catRows}</div>` : '<div class="empty">V tem mesecu še ni stroškov.</div>'}
    </section>

    ${has ? chartCard('Dnevna poraba', dailyBars(s.expenses, state.month, s.budgetCents ? Math.round(s.budgetCents / days) : 0)) : ''}
    ${has ? chartCard('Po dnevih v tednu', weekdayBars(s.expenses), 'Skupna poraba po dnevih v tednu v tem mesecu.') : ''}

    ${chartCard('Poraba po mesecih', monthBars(trend, (m) => m.spentCents, true), 'Temnejši stolpec je izbrani mesec.')}
    ${incomeChart(lastMonths(months, state.month, 6))}
    ${multiples ? chartCard('Kategorije skozi 6 mesecev', `<div class="mults">${multiples}</div>`, `${formatMonthShort(six[0].month)} – ${formatMonthShort(six[5].month)}; znesek in razlika glede na prejšnji mesec.`) : ''}

    ${has ? `<h2 class="section-title">Največji stroški</h2><div class="list">${topExpenses(s.expenses, 5).map(expenseRow).join('')}</div>` : ''}
    <p class="small muted" style="margin:16px 6px 0">Tapni stolpec ali točko na grafu za natančen znesek.</p>`;
}

async function renderCategory(catId) {
  const cat = getCategory(catId);
  const [s, months, all] = await Promise.all([store.getMonthSummary(state.month), store.getMonthlyTotals(), store.listExpenses()]);
  view.classList.remove('has-actions');
  const mine = s.expenses.filter((e) => e.category === cat.id);
  const allMine = all.filter((e) => e.category === cat.id);
  const total = mine.reduce((a, e) => a + e.amountCents, 0);
  const prevMonth = addMonths(state.month, -1);
  const prevTotal = months.find((m) => m.month === prevMonth)?.byCategory[cat.id] || 0;
  const d = total - prevTotal;
  const twelve = lastMonths(months, state.month, 12);
  const firstData = twelve.findIndex((m) => m.byCategory[cat.id]);
  const trend = twelve.slice(Math.max(0, Math.min(firstData === -1 ? 6 : firstData, 6)));
  const groups = groupByLabel(mine).slice(0, 8);
  const gMax = groups.length ? groups[0].cents : 1;
  const allTime = allMine.reduce((a, e) => a + e.amountCents, 0);
  const monthsWith = new Set(allMine.map((e) => e.month)).size;

  // Vsi meseci: združeno po mesecih
  let allList = '';
  if (state.catAll) {
    const byMonth = new Map();
    for (const e of allMine) { if (!byMonth.has(e.month)) byMonth.set(e.month, []); byMonth.get(e.month).push(e); }
    allList = [...byMonth.entries()].map(([m, list]) => `
      <div class="day-head" style="display:flex;justify-content:space-between"><span>${esc(formatMonth(m))}</span><span class="num">${formatEUR(list.reduce((a, e) => a + e.amountCents, 0))}</span></div>
      <div class="list">${list.map(expenseRow).join('')}</div>`).join('');
  }

  view.innerHTML = `
    <header class="header cat-head">
      <a class="icon-btn" href="#/grafi" aria-label="Nazaj na grafe">${icon('chev-l')}</a>
      <div class="logo soft">${icon(cat.icon)}</div>
      <div><h1>${esc(cat.label)}</h1>${monthSwitch()}</div>
    </header>

    <div class="kpis">
      ${kpi(formatMonth(state.month), formatEUR(total),
        prevTotal || total ? `${d > 0 ? '<span class="warn-txt">▲' : '▼'} ${formatEUR(Math.abs(d))}${d > 0 ? '</span>' : ''} glede na prejšnji mesec` : '')}
      ${kpi('Delež porabe', `${pctOf(total, s.spentCents)} %`, `od ${formatEUR(s.spentCents)}`)}
      ${kpi('Število stroškov', String(mine.length), mine.length ? `povprečno ${formatEUR(Math.round(total / mine.length))}` : '')}
      ${kpi('Vsi meseci skupaj', formatEUR(allTime), monthsWith ? `povprečno ${formatEUR(Math.round(allTime / monthsWith))} / mesec` : '')}
    </div>

    ${chartCard('Po mesecih', monthBars(trend, (m) => m.byCategory[cat.id] || 0, false), 'Temnejši stolpec je izbrani mesec.')}

    ${groups.length ? `<section class="card chart-card"><h2>Za kaj</h2>
      ${groups.map((g) => `<div class="cat-row"><span class="name">${esc(g.label)}</span>
        <span class="bar"><span style="width:${Math.max(3, (g.cents / gMax) * 100)}%;background:var(--green-600)"></span></span>
        <span class="amt num">${formatEUR(g.cents)}<span class="small muted"> · ${g.count}×</span></span></div>`).join('')}
    </section>` : ''}

    ${mine.length ? chartCard('Po dnevih', dailyBars(mine, state.month, 0)) : ''}
    ${mine.length > 2 ? chartCard('Po dnevih v tednu', weekdayBars(mine)) : ''}

    <h2 class="section-title">Stroški · ${esc(formatMonth(state.month))}</h2>
    ${mine.length ? `<div class="list">${mine.map(expenseRow).join('')}</div>` : '<div class="card" style="margin-top:0"><div class="empty">V tem mesecu ni stroškov v tej kategoriji.</div></div>'}

    <div style="margin-top:14px">
      <button class="btn btn-soft btn-block" data-action="toggle-cat-all">${state.catAll ? 'Skrij stroške vseh mesecev' : `Pokaži vse stroške te kategorije (${allMine.length})`}</button>
    </div>
    ${allList}`;
}

// ---- Namig ob dotiku grafa ----
const chartTip = document.createElement('div');
chartTip.className = 'chart-tip';
chartTip.hidden = true;
document.body.appendChild(chartTip);
let tipTarget = null;
function hideTip() {
  chartTip.hidden = true;
  tipTarget?.classList.remove('on');
  tipTarget = null;
}
document.addEventListener('click', (e) => {
  const hit = e.target.closest?.('.hit[data-tip]');
  if (!hit) { hideTip(); return; }
  if (hit === tipTarget) { hideTip(); return; }
  hideTip();
  tipTarget = hit;
  hit.classList.add('on');
  chartTip.textContent = hit.dataset.tip;
  chartTip.hidden = false;
  const r = hit.getBoundingClientRect();
  const tw = chartTip.offsetWidth;
  const left = Math.min(window.innerWidth - tw - 8, Math.max(8, r.left + r.width / 2 - tw / 2));
  const top = Math.max(8, r.top - chartTip.offsetHeight - 6);
  chartTip.style.left = `${left}px`;
  chartTip.style.top = `${top}px`;
});
window.addEventListener('scroll', hideTip, { passive: true });
window.addEventListener('hashchange', hideTip);

// ====================== Nastavitve ======================

async function renderSettings() {
  const [budget, settings] = await Promise.all([store.getBudgetFor(CURRENT_MONTH()), store.getSettings()]);
  view.classList.remove('has-actions');
  view.innerHTML = `
    <h1 class="page-title">Nastavitve</h1>

    <section class="card">
      <h2>Mesečni budget</h2>
      <form id="budget-form" novalidate>
        <div class="amount-wrap"><input class="input input-amount num" name="amount" inputmode="decimal" value="${esc(centsToInput(budget))}" autocomplete="off"></div>
        <p class="small muted" style="margin:8px 4px 0">Sprememba velja od ${esc(formatMonth(CURRENT_MONTH()).toLowerCase())} naprej. Pretekli meseci ohranijo svoj budget.</p>
        <div class="sheet-foot"><button class="btn btn-primary btn-block" type="submit">Shrani budget</button></div>
      </form>
    </section>

    <section class="card">
      <h2>Kategorije</h2>
      <p class="small muted" style="margin:0 0 12px">Dodaj svoje kategorije, preimenuj ali skrij obstoječe in spremeni vrstni red.</p>
      <button class="btn btn-soft btn-block" data-action="manage-cats">${icon('pencil')}Uredi kategorije</button>
    </section>

    <section class="card">
      <h2>Glasovni vnos</h2>
      <label class="field" style="margin-top:0"><span>Način prepoznave</span>
        <select class="select" id="speech-engine">
          <option value="local" ${settings.speechEngine === 'local' ? 'selected' : ''}>Lokalni model na telefonu (slovenščina)</option>
          <option value="browser" ${settings.speechEngine === 'browser' ? 'selected' : ''}>Prepoznava brskalnika (Safari / Apple)</option>
        </select>
      </label>
      <div id="engine-local" ${settings.speechEngine === 'local' ? '' : 'hidden'}>
        <label class="field"><span>Jezik in govorni model</span>
          <select class="select" id="speech-model">
            ${Object.entries(SPEECH_MODELS).map(([k, m]) => `<option value="${k}" ${k === settings.speechModel ? 'selected' : ''}>${esc(m.label)} – ~${m.sizeMB} MB</option>`).join('')}
          </select>
        </label>
        <div class="notice info" id="model-state">Preverjam govorni model …</div>
        <div class="stack" style="margin-top:10px"><button class="btn btn-soft btn-block" id="model-delete" hidden>${icon('trash')}Izbriši ta model z naprave</button></div>
      </div>
      <div id="engine-browser" ${settings.speechEngine === 'browser' ? '' : 'hidden'}>
        <label class="field"><span>Jezik prepoznave govora</span>
          <select class="select" id="speech-lang">
            ${SPEECH_LANGS.map((l) => `<option value="${l.code}" ${l.code === settings.speechLang ? 'selected' : ''}>${esc(l.label)}</option>`).join('')}
          </select>
        </label>
        <div class="notice ${isSpeechSupported() ? 'info' : 'warn'}">${isSpeechSupported()
    ? 'Na iPhonu Safari prepoznavo pogosto dovoli le enkrat, dokler ga ne zapreš. Zvok obdela Apple.'
    : `${esc(speechUnsupportedReason())} Uporabiš lahko narekovanje na tipkovnici iPhona.`}</div>
      </div>
    </section>

    <section class="card">
      <h2>Podatki</h2>
      <div class="stack">
        <button class="btn btn-soft btn-block" data-action="export">Izvozi varnostno kopijo (JSON)</button>
        <button class="btn btn-soft btn-block" data-action="import">Uvozi varnostno kopijo</button>
        <input type="file" id="import-file" accept="application/json,.json" hidden>
        <button class="btn btn-danger btn-block" data-action="wipe">${icon('trash')}Izbriši vse podatke</button>
      </div>
    </section>

    <section class="card about">
      <h2>Zasebnost</h2>
      <p><strong>Shranjevanje:</strong> vsi stroški in budget so shranjeni samo lokalno v tej napravi (IndexedDB). Ni sinhronizacije, ni povezave z banko.</p>
      <p><strong>Računi (OCR):</strong> besedilo se prebere lokalno v brskalniku (Tesseract.js). Fotografija ne zapusti naprave in se po obdelavi zavrže – shrani se samo potrjen strošek in postavke.</p>
      <p><strong>Govor (lokalni model):</strong> zvok se prepozna na telefonu z modelom Whisper, prilagojenim za slovenščino. Zvok ne zapusti naprave in se po prepoznavi zavrže.</p>
      <p><strong>Govor (prepoznava brskalnika):</strong> če jo izbereš, zvok obdela Apple na svojih strežnikih (brezplačno).</p>
      <p class="small muted">MyFinance ${APP_VERSION} · prva faza</p>
    </section>`;

  $('#budget-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const cents = parseAmountToCents(e.target.amount.value);
    if (!cents || cents <= 0) { toast('Vpiši veljaven znesek.'); return; }
    await store.setBudget(cents, CURRENT_MONTH());
    toast('Budget shranjen.');
  });
  const refreshModelState = async () => {
    const box = $('#model-state');
    if (!box) return;
    if (!isLocalSpeechSupported() || !isRecordingSupported()) {
      box.className = 'notice warn';
      box.textContent = 'Ta brskalnik ne podpira lokalnega modela (potreben je HTTPS, mikrofon in WebAssembly).';
      return;
    }
    const key = $('#speech-model').value;
    const has = await isModelDownloaded(key);
    box.textContent = has
      ? `Model je shranjen na napravi (~${SPEECH_MODELS[key].sizeMB} MB). Prepoznava poteka brez interneta, zvok ne zapusti telefona.`
      : `Model še ni prenesen. Prenese se ob prvi uporabi gumba »Povej strošek« (~${SPEECH_MODELS[key].sizeMB} MB).`;
    box.textContent += window.crossOriginIsolated
      ? ' Hitra prepoznava (več jeder): vklopljena.'
      : ' Hitra prepoznava (več jeder): ni na voljo – zapri in ponovno odpri aplikacijo.';
    $('#model-delete').hidden = !has;
  };
  refreshModelState();
  $('#speech-engine').addEventListener('change', async (e) => {
    await store.setMeta('speechEngine', e.target.value);
    $('#engine-local').hidden = e.target.value !== 'local';
    $('#engine-browser').hidden = e.target.value !== 'browser';
    toast('Način prepoznave shranjen.');
  });
  $('#speech-model').addEventListener('change', async (e) => {
    await store.setMeta('speechModel', e.target.value);
    toast('Govorni model izbran.');
    refreshModelState();
  });
  $('#model-delete').addEventListener('click', async () => {
    if (!confirm('Izbrisati govorni model z naprave? Ob naslednji uporabi se bo prenesel znova.')) return;
    await deleteModel($('#speech-model').value);
    toast('Govorni model izbrisan.');
    refreshModelState();
  });
  $('#speech-lang').addEventListener('change', async (e) => {
    await store.setMeta('speechLang', e.target.value);
    toast('Jezik shranjen.');
  });
  $('#import-file').addEventListener('change', async (e) => {
    const file = e.target.files[0];
    e.target.value = '';
    if (!file) return;
    try {
      const res = await store.importData(JSON.parse(await file.text()));
      toast(`Uvoženo: ${res.expenses} stroškov, ${res.incomes} prihodkov.`);
      render();
    } catch (err) {
      toast(err.message || 'Uvoz ni uspel.');
    }
  });
}

async function exportBackup() {
  const data = await store.exportData();
  const name = `myfinance-${toISODate(new Date())}.json`;
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const file = new File([blob], name, { type: 'application/json' });
  if (navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file], title: 'MyFinance varnostna kopija' }); return; } catch (e) {
      if (e.name === 'AbortError') return;
    }
  }
  const url = URL.createObjectURL(blob);
  const a = Object.assign(document.createElement('a'), { href: url, download: name });
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

// ====================== Spodnji list (sheet) ======================

let sheetCleanup = null;

function openSheet(html, onMount) {
  if (sheetCleanup) { sheetCleanup(); sheetCleanup = null; }
  // Vsakič nov element telesa – tako poslušalci prejšnjega lista ne ostanejo pripeti.
  sheet.innerHTML = `<div class="grabber"></div><div class="sheet-body">${html}</div>`;
  sheet.hidden = false;
  backdrop.hidden = false;
  document.body.style.overflow = 'hidden';
  sheet.scrollTop = 0;
  const cleanup = onMount?.(sheet.querySelector('.sheet-body'));
  if (typeof cleanup === 'function') sheetCleanup = cleanup;
}

function closeSheet() {
  if (sheetCleanup) { sheetCleanup(); sheetCleanup = null; }
  sheet.hidden = true;
  backdrop.hidden = true;
  sheet.innerHTML = '';
  document.body.style.overflow = '';
}

backdrop.addEventListener('click', closeSheet);
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !sheet.hidden) closeSheet(); });

const sheetHead = (title) => `
  <div class="sheet-head"><h2 id="sheet-title">${esc(title)}</h2>
  <button class="icon-btn" data-action="close-sheet" aria-label="Zapri">${icon('x')}</button></div>`;

// ====================== Hitri vnos (kategorija → znesek) ======================

function openQuickAdd() {
  openSheet(`${sheetHead('Dodaj strošek')}
    <p class="small muted" style="margin:0 0 10px">Izberi kategorijo, nato vpiši znesek.</p>
    ${categoryTiles()}
    <div style="display:flex;justify-content:space-between;margin-top:8px">
      <button class="link-btn" data-action="voice">${icon('mic')} Povej strošek</button>
      <button class="link-btn" data-action="add-manual">Podroben vnos</button>
    </div>`);
}

/** Odpre vnos zneska za kategorijo. Klicati sinhrono iz klika, da iOS odpre tipkovnico. */
function openQuickAmount(catId) {
  const cat = getCategory(catId);
  const today = toISODate(new Date());
  const yesterday = toISODate(new Date(Date.now() - 864e5));
  const startDate = defaultDateForMonth();
  openSheet(`${sheetHead('Nov strošek')}
    <form id="quick-form" novalidate>
      <div class="quick-cat">
        <span class="ic">${icon(cat.icon)}</span><strong>${esc(cat.label)}</strong>
        <button type="button" class="link-btn" data-q="change">Spremeni</button>
      </div>
      <div class="field" id="q-fast" hidden><span>Hitri zneski – tapni in je shranjeno</span><div class="chips" id="q-fast-chips"></div></div>
      <label class="field"><span>Znesek</span>
        <div class="amount-wrap"><input class="input input-amount huge num" name="amount" inputmode="decimal" placeholder="0,00" autocomplete="off" enterkeyhint="done"></div>
      </label>
      <label class="field"><span>Opis (neobvezno)</span>
        <input class="input" name="description" placeholder="${esc(cat.label)}" autocomplete="off" enterkeyhint="done">
      </label>
      <div class="field"><span>Datum</span>
        <div class="chips sm" id="q-dates">
          <button type="button" class="chip" data-date="${today}" aria-pressed="${startDate === today}">Danes</button>
          <button type="button" class="chip" data-date="${yesterday}" aria-pressed="${startDate === yesterday}">Včeraj</button>
          <input class="input" type="date" name="date" value="${esc(startDate)}" max="${today}" style="flex:1;min-width:140px;min-height:36px;padding:4px 10px">
        </div>
      </div>
      <div id="quick-err"></div>
      <div class="sheet-foot"><button class="btn btn-primary btn-block" type="submit">Shrani</button></div>
    </form>`, (root) => {
    const form = $('#quick-form', root);
    // Sinhrono znotraj klika – Safari na iPhonu sicer ne pokaže tipkovnice.
    form.amount.focus();
    const syncChips = () => root.querySelectorAll('[data-date]').forEach((c) => c.setAttribute('aria-pressed', String(c.dataset.date === form.date.value)));
    form.date.addEventListener('change', syncChips);
    let fast = [];
    store.listExpenses().then((all) => {
      fast = frequentAmounts(all, cat.id, 4);
      if (!fast.length || !root.isConnected) return;
      $('#q-fast-chips', root).innerHTML = fast.map((f, i) => `
        <button type="button" class="chip fast" data-fast="${i}"><strong class="num">${formatEUR(f.amountCents)}</strong>${f.description ? `<span>${esc(f.description)}</span>` : ''}</button>`).join('');
      $('#q-fast', root).hidden = false;
    }).catch(() => {});

    let saving = false;
    const save = async (amountCents, description) => {
      if (saving) return;
      saving = true;
      const date = form.date.value || today;
      try {
        await store.addExpense({ amountCents, description, merchant: '', date, category: cat.id, items: [], source: 'manual' });
      } catch (err) {
        saving = false;
        $('#quick-err', root).innerHTML = `<div class="notice err">${esc(err.message)}</div>`;
        return;
      }
      closeSheet();
      state.month = monthKey(date);
      toast(`Shranjeno: ${description || cat.label} ${formatEUR(amountCents)}`);
      render();
    };

    root.addEventListener('click', (e) => {
      const chip = e.target.closest('[data-date]');
      if (chip) { form.date.value = chip.dataset.date; syncChips(); return; }
      const f = e.target.closest('[data-fast]');
      if (f) {
        const item = fast[Number(f.dataset.fast)];
        if (item) save(item.amountCents, form.description.value.trim() || item.description);
        return;
      }
      if (e.target.closest('[data-q="change"]')) openQuickAdd();
    });
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const amountCents = parseAmountToCents(form.amount.value);
      if (!amountCents || amountCents <= 0) {
        $('#quick-err', root).innerHTML = '<div class="notice err">Vpiši znesek, večji od 0.</div>';
        form.amount.focus();
        return;
      }
      save(amountCents, form.description.value.trim());
    });
  });
}

// ====================== Prihodki ======================

const INCOME_TYPES = ['Plača', 'Honorar', 'Povračilo', 'Darilo', 'Drugo'];

/** Vnos ali urejanje prihodka. Klicati sinhrono iz klika (fokus na znesek). */
function openIncome(existing = null) {
  const today = toISODate(new Date());
  const isEdit = Boolean(existing);
  const startDate = existing?.date || defaultDateForMonth();
  openSheet(`${sheetHead(isEdit ? 'Uredi prihodek' : 'Nov prihodek')}
    <form id="income-form" novalidate>
      <label class="field" style="margin-top:0"><span>Znesek</span>
        <div class="amount-wrap"><input class="input input-amount huge num" name="amount" inputmode="decimal" placeholder="0,00" autocomplete="off" value="${esc(existing ? centsToInput(existing.amountCents) : '')}"></div>
      </label>
      <div class="field"><span>Vrsta</span>
        <div class="chips sm" id="inc-types">${INCOME_TYPES.map((t) => `<button type="button" class="chip" data-itype="${esc(t)}" aria-pressed="${(existing?.description || 'Plača') === t}">${esc(t)}</button>`).join('')}</div>
      </div>
      <label class="field"><span>Opis</span>
        <input class="input" name="description" value="${esc(existing?.description || 'Plača')}" autocomplete="off">
      </label>
      <label class="field"><span>Datum</span>
        <input class="input" type="date" name="date" value="${esc(startDate)}" max="${today}">
      </label>
      <div id="inc-err"></div>
      <div class="sheet-foot">
        <button class="btn btn-primary btn-block" type="submit">${isEdit ? 'Shrani spremembe' : 'Shrani prihodek'}</button>
        ${isEdit ? `<button class="btn btn-danger btn-block" type="button" data-inc="delete">${icon('trash')}Izbriši prihodek</button>` : ''}
      </div>
    </form>`, (root) => {
    const form = $('#income-form', root);
    if (!isEdit) form.amount.focus();
    const sync = () => root.querySelectorAll('[data-itype]').forEach((c) => c.setAttribute('aria-pressed', String(c.dataset.itype === form.description.value.trim())));
    form.description.addEventListener('input', sync);
    root.addEventListener('click', async (e) => {
      const t = e.target.closest('[data-itype]');
      if (t) { form.description.value = t.dataset.itype; sync(); return; }
      if (e.target.closest('[data-inc="delete"]')) {
        if (!confirm('Res želiš izbrisati ta prihodek?')) return;
        await store.deleteIncome(existing.id);
        closeSheet();
        toast('Prihodek izbrisan.');
        render();
      }
    });
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const amountCents = parseAmountToCents(form.amount.value);
      if (!amountCents || amountCents <= 0) {
        $('#inc-err', root).innerHTML = '<div class="notice err">Vpiši znesek, večji od 0.</div>';
        form.amount.focus();
        return;
      }
      const data = { amountCents, description: form.description.value.trim(), date: form.date.value || today };
      try {
        if (isEdit) await store.updateIncome(existing.id, data);
        else await store.addIncome(data);
      } catch (err) {
        $('#inc-err', root).innerHTML = `<div class="notice err">${esc(err.message)}</div>`;
        return;
      }
      closeSheet();
      state.month = monthKey(data.date);
      toast(isEdit ? 'Spremembe shranjene.' : `Prihodek shranjen: ${formatEUR(amountCents)}`);
      render();
    });
  });
}

async function editIncome(id) {
  const i = await store.getIncome(id);
  if (!i) { toast('Prihodek ne obstaja več.'); render(); return; }
  openIncome(i);
}

// ====================== Urejanje kategorij ======================

function openCategoryManager() {
  openSheet(`${sheetHead('Kategorije')}
    <p class="small muted" style="margin:0 0 10px">Puščici spremenita vrstni red (tudi na prvi strani). Skrite kategorije se ne prikazujejo pri vnosu, stari stroški pa ohranijo ime.</p>
    <div id="cm-list"></div>
    <button class="btn btn-primary btn-block" data-cm="new" style="margin-top:14px">${icon('plus')}Nova kategorija</button>`, (root) => {
    let list = allCategories();
    const draw = () => {
      $('#cm-list', root).innerHTML = `<div class="list">${list.map((c, i) => `
        <div class="cm-row ${c.hidden ? 'off' : ''}">
          <span class="ic">${icon(c.icon)}</span>
          <button class="nm" data-cm="edit" data-i="${i}">${esc(c.label)}${c.hidden ? '<span class="small muted"> · skrita</span>' : ''}</button>
          <button class="icon-btn" data-cm="up" data-i="${i}" ${i === 0 ? 'disabled' : ''} aria-label="Višje">${icon('up')}</button>
          <button class="icon-btn" data-cm="down" data-i="${i}" ${i === list.length - 1 ? 'disabled' : ''} aria-label="Nižje">${icon('down')}</button>
          <button class="icon-btn" data-cm="toggle" data-i="${i}" ${c.id === DEFAULT_CATEGORY ? 'disabled' : ''} aria-label="${c.hidden ? 'Prikaži' : 'Skrij'}">${icon(c.hidden ? 'eye-off' : 'eye')}</button>
        </div>`).join('')}</div>`;
    };
    const persist = async () => { await store.saveCategories(list); list = allCategories(); draw(); };
    draw();
    root.addEventListener('click', async (e) => {
      const b = e.target.closest('[data-cm]');
      if (!b) return;
      const i = Number(b.dataset.i);
      const act = b.dataset.cm;
      if (act === 'up' && i > 0) { [list[i - 1], list[i]] = [list[i], list[i - 1]]; await persist(); }
      else if (act === 'down' && i < list.length - 1) { [list[i + 1], list[i]] = [list[i], list[i + 1]]; await persist(); }
      else if (act === 'toggle') { list[i].hidden = !list[i].hidden; await persist(); }
      else if (act === 'edit') openCategoryEdit(list[i].id);
      else if (act === 'new') openCategoryEdit(null);
    });
    return () => render();
  });
}

function openCategoryEdit(id) {
  const list = allCategories();
  const existing = id ? list.find((c) => c.id === id) : null;
  let chosen = existing?.icon || 'gift';
  openSheet(`${sheetHead(existing ? 'Uredi kategorijo' : 'Nova kategorija')}
    <form id="cat-form" novalidate>
      <label class="field" style="margin-top:0"><span>Ime</span>
        <input class="input" name="label" value="${esc(existing?.label || '')}" placeholder="npr. Ljubljenčki, Otroci, Darila" maxlength="30" autocomplete="off">
      </label>
      <div class="field"><span>Ikona</span>
        <div class="tiles icon-pick">${ICON_CHOICES.map((ic) => `<button type="button" class="tile" data-icon="${ic}" aria-pressed="${ic === chosen}"><span class="ic">${icon(ic)}</span></button>`).join('')}</div>
      </div>
      <div id="cat-err"></div>
      <div class="sheet-foot">
        <button class="btn btn-primary btn-block" type="submit">Shrani</button>
        ${existing && existing.id !== DEFAULT_CATEGORY ? `<button class="btn btn-soft btn-block" type="button" data-ce="hide">${icon(existing.hidden ? 'eye' : 'eye-off')}${existing.hidden ? 'Prikaži kategorijo' : 'Skrij kategorijo'}</button>` : ''}
        <button class="btn btn-soft btn-block" type="button" data-ce="back">Nazaj na seznam</button>
      </div>
    </form>`, (root) => {
    const form = $('#cat-form', root);
    if (!existing) form.label.focus();
    root.addEventListener('click', async (e) => {
      const t = e.target.closest('[data-icon]');
      if (t) {
        chosen = t.dataset.icon;
        root.querySelectorAll('[data-icon]').forEach((x) => x.setAttribute('aria-pressed', String(x === t)));
        return;
      }
      const a = e.target.closest('[data-ce]')?.dataset.ce;
      if (a === 'back') openCategoryManager();
      if (a === 'hide') {
        existing.hidden = !existing.hidden;
        await store.saveCategories(list);
        openCategoryManager();
      }
    });
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const label = form.label.value.trim();
      if (!label) { $('#cat-err', root).innerHTML = '<div class="notice err">Vpiši ime kategorije.</div>'; return; }
      const dup = list.find((c) => c.label.toLocaleLowerCase('sl') === label.toLocaleLowerCase('sl') && c.id !== existing?.id);
      if (dup) { $('#cat-err', root).innerHTML = `<div class="notice err">Kategorija »${esc(dup.label)}« že obstaja.</div>`; return; }
      if (existing) Object.assign(existing, { label, icon: chosen });
      else list.push({ id: newCategoryId(label), label, icon: chosen, hidden: false, custom: true });
      await store.saveCategories(list);
      toast(existing ? 'Kategorija shranjena.' : `Dodana kategorija ${label}.`);
      openCategoryManager();
    });
  });
}

// ====================== Glasovni vnos ======================

async function openVoice() {
  const { speechEngine } = await store.getSettings();
  if (speechEngine === 'local' && isLocalSpeechSupported() && isRecordingSupported()) return openVoiceLocal();
  return openVoiceBrowser();
}

function proceedVoice(value, errEl) {
  if (!value) { errEl.innerHTML = '<div class="notice warn">Najprej povej ali vpiši strošek.</div>'; return; }
  const parsed = parseSpokenExpense(value, new Date());
  openReview({
    amountCents: parsed.amountCents,
    description: parsed.description,
    merchant: parsed.merchant,
    date: parsed.date,
    category: parsed.category,
    items: [],
    source: 'voice',
  }, { warnings: parsed.warnings, transcript: value });
}

const mb = (bytes) => (bytes / 1e6).toFixed(0);

/** Glasovni vnos z lokalnim modelom Whisper (slovenščina) – zvok ne zapusti naprave. */
async function openVoiceLocal() {
  const { speechModel } = await store.getSettings();
  const key = SPEECH_MODELS[speechModel] ? speechModel : DEFAULT_SPEECH_MODEL;
  const sizeMB = SPEECH_MODELS[key].sizeMB;
  const downloaded = await isModelDownloaded(key);
  openSheet(`
    ${sheetHead('Povej strošek')}
    <div id="model-dl" ${downloaded ? 'hidden' : ''}>
      <div class="notice info">Za glasovni vnos se mora <strong>enkrat</strong> prenesti slovenski govorni model (~${sizeMB} MB, priporočam Wi-Fi).
        Prepoznava nato poteka samo na telefonu – zvok ne zapusti naprave.</div>
      <div class="sheet-foot"><button class="btn btn-primary btn-block" id="dl-btn">Prenesi govorni model</button></div>
      <div id="dl-prog" hidden><div class="ocr-progress"><span id="dl-bar"></span></div><div class="mic-status" id="dl-status"></div></div>
    </div>
    <div id="mic-wrap" ${downloaded ? '' : 'hidden'}>
      <button class="mic-big" id="mic" aria-label="Začni snemati">${icon('mic')}</button>
      <div class="mic-status" id="mic-status">Pripravljam govorni model …</div>
    </div>
    <label class="field"><span>Prepoznano besedilo (lahko ga popraviš ali natipkaš)</span>
      <textarea class="textarea" id="voice-text" placeholder="${SPEECH_MODELS[key].lang === 'en' ? 'e.g. I spent 42 euros on groceries at Mercator' : 'npr. V Mercatorju sem porabil 42 evrov za hrano.'}"></textarea>
    </label>
    <div id="voice-err"></div>
    ${SPEECH_MODELS[key].lang === 'en'
    ? '<p class="examples"><strong>Govori v angleščini.</strong> Primeri: »I spent 50 euros on fuel.« · »Coffee 2 euros.« · »Yesterday I paid 18 euros for lunch.«</p>'
    : '<p class="examples">Primeri: »Za bencin sem dal 65 evrov.« · »Včeraj sem plačal 18 evrov za kosilo.« · »V lekarni 12 evrov in 50 centov.«</p>'}
    <div class="sheet-foot">
      <button class="btn btn-primary btn-block" id="voice-next">Nadaljuj</button>
    </div>`, (root) => {
    const text = $('#voice-text', root);
    const err = $('#voice-err', root);
    const mic = $('#mic', root);
    const status = $('#mic-status', root);
    let rec = null;
    let closed = false;
    let ready = false;
    let busy = false;

    $('#voice-next', root).addEventListener('click', () => proceedVoice(text.value.trim(), err));

    const showError = (message) => {
      err.innerHTML = `<div class="notice err">${esc(message)}</div>`;
    };

    const warm = () => loadModel(key).then(() => {
      ready = true;
      if (!closed && !rec && !busy) status.textContent = 'Tapni mikrofon in povej strošek.';
    }).catch((e) => {
      if (!closed) { status.textContent = ''; showError(`Govornega modela ni bilo mogoče naložiti: ${e.message}`); }
    });

    if (downloaded) warm();

    $('#dl-btn', root).addEventListener('click', (e) => {
      e.currentTarget.disabled = true;
      $('#dl-prog', root).hidden = false;
      const bar = $('#dl-bar', root);
      const st = $('#dl-status', root);
      st.textContent = 'Začenjam prenos …';
      const expected = sizeMB * 1e6;
      loadModel(key, ({ loaded, total }) => {
        if (closed || loaded == null) return;
        const denom = Math.max(total || 0, expected);
        bar.style.width = `${Math.min(100, (loaded / denom) * 100)}%`;
        st.textContent = loaded >= denom * 0.99 ? 'Pripravljam model …' : `Prenašam: ${mb(loaded)} / ${mb(denom)} MB`;
      }).then(() => {
        ready = true;
        if (closed) return;
        $('#model-dl', root).hidden = true;
        $('#mic-wrap', root).hidden = false;
        status.textContent = 'Model je pripravljen. Tapni mikrofon in povej strošek.';
        toast('Govorni model je shranjen na napravi.');
      }).catch((ex) => {
        if (closed) return;
        $('#dl-btn', root).disabled = false;
        st.textContent = '';
        showError(`Prenos ni uspel: ${ex.message}. Preveri povezavo in poskusi znova.`);
      });
    });

    const resetMic = () => {
      mic.classList.remove('listening');
      mic.style.transform = '';
    };

    mic.addEventListener('click', () => {
      if (busy) return;
      if (rec) { rec.stop(); return; }
      err.innerHTML = '';
      mic.classList.add('listening');
      status.textContent = 'Govori … (ko končaš, se snemanje ustavi samo)';
      rec = startRecording({
        silenceMs: 1000,
        onLevel: (l) => { mic.style.transform = `scale(${1 + l * 0.12})`; },
        onSpeech: () => { status.textContent = 'Poslušam … (tapni za konec)'; },
      });
      rec.done.then(async (audio) => {
        rec = null;
        resetMic();
        if (closed) return;
        busy = true;
        mic.disabled = true;
        const label = ready ? 'Prepoznavam' : 'Pripravljam model in prepoznavam';
        const t0 = Date.now();
        status.textContent = `${label} …`;
        const tick = setInterval(() => { status.textContent = `${label} … ${Math.round((Date.now() - t0) / 1000)} s`; }, 1000);
        let result;
        try { result = await transcribe(key, audio); } finally { clearInterval(tick); }
        if (closed) return;
        text.value = result;
        if (!result) {
          status.textContent = 'Tapni mikrofon in poskusi znova.';
          showError('Nisem razumel. Govori razločno in bližje telefonu.');
          return;
        }
        status.textContent = 'Prepoznano.';
        setTimeout(() => { if (!closed) proceedVoice(text.value.trim(), err); }, 300);
      }).catch((e) => {
        rec = null;
        resetMic();
        if (closed) return;
        status.textContent = 'Tapni mikrofon in poskusi znova.';
        showError(e.message);
      }).finally(() => {
        busy = false;
        mic.disabled = false;
      });
    });

    return () => {
      closed = true;
      rec?.stop();
    };
  });
}

/** Glasovni vnos s prepoznavo brskalnika (Safari/Apple). */
async function openVoiceBrowser() {
  const { speechLang } = await store.getSettings();
  const supported = isSpeechSupported();
  openSheet(`
    ${sheetHead('Povej strošek')}
    ${supported ? `
      <button class="mic-big" id="mic" aria-label="Začni poslušati">${icon('mic')}</button>
      <div class="mic-status" id="mic-status">Tapni mikrofon in povej strošek.</div>`
    : `<div class="notice warn">${esc(speechUnsupportedReason())}<br>Tapni polje spodaj in uporabi <strong>mikrofon na tipkovnici</strong> (narekovanje iOS) ali stavek natipkaj.</div>`}
    <label class="field"><span>Jezik</span>
      <select class="select" id="voice-lang">
        ${SPEECH_LANGS.map((l) => `<option value="${l.code}" ${l.code === speechLang ? 'selected' : ''}>${esc(l.label)}</option>`).join('')}
      </select>
    </label>
    <label class="field"><span>${supported ? 'Prepoznano besedilo (lahko ga popraviš)' : 'Besedilo'}</span>
      <textarea class="textarea" id="voice-text" placeholder="npr. V Mercatorju sem porabil 42 evrov za hrano."></textarea>
    </label>
    <div id="voice-err"></div>
    <p class="examples">Primeri: »Za bencin sem dal 65 evrov.« · »Včeraj sem plačal 18 evrov za kosilo.« · »Jučer sam platio 15 eura za ručak.«</p>
    <div class="sheet-foot">
      <button class="btn btn-primary btn-block" id="voice-next">Nadaljuj</button>
    </div>`, (root) => {
    const text = $('#voice-text', root);
    const err = $('#voice-err', root);
    const langSel = $('#voice-lang', root);
    let stop = null;

    langSel.addEventListener('change', () => store.setMeta('speechLang', langSel.value));

    const proceed = () => proceedVoice(text.value.trim(), err);
    $('#voice-next', root).addEventListener('click', proceed);

    const mic = $('#mic', root);
    if (mic) {
      const status = $('#mic-status', root);
      mic.addEventListener('click', () => {
        if (stop) { stop(); return; }
        err.innerHTML = '';
        mic.classList.add('listening');
        status.textContent = 'Poslušam …';
        stop = startListening(langSel.value, {
          onPartial: (t) => { text.value = t; },
          onFinal: (t) => {
            text.value = t;
            status.textContent = 'Prepoznano.';
            setTimeout(proceed, 350);
          },
          onError: (m, code) => {
            // iOS po napaki ne pokliče vedno onend – ponastavi gumb takoj
            const s = stop;
            stop = null;
            mic.classList.remove('listening');
            status.textContent = 'Tapni mikrofon in poskusi znova.';
            try { s?.(); } catch { /* že ustavljeno */ }
            const canTryHr = (code === 'service-not-allowed' || code === 'language-not-supported') && langSel.value !== 'hr-HR';
            err.innerHTML = `<div class="notice err">${esc(m)}
              ${canTryHr ? '<div style="margin-top:10px"><button type="button" class="btn btn-soft btn-block" id="try-hr">Poskusi s hrvaščino</button></div>' : ''}
              <div style="margin-top:10px"><button type="button" class="btn btn-primary btn-block" id="reload-voice">Osveži in poskusi znova</button></div>
              <div style="margin-top:8px"><button type="button" class="btn btn-soft btn-block" id="use-kbd">${icon('keyboard')}Uporabi narekovanje na tipkovnici</button></div></div>`;
            $('#try-hr', err)?.addEventListener('click', () => {
              langSel.value = 'hr-HR';
              store.setMeta('speechLang', 'hr-HR');
              err.innerHTML = '';
              mic.click();
            });
            $('#reload-voice', err)?.addEventListener('click', () => {
              // Safari na iOS pogosto dovoli prepoznavo le enkrat na nalaganje strani
              sessionStorage.setItem('myfinance-open-voice', '1');
              location.reload();
            });
            $('#use-kbd', err)?.addEventListener('click', () => {
              err.innerHTML = '<div class="notice info">Na tipkovnici tapni 🎤, povej strošek in nato tapni Nadaljuj.</div>';
              text.focus();
            });
          },
          onEnd: () => {
            stop = null;
            mic.classList.remove('listening');
            if (status.textContent === 'Poslušam …') status.textContent = 'Tapni mikrofon in poskusi znova.';
          },
        });
      });
    }
    return () => { if (stop) stop(); };
  });
}

// ====================== Račun (OCR) ======================

function openReceiptChoice() {
  openSheet(`
    ${sheetHead('Slikaj račun')}
    <div class="choice-grid">
      <button class="btn btn-primary btn-block" data-action="pick-camera">${icon('camera')}Fotografiraj račun</button>
      <button class="btn btn-outline btn-block" data-action="pick-library">${icon('image')}Izberi sliko iz naprave</button>
    </div>
    <div class="notice info">Račun se prebere lokalno na tvoji napravi. Fotografija se ne shrani – po prepoznavi se zavrže.</div>
    <p class="small muted" style="margin:10px 4px 0">Nasvet: račun poravnaj, fotografiraj od blizu pri dobri svetlobi, brez sence.</p>`);
}

async function handleReceiptFile(file) {
  if (!file) return;
  openSheet(`
    ${sheetHead('Berem račun …')}
    <div class="ocr-progress"><span id="ocr-bar"></span></div>
    <div class="mic-status" id="ocr-status">Pripravljam …</div>
    <p class="small muted" style="text-align:center;margin-top:12px">Prvič lahko traja nekoliko dlje (nalaganje OCR modela, ~5 MB).</p>`);
  const bar = $('#ocr-bar');
  const status = $('#ocr-status');
  try {
    const { recognizeReceipt } = await import('./ocr.js');
    const text = await recognizeReceipt(file, (p, label) => {
      if (bar) bar.style.width = `${Math.round(p * 100)}%`;
      if (status && label) status.textContent = label;
    });
    if (sheet.hidden) return; // uporabnik je zaprl list
    const r = parseReceiptText(text, new Date());
    const catText = `${r.merchant} ${r.items.map((i) => i.name).join(' ')}`;
    const category = guessCategory(catText).id;
    if (!text.trim()) r.warnings.unshift('Na sliki nisem našel besedila. Poskusi z ostrejšo fotografijo ali vnesi podatke ročno.');
    openReview({
      amountCents: r.totalCents,
      description: r.merchant || 'Račun',
      merchant: r.merchant,
      date: r.date,
      category,
      items: r.items,
      source: 'receipt',
    }, { warnings: r.warnings, rawText: text });
  } catch (err) {
    console.error(err);
    openSheet(`
      ${sheetHead('Branje ni uspelo')}
      <div class="notice err">${esc(err.message || 'Napaka pri branju računa.')}</div>
      <div class="sheet-foot">
        <button class="btn btn-primary btn-block" data-action="receipt">Poskusi znova</button>
        <button class="btn btn-soft btn-block" data-action="add-manual">Vnesi ročno</button>
      </div>`);
  }
  // Datoteka se ne hrani nikjer: referenca gre iz obsega, vhodna polja so že izpraznjena.
}

for (const id of ['file-camera', 'file-library']) {
  const input = document.getElementById(id);
  input.addEventListener('change', () => {
    const file = input.files[0];
    input.value = ''; // sprosti izbrano datoteko
    handleReceiptFile(file);
  });
}

// ====================== Pregled / urejanje stroška ======================

function itemRowHtml(it = { name: '', priceCents: null }) {
  return `
    <div class="item-row">
      <input class="input" data-k="name" value="${esc(it.name)}" placeholder="Postavka" aria-label="Ime postavke">
      <input class="input num" data-k="price" value="${esc(centsToInput(it.priceCents))}" inputmode="decimal" placeholder="0,00" aria-label="Cena">
      <button class="icon-btn" type="button" data-action="remove-item" aria-label="Odstrani postavko">${icon('x')}</button>
    </div>`;
}

/**
 * draft: { id?, amountCents, description, merchant, date, category, items, source }
 * opts:  { warnings?, transcript?, rawText?, existing? }
 */
function openReview(draft, opts = {}) {
  const isEdit = Boolean(draft.id);
  const title = isEdit ? 'Uredi strošek' : 'Preveri in potrdi';
  const showItems = draft.source === 'receipt' || draft.items?.length;
  const warnings = opts.warnings || [];
  openSheet(`
    ${sheetHead(title)}
    ${opts.transcript ? `<div class="notice info">Prepoznano: »${esc(opts.transcript)}«</div>` : ''}
    ${warnings.length ? `<div class="notice warn"><ul>${warnings.map((w) => `<li>${esc(w)}</li>`).join('')}</ul></div>` : ''}
    <form id="review-form" novalidate>
      <label class="field"><span>Znesek</span>
        <div class="amount-wrap"><input class="input input-amount num" name="amount" inputmode="decimal" value="${esc(centsToInput(draft.amountCents))}" placeholder="0,00" autocomplete="off"></div>
      </label>
      <label class="field"><span>Opis</span>
        <input class="input" name="description" value="${esc(draft.description)}" placeholder="npr. Hrana, Bencin, Kosilo" autocomplete="off">
      </label>
      <div class="grid-2">
        <label class="field"><span>Trgovina</span>
          <input class="input" name="merchant" value="${esc(draft.merchant)}" placeholder="neobvezno" autocomplete="off">
        </label>
        <label class="field"><span>Datum</span>
          <input class="input" type="date" name="date" value="${esc(draft.date || toISODate(new Date()))}" max="${toISODate(new Date())}">
        </label>
      </div>
      <div class="field"><span>Kategorija</span>
        <div class="chips" id="cat-chips">
          ${CATEGORIES.map((c) => `<button type="button" class="chip" data-cat="${c.id}" aria-pressed="${c.id === draft.category}">${icon(c.icon)}${esc(c.label)}</button>`).join('')}
        </div>
      </div>
      <div class="field" id="items-field" ${showItems ? '' : 'hidden'}>
        <span>Postavke ${draft.source === 'receipt' ? '(prebrane z računa)' : ''}</span>
        <div class="items" id="items">${(draft.items || []).map(itemRowHtml).join('')}</div>
        <div style="display:flex;justify-content:space-between;align-items:center;margin-top:6px">
          <button type="button" class="link-btn" data-action="add-item">+ Dodaj postavko</button>
          <button type="button" class="link-btn" data-action="use-items-sum" id="items-sum"></button>
        </div>
      </div>
      ${!showItems ? '<button type="button" class="link-btn" data-action="show-items">+ Dodaj postavke</button>' : ''}
      ${opts.rawText ? `<details class="raw"><summary>Prebrano besedilo z računa (se ne shrani)</summary><pre>${esc(opts.rawText)}</pre></details>` : ''}
      <div id="review-err"></div>
      <div class="sheet-foot">
        <button class="btn btn-primary btn-block" type="submit">${isEdit ? 'Shrani spremembe' : 'Potrdi in shrani'}</button>
        ${isEdit ? `<button class="btn btn-danger btn-block" type="button" data-action="delete-expense">${icon('trash')}Izbriši strošek</button>` : ''}
      </div>
    </form>`, (root) => {
    const form = $('#review-form', root);
    let category = draft.category || 'drugo';

    const readItems = () => [...root.querySelectorAll('.item-row')].map((r) => ({
      name: $('[data-k="name"]', r).value.trim(),
      priceCents: parseAmountToCents($('[data-k="price"]', r).value),
    })).filter((it) => it.name);

    const updateSum = () => {
      const btn = $('#items-sum', root);
      if (!btn) return;
      const items = readItems().filter((i) => i.priceCents != null);
      const sum = items.reduce((s, i) => s + i.priceCents, 0);
      btn.textContent = items.length ? `Vsota: ${formatEUR(sum)} → uporabi` : '';
      btn.dataset.sum = String(sum);
    };
    updateSum();

    root.addEventListener('input', (e) => { if (e.target.closest('.item-row')) updateSum(); });

    root.addEventListener('click', async (e) => {
      const chip = e.target.closest('[data-cat]');
      if (chip) {
        category = chip.dataset.cat;
        root.querySelectorAll('[data-cat]').forEach((c) => c.setAttribute('aria-pressed', String(c === chip)));
        return;
      }
      const act = e.target.closest('[data-action]')?.dataset.action;
      if (act === 'add-item') {
        $('#items', root).insertAdjacentHTML('beforeend', itemRowHtml());
        $('#items .item-row:last-child input', root).focus();
      } else if (act === 'remove-item') {
        e.target.closest('.item-row').remove();
        updateSum();
      } else if (act === 'show-items') {
        $('#items-field', root).hidden = false;
        e.target.closest('[data-action]').remove();
        $('#items', root).insertAdjacentHTML('beforeend', itemRowHtml());
      } else if (act === 'use-items-sum') {
        const sum = Number(e.target.dataset.sum || 0);
        if (sum > 0) form.amount.value = centsToInput(sum);
      } else if (act === 'delete-expense') {
        if (!confirm('Res želiš izbrisati ta strošek?')) return;
        await store.deleteExpense(draft.id);
        closeSheet();
        toast('Strošek izbrisan.');
        render();
      }
    });

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const amountCents = parseAmountToCents(form.amount.value);
      const errBox = $('#review-err', root);
      if (!amountCents || amountCents <= 0) {
        errBox.innerHTML = '<div class="notice err">Vpiši znesek, večji od 0.</div>';
        form.amount.focus();
        return;
      }
      const data = {
        amountCents,
        description: form.description.value.trim(),
        merchant: form.merchant.value.trim(),
        date: form.date.value || toISODate(new Date()),
        category,
        items: readItems().map((i) => ({ name: i.name, priceCents: i.priceCents ?? 0 })),
        source: draft.source || 'manual',
      };
      try {
        if (isEdit) await store.updateExpense(draft.id, data);
        else await store.addExpense(data);
      } catch (err) {
        errBox.innerHTML = `<div class="notice err">${esc(err.message)}</div>`;
        return;
      }
      closeSheet();
      // Pokaži mesec, v katerega je bil strošek shranjen
      state.month = monthKey(data.date);
      toast(isEdit ? 'Spremembe shranjene.' : `Shranjeno: ${formatEUR(amountCents)}`);
      render();
    });
  });
}

async function editExpense(id) {
  const e = await store.getExpense(id);
  if (!e) { toast('Strošek ne obstaja več.'); render(); return; }
  openReview({ ...e });
}

// ====================== Globalni klik (delegacija) ======================

document.addEventListener('click', async (e) => {
  const el = e.target.closest('[data-action]');
  if (!el) return;
  // Akcije znotraj obrazca za urejanje obdela openReview
  if (el.closest('#review-form')) return;
  const action = el.dataset.action;
  switch (action) {
    case 'prev-month': state.month = addMonths(state.month, -1); render(); break;
    case 'next-month': if (state.month < CURRENT_MONTH()) { state.month = addMonths(state.month, 1); render(); } break;
    case 'voice': openVoice(); break;
    case 'quick-add': openQuickAdd(); break;
    case 'add-income': openIncome(); break;
    case 'edit-income': editIncome(el.dataset.id); break;
    case 'delete-income': {
      const inc = await store.getIncome(el.dataset.id);
      if (inc && confirm(`Izbrisati prihodek »${inc.description}« (${formatEUR(inc.amountCents)})?`)) {
        await store.deleteIncome(inc.id);
        toast('Prihodek izbrisan.');
        render();
      }
      break;
    }
    case 'manage-cats': openCategoryManager(); break;
    case 'clear-filter': state.filter = { q: '', category: '', all: false }; render(); break;
    case 'toggle-cat-all': state.catAll = !state.catAll; render(); break;
    case 'quick-cat': openQuickAmount(el.dataset.cat); break;
    case 'delete-month':
      if (confirm(`Izbrisati vse stroške v mesecu ${formatMonth(state.month).toLowerCase()}? Budget ostane.`)) {
        const n = await store.deleteExpenses(state.month);
        toast(`Izbrisanih stroškov: ${n}`);
        render();
      }
      break;
    case 'delete-all-expenses':
      if (confirm('Izbrisati VSE stroške v vseh mesecih? Budget ostane. Tega ni mogoče razveljaviti.')) {
        const n = await store.deleteExpenses(null);
        toast(`Izbrisanih stroškov: ${n}`);
        render();
      }
      break;
    case 'receipt': openReceiptChoice(); break;
    case 'pick-camera': $('#file-camera').click(); break;
    case 'pick-library': $('#file-library').click(); break;
    case 'add-manual':
      openReview({ amountCents: null, description: '', merchant: '', date: defaultDateForMonth(), category: 'drugo', items: [], source: 'manual' });
      break;
    case 'edit-expense': editExpense(el.dataset.id); break;
    case 'close-sheet': closeSheet(); break;
    case 'export': exportBackup(); break;
    case 'import': $('#import-file').click(); break;
    case 'wipe':
      if (confirm('Izbrisati VSE stroške in budget s te naprave? Tega ni mogoče razveljaviti.')
        && confirm('Si prepričan? Priporočamo, da najprej izvoziš varnostno kopijo.')) {
        await store.wipeAll();
        state.month = CURRENT_MONTH();
        toast('Vsi podatki so izbrisani.');
        render();
      }
      break;
    default: break;
  }
});

/** Pri ročnem vnosu v preteklem mesecu predlagaj zadnji dan tega meseca. */
function defaultDateForMonth() {
  if (state.month === CURRENT_MONTH()) return toISODate(new Date());
  const [y, m] = state.month.split('-').map(Number);
  return toISODate(new Date(y, m, 0));
}

// ====================== Zagon ======================

if ('serviceWorker' in navigator && window.isSecureContext) {
  const hadController = Boolean(navigator.serviceWorker.controller);
  const regP = navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' })
    .catch((err) => { console.warn('SW ni registriran:', err); return null; });
  // Aplikacija z začetnega zaslona ostane dolgo odprta: ob vrnitvi vanjo preveri, ali je nova različica.
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') regP.then((r) => r?.update()).catch(() => {});
  });
  // Nova različica je prevzela stran – osveži (če ni odprt obrazec), da se naložijo nove datoteke.
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!hadController || !sheet.hidden || sessionStorage.getItem('myfinance-upd-reload') === APP_VERSION) return;
    sessionStorage.setItem('myfinance-upd-reload', APP_VERSION);
    location.reload();
  });
  // Večnitna prepoznava govora potrebuje "cross-origin isolation" (glave doda sw.js).
  // Ko SW prvič prevzame stran, jo enkrat osvežimo, da glave začnejo veljati.
  const ensureIsolated = () => {
    if (window.crossOriginIsolated || !navigator.serviceWorker.controller) return;
    if (sessionStorage.getItem('myfinance-coi-reload') || !sheet.hidden) return;
    sessionStorage.setItem('myfinance-coi-reload', '1');
    location.reload();
  };
  navigator.serviceWorker.ready.then(ensureIsolated);
  navigator.serviceWorker.addEventListener('controllerchange', ensureIsolated);
}

// Ob vrnitvi v aplikacijo na nov mesec skoči na tekoči mesec
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && sheet.hidden) {
    const cm = CURRENT_MONTH();
    if (state.month > cm) state.month = cm;
    render();
  }
});

store.loadCategories().catch((err) => console.warn('Kategorije:', err)).then(render).then(() => {
  // Po "Osveži in poskusi znova" takoj odpri okno za govor
  if (sessionStorage.getItem('myfinance-open-voice')) {
    sessionStorage.removeItem('myfinance-open-voice');
    openVoice();
  }
}).catch((err) => {
  console.error(err);
  view.innerHTML = `<div class="notice err">Aplikacije ni bilo mogoče zagnati: ${esc(err.message)}<br>Če uporabljaš zasebno brskanje, ga izklopi (IndexedDB je lahko onemogočen).</div>`;
});
