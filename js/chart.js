/* SVG charts for Waldi's Weather, built as horizontal tapes of 5 AM → 5 AM days.
   - temperature + humidity: cubic lines, hourly dots, value labels, night shading
   - precipitation: type-shaded area, hourly dots/labels, per-type total bars
   Only the tape moves when swiping; the page and controls stay fixed. */

import {
  HUMID_COLOR,
  PRECIP_META,
  PRECIP_ORDER,
  TEMP_COLOR,
  displayTempF,
  formatHour12,
} from './nws.js';

const TEMP_HEIGHT = 266;
const PRECIP_HEIGHT = 296;
const PAPER_STROKE = '#f7f2e8';

/* ------------------------------------------------------------------ *
 *  Weather condition icons (48 × 48)
 * ------------------------------------------------------------------ */

const ICON_CLOUD = `
  <path d="M36 20h-2.6A16 16 0 1 0 18 40h18a10 10 0 0 0 0-20Z" fill="#D6E2EA"/>
  <path d="M8.5 23.5a11.5 11.5 0 0 1 9-8.2" fill="none" stroke="#EEF3F6" stroke-width="2.8" stroke-linecap="round" opacity=".9"/>`;
const ICON_CLOUD_DARK = `
  <path d="M36 20h-2.6A16 16 0 1 0 18 40h18a10 10 0 0 0 0-20Z" fill="#A9BECE"/>
  <path d="M8.5 23.5a11.5 11.5 0 0 1 9-8.2" fill="none" stroke="#C8D7E1" stroke-width="2.8" stroke-linecap="round" opacity=".85"/>`;
const ICON_SUN = `
  <circle cx="24" cy="24" r="8.5" fill="#F4B63F"/>
  <g stroke="#F4B63F" stroke-width="3" stroke-linecap="round">
    <path d="M24 6v4.2"/><path d="M24 37.8V42"/><path d="M6 24h4.2"/><path d="M37.8 24H42"/>
    <path d="M11.3 11.3l3 3"/><path d="M33.7 33.7l3 3"/><path d="M36.7 11.3l-3 3"/><path d="M14.3 33.7l-3 3"/>
  </g>`;

function snowflake(cx, cy, size) {
  return `<g transform="translate(${cx} ${cy}) scale(${size})" stroke="#6FAED6" stroke-width="1.9" stroke-linecap="round">
    <path d="M-4 0h8M0-4v8M-2.8-2.8l5.6 5.6M2.8-2.8l-5.6 5.6"/>
  </g>`;
}

const ICON_PARTS = {
  clear: ICON_SUN,
  partly: `<g transform="translate(1 1) scale(.72)">${ICON_SUN}</g><g transform="translate(9 8) scale(.82)">${ICON_CLOUD}</g>`,
  cloudy: ICON_CLOUD,
  fog: `<g transform="translate(0 -4)">${ICON_CLOUD}</g>
    <g stroke="#9DB3C2" stroke-width="2.6" stroke-linecap="round">
      <path d="M10 36.5h28"/><path d="M7 42.5h21"/><path d="M32 42.5h9"/>
    </g>`,
  drizzle: `<g transform="translate(0 -5)">${ICON_CLOUD}</g>
    <g stroke="#4A98CC" stroke-width="2.7" stroke-linecap="round">
      <path d="M17 37l-1 4"/><path d="M25 37l-1 4"/><path d="M33 37l-1 4"/>
    </g>`,
  rain: `<g transform="translate(0 -5)">${ICON_CLOUD}</g>
    <g stroke="#3E8FC4" stroke-width="2.8" stroke-linecap="round">
      <path d="M16 36.5l-2 7"/><path d="M24.5 36.5l-2 7"/><path d="M33 36.5l-2 7"/>
    </g>`,
  snow: `<g transform="translate(0 -6)">${ICON_CLOUD}</g>
    ${snowflake(16, 40, 0.85)}${snowflake(24.5, 43, 0.7)}${snowflake(32.5, 39.5, 0.85)}`,
  thunder: `<g transform="translate(0 -5)">${ICON_CLOUD_DARK}</g>
    <g stroke="#3E8FC4" stroke-width="2.6" stroke-linecap="round">
      <path d="M11 38l-1.6 5"/><path d="M38 38l-1.6 5"/>
    </g>
    <path d="M26 30l-8 10h5.4l-2.4 7.5L30 37h-5.4L27.5 30Z" fill="#F4B63F" stroke="#D99A26" stroke-width="1.1" stroke-linejoin="round"/>`,
};

