// Grafi kot SVG nizi (brez knjižnic in brez DOM-a). Vsak stolpec/točka ima data-tip
// za namig ob dotiku; app.js prikaže namig. Barve: en odtenek zelene (velikost),
// izbrani/tekoči element temnejši, budget in tempo sta sivi črtkani črti.
import { niceScale, formatEURShort } from './stats.js';

const W = 340;
const PAD_L = 42;
const PAD_R = 8;
const PAD_T = 12;
const PAD_B = 24;

const C = {
  bar: '#7DBB8F',
  barActive: '#17643E',
  line: '#17643E',
  area: 'rgba(23, 100, 62, .10)',
  ref: '#8A948D',
  over: '#B3261E',
  grid: '#E8ECE6',
  text: '#7C887F',
};

function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

/** Stolpec z zaobljenim vrhom (4 px), sidran na osnovnico. */
function barPath(x, y, w, h) {
  if (h <= 0) return '';
  const r = Math.min(4, w / 2, h);
  return `M${x},${y + h}V${y + r}Q${x},${y} ${x + r},${y}H${x + w - r}Q${x + w},${y} ${x + w},${y + r}V${y + h}Z`;
}

function grid(scale, y, plotW) {
  return scale.ticks.map((t) => {
    const yy = y(t);
    return `<line x1="${PAD_L}" x2="${PAD_L + plotW}" y1="${yy}" y2="${yy}" stroke="${C.grid}" stroke-width="1"/>
      <text x="${PAD_L - 6}" y="${yy + 4}" text-anchor="end" font-size="10.5" fill="${C.text}">${esc(formatEURShort(t))}</text>`;
  }).join('');
}

/**
 * Navpični stolpci.
 * bars: [{ label, value, tip, active?, attrs? }]  (attrs: dodatni atributi za zadetek, npr. data-action)
 * opts: { height, refValue?, refLabel?, labelEvery? }
 */
export function barChart(bars, opts = {}) {
  const H = opts.height || 180;
  const plotW = W - PAD_L - PAD_R;
  const plotH = H - PAD_T - PAD_B;
  const scale = niceScale(Math.max(1, ...bars.map((b) => b.value), opts.refValue || 0));
  const y = (v) => PAD_T + plotH - (v / scale.max) * plotH;
  const slot = plotW / Math.max(1, bars.length);
  const bw = Math.max(3, Math.min(34, slot * 0.62));
  const every = opts.labelEvery || 1;
  let out = grid(scale, y, plotW);
  bars.forEach((b, i) => {
    const x = PAD_L + i * slot + (slot - bw) / 2;
    const top = y(b.value);
    const fill = b.over ? C.over : b.active ? C.barActive : C.bar;
    out += `<path d="${barPath(x, top, bw, PAD_T + plotH - top)}" fill="${fill}"/>`;
    if (i % every === 0 || i === bars.length - 1) {
      out += `<text x="${x + bw / 2}" y="${H - 7}" text-anchor="middle" font-size="10.5" fill="${b.active ? '#13261B' : C.text}" font-weight="${b.active ? 700 : 400}">${esc(b.label)}</text>`;
    }
    out += `<rect class="hit" x="${PAD_L + i * slot}" y="${PAD_T}" width="${slot}" height="${plotH + PAD_B}" fill="transparent" data-tip="${esc(b.tip)}" ${b.attrs || ''}/>`;
  });
  if (opts.refValue) {
    const ry = y(opts.refValue);
    out += `<line x1="${PAD_L}" x2="${PAD_L + plotW}" y1="${ry}" y2="${ry}" stroke="${C.ref}" stroke-width="1.5" stroke-dasharray="5 4" pointer-events="none"/>
      <text x="${PAD_L + plotW}" y="${ry - 5}" text-anchor="end" font-size="10.5" fill="${C.text}" pointer-events="none">${esc(opts.refLabel || '')}</text>`;
  }
  return svgWrap(out, H, opts.title);
}

/**
 * Kumulativna poraba skozi mesec.
 * cum: kumulativa po dnevih do vključno zadnjega pretečenega dne; days: dni v mesecu;
 * budget: mesečni budget (centi); tips: namig za vsak dan.
 */
