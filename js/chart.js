/* SVG charts for Waldi's Weather:
   - temperature + humidity lines
   - precipitation chance area, shaded by type, with precipitation-total bars underneath */

import {
  HUMID_COLOR,
  PRECIP_META,
  PRECIP_ORDER,
  TEMP_COLOR,
  displayTempF,
  formatHour12,
  formatPrecip,
} from './nws.js';

const TEMP_HEIGHT = 216;
const PRECIP_HEIGHT = 236;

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
 *  Small geometry helpers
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
  const rounded = Math.round(value * 10) / 10;
  return Number.isInteger(rounded) ? String(rounded) : String(rounded);
}

/* Monotone cubic path through points (null creates a gap). No overshoot. */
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

/* Monotone sampler over evenly spaced values [v0..v(n-1)] at x = 0..n-1. */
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

function emptyChartSvg(width, height, message, ariaLabel) {
  const W = Math.max(240, Math.round(width || 320));
  return `<svg class="chart-svg" viewBox="0 0 ${W} ${height}" width="${W}" height="${height}" role="img" aria-label="${ariaLabel}">
    <line x1="16" y1="${height - 16}" x2="${W - 16}" y2="${height - 16}" class="c-grid-strong"/>
    <text x="${W / 2}" y="${height / 2}" text-anchor="middle" class="c-empty">${message}</text>
  </svg>`;
}

function escapeAttr(value) {
  return String(value ?? '').replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
}

/* ------------------------------------------------------------------ *
 *  Temperature + humidity chart
 * ------------------------------------------------------------------ */

export function buildTempChart({ width, hours, showTemp, showHumid, unit, nowOffsetHours = null, uid = '0', dateLabel = '' }) {
  const W = Math.max(240, Math.round(width || 320));
  const H = TEMP_HEIGHT;
  const ariaLabel = escapeAttr(`Temperature and humidity from 5 AM to 5 AM${dateLabel ? `, ${dateLabel}` : ''}`);

  const tempVals = hours.map((h) => (showTemp && h && h.tempF != null ? Math.round(displayTempF(h.tempF, unit)) : null));
  const humVals = hours.map((h) => (showHumid && h && h.rh != null ? Math.round(h.rh) : null));
  const validTemp = tempVals.filter((v) => v != null && Number.isFinite(v));
  const validHum = humVals.filter((v) => v != null && Number.isFinite(v));
  const useTemp = showTemp && validTemp.length > 0;
  const useHumid = showHumid && validHum.length > 0;

  if (!useTemp && !useHumid) {
    const message = showTemp || showHumid ? 'No data for this window' : 'Turn on Temp or Humid';
    return emptyChartSvg(W, H, message, ariaLabel);
  }

  const X0 = 38;
  const X1 = W - (useHumid ? 38 : 14);
  const Y0 = 16;
  const Y1 = H - 14;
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
  let labels = '';

  if (useTemp) {
    for (const tick of tempScale.ticks) {
      const y = yTemp(tick);
      if (y < Y0 - 1 || y > Y1 + 1) continue;
      grid += `<line x1="${X0}" y1="${y.toFixed(1)}" x2="${X1}" y2="${y.toFixed(1)}" class="c-grid-h"/>`;
      labels += `<text x="${X0 - 8}" y="${(y + 3.5).toFixed(1)}" text-anchor="end" class="c-axis">${fmtTick(tick)}°</text>`;
    }
  } else {
    for (const pct of [0, 25, 50, 75, 100]) {
      grid += `<line x1="${X0}" y1="${yHum(pct).toFixed(1)}" x2="${X1}" y2="${yHum(pct).toFixed(1)}" class="${pct === 0 ? 'c-grid-strong' : 'c-grid-h'}"/>`;
    }
  }

  if (useHumid) {
    for (const pct of [0, 50, 100]) {
      labels += `<text x="${X1 + 8}" y="${(yHum(pct) + 3.5).toFixed(1)}" text-anchor="start" class="c-axis">${pct}%</text>`;
    }
  }

  for (const off of [6, 12, 18]) {
    const x = xOff(off);
    grid += `<line x1="${x.toFixed(1)}" y1="${Y0}" x2="${x.toFixed(1)}" y2="${Y1}" class="c-grid-v"/>`;
  }

  const tempPts = tempVals.map((v, i) => (v == null ? null : { x: xSlot(i), y: yTemp(v) }));
  const humPts = humVals.map((v, i) => (v == null ? null : { x: xSlot(i), y: yHum(v) }));

  let draw = '';
  if (useTemp) {
    draw += `<path d="${smoothPath(tempPts)}" fill="none" stroke="${TEMP_COLOR}" stroke-width="2.7" stroke-linecap="round" stroke-linejoin="round"/>`;
  }
  if (useHumid) {
    draw += `<path d="${smoothPath(humPts)}" fill="none" stroke="${HUMID_COLOR}" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/>`;
  }

  let clipDef = '';
  let layers = draw;
  let nowMark = '';
  if (hasNow) {
    const clipId = `forecast-clip-temp-${uid}`;
    clipDef = `<defs><clipPath id="${clipId}"><rect x="${xNow.toFixed(1)}" y="0" width="${(W - xNow).toFixed(1)}" height="${H}"/></clipPath></defs>`;
    layers = `<g opacity=".36">${draw}</g><g clip-path="url(#${clipId})">${draw}</g>`;
    const labelOnLeft = xNow > X1 - 34;
    nowMark = `<line x1="${xNow.toFixed(1)}" y1="${Y0 - 2}" x2="${xNow.toFixed(1)}" y2="${Y1 + 2}" class="c-now-line"/>
      <text x="${(xNow + (labelOnLeft ? -5 : 5)).toFixed(1)}" y="${Y0 + 11}" text-anchor="${labelOnLeft ? 'end' : 'start'}" class="c-now-label">NOW</text>`;
  }

  return `<svg class="chart-svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="${ariaLabel}">
    ${clipDef}
    <g>${grid}</g>
    ${layers}
    ${nowMark}
    ${labels}
  </svg>`;
}