const CONDITION_LABELS = {
  clear: 'Clear',
  partly: 'Partly cloudy',
  cloudy: 'Cloudy',
  fog: 'Fog',
  drizzle: 'Drizzle',
  rain: 'Rain',
  snow: 'Snow',
  thunder: 'Thunderstorms',
};

export function conditionLabel(kind) {
  return CONDITION_LABELS[kind] || 'Forecast';
}

export function conditionIconSvg(kind) {
  const body = ICON_PARTS[kind] || ICON_PARTS.partly;
  return `<svg viewBox="0 0 48 48" aria-hidden="true" focusable="false">${body}</svg>`;
}

/* ------------------------------------------------------------------ *
 *  Geometry helpers
 * ------------------------------------------------------------------ */

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

function niceStep(span, target) {
  const raw = span / Math.max(1, target);
  const magnitude = 10 ** Math.floor(Math.log10(raw));
  const normalized = raw / magnitude;
  let step;
  if (normalized <= 1) step = 1;
  else if (normalized <= 2) step = 2;
  else if (normalized <= 5) step = 5;
  else step = 10;
  return step * magnitude;
}

function niceScale(values, { padding = 0.16, target = 4 } = {}) {
  const finite = values.filter((v) => Number.isFinite(v));
  if (!finite.length) return { min: 0, max: 1, step: 0.25, ticks: [0, 0.25, 0.5, 0.75, 1] };
  let min = Math.min(...finite);
  let max = Math.max(...finite);
  if (max === min) {
    max += 1;
    min -= 1;
  }
  const pad = (max - min) * padding;
  min -= pad;
  max += pad;
  const step = niceStep(max - min, target);
  const lo = Math.floor(min / step) * step;
  const hi = Math.ceil(max / step) * step;
  const ticks = [];
  for (let v = lo; v <= hi + step * 1e-6; v += step) ticks.push(Number(v.toFixed(6)));
  return { min: lo, max: hi, step, ticks };
}

function fmtTick(value) {
  return String(Math.round(value * 10) / 10);
}

/* Monotone cubic Hermite path through points (null creates a gap).
   Smooth, natural bends without overshooting between hourly values. */
function smoothPath(points) {
  let d = '';
  let group = [];

  const flush = () => {
    if (group.length === 1) {
      const p = group[0];
      d += `M${p.x.toFixed(1)} ${p.y.toFixed(1)}L${(p.x + 0.1).toFixed(1)} ${p.y.toFixed(1)} `;
    } else if (group.length > 1) {
      const n = group.length;
      const dx = [];
      const slope = [];
      for (let i = 0; i < n - 1; i += 1) {
        dx[i] = group[i + 1].x - group[i].x;
        slope[i] = dx[i] !== 0 ? (group[i + 1].y - group[i].y) / dx[i] : 0;
      }
      const m = new Array(n).fill(0);
      m[0] = slope[0];
      m[n - 1] = slope[n - 2];
      for (let i = 1; i < n - 1; i += 1) {
        const s0 = slope[i - 1];
        const s1 = slope[i];
        if (s0 * s1 <= 0) m[i] = 0;
        else {
          const w1 = 2 * dx[i] + dx[i - 1];
          const w2 = dx[i] + 2 * dx[i - 1];
          m[i] = (w1 + w2) / (w1 / s0 + w2 / s1);
        }
      }
      d += `M${group[0].x.toFixed(1)} ${group[0].y.toFixed(1)} `;
      for (let i = 0; i < n - 1; i += 1) {
        const c1x = group[i].x + dx[i] / 3;
        const c1y = group[i].y + (m[i] * dx[i]) / 3;
        const c2x = group[i + 1].x - dx[i] / 3;
        const c2y = group[i + 1].y - (m[i + 1] * dx[i]) / 3;
        d += `C${c1x.toFixed(1)} ${c1y.toFixed(1)} ${c2x.toFixed(1)} ${c2y.toFixed(1)} ${group[i + 1].x.toFixed(1)} ${group[i + 1].y.toFixed(1)} `;
      }
    }
    group = [];
  };

  for (const p of points) {
    if (!p || p.y == null || !Number.isFinite(p.y)) flush();
    else group.push(p);
  }
  flush();
  return d.trim();
}