export function cumulativeChart(cum, days, budget, tips, labelFor = (d) => `${d}.`) {
  const H = 200;
  const plotW = W - PAD_L - PAD_R;
  const plotH = H - PAD_T - PAD_B;
  const last = cum.length ? cum[cum.length - 1] : 0;
  const scale = niceScale(Math.max(last, budget || 0, 1));
  const y = (v) => PAD_T + plotH - (v / scale.max) * plotH;
  const x = (d) => PAD_L + ((d - 1) / Math.max(1, days - 1)) * plotW; // d = 1..days
  let out = grid(scale, y, plotW);
  if (budget) {
    // idealni tempo: enakomerna poraba do budgeta
    out += `<line x1="${x(1)}" y1="${y(budget / days)}" x2="${x(days)}" y2="${y(budget)}" stroke="${C.ref}" stroke-width="1.5" stroke-dasharray="5 4"/>`;
    out += `<line x1="${PAD_L}" x2="${PAD_L + plotW}" y1="${y(budget)}" y2="${y(budget)}" stroke="${C.ref}" stroke-width="1" />`;
    out += `<text x="${PAD_L + 4}" y="${y(budget) - 5}" font-size="10.5" fill="${C.text}">budget</text>`;
    out += `<text x="${x(days) - 4}" y="${y(budget) + 14}" text-anchor="end" font-size="10.5" fill="${C.text}">enakomeren tempo</text>`;
  }
  if (cum.length) {
    const pts = cum.map((v, i) => `${x(i + 1).toFixed(1)},${y(v).toFixed(1)}`);
    out += `<path d="M${x(1)},${y(0)}L${pts.join('L')}L${x(cum.length)},${y(0)}Z" fill="${C.area}"/>`;
    out += `<polyline points="${pts.join(' ')}" fill="none" stroke="${C.line}" stroke-width="2.2" stroke-linejoin="round" stroke-linecap="round"/>`;
    const lx = x(cum.length);
    const ly = y(last);
    out += `<circle cx="${lx}" cy="${ly}" r="4.5" fill="${C.line}" stroke="#fff" stroke-width="2"/>`;
  }
  for (const d of [1, 5, 10, 15, 20, 25, days]) {
    if (d > days || (d === 25 && days - 25 < 3)) continue;
    out += `<text x="${x(d)}" y="${H - 7}" text-anchor="middle" font-size="10.5" fill="${C.text}">${esc(labelFor(d))}</text>`;
  }
  const slot = plotW / Math.max(1, days - 1);
  for (let d = 1; d <= cum.length; d++) {
    out += `<rect class="hit" x="${x(d) - slot / 2}" y="${PAD_T}" width="${slot}" height="${plotH + PAD_B}" fill="transparent" data-tip="${esc(tips[d - 1])}"/>`;
  }
  return svgWrap(out, H);
}

/** Majhen stolpčni graf (za "male večkratnike" po kategorijah), brez osi. */
export function sparkBars(values, activeIndex = values.length - 1) {
  const w = 84;
  const h = 26;
  const max = Math.max(1, ...values);
  const slot = w / values.length;
  const bw = slot * 0.66;
  let out = `<line x1="0" x2="${w}" y1="${h - 0.5}" y2="${h - 0.5}" stroke="${C.grid}"/>`;
  values.forEach((v, i) => {
    const bh = v > 0 ? Math.max(2, (v / max) * (h - 2)) : 0;
    out += `<path d="${barPath(i * slot + (slot - bw) / 2, h - bh, bw, bh)}" fill="${i === activeIndex ? C.barActive : C.bar}"/>`;
  });
  return `<svg class="spark" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" aria-hidden="true">${out}</svg>`;
}

function svgWrap(inner, H, title = '') {
  return `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" ${title ? `aria-label="${esc(title)}"` : ''} preserveAspectRatio="xMidYMid meet" font-family="inherit">${inner}</svg>`;
}

// Kategorične barve (preverjene za barvno slepoto, sosednji pari). Vrstni red je fiksen;
// "Ostalo" je nevtralno siva. Ker so nekatere barve na beli pod 3:1, ima graf vedno legendo z imeni in zneski.
export const PIE_COLORS = ['#257de0', '#f47230', '#00b894', '#f2a600', '#ee7fac'];
export const PIE_OTHER = '#A3ABA5';