/* ------------------------------------------------------------------ *
 *  Precipitation chance chart
 * ------------------------------------------------------------------ */

export function buildPrecipChart({ width, hours, show, unit, nowOffsetHours = null, uid = '0', dateLabel = '' }) {
  const W = Math.max(240, Math.round(width || 320));
  const H = PRECIP_HEIGHT;
  const ariaLabel = escapeAttr(`Precipitation chance from 5 AM to 5 AM${dateLabel ? `, ${dateLabel}` : ''}, shaded by rain, snow, or thunder, with precipitation totals along the bottom`);

  const X0 = 38;
  const X1 = W - 14;
  const Y0 = 16;
  const Y1 = H - 52;
  const PLOT_W = X1 - X0;
  const PH = Y1 - Y0;
  const xOff = (off) => X0 + (off / 24) * PLOT_W;
  const hasNow = nowOffsetHours != null && nowOffsetHours >= 0 && nowOffsetHours <= 24;
  const xNow = hasNow ? xOff(nowOffsetHours) : null;

  /* Filter by type toggles. Height is the precipitation chance for the shown
     types; each hour's area is split among the types present. */
  const filtered = hours.map((h) => {
    if (!h) return { curve: 0, fracs: {}, parts: [], qpf: 0 };
    const types = (h.types || []).filter((t) => PRECIP_META[t.key] && t.weight > 0);
    const total = types.reduce((s, t) => s + t.weight, 0);
    const enabled = types.filter((t) => show[t.key]);
    const enabledTotal = enabled.reduce((s, t) => s + t.weight, 0);
    const share = total > 0 ? enabledTotal / total : 0;
    const curve = clamp((Number(h.pop) || 0) * share, 0, 100);
    const fracs = {};
    if (enabledTotal > 0) {
      for (const t of enabled) fracs[t.key] = (fracs[t.key] || 0) + t.weight / enabledTotal;
    }
    return {
      curve,
      fracs,
      parts: Object.entries(fracs).map(([key, frac]) => ({ key, frac })),
      qpf: (Number(h.qpf) || 0) * share,
    };
  });

  const maxCurve = Math.max(0, ...filtered.map((f) => f.curve));
  const anyOn = ['rain', 'snow', 'thunder'].some((k) => show[k]);

  let message = '';
  if (!anyOn) message = 'Turn on Rain, Snow, or Thunder';
  else if (maxCurve <= 0.01) message = 'No precipitation in this window';
  const drawAreas = message === '';

  const yPct = (pct) => Y1 - (pct / 100) * PH;
  let grid = '';
  for (const pct of [0, 25, 50, 75, 100]) {
    grid += `<line x1="${X0}" y1="${yPct(pct).toFixed(1)}" x2="${X1}" y2="${yPct(pct).toFixed(1)}" class="${pct === 0 ? 'c-grid-strong' : 'c-grid-h'}"/>`;
  }
  for (const off of [6, 12, 18]) {
    const x = xOff(off);
    grid += `<line x1="${x.toFixed(1)}" y1="${Y0}" x2="${x.toFixed(1)}" y2="${Y1 + 22}" class="c-grid-v"/>`;
  }

  const yLabels = [0, 50, 100]
    .map((pct) => `<text x="${X0 - 8}" y="${(yPct(pct) + 3.5).toFixed(1)}" text-anchor="end" class="c-axis">${pct}%</text>`)
    .join('');
  const xLabels = [0, 6, 12, 18, 24]
    .map((off) => {
      const anchor = off === 0 ? 'start' : off === 24 ? 'end' : 'middle';
      return `<text x="${xOff(off).toFixed(1)}" y="${Y1 + 38}" text-anchor="${anchor}" class="c-axis">${formatHour12((5 + off) % 24)}</text>`;
    })
    .join('');

  let areaMarkup = '';
  let lineMarkup = '';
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
    lineMarkup = `<path d="${topPts.map((p, i) => `${i ? 'L' : 'M'}${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join('')}" fill="none" stroke="#1c3a56" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>`;
  }

  // Precipitation-total bars under the curve (grouped into contiguous wet periods).
  const events = [];
  let current = null;
  filtered.forEach((f, i) => {
    if (f.qpf > 0.0001) {
      if (!current) current = { start: i, end: i, qpf: 0, weights: {} };
      current.end = i;
      current.qpf += f.qpf;
      for (const part of f.parts) current.weights[part.key] = (current.weights[part.key] || 0) + f.curve * part.frac;
    } else if (current) {
      events.push(current);
      current = null;
    }
  });
  if (current) events.push(current);

  const barTop = Y1 + 6;
  const barHeight = 12;
  let bars = '';
  for (const event of drawAreas ? events : []) {
    if (event.qpf <= 0.0001) continue;
    const x1 = xOff(event.start) + 1.5;
    const x2 = xOff(event.end + 1) - 1.5;
    const barW = Math.max(5, x2 - x1);
    const dominant = Object.entries(event.weights).sort((a, b) => b[1] - a[1])[0]?.[0] || 'rain';
    const meta = PRECIP_META[dominant] || PRECIP_META.rain;
    const amount = formatPrecip(event.qpf, unit);
    const fullLabel = `${meta.label} ${amount}`;
    const cx = x1 + barW / 2;
    const fullW = fullLabel.length * 5.2;
    const amountW = amount.length * 5.2;
    const labelY = (barTop + 9.2).toFixed(1);
    let labelSvg = '';
    if (barW >= fullW + 2) {
      labelSvg = `<text x="${cx.toFixed(1)}" y="${labelY}" text-anchor="middle" class="c-bar-label">${fullLabel}</text>`;
    } else if (barW >= amountW - 3) {
      labelSvg = `<text x="${cx.toFixed(1)}" y="${labelY}" text-anchor="middle" class="c-bar-label">${amount}</text>`;
    } else if (x2 + 5 + amountW <= W - 3) {
      // A single-hour bar is too narrow for text; tuck the total just to its right.
      labelSvg = `<text x="${(x2 + 5).toFixed(1)}" y="${labelY}" text-anchor="start" class="c-bar-label">${amount}</text>`;
    } else if (x1 - 5 - amountW >= 3) {
      labelSvg = `<text x="${(x1 - 5).toFixed(1)}" y="${labelY}" text-anchor="end" class="c-bar-label">${amount}</text>`;
    }
    bars += `<g><title>${escapeAttr(fullLabel)}</title><rect x="${x1.toFixed(1)}" y="${barTop}" width="${barW.toFixed(1)}" height="${barHeight}" rx="${barHeight / 2}" fill="${meta.color}" fill-opacity=".16" stroke="${meta.color}" stroke-opacity=".75" stroke-width="1"/>${labelSvg}</g>`;
  }

  let clipDef = '';
  let layers = '';
  if (drawAreas) {
    const content = areaMarkup + lineMarkup;
    if (hasNow) {
      const clipId = `forecast-clip-precip-${uid}`;
      clipDef = `<defs><clipPath id="${clipId}"><rect x="${xNow.toFixed(1)}" y="0" width="${(W - xNow).toFixed(1)}" height="${H}"/></clipPath></defs>`;
      layers = `<g opacity=".4">${content}</g><g clip-path="url(#${clipId})">${content}</g>`;
    } else {
      layers = content;
    }
  }

  const nowMark = hasNow
    ? `<line x1="${xNow.toFixed(1)}" y1="${Y0}" x2="${xNow.toFixed(1)}" y2="${Y1 + 20}" class="c-now-line"/>`
    : '';

  const note = message
    ? `<text x="${((X0 + X1) / 2).toFixed(1)}" y="${((Y0 + Y1) / 2 + 4).toFixed(1)}" text-anchor="middle" class="c-empty">${message}</text>`
    : '';

  return `<svg class="chart-svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="${ariaLabel}">
    ${clipDef}
    <g>${grid}</g>
    ${layers}
    ${nowMark}
    ${bars}
    ${yLabels}
    ${xLabels}
    ${note}
  </svg>`;
}