/* Monotone cubic sampler over evenly spaced values [v0..v(n-1)] at x = 0..n-1. */
function monotoneSampler(values) {
  const n = values.length;
  const slope = [];
  for (let i = 0; i < n - 1; i += 1) slope[i] = values[i + 1] - values[i];
  const m = new Array(n).fill(0);
  if (n > 1) {
    m[0] = slope[0];
    m[n - 1] = slope[n - 2];
    for (let i = 1; i < n - 1; i += 1) {
      const s0 = slope[i - 1];
      const s1 = slope[i];
      m[i] = s0 * s1 <= 0 ? 0 : (2 * s0 * s1) / (s0 + s1);
    }
  }
  return (t) => {
    const x = clamp(t, 0, n - 1);
    const i = Math.min(Math.floor(x), n - 2);
    const f = x - i;
    const f2 = f * f;
    const f3 = f2 * f;
    return (2 * f3 - 3 * f2 + 1) * values[i]
      + (f3 - 2 * f2 + f) * m[i]
      + (-2 * f3 + 3 * f2) * values[i + 1]
      + (f3 - f2) * m[i + 1];
  };
}

/* Space value labels so neighbouring hours never collide (30px fits "100%"). */
function labelStride(plotW) {
  return Math.max(1, Math.ceil(30 / (plotW / 24)));
}

function nightRects(bands, xOff, yTop, yBottom) {
  return (bands || []).map(([start, end]) => {
    const a = clamp(Number(start), 0, 24);
    const b = clamp(Number(end), 0, 24);
    if (!(b > a)) return '';
    const x1 = xOff(a);
    const x2 = xOff(b);
    if (x2 - x1 < 0.5) return '';
    return `<rect x="${x1.toFixed(1)}" y="${yTop}" width="${(x2 - x1).toFixed(1)}" height="${(yBottom - yTop).toFixed(1)}" fill="#17324a" fill-opacity=".075"/>`;
  }).join('');
}

function timeTicks(xOff, y) {
  return [0, 6, 12, 18, 24]
    .map((off) => {
      const anchor = off === 0 ? 'start' : off === 24 ? 'end' : 'middle';
      return `<text x="${xOff(off).toFixed(1)}" y="${y}" text-anchor="${anchor}" class="c-axis">${formatHour12((5 + off) % 24)}</text>`;
    })
    .join('');
}

function emptyChartDay(message, width, height) {
  return `<line x1="16" y1="${height - 16}" x2="${width - 16}" y2="${height - 16}" class="c-grid-strong"/>
    <text x="${width / 2}" y="${height / 2}" text-anchor="middle" class="c-empty">${message}</text>`;
}

function escapeAttr(value) {
  return String(value ?? '').replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
}

function dotMarkup(points, color, radius = 3.2) {
  let out = '';
  for (const p of points) {
    if (!p) continue;
    out += `<circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="${radius}" fill="${color}" stroke="${PAPER_STROKE}" stroke-width="1.5"/>`;
  }
  return out;
}

/* Value label beside a point, trying vertical slots around it and avoiding
   labels already placed at the same x (temp + humidity can sit close). */
function valueLabel({ x, y, text, color, prefer, minTop, maxBottom, placed }) {
  if (y == null || !Number.isFinite(y)) return '';
  const order = prefer === 'above'
    ? [-11, -24, 16, -37, 29, -50, 42]
    : [16, 29, -11, -24, 42, -37, -50];
  const width = Math.max(18, text.length * 6.3);
  const boxFor = (off) => ({ left: x - width / 2 - 1.5, right: x + width / 2 + 1.5, top: y + off - 9, bottom: y + off + 3 });
  const valid = order.filter((off) => {
    const box = boxFor(off);
    return box.top >= minTop && box.bottom <= maxBottom;
  });
  const candidates = valid.length ? valid : [order[0]];
  let chosen = candidates[0];
  let chosenBox = boxFor(chosen);
  for (const off of candidates) {
    const box = boxFor(off);
    const collides = placed.some((p) => !(box.right <= p.left || box.left >= p.right || box.bottom <= p.top || box.top >= p.bottom));
    if (!collides) {
      chosen = off;
      chosenBox = box;
      break;
    }
  }
  placed.push(chosenBox);
  return `<text x="${x.toFixed(1)}" y="${(y + chosen).toFixed(1)}" text-anchor="middle" class="c-label" fill="${color}">${text}</text>`;
}

/* Split a precipitation amount into a number string and unit so multiple
   type totals can share one unit label ("Rain 0.02 · Snow 0.01 in"). */
function precipNumber(inches, unit) {
  const value = Math.max(0, Number(inches) || 0);
  if (unit === 'c') {
    const mm = value * 25.4;
    return { num: value > 0 && mm < 0.05 ? '<0.1' : mm.toFixed(1), unit: 'mm' };
  }
  return { num: value > 0 && value < 0.005 ? '<0.01' : value.toFixed(2), unit: 'in' };
}

/* ------------------------------------------------------------------ *
 *  Temperature + humidity tape
 * ------------------------------------------------------------------ */

