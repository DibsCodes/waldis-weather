/* SVG forecast tapes for Waldi's Weather.
   Each chart is one continuous multi-day tape moving under a fixed viewing
   window. Y axes and horizontal gridlines stay fixed; curves, dots, labels,
   night bands, totals bars and time rulers slide together.

   - temperature + humidity: cubic Hermite curves, hourly dots, value labels, night shading
   - precipitation: type-shaded area, hourly dots/labels, per-type totals bars */

import {
  HUMID_COLOR,
  PRECIP_META,
  PRECIP_ORDER,
  TEMP_COLOR,
  displayTempF,
  formatHour12,
} from './nws.js?v=20261229j';

const TEMP_HEIGHT = 266;
const PRECIP_HEIGHT = 296;
const X_LEFT = 40;
const X_RIGHT_MARGIN = 42;
const MAX_RULER_OVERHANG = 28;
const TICK_LENGTH = 4;
const PAPER_STROKE = '#f7f2e8';

/* The app needs the same plot width to convert drag pixels into tape days. */
export const TAPE_MARGIN_TOTAL = X_LEFT + X_RIGHT_MARGIN;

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
  sleet: `<g transform="translate(0 -5)">${ICON_CLOUD}</g>
    <g stroke="#3E8FC4" stroke-width="2.8" stroke-linecap="round">
      <path d="M16 36.5l-2 7"/><path d="M33 36.5l-2 7"/>
    </g>
    ${snowflake(24, 41, 0.75)}`,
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
  sleet: 'Sleet',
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

/* Time ruler labels every 3 hours: 5 AM, 8 AM, 11 AM, 2 PM, … Compact
   single-letter suffixes keep the rhythm readable on very narrow phones. */
function rulerTimeLabel(hour, compact) {
  const text = formatHour12(hour);
  if (!compact) return text;
  return text.replace(' AM', 'a').replace(' PM', 'p');
}

function rulerLabels(totalHours, compact) {
  const labels = [];
  for (let h = 0; h <= totalHours; h += 3) {
    labels.push({ xTime: h, text: rulerTimeLabel((5 + h) % 24, compact) });
  }
  return labels;
}

const lerp = (a, b, t) => a + (b - a) * t;

/* Catmull-Rom spline through points (null breaks the line). It passes through
   every hourly dot with continuous tangents, giving rounder, more flowing
   curves than monotone Hermite. Control points are clamped to the plot so a
   swell can never spill into the ruler or outside the axes. */