/**
 * Kolobarni (tortni) graf. parts: [{ share, color, tip }]; center: { value, label }.
 */
export function donutChart(parts, center = {}, size = 168) {
  const cx = size / 2;
  const cy = size / 2;
  const R = size / 2 - 2;
  const r = R - 26;
  let out = '';
  const valid = parts.filter((p) => p.share > 0);
  if (valid.length === 1) {
    const p = valid[0];
    out += `<circle cx="${cx}" cy="${cy}" r="${(R + r) / 2}" fill="none" stroke="${p.color}" stroke-width="${R - r}" class="hit" data-tip="${esc(p.tip)}"/>`;
  } else {
    let a0 = -Math.PI / 2;
    for (const p of valid) {
      const a1 = a0 + p.share * Math.PI * 2;
      const large = a1 - a0 > Math.PI ? 1 : 0;
      const pt = (rad, a) => `${(cx + rad * Math.cos(a)).toFixed(2)},${(cy + rad * Math.sin(a)).toFixed(2)}`;
      const d = `M${pt(R, a0)}A${R},${R} 0 ${large} 1 ${pt(R, a1)}L${pt(r, a1)}A${r},${r} 0 ${large} 0 ${pt(r, a0)}Z`;
      // 2 px bela reža med deli
      out += `<path d="${d}" fill="${p.color}" stroke="#fff" stroke-width="2" stroke-linejoin="round" class="hit" data-tip="${esc(p.tip)}"/>`;
      a0 = a1;
    }
  }
  if (center.value) {
    out += `<text x="${cx}" y="${cy + 2}" text-anchor="middle" font-size="17" font-weight="800" fill="#0B4227">${esc(center.value)}</text>`;
    if (center.label) out += `<text x="${cx}" y="${cy + 20}" text-anchor="middle" font-size="11" fill="${C.text}">${esc(center.label)}</text>`;
  }
  return `<svg class="donut" viewBox="0 0 ${size} ${size}" width="${size}" height="${size}" role="img" aria-label="${esc(center.aria || 'Tortni graf po kategorijah')}">${out}</svg>`;
}

/**
 * Dva stolpca na skupino (npr. prihodki in stroški po mesecih), ena os.
 * groups: [{ label, values: [a, b], tip, active }]; colors: [barva a, barva b].
 */
export function groupedBarChart(groups, colors, opts = {}) {
  const H = opts.height || 180;
  const plotW = W - PAD_L - PAD_R;
  const plotH = H - PAD_T - PAD_B;
  const scale = niceScale(Math.max(1, ...groups.flatMap((g) => g.values)));
  const y = (v) => PAD_T + plotH - (v / scale.max) * plotH;
  const slot = plotW / Math.max(1, groups.length);
  const bw = Math.max(3, Math.min(16, (slot * 0.7 - 2) / 2));
  let out = grid(scale, y, plotW);
  groups.forEach((g, i) => {
    const x0 = PAD_L + i * slot + (slot - (bw * 2 + 2)) / 2;
    g.values.forEach((v, j) => {
      const top = y(v);
      out += `<path d="${barPath(x0 + j * (bw + 2), top, bw, PAD_T + plotH - top)}" fill="${colors[j]}"/>`;
    });
    out += `<text x="${PAD_L + i * slot + slot / 2}" y="${H - 7}" text-anchor="middle" font-size="10.5" fill="${g.active ? '#13261B' : C.text}" font-weight="${g.active ? 700 : 400}">${esc(g.label)}</text>`;
    out += `<rect class="hit" x="${PAD_L + i * slot}" y="${PAD_T}" width="${slot}" height="${plotH + PAD_B}" fill="transparent" data-tip="${esc(g.tip)}"/>`;
  });
  return svgWrap(out, H);
}

/** Prihodki in stroški (kategorični mesti 1 in 2 – preverjeno za barvno slepoto). */
export const INCOME_COLOR = '#257de0';
export const EXPENSE_COLOR = '#f47230';