function buildTempDay({ W, hours, showTemp, showHumid, unit, nowOffsetHours, uid, nightBands }) {
  const H = TEMP_HEIGHT;

  const tempVals = hours.map((h) => (showTemp && h && h.tempF != null ? Math.round(displayTempF(h.tempF, unit)) : null));
  const humVals = hours.map((h) => (showHumid && h && h.rh != null ? Math.round(h.rh) : null));
  const validTemp = tempVals.filter((v) => v != null && Number.isFinite(v));
  const validHum = humVals.filter((v) => v != null && Number.isFinite(v));
  const useTemp = showTemp && validTemp.length > 0;
  const useHumid = showHumid && validHum.length > 0;

  if (!useTemp && !useHumid) {
    return emptyChartDay(showTemp || showHumid ? 'No data for this window' : 'Turn on Temp or Humidity', W, H);
  }

  const X0 = 40;
  const X1 = W - (useHumid ? 42 : 16);
  const Y0 = 42;
  const Y1 = H - 26;
  const PLOT_W = X1 - X0;
  const PH = Y1 - Y0;
  const xSlot = (i) => X0 + ((i + 0.5) / 24) * PLOT_W;
  const xOff = (off) => X0 + (off / 24) * PLOT_W;

  const hasNow = nowOffsetHours != null && nowOffsetHours >= 0 && nowOffsetHours <= 24;
  const xNow = hasNow ? xOff(nowOffsetHours) : null;

  const yHum = (v) => Y1 - (v / 100) * PH;
  let tempScale = null;
  let yTemp = null;
  if (useTemp) {
    tempScale = niceScale(validTemp, { padding: 0.18, target: 4 });
    yTemp = (v) => Y1 - ((v - tempScale.min) / (tempScale.max - tempScale.min)) * PH;
  }

  let grid = '';
  let axisLabels = '';

  for (const off of [6, 12, 18]) {
    const x = xOff(off);
    grid += `<line x1="${x.toFixed(1)}" y1="${Y0}" x2="${x.toFixed(1)}" y2="${Y1}" class="c-grid-v"/>`;
  }

  if (useTemp) {
    for (const tick of tempScale.ticks) {
      const y = yTemp(tick);
      if (y < Y0 - 1 || y > Y1 + 1) continue;
      grid += `<line x1="${X0}" y1="${y.toFixed(1)}" x2="${X1}" y2="${y.toFixed(1)}" class="c-grid-h"/>`;
      axisLabels += `<text x="${X0 - 8}" y="${(y + 3.5).toFixed(1)}" text-anchor="end" class="c-axis">${fmtTick(tick)}°</text>`;
    }
  } else {
    for (const pct of [0, 25, 50, 75, 100]) {
      grid += `<line x1="${X0}" y1="${yHum(pct).toFixed(1)}" x2="${X1}" y2="${yHum(pct).toFixed(1)}" class="${pct === 0 ? 'c-grid-strong' : 'c-grid-h'}"/>`;
    }
  }

  if (useHumid) {
    for (const pct of [0, 50, 100]) {
      axisLabels += `<text x="${X1 + 8}" y="${(yHum(pct) + 3.5).toFixed(1)}" text-anchor="start" class="c-axis">${pct}%</text>`;
    }
  }

  const tempPts = tempVals.map((v, i) => (v == null ? null : { x: xSlot(i), y: yTemp(v) }));
  const humPts = humVals.map((v, i) => (v == null ? null : { x: xSlot(i), y: yHum(v) }));

  let draw = '';
  if (useTemp) {
    draw += `<path d="${smoothPath(tempPts)}" fill="none" stroke="${TEMP_COLOR}" stroke-width="2.7" stroke-linecap="round" stroke-linejoin="round"/>`;
    draw += dotMarkup(tempPts, TEMP_COLOR);
  }
  if (useHumid) {
    draw += `<path d="${smoothPath(humPts)}" fill="none" stroke="${HUMID_COLOR}" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/>`;
    draw += dotMarkup(humPts, HUMID_COLOR);
  }

  /* Hourly value labels, thinned on narrow screens. Reserve a box for the NOW
     tag so no value label lands on top of it. */
  const stride = labelStride(PLOT_W);
  const nowOnLeft = hasNow && xNow > X1 - 34;
  const nowLabelX = hasNow ? xNow + (nowOnLeft ? -5 : 5) : 0;
  const nowObstacle = hasNow
    ? {
        left: nowLabelX + (nowOnLeft ? -27 : -2),
        right: nowLabelX + (nowOnLeft ? 2 : 27),
        top: Y0 + 1,
        bottom: Y0 + 15,
      }
    : null;
  let valueLabels = '';
  for (let i = 0; i < 24; i += stride) {
    const placed = nowObstacle ? [{ ...nowObstacle }] : [];
    const x = xSlot(i);
    if (useTemp && tempVals[i] != null) {
      valueLabels += valueLabel({
        x, y: yTemp(tempVals[i]), text: `${tempVals[i]}°`, color: TEMP_COLOR, prefer: 'above',
        minTop: 21, maxBottom: H - 4, placed,
      });
    }
    if (useHumid && humVals[i] != null) {
      valueLabels += valueLabel({
        x, y: yHum(humVals[i]), text: `${humVals[i]}%`, color: HUMID_COLOR, prefer: 'below',
        minTop: 21, maxBottom: H - 4, placed,
      });
    }
  }

  let clipDef = '';
  let layers = draw;
  let nowMark = '';
  if (hasNow) {
    const clipId = `forecast-clip-temp-${uid}`;
    clipDef = `<defs><clipPath id="${clipId}"><rect x="${xNow.toFixed(1)}" y="0" width="${(W - xNow).toFixed(1)}" height="${H}"/></clipPath></defs>`;
    layers = `<g opacity=".38">${draw}</g><g clip-path="url(#${clipId})">${draw}</g>`;
    nowMark = `<line x1="${xNow.toFixed(1)}" y1="${Y0 - 8}" x2="${xNow.toFixed(1)}" y2="${Y1 + 20}" class="c-now-line"/>
      <text x="${nowLabelX.toFixed(1)}" y="${Y0 + 11}" text-anchor="${nowOnLeft ? 'end' : 'start'}" class="c-now-label">NOW</text>`;
  }

  const night = nightRects(nightBands, xOff, 20, Y1 + 22);
  const topTimes = timeTicks(xOff, 15);

  return `${clipDef}
    <g>${night}${grid}</g>
    ${topTimes}
    ${layers}
    ${nowMark}
    ${valueLabels}
    ${axisLabels}`;
}