function smoothPath(points, { yMin = -Infinity, yMax = Infinity, tension = 1 } = {}) {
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
      m[0] = tension * slope[0];
      m[n - 1] = tension * slope[n - 2];
      for (let i = 1; i < n - 1; i += 1) {
        const spanX = group[i + 1].x - group[i - 1].x;
        m[i] = spanX !== 0 ? tension * (group[i + 1].y - group[i - 1].y) / spanX : 0;
      }
      d += `M${group[0].x.toFixed(1)} ${group[0].y.toFixed(1)} `;
      for (let i = 0; i < n - 1; i += 1) {
        const c1x = group[i].x + dx[i] / 3;
        const c1y = clamp(group[i].y + (m[i] * dx[i]) / 3, yMin, yMax);
        const c2x = group[i + 1].x - dx[i] / 3;
        const c2y = clamp(group[i + 1].y - (m[i + 1] * dx[i]) / 3, yMin, yMax);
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

/* Catmull-Rom sampler over evenly spaced hourly values. */
function smoothSampler(values, { tension = 0.85, min = 0, max = 100 } = {}) {
  const n = values.length;
  if (n < 2) return () => clamp(values[0] ?? 0, min, max);
  const m = new Array(n).fill(0);
  m[0] = tension * (values[1] - values[0]);
  m[n - 1] = tension * (values[n - 1] - values[n - 2]);
  for (let i = 1; i < n - 1; i += 1) {
    m[i] = tension * 0.5 * (values[i + 1] - values[i - 1]);
  }
  return (t) => {
    const x = clamp(t, 0, n - 1);
    const i = Math.min(Math.floor(x), n - 2);
    const f = x - i;
    const f2 = f * f;
    const f3 = f2 * f;
    const y = (2 * f3 - 3 * f2 + 1) * values[i]
      + (f3 - 2 * f2 + f) * m[i]
      + (-2 * f3 + 3 * f2) * values[i + 1]
      + (f3 - f2) * m[i + 1];
    return clamp(y, min, max);
  };
}

/* Space value labels so neighbouring hours never collide (30px fits "100%"). */
function labelStride(plotW) {
  return Math.max(1, Math.ceil(30 / (plotW / 24)));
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

/* Value label beside a point; tries vertical slots and avoids labels already
   placed at the same x (temp + humidity can sit close together). */
function valueLabel({ x, y, text, color, prefer, minTop, maxBottom, placed, day }) {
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
  let chosen = null;
  let chosenBox = null;
  for (const off of candidates) {
    const box = boxFor(off);
    const collides = placed.some((p) => !(box.right <= p.left || box.left >= p.right || box.bottom <= p.top || box.top >= p.bottom));
    if (!collides) {
      chosen = off;
      chosenBox = box;
      break;
    }
  }
  // If even the alternate slots are crowded (very short screens), leave the
  // label out rather than drawing it over another number.
  if (chosen == null) return '';
  placed.push(chosenBox);
  return `<text data-day="${day}" x="${x.toFixed(1)}" y="${(y + chosen).toFixed(1)}" text-anchor="middle" class="c-label" fill="${color}">${text}</text>`;
}

function precipNumber(inches, unit) {
  const value = Math.max(0, Number(inches) || 0);
  if (unit === 'c') {
    const mm = value * 25.4;
    return { num: value > 0 && mm < 0.05 ? '<0.1' : mm.toFixed(1), unit: 'mm' };
  }
  return { num: value > 0 && value < 0.005 ? '<0.01' : value.toFixed(2), unit: 'in' };
}

/* Snow is depth (in / cm) wherever a depth is known, otherwise melted water. */
function amountParts(piece, unit) {
  if (piece.depth == null) {
    const water = precipNumber(piece.q, unit);
    return piece.key === 'snow' ? { num: water.num, unit: `${water.unit} water` } : water;
  }
  const value = unit === 'c' ? piece.depth * 2.54 : piece.depth;
  return { num: value > 0.0005 && value < 0.05 ? '<0.1' : value.toFixed(1), unit: unit === 'c' ? 'cm' : 'in' };
}

/* Keep a centered label inside the day window it belongs to. Without this,
   a label for the next day's first hour could poke into the viewing window at
   rest, and the active day's edge labels would be clipped. */
function clampDayLabelX(rawX, text, u, dayStartX, plotW) {
  const day = Math.floor(u / 24);
  const slot = u % 24;
  const half = Math.max(18, text.length * 6.3) / 2 + 1.5;
  let x = rawX;
  if (slot === 0) x = Math.max(x, dayStartX(day) + 2 + half);
  if (slot === 23) x = Math.min(x, dayStartX(day + 1) - 2 - half);
  return x;
}

/* ------------------------------------------------------------------ *
 *  Temperature + humidity tape
 * ------------------------------------------------------------------ */

export function buildTempTape({ width, days, showTemp, showHumid, unit, height }) {
  const W = Math.max(240, Math.round(width || 320));
  const H = Math.max(108, Math.round(height || TEMP_HEIGHT));
  const fit = clamp((H - 112) / (TEMP_HEIGHT - 112), 0, 1);
  const X0 = X_LEFT;
  const X1 = W - X_RIGHT_MARGIN;
  const PLOT_W = X1 - X0;
  const slotW = PLOT_W / 24;
  const N = days.length;
  const totalHours = N * 24;
  const Y0 = Math.round(lerp(32, 42, fit));
  const Y1 = H - Math.round(lerp(16, 26, fit));
  const PH = Y1 - Y0;
  const xTime = (t) => X0 + t * slotW;
  const xHour = (u) => X0 + (u + 0.5) * slotW;
  const dayStartX = (d) => X0 + d * PLOT_W;
  const tapeEndX = xTime(totalHours);
  const spacing3 = slotW * 3;
  const compactRuler = spacing3 < 34;
  const rulerOverhang = Math.min(MAX_RULER_OVERHANG, spacing3 / 2);

  const hourAt = (u) => {
    const day = days[Math.floor(u / 24)];
    return day && day.hours ? day.hours[u % 24] || null : null;
  };

  /* One temperature scale for the whole tape keeps the left axis fixed while
     the tape slides. Humidity always uses 0–100% on the right. */
  const tempVals = new Array(totalHours).fill(null);
  const humVals = new Array(totalHours).fill(null);
  for (let u = 0; u < totalHours; u += 1) {
    const h = hourAt(u);
    if (showTemp && h && h.tempF != null) tempVals[u] = Math.round(displayTempF(h.tempF, unit));
    if (showHumid && h && h.rh != null) humVals[u] = Math.round(h.rh);
  }
  const validTemp = tempVals.filter((v) => v != null && Number.isFinite(v));
  const validHum = humVals.filter((v) => v != null && Number.isFinite(v));
  const useTemp = showTemp && validTemp.length > 0;
  const useHumid = showHumid && validHum.length > 0;

  const tempScale = useTemp ? niceScale(validTemp, { padding: 0.18, target: 4 }) : null;
  const yTemp = (v) => Y1 - ((v - tempScale.min) / (tempScale.max - tempScale.min)) * PH;
  const yHum = (v) => Y1 - (v / 100) * PH;

  /* ----- Fixed layer: horizontal gridlines + left/right y axes ----- */
  let fixed = '';
  if (useTemp) {
    for (const tick of tempScale.ticks) {
      const y = yTemp(tick);
      if (y < Y0 - 1 || y > Y1 + 1) continue;
      fixed += `<line x1="${X0}" y1="${y.toFixed(1)}" x2="${X1}" y2="${y.toFixed(1)}" class="c-grid-h"/>`;
      fixed += `<text x="${X0 - 8}" y="${(y + 3.5).toFixed(1)}" text-anchor="end" class="c-axis">${fmtTick(tick)}°</text>`;
    }
  } else if (useHumid) {
    for (const pct of [0, 25, 50, 75, 100]) {
      fixed += `<line x1="${X0}" y1="${yHum(pct).toFixed(1)}" x2="${X1}" y2="${yHum(pct).toFixed(1)}" class="${pct === 0 ? 'c-grid-strong' : 'c-grid-h'}"/>`;
    }
  }
  if (useHumid) {
    for (const pct of [0, 50, 100]) {
      fixed += `<text x="${X1 + 8}" y="${(yHum(pct) + 3.5).toFixed(1)}" text-anchor="start" class="c-axis">${pct}%</text>`;
    }
  }

  /* ----- Tape layer: connected across every day boundary ----- */
  let night = '';
  days.forEach((day, d) => {
    for (const [start, end] of day.nightBands || []) {
      const a = clamp(Number(start), 0, 24);
      const b = clamp(Number(end), 0, 24);
      if (!(b > a)) continue;
      const x1 = xTime(24 * d + a);
      const x2 = xTime(24 * d + b);
      if (x2 - x1 < 0.5) continue;
      night += `<rect x="${x1.toFixed(1)}" y="20" width="${(x2 - x1 + 0.3).toFixed(1)}" height="${H - 4 - 20}" fill="#17324a" fill-opacity=".075"/>`;
    }
  });

  let vgrid = '';
  let ticks = '';
  for (let h = 0; h <= totalHours; h += 1) {
    const x = xTime(h);
    const xf = x.toFixed(1);
    const major = h % 6 === 0;
    vgrid += `<line x1="${xf}" y1="${Y0}" x2="${xf}" y2="${Y1}" class="${major ? 'c-grid-v' : 'c-grid-v c-grid-v--hour'}"/>`;
    ticks += `<line x1="${xf}" y1="${(Y0 - TICK_LENGTH).toFixed(1)}" x2="${xf}" y2="${Y0}" class="c-tick"/>`
      + `<line x1="${xf}" y1="${Y1}" x2="${xf}" y2="${(Y1 + TICK_LENGTH).toFixed(1)}" class="c-tick"/>`;
  }

  const tempPts = tempVals.map((v, u) => (v == null ? null : { x: xHour(u), y: yTemp(v) }));
  const humPts = humVals.map((v, u) => (v == null ? null : { x: xHour(u), y: yHum(v) }));
  let draw = '';
  if (useTemp) {
    draw += `<path d="${smoothPath(tempPts, { yMin: Y0, yMax: Y1 })}" fill="none" stroke="${TEMP_COLOR}" stroke-width="2.7" stroke-linecap="round" stroke-linejoin="round"/>`;
    draw += dotMarkup(tempPts, TEMP_COLOR);
  }
  if (useHumid) {
    draw += `<path d="${smoothPath(humPts, { yMin: Y0, yMax: Y1 })}" fill="none" stroke="${HUMID_COLOR}" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/>`;
    draw += dotMarkup(humPts, HUMID_COLOR);
  }

  /* NOW only exists on today's segment (normally day 0). */
  let nowDay = -1;
  let nowOffset = null;
  days.forEach((day, d) => {
    if (day.nowOffsetHours != null) {
      nowDay = d;
      nowOffset = day.nowOffsetHours;
    }
  });
  const hasSeries = useTemp || useHumid;
  const hasNow = nowDay >= 0 && hasSeries;
  const nowX = hasNow ? xTime(nowDay * 24 + nowOffset) : null;

  let futureClip = '';
  let layers = draw;
  let nowMark = '';
  if (hasNow) {
    futureClip = `<clipPath id="temp-future-clip"><rect x="${nowX.toFixed(1)}" y="0" width="${(tapeEndX - nowX + 2).toFixed(1)}" height="${H}"/></clipPath>`;
    layers = `<g opacity=".38">${draw}</g><g clip-path="url(#temp-future-clip)">${draw}</g>`;
    const nowOnLeft = nowX > dayStartX(nowDay + 1) - 34;
    const nowLabelX = nowX + (nowOnLeft ? -5 : 5);
    nowMark = `<line x1="${nowX.toFixed(1)}" y1="${Y0 - 8}" x2="${nowX.toFixed(1)}" y2="${H - 6}" class="c-now-line"/>
      <text data-day="${nowDay}" x="${nowLabelX.toFixed(1)}" y="${Y0 + 11}" text-anchor="${nowOnLeft ? 'end' : 'start'}" class="c-now-label">NOW</text>`;
  }
  const nowObstacle = hasNow
    ? (() => {
        const onLeft = nowX > dayStartX(nowDay + 1) - 34;
        const lx = nowX + (onLeft ? -5 : 5);
        return { left: lx + (onLeft ? -27 : -2), right: lx + (onLeft ? 2 : 27), top: Y0 + 1, bottom: Y0 + 15 };
      })()
    : null;

  const stride = labelStride(PLOT_W);
  let valueLabels = '';
  if (hasSeries) {
    let placedDay = -1;
    let placed = [];
    for (let u = 0; u < totalHours; u += stride) {
      if (!hourAt(u)) continue;
      const d = Math.floor(u / 24);
      if (d !== placedDay) {
        placedDay = d;
        placed = nowObstacle && d === nowDay ? [{ ...nowObstacle }] : [];
      }
      if (useTemp && tempVals[u] != null) {
        const text = `${tempVals[u]}°`;
        const x = clampDayLabelX(xHour(u), text, u, dayStartX, PLOT_W);
        valueLabels += valueLabel({
          x, y: yTemp(tempVals[u]), text, color: TEMP_COLOR, prefer: 'above',
          minTop: 21, maxBottom: H - 4, placed, day: d,
        });
      }
      if (useHumid && humVals[u] != null) {
        const text = `${humVals[u]}%`;
        const x = clampDayLabelX(xHour(u), text, u, dayStartX, PLOT_W);
        valueLabels += valueLabel({
          x, y: yHum(humVals[u]), text, color: HUMID_COLOR, prefer: 'below',
          minTop: 21, maxBottom: H - 4, placed, day: d,
        });
      }
    }
  }

  /* A message on the tape for every segment that has nothing to plot. */
  let messages = '';
  for (let d = 0; d < N; d += 1) {
    const dayHasData = days[d].hours.some((h) => h && ((showTemp && h.tempF != null) || (showHumid && h.rh != null)));
    if (!dayHasData) {
      const msg = !showTemp && !showHumid ? 'Turn on Temp or Humidity' : 'No data for this window';
      messages += `<text data-day="${d}" x="${(dayStartX(d) + PLOT_W / 2).toFixed(1)}" y="${((Y0 + Y1) / 2).toFixed(1)}" text-anchor="middle" class="c-empty">${msg}</text>`;
    }
  }

  let ruler = '';
  for (const label of rulerLabels(totalHours, compactRuler)) {
    ruler += `<text x="${xTime(label.xTime).toFixed(1)}" y="15" text-anchor="middle" class="c-axis">${label.text}</text>`;
  }

  const svg = `<svg class="chart-svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="Temperature and humidity forecast tape with hourly data points, labels and night shading. Swipe sideways or use Prev day and Next day to move the tape.">
    <defs>
      <clipPath id="temp-plot-clip"><rect x="${X0}" y="0" width="${PLOT_W}" height="${H}"/></clipPath>
      <clipPath id="temp-ruler-clip"><rect x="${(X0 - rulerOverhang).toFixed(1)}" y="0" width="${(PLOT_W + 2 * rulerOverhang).toFixed(1)}" height="25"/></clipPath>
      ${futureClip}
    </defs>
    <g class="chart-fixed">${fixed}</g>
    <g clip-path="url(#temp-plot-clip)">
      <g class="chart-tape">${night}${vgrid}${ticks}${layers}${nowMark}${valueLabels}${messages}</g>
    </g>
    <g clip-path="url(#temp-ruler-clip)">
      <g class="chart-tape-ruler">${ruler}</g>
    </g>
  </svg>`;
  return { svg, plotWidth: PLOT_W };
}

/* ------------------------------------------------------------------ *
 *  Precipitation tape
 * ------------------------------------------------------------------ */

export function buildPrecipTape({ width, days, show, unit, height }) {
  const W = Math.max(240, Math.round(width || 320));
  const H = Math.max(140, Math.round(height || PRECIP_HEIGHT));
  const fit = clamp((H - 148) / (PRECIP_HEIGHT - 148), 0, 1);
  const X0 = X_LEFT;
  const X1 = W - X_RIGHT_MARGIN;
  const PLOT_W = X1 - X0;
  const slotW = PLOT_W / 24;
  const N = days.length;
  const totalHours = N * 24;
  const Y0 = Math.round(lerp(24, 28, fit));
  const LABEL_ROWS = 3;
  const LABEL_ROW_STEP = lerp(12, 13, fit);
  const barTopGap = lerp(5, 7, fit);
  const barHeight = 14;
  const rowGap = lerp(9, 14, fit);
  const xLabelGap = lerp(17, 24, fit);
  const bottomMargin = lerp(7, 17, fit);
  const bottomArea = barTopGap + barHeight + rowGap + (LABEL_ROWS - 1) * LABEL_ROW_STEP + xLabelGap + bottomMargin;
  const Y1 = H - bottomArea;
  const PH = Y1 - Y0;
  const barTop = Y1 + barTopGap;
  const barBottom = barTop + barHeight;
  const labelRowY = (row) => barBottom + rowGap + row * LABEL_ROW_STEP;
  const xLabelY = labelRowY(LABEL_ROWS - 1) + xLabelGap;
  const xTime = (t) => X0 + t * slotW;
  const xHour = (u) => X0 + (u + 0.5) * slotW;
  const dayStartX = (d) => X0 + d * PLOT_W;
  const tapeEndX = xTime(totalHours);
  const spacing3 = slotW * 3;
  const compactRuler = spacing3 < 34;
  const rulerOverhang = Math.min(MAX_RULER_OVERHANG, spacing3 / 2);
  const yPct = (pct) => Y1 - (pct / 100) * PH;

  const hourAt = (u) => {
    const day = days[Math.floor(u / 24)];
    return day && day.hours ? day.hours[u % 24] || null : null;
  };

  /* Filter the whole tape by type toggles. Height is precipitation chance for
     the shown types; each hour's area and QPF are split by type weights. */
  const untoggled = Boolean(show.rain || show.snow);
  const shown = { ...show, sleet: untoggled, other: untoggled };
  const filtered = [];
  for (let u = 0; u < totalHours; u += 1) {
    const h = hourAt(u);
    if (!h) {
      filtered.push({ curve: 0, fracs: {}, parts: [], qpf: 0, typeQpf: {} });
      continue;
    }
    const types = (h.types || []).filter((t) => PRECIP_META[t.key] && t.weight > 0);
    const total = types.reduce((s, t) => s + t.weight, 0);
    const enabled = types.filter((t) => shown[t.key]);
    const enabledTotal = enabled.reduce((s, t) => s + t.weight, 0);
    const share = total > 0 ? enabledTotal / total : 0;
    const curve = clamp((Number(h.pop) || 0) * share, 0, 100);
    // Hours without a named type draw their chance but stay out of the typed totals.
    const hourQpf = types.some((t) => t.key === 'other') ? 0 : Math.max(0, Number(h.qpf) || 0);
    const fracs = {};
    const typeQpf = {};
    if (enabledTotal > 0) {
      for (const t of enabled) {
        fracs[t.key] = (fracs[t.key] || 0) + t.weight / enabledTotal;
        if (hourQpf > 0) typeQpf[t.key] = (typeQpf[t.key] || 0) + hourQpf * (t.weight / total);
      }
    }
    filtered.push({
      curve,
      fracs,
      parts: Object.entries(fracs).map(([key, frac]) => ({ key, frac })),
      qpf: hourQpf * share,
      typeQpf,
      // Undefined when the hour has no snow to measure.
      snow: show.snow && (typeQpf.snow > 0 || h.snowIn > 0.0005) ? h.snowIn ?? null : undefined,
    });
  }

  const anyOn = ['rain', 'snow', 'thunder'].some((k) => show[k]);
  const dayMax = Array.from({ length: N }, (_, d) => {
    let max = 0;
    for (let s = 0; s < 24; s += 1) max = Math.max(max, filtered[24 * d + s].curve);
    return max;
  });

  let nowDay = -1;
  let nowOffset = null;
  days.forEach((day, d) => {
    if (day.nowOffsetHours != null) {
      nowDay = d;
      nowOffset = day.nowOffsetHours;
    }
  });
  const hasNow = anyOn && nowDay >= 0;
  const nowX = hasNow ? xTime(nowDay * 24 + nowOffset) : null;

  /* ----- Fixed layer: horizontal gridlines + percent y axis ----- */
  let fixed = '';
  for (const pct of [0, 25, 50, 75, 100]) {
    fixed += `<line x1="${X0}" y1="${yPct(pct).toFixed(1)}" x2="${X1}" y2="${yPct(pct).toFixed(1)}" class="${pct === 0 ? 'c-grid-strong' : 'c-grid-h'}"/>`;
  }
  for (const pct of [0, 50, 100]) {
    fixed += `<text x="${X0 - 8}" y="${(yPct(pct) + 3.5).toFixed(1)}" text-anchor="end" class="c-axis">${pct}%</text>`;
  }

  /* ----- Tape layer: continuous across every day boundary ----- */
  let night = '';
  days.forEach((day, d) => {
    for (const [start, end] of day.nightBands || []) {
      const a = clamp(Number(start), 0, 24);
      const b = clamp(Number(end), 0, 24);
      if (!(b > a)) continue;
      const x1 = xTime(24 * d + a);
      const x2 = xTime(24 * d + b);
      if (x2 - x1 < 0.5) continue;
      night += `<rect x="${x1.toFixed(1)}" y="8" width="${(x2 - x1 + 0.3).toFixed(1)}" height="${barBottom + 3 - 8}" fill="#17324a" fill-opacity=".075"/>`;
    }
  });

  let vgrid = '';
  let ticks = '';
  for (let h = 0; h <= totalHours; h += 1) {
    const x = xTime(h);
    const xf = x.toFixed(1);
    const major = h % 6 === 0;
    vgrid += `<line x1="${xf}" y1="${Y0}" x2="${xf}" y2="${Y1}" class="${major ? 'c-grid-v' : 'c-grid-v c-grid-v--hour'}"/>`;
    ticks += `<line x1="${xf}" y1="${(Y0 - TICK_LENGTH).toFixed(1)}" x2="${xf}" y2="${Y0}" class="c-tick"/>`
      + `<line x1="${xf}" y1="${Y1}" x2="${xf}" y2="${(Y1 + TICK_LENGTH).toFixed(1)}" class="c-tick"/>`;
  }

  let areaMarkup = '';
  if (anyOn) {
    const values = filtered.map((f) => f.curve);
    const evalCurve = smoothSampler(values, { tension: 0.7, min: 0, max: 100 });
    const SAMPLES_PER_HOUR = 8;
    const steps = totalHours * SAMPLES_PER_HOUR;
    const stack = Object.fromEntries(PRECIP_ORDER.map((key) => [key, []]));
    const topPts = [];

    for (let s = 0; s <= steps; s += 1) {
      const tHours = s / SAMPLES_PER_HOUR;
      const t = clamp(tHours - 0.5, 0, totalHours - 1);
      const i0 = Math.floor(t);
      const fracT = t - i0;
      const i1 = Math.min(totalHours - 1, i0 + 1);
      const value = clamp(evalCurve(t), 0, 100);
      const x = X0 + tHours * slotW;
      const curveHeight = (value / 100) * PH;
      const rawShares = PRECIP_ORDER.map((key) => {
        const f0 = filtered[i0]?.fracs[key] || 0;
        const f1 = filtered[i1]?.fracs[key] || 0;
        return f0 + (f1 - f0) * fracT;
      });
      const shareTotal = rawShares.reduce((sum, share) => sum + share, 0);
      let cumulative = 0;

      PRECIP_ORDER.forEach((key, idx) => {
        const share = shareTotal > 0 ? rawShares[idx] / shareTotal : 0;
        const thickness = curveHeight * share;
        const bottom = Y1 - cumulative;
        const top = bottom - thickness;
        stack[key].push({ x, top, bottom, thickness });
        cumulative += thickness;
      });
      topPts.push({ x, y: Y1 - curveHeight });
    }

    for (const key of PRECIP_ORDER) {
      const pts = stack[key];
      if (!pts.some((p) => p.thickness > 0.02)) continue;
      const topPath = pts.map((p, i) => `${i ? 'L' : 'M'}${p.x.toFixed(1)} ${p.top.toFixed(1)}`).join('');
      const bottomPath = [...pts].reverse().map((p, i) => `${i ? 'L' : 'M'}${p.x.toFixed(1)} ${p.bottom.toFixed(1)}`).join('');
      areaMarkup += `<path d="${topPath}${bottomPath.replace(/^M/, 'L')}Z" fill="${PRECIP_META[key].color}" fill-opacity=".78"/>`;
    }

    const topLine = `<path d="${topPts.map((p, i) => `${i ? 'L' : 'M'}${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join('')}" fill="none" stroke="#1c3a56" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>`;
    const hourlyDots = filtered.map((f, u) => (hourAt(u) ? { x: xHour(u), y: yPct(clamp(f.curve, 0, 100)) } : null));
    areaMarkup = areaMarkup + topLine + dotMarkup(hourlyDots, '#1c3a56', 3.1);
  }

  let futureClip = '';
  let layers = areaMarkup;
  let nowMark = '';
  if (hasNow) {
    futureClip = `<clipPath id="precip-future-clip"><rect x="${nowX.toFixed(1)}" y="0" width="${(tapeEndX - nowX + 2).toFixed(1)}" height="${H}"/></clipPath>`;
    layers = `<g opacity=".42">${areaMarkup}</g><g clip-path="url(#precip-future-clip)">${areaMarkup}</g>`;
    nowMark = `<line x1="${nowX.toFixed(1)}" y1="${Y0 - 6}" x2="${nowX.toFixed(1)}" y2="${barBottom + 2}" class="c-now-line"/>`;
  }

  /* Hourly percentage labels (thinned on narrow screens, skipped on dry days). */
  const stride = labelStride(PLOT_W);
  let valueLabels = '';
  if (anyOn) {
    for (let u = 0; u < totalHours; u += stride) {
      if (!hourAt(u)) continue;
      const d = Math.floor(u / 24);
      if (dayMax[d] <= 0.01) continue;
      const text = `${Math.round(filtered[u].curve)}%`;
      const x = clampDayLabelX(xHour(u), text, u, dayStartX, PLOT_W);
      const y = yPct(clamp(filtered[u].curve, 0, 100)) - 11;
      valueLabels += `<text data-day="${d}" x="${x.toFixed(1)}" y="${y.toFixed(1)}" text-anchor="middle" class="c-label" fill="#17324a">${text}</text>`;
    }
  }

  /* Totals bars: grouped within each 5 AM → 5 AM segment so labels stay
     readable inside a viewing window, but positioned in absolute tape
     coordinates so they slide continuously. */
  const CHAR_W = 5.8;
  const insideLabelY = barTop + barHeight / 2 + 3.6;
  let barDefs = '';
  let bars = '';
  let barLabels = '';

  for (let d = 0; d < N; d += 1) {
    const events = [];
    let current = null;
    for (let s = 0; s < 24; s += 1) {
      const f = filtered[24 * d + s];
      if (f.qpf > 0.0001 || f.snow > 0) {
        // Never add snow depth and melted water together: start a new bar instead.
        if (current && f.snow !== undefined && current.snow !== undefined && (f.snow === null) !== (current.snow === null)) {
          events.push(current);
          current = null;
        }
        if (!current) current = { start: s, end: s, qpf: 0, weights: {}, typeQpf: {}, snow: undefined };
        if (f.snow !== undefined) current.snow = f.snow === null ? null : (current.snow || 0) + f.snow;
        current.end = s;
        current.qpf += f.qpf;
        for (const [key, amount] of Object.entries(f.typeQpf)) {
          current.typeQpf[key] = (current.typeQpf[key] || 0) + amount;
        }
        for (const part of f.parts) current.weights[part.key] = (current.weights[part.key] || 0) + f.curve * part.frac;
      } else if (current) {
        events.push(current);
        current = null;
      }
    }
    if (current) events.push(current);
    if (!events.length) continue;

    const barRects = events.map((event) => {
      const x1 = xTime(24 * d + event.start) + 1.5;
      const x2 = Math.max(x1 + 5, xTime(24 * d + event.end + 1) - 1.5);
      return { x1, x2, width: Math.max(5, x2 - x1) };
    });

    const rowBoxes = Array.from({ length: LABEL_ROWS }, () => []);
    const minLabelX = dayStartX(d) + 2;
    const maxLabelX = dayStartX(d + 1) - 2;

    events.forEach((event, idx) => {
      const { x1, x2, width: barW } = barRects[idx];
      const cx = (x1 + x2) / 2;
      const dominant = Object.entries(event.weights).sort((a, b) => b[1] - a[1])[0]?.[0] || 'rain';

      let pieces = PRECIP_ORDER
        .map((key) => ({ key, q: event.typeQpf[key] || 0, depth: key === 'snow' ? event.snow ?? null : null, meta: PRECIP_META[key] }))
        .filter((p) => p.q > 0.00005 || p.depth > 0);
      if (!pieces.length) pieces = [{ key: dominant, q: event.qpf, depth: null, meta: PRECIP_META[dominant] || PRECIP_META.rain }];

      const partTotal = pieces.reduce((sum, p) => sum + p.q, 0) || 1;
      const counted = pieces.map((p) => ({ ...p, ...amountParts(p, unit) }));
      // One shared unit goes at the end; differing units are spelled out per type.
      const sameUnit = counted.every((p) => p.unit === counted[0].unit);
      const amounts = (named) => counted
        .map((p) => `${named ? `${p.meta.label} ` : ''}${p.num}${sameUnit ? '' : ` ${p.unit}`}`)
        .join(' · ') + (sameUnit ? ` ${counted[0].unit}` : '');
      const fullLabel = amounts(true);
      const shortLabel = amounts(false);
      const fullW = fullLabel.length * CHAR_W;
      const shortW = shortLabel.length * CHAR_W;

      if (counted.length > 1) {
        const clipId = `bar-clip-${d}-${idx}`;
        barDefs += `<clipPath id="${clipId}"><rect x="${x1.toFixed(1)}" y="${barTop}" width="${barW.toFixed(1)}" height="${barHeight}" rx="${barHeight / 2}"/></clipPath>`;
        let segments = '';
        let cursor = x1;
        counted.forEach((p) => {
          const w = barW * (p.q / partTotal);
          segments += `<rect x="${cursor.toFixed(1)}" y="${barTop}" width="${(w + 0.3).toFixed(1)}" height="${barHeight}" fill="${p.meta.color}" fill-opacity=".58"/>`;
          cursor += w;
        });
        bars += `<g clip-path="url(#${clipId})">${segments}</g><rect data-bar="1" data-day="${d}" x="${x1.toFixed(1)}" y="${barTop}" width="${barW.toFixed(1)}" height="${barHeight}" rx="${barHeight / 2}" fill="none" stroke="rgba(23,50,74,.42)" stroke-width="1.1"/>`;
      } else {
        const meta = counted[0].meta;
        bars += `<rect data-bar="1" data-day="${d}" x="${x1.toFixed(1)}" y="${barTop}" width="${barW.toFixed(1)}" height="${barHeight}" rx="${barHeight / 2}" fill="${meta.color}" fill-opacity=".17" stroke="${meta.color}" stroke-opacity=".8" stroke-width="1.1"/>`;
      }

      const rowFree = (row, left, right) => rowBoxes[row].every((box) => right + 6 <= box.left || left >= box.right + 6);
      const tryInside = (text, width) => (barW >= width + 8 ? { text, x: cx, anchor: 'middle', y: insideLabelY } : null);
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
        barLabels += `<text data-day="${d}" x="${chosen.x.toFixed(1)}" y="${chosen.y.toFixed(1)}" text-anchor="${chosen.anchor}" class="c-bar-label">${chosen.text}</text>`;
      }
    });
  }

  /* A message in the middle of each dry or disabled segment. */
  let messages = '';
  for (let d = 0; d < N; d += 1) {
    const msg = !anyOn ? 'Turn on Rain, Snow, or Thunder' : dayMax[d] <= 0.01 ? 'No precipitation in this window' : '';
    if (msg) {
      messages += `<text data-day="${d}" x="${(dayStartX(d) + PLOT_W / 2).toFixed(1)}" y="${((Y0 + Y1) / 2 + 4).toFixed(1)}" text-anchor="middle" class="c-empty">${msg}</text>`;
    }
  }

  let ruler = '';
  for (const label of rulerLabels(totalHours, compactRuler)) {
    ruler += `<text x="${xTime(label.xTime).toFixed(1)}" y="${xLabelY}" text-anchor="middle" class="c-axis">${label.text}</text>`;
  }

  /* Hour ticks right above the bottom time labels, longer at the labelled hours. */
  const rulerTop = xLabelY - 16;
  let rulerTicks = `<line x1="${X0}" y1="${rulerTop.toFixed(1)}" x2="${tapeEndX.toFixed(1)}" y2="${rulerTop.toFixed(1)}" class="c-ruler"/>`;
  for (let h = 0; h <= totalHours; h += 1) {
    const x = xTime(h).toFixed(1);
    rulerTicks += `<line x1="${x}" y1="${rulerTop.toFixed(1)}" x2="${x}" y2="${(rulerTop + (h % 3 ? 3 : 5.5)).toFixed(1)}" class="c-ruler"/>`;
  }

  const svg = `<svg class="chart-svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="Precipitation chance forecast tape shaded by rain, snow, or thunder, with hourly data points, percentage labels and totals for each selected precipitation type. Swipe sideways or use Prev day and Next day to move the tape.">
    <defs>
      <clipPath id="precip-plot-clip"><rect x="${X0}" y="0" width="${PLOT_W}" height="${H}"/></clipPath>
      <clipPath id="precip-ruler-clip"><rect x="${(X0 - rulerOverhang).toFixed(1)}" y="${(xLabelY - 18).toFixed(1)}" width="${(PLOT_W + 2 * rulerOverhang).toFixed(1)}" height="${(H - (xLabelY - 18)).toFixed(1)}"/></clipPath>
      ${futureClip}
      ${barDefs}
    </defs>
    <g class="chart-fixed">${fixed}</g>
    <g clip-path="url(#precip-plot-clip)">
      <g class="chart-tape">${night}${vgrid}${ticks}${layers}${nowMark}${valueLabels}${messages}${bars}${barLabels}${rulerTicks}</g>
    </g>
    <g clip-path="url(#precip-ruler-clip)">
      <g class="chart-tape-ruler">${ruler}</g>
    </g>
  </svg>`;
  return { svg, plotWidth: PLOT_W };
}