export function buildTempTape({ width, days, showTemp, showHumid, unit }) {
  const W = Math.max(240, Math.round(width || 320));
  const inner = days.map((day, i) => `<g transform="translate(${(i * W).toFixed(1)} 0)">${buildTempDay({
    W,
    hours: day.hours,
    showTemp,
    showHumid,
    unit,
    nowOffsetHours: day.nowOffsetHours,
    uid: `temp-${i}`,
    nightBands: day.nightBands || [],
  })}</g>`).join('');

  return `<svg class="chart-svg" viewBox="0 0 ${W} ${TEMP_HEIGHT}" width="${W}" height="${TEMP_HEIGHT}" role="img" aria-label="Temperature and humidity tape with hourly data points, labels and night shading. Swipe sideways or use Prev day and Next day to move the tape."><g class="chart-tape">${inner}</g></svg>`;
}

/* ------------------------------------------------------------------ *
 *  Precipitation tape
 * ------------------------------------------------------------------ */

function buildPrecipDay({ W, hours, show, unit, nowOffsetHours, uid, nightBands }) {
  const H = PRECIP_HEIGHT;

  const X0 = 38;
  const X1 = W - 16;
  const Y0 = 28;
  const Y1 = H - 102;
  const PLOT_W = X1 - X0;
  const PH = Y1 - Y0;
  const xSlot = (i) => X0 + ((i + 0.5) / 24) * PLOT_W;
  const xOff = (off) => X0 + (off / 24) * PLOT_W;
  const hasNow = nowOffsetHours != null && nowOffsetHours >= 0 && nowOffsetHours <= 24;
  const xNow = hasNow ? xOff(nowOffsetHours) : null;

  /* Filter by type toggles. Height is the precipitation chance for the shown
     types; each hour's area is split among the types present, and each hour's
     QPF is split by the same type weights so every selected type gets a total. */
  const filtered = hours.map((h) => {
    if (!h) return { curve: 0, fracs: {}, parts: [], qpf: 0, typeQpf: {} };
    const types = (h.types || []).filter((t) => PRECIP_META[t.key] && t.weight > 0);
    const total = types.reduce((s, t) => s + t.weight, 0);
    const enabled = types.filter((t) => show[t.key]);
    const enabledTotal = enabled.reduce((s, t) => s + t.weight, 0);
    const share = total > 0 ? enabledTotal / total : 0;
    const curve = clamp((Number(h.pop) || 0) * share, 0, 100);
    const hourQpf = Math.max(0, Number(h.qpf) || 0);
    const fracs = {};
    const typeQpf = {};
    if (enabledTotal > 0) {
      for (const t of enabled) {
        fracs[t.key] = (fracs[t.key] || 0) + t.weight / enabledTotal;
        if (hourQpf > 0) typeQpf[t.key] = (typeQpf[t.key] || 0) + hourQpf * (t.weight / total);
      }
    }
    return {
      curve,
      fracs,
      parts: Object.entries(fracs).map(([key, frac]) => ({ key, frac })),
      qpf: hourQpf * share,
      typeQpf,
    };
  });

  const maxCurve = Math.max(0, ...filtered.map((f) => f.curve));
  const anyOn = ['rain', 'snow', 'thunder'].some((k) => show[k]);

  let message = '';
  if (!anyOn) message = 'Turn on Rain, Snow, or Thunder';
  else if (maxCurve <= 0.01) message = 'No precipitation in this window';
  const drawAreas = message === '';

  const yPct = (pct) => Y1 - (pct / 100) * PH;
  const barTop = Y1 + 7;
  const barHeight = 14;
  const barBottom = barTop + barHeight;
  const LABEL_ROWS = 3;
  const LABEL_ROW_STEP = 13;
  const labelRowY = (row) => barBottom + 14 + row * LABEL_ROW_STEP;
  const xLabelY = labelRowY(LABEL_ROWS - 1) + 16;

  let grid = '';
  for (const pct of [0, 25, 50, 75, 100]) {
    grid += `<line x1="${X0}" y1="${yPct(pct).toFixed(1)}" x2="${X1}" y2="${yPct(pct).toFixed(1)}" class="${pct === 0 ? 'c-grid-strong' : 'c-grid-h'}"/>`;
  }
  for (const off of [6, 12, 18]) {
    const x = xOff(off);
    grid += `<line x1="${x.toFixed(1)}" y1="${Y0}" x2="${x.toFixed(1)}" y2="${barBottom + 2}" class="c-grid-v"/>`;
  }

  const yLabels = [0, 50, 100]
    .map((pct) => `<text x="${X0 - 8}" y="${(yPct(pct) + 3.5).toFixed(1)}" text-anchor="end" class="c-axis">${pct}%</text>`)
    .join('');
  const xLabels = timeTicks(xOff, xLabelY);

  let areaMarkup = '';
  if (drawAreas) {
    const values = filtered.map((f) => f.curve);
    const evalCurve = monotoneSampler(values);
    const SAMPLES_PER_HOUR = 4;
    const steps = 24 * SAMPLES_PER_HOUR;
    const stack = Object.fromEntries(PRECIP_ORDER.map((key) => [key, []]));
    const topPts = [];

    for (let s = 0; s <= steps; s += 1) {
      const u = s / SAMPLES_PER_HOUR;
      const t = clamp(u - 0.5, 0, 23);
      const i0 = Math.floor(t);
      const fracT = t - i0;
      const i1 = Math.min(23, i0 + 1);
      const value = clamp(evalCurve(t), 0, 100);
      const x = X0 + (u / 24) * PLOT_W;
      const curveHeight = (value / 100) * PH;
      let cumulative = 0;

      for (const key of PRECIP_ORDER) {
        const f0 = filtered[i0]?.fracs[key] || 0;
        const f1 = filtered[i1]?.fracs[key] || 0;
        const share = f0 + (f1 - f0) * fracT;
        const thickness = curveHeight * share;
        const bottom = Y1 - cumulative;
        const top = bottom - thickness;
        stack[key].push({ x, top, bottom, thickness });
        cumulative += thickness;
      }
      topPts.push({ x, y: Y1 - curveHeight });
    }

    for (const key of PRECIP_ORDER) {
      const pts = stack[key];
      if (!pts.some((p) => p.thickness > 0.02)) continue;
      const topPath = pts.map((p, i) => `${i ? 'L' : 'M'}${p.x.toFixed(1)} ${p.top.toFixed(1)}`).join('');
      const bottomPath = [...pts].reverse().map((p, i) => `${i ? 'L' : 'M'}${p.x.toFixed(1)} ${p.bottom.toFixed(1)}`).join('');
      const d = `${topPath}${bottomPath.replace(/^M/, 'L')}Z`;
      areaMarkup += `<path d="${d}" fill="${PRECIP_META[key].color}" fill-opacity=".78"/>`;
    }

    const topLine = `<path d="${topPts.map((p, i) => `${i ? 'L' : 'M'}${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join('')}" fill="none" stroke="#1c3a56" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>`;
    const hourlyDots = filtered.map((f, i) => (hours[i] ? { x: xSlot(i), y: yPct(clamp(f.curve, 0, 100)) } : null));
    areaMarkup = areaMarkup + topLine + dotMarkup(hourlyDots, '#1c3a56', 3.1);
  }

  /* Hourly percentage labels above the curve (thinned on narrow screens). */
  let valueLabels = '';
  const stride = labelStride(PLOT_W);
  if (drawAreas) {
    for (let i = 0; i < 24; i += stride) {
      if (!hours[i]) continue;
      const y = yPct(clamp(filtered[i].curve, 0, 100)) - 11;
      valueLabels += `<text x="${xSlot(i).toFixed(1)}" y="${y.toFixed(1)}" text-anchor="middle" class="c-label" fill="#17324a">${Math.round(filtered[i].curve)}%</text>`;
    }
  }

  /* Group contiguous wet hours into events; keep a QPF total per selected type. */
  const events = [];
  let current = null;
  filtered.forEach((f, i) => {
    if (f.qpf > 0.0001) {
      if (!current) current = { start: i, end: i, qpf: 0, weights: {}, typeQpf: {} };
      current.end = i;
      current.qpf += f.qpf;
      for (const [key, amount] of Object.entries(f.typeQpf)) {
        current.typeQpf[key] = (current.typeQpf[key] || 0) + amount;
      }
      for (const part of f.parts) current.weights[part.key] = (current.weights[part.key] || 0) + f.curve * part.frac;
    } else if (current) {
      events.push(current);
      current = null;
    }
  });
  if (current) events.push(current);

  const barRects = events.map((event) => {
    const x1 = xOff(event.start) + 1.5;
    const x2 = Math.max(x1 + 5, xOff(event.end + 1) - 1.5);
    return { x1, x2, width: Math.max(5, x2 - x1) };
  });

  let barDefs = '';
  let bars = '';
  const barLabels = [];
  const CHAR_W = 5.8;
  const rowBoxes = Array.from({ length: LABEL_ROWS }, () => []);
  const insideLabelY = barTop + 10.7;
  const minLabelX = X0 - 2;
  const maxLabelX = W - 5;

  (drawAreas ? events : []).forEach((event, idx) => {
    if (event.qpf <= 0.0001) return;
    const { x1, x2, width: barW } = barRects[idx];
    const cx = (x1 + x2) / 2;
    const dominant = Object.entries(event.weights).sort((a, b) => b[1] - a[1])[0]?.[0] || 'rain';

    /* One total per selected precipitation type in this wet period. Amounts
       are the period's QPF apportioned by each hour's type weights. */
    let pieces = PRECIP_ORDER
      .map((key) => ({ key, q: event.typeQpf[key] || 0, meta: PRECIP_META[key] }))
      .filter((p) => p.q > 0.00005);
    if (!pieces.length) pieces = [{ key: dominant, q: event.qpf, meta: PRECIP_META[dominant] || PRECIP_META.rain }];

    const partTotal = pieces.reduce((sum, p) => sum + p.q, 0) || 1;
    const unitName = precipNumber(event.qpf, unit).unit;
    const counted = pieces.map((p) => ({ ...p, num: precipNumber(p.q, unit).num }));
    const fullLabel = counted.length === 1
      ? `${counted[0].meta.label} ${counted[0].num} ${unitName}`
      : `${counted.map((p) => `${p.meta.label} ${p.num}`).join(' · ')} ${unitName}`;
    const shortLabel = counted.length === 1
      ? `${counted[0].num} ${unitName}`
      : `${counted.map((p) => p.num).join(' · ')} ${unitName}`;
    const fullW = fullLabel.length * CHAR_W;
    const shortW = shortLabel.length * CHAR_W;

    if (counted.length > 1) {
      /* Multi-type bar: outer pill clipped around colored segments. */
      const clipId = `bar-clip-${uid}-${idx}`;
      barDefs += `<defs><clipPath id="${clipId}"><rect x="${x1.toFixed(1)}" y="${barTop}" width="${barW.toFixed(1)}" height="${barHeight}" rx="${barHeight / 2}"/></clipPath></defs>`;
      let segments = '';
      let cursor = x1;
      counted.forEach((p) => {
        const w = barW * (p.q / partTotal);
        segments += `<rect x="${cursor.toFixed(1)}" y="${barTop}" width="${(w + 0.3).toFixed(1)}" height="${barHeight}" fill="${p.meta.color}" fill-opacity=".58"/>`;
        cursor += w;
      });
      bars += `<g clip-path="url(#${clipId})">${segments}</g><rect data-bar="1" x="${x1.toFixed(1)}" y="${barTop}" width="${barW.toFixed(1)}" height="${barHeight}" rx="${barHeight / 2}" fill="none" stroke="rgba(23,50,74,.42)" stroke-width="1.1"/>`;
    } else {
      const meta = counted[0].meta;
      bars += `<rect data-bar="1" x="${x1.toFixed(1)}" y="${barTop}" width="${barW.toFixed(1)}" height="${barHeight}" rx="${barHeight / 2}" fill="${meta.color}" fill-opacity=".17" stroke="${meta.color}" stroke-opacity=".8" stroke-width="1.1"/>`;
    }

    /* Label placement, in order of preference:
         1. full label inside the bar (if it fits)
         2. full label on a row directly below the bars — centred under the bar
            (nudged in bounds) on the first available row, then tucked beside it
         3. short amount-only label inside the bar
         4. short amount-only label on a row below the bars
       This guarantees every bar gets a readable label, including multi-type bars. */
    const rowFree = (row, left, right) => rowBoxes[row].every((box) => right + 6 <= box.left || left >= box.right + 6);
    const tryInside = (text, width) => {
      if (barW >= width + 8) return { text, x: cx, anchor: 'middle', y: insideLabelY };
      return null;
    };
    const tryRow = (text, width) => {
      if (width <= maxLabelX - minLabelX) {
        for (let row = 0; row < LABEL_ROWS; row += 1) {
          const left = Math.max(minLabelX, Math.min(cx - width / 2, maxLabelX - width));
          if (rowFree(row, left, left + width)) {
            rowBoxes[row].push({ left, right: left + width });
            return { text, x: left + width / 2, anchor: 'middle', y: labelRowY(row) };
          }
        }
      }
      for (let row = 0; row < LABEL_ROWS; row += 1) {
        let left = x2 + 6;
        if (left >= minLabelX && left + width <= maxLabelX && rowFree(row, left, left + width)) {
          rowBoxes[row].push({ left, right: left + width });
          return { text, x: left, anchor: 'start', y: labelRowY(row) };
        }
        left = x1 - 6 - width;
        if (left >= minLabelX && left + width <= maxLabelX && rowFree(row, left, left + width)) {
          rowBoxes[row].push({ left, right: left + width });
          return { text, x: left + width, anchor: 'end', y: labelRowY(row) };
        }
      }
      return null;
    };

    const chosen = tryInside(fullLabel, fullW)
      || tryRow(fullLabel, fullW)
      || tryInside(shortLabel, shortW)
      || tryRow(shortLabel, shortW);

    if (chosen) {
      barLabels.push(`<text x="${chosen.x.toFixed(1)}" y="${chosen.y.toFixed(1)}" text-anchor="${chosen.anchor}" class="c-bar-label">${chosen.text}</text>`);
    }
  });

  let clipDef = '';
  let layers = '';
  if (drawAreas) {
    if (hasNow) {
      const clipId = `forecast-clip-precip-${uid}`;
      clipDef = `<defs><clipPath id="${clipId}"><rect x="${xNow.toFixed(1)}" y="0" width="${(W - xNow).toFixed(1)}" height="${H}"/></clipPath></defs>`;
      layers = `<g opacity=".42">${areaMarkup}</g><g clip-path="url(#${clipId})">${areaMarkup}</g>`;
    } else {
      layers = areaMarkup;
    }
  }

  const nowMark = hasNow
    ? `<line x1="${xNow.toFixed(1)}" y1="${Y0 - 6}" x2="${xNow.toFixed(1)}" y2="${barBottom + 2}" class="c-now-line"/>`
    : '';

  const note = message
    ? `<text x="${((X0 + X1) / 2).toFixed(1)}" y="${((Y0 + Y1) / 2 + 4).toFixed(1)}" text-anchor="middle" class="c-empty">${message}</text>`
    : '';

  const night = nightRects(nightBands, xOff, 8, barBottom + 3);

  return `${clipDef}${barDefs}
    <g>${night}${grid}</g>
    ${layers}
    ${nowMark}
    ${valueLabels}
    ${bars}
    ${barLabels.join('')}
    ${yLabels}
    ${xLabels}
    ${note}`;
}

export function buildPrecipTape({ width, days, show, unit }) {
  const W = Math.max(240, Math.round(width || 320));
  const inner = days.map((day, i) => `<g transform="translate(${(i * W).toFixed(1)} 0)">${buildPrecipDay({
    W,
    hours: day.hours,
    show,
    unit,
    nowOffsetHours: day.nowOffsetHours,
    uid: `precip-${i}`,
    nightBands: day.nightBands || [],
  })}</g>`).join('');

  return `<svg class="chart-svg" viewBox="0 0 ${W} ${PRECIP_HEIGHT}" width="${W}" height="${PRECIP_HEIGHT}" role="img" aria-label="Precipitation chance tape shaded by rain, snow, or thunder, with hourly data points, percentage labels and totals for each selected precipitation type. Swipe sideways or use Prev day and Next day to move the tape."><g class="chart-tape">${inner}</g></svg>`;
}
