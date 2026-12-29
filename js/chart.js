/* Builds the multi-panel SVG meteogram: temperature, wind, sky/moisture and
   precipitation chances, all on one shared 5 AM → 5 AM clock. */

import {
  activePrecipTypes,
  COVERAGE_LEVELS,
  displayTempF,
  displayWindMph,
  formatDateLong,
  formatHour12,
  nightBands,
  parseLocal,
  precipForHour,
  unitLabels,
} from './nws.js';

export const CHART_WIDTH = 1100;

export const SERIES_COLORS = {
  temp: '#d6532b',
  dew: '#2b6cb0',
  chill: '#7450a1',
  wind: '#1b7a8a',
  gust: '#b23a8a',
  pop: '#b5651d',
  sky: '#2f7fb4',
  rh: '#2e8157',
};

const X0 = 58;
const RIGHT = 14;
const PLOT_W = CHART_WIDTH - X0 - RIGHT;
const X1 = X0 + PLOT_W;
const PLOT_X = X0;
const DATE_LINE_Y = 26;
const BAR_WIDTH = 25;
const TICK_OFFSETS = [0, 3, 6, 9, 12, 15, 18, 21, 24];
const MIDNIGHT_OFFSET = 19; // 5 AM + 19h = midnight

const C = {
  temp: '#d6532b',
  dew: '#2b6cb0',
  chill: '#7450a1',
  wind: '#1b7a8a',
  gust: '#b23a8a',
  barb: '#4b657a',
  rh: '#2e8157',
  pop: '#b5651d',
  sky: '#2f7fb4',
  ink: '#17324a',
  paper: '#fbf8f2',
  grid: 'rgba(23, 50, 74, 0.075)',
  gridStrong: 'rgba(23, 50, 74, 0.12)',
  night: 'rgba(23, 50, 74, 0.055)',
};

/* ------------------------------------------------------------------ *
 *  Small maths + formatting helpers
 * ------------------------------------------------------------------ */

function serialMinutes(localIso) {
  const date = parseLocal(localIso);
  return Date.UTC(date.getFullYear(), date.getMonth(), date.getDate(), date.getHours(), date.getMinutes()) / 60000;
}

function xForOffset(hoursFromStart) {
  return X0 + (hoursFromStart / 24) * PLOT_W;
}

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

function niceScale(values, { padding = 0.12, target = 5, zeroFloor = false } = {}) {
  const finite = values.filter((v) => Number.isFinite(v));
  if (!finite.length) return { min: 0, max: 1, step: 0.25, ticks: [0, 0.25, 0.5, 0.75, 1] };
  let min = Math.min(...finite);
  let max = Math.max(...finite);
  if (max === min) {
    max += 1;
    min -= 1;
  }
  const pad = (max - min) * padding;
  min = zeroFloor ? 0 : min - pad;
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

function linePath(points) {
  let d = '';
  let drawing = false;
  for (const point of points) {
    if (!point || point.y == null || !Number.isFinite(point.y)) {
      drawing = false;
      continue;
    }
    d += `${drawing ? 'L' : 'M'}${point.x.toFixed(1)} ${point.y.toFixed(1)} `;
    drawing = true;
  }
  return d.trim();
}

function lineSvg(points, color) {
  const d = linePath(points);
  if (!d) return '';
  return `<path d="${d}" fill="none" stroke="${color}" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/>`;
}

function dotsSvg(points, color) {
  let out = '';
  for (const point of points) {
    if (!point || point.y == null || !Number.isFinite(point.y)) continue;
    out += `<circle cx="${point.x.toFixed(1)}" cy="${point.y.toFixed(1)}" r="3.1" fill="${color}" stroke="#fffdf9" stroke-width="1.3"/>`;
  }
  return out;
}

/* Places a text label near its data point, choosing from a few vertical slots
   so the three series at one hour do not sit on top of each other. */
function labelSvg({ x, y, text, color, prefer, plotTop, plotBottom }, placed) {
  if (y == null || !Number.isFinite(y)) return '';
  const preferred = prefer === 'above' ? [-9, -21, 15, -33, 27, -45] : [15, 27, -9, -21, 39, -33, -45];
  // Keep labels inside the panel's label gutter (a little overshoot into the header gap
  // is fine), then fall back to the order's first slot.
  const valid = preferred.filter((off) => y + off - 9 >= plotTop - 26 && y + off + 3 <= plotBottom + 3);
  const candidates = valid.length ? valid : [preferred[0]];
  const width = Math.max(19, text.length * 6.2);
  const boxFor = (off) => ({ left: x - width / 2 - 1.5, right: x + width / 2 + 1.5, top: y + off - 9, bottom: y + off + 3 });
  let chosen = candidates[0];
  for (const off of candidates) {
    const box = boxFor(off);
    const hit = placed.some((p) => !(box.right <= p.left || box.left >= p.right || box.bottom <= p.top || box.top >= p.bottom));
    if (!hit) {
      chosen = off;
      break;
    }
  }
  const chosenBox = boxFor(chosen);
  placed.push(chosenBox);
  return `<text x="${x.toFixed(1)}" y="${(y + chosen).toFixed(1)}" text-anchor="middle" class="c-label" fill="${color}">${text}</text>`;
}

/* ------------------------------------------------------------------ *
 *  Wind barbs (standard meteorological notation, speed in knots)
 * ------------------------------------------------------------------ */

function windBarbSvg(x, y, direction, speedMph) {
  if (direction == null || speedMph == null || !Number.isFinite(direction) || !Number.isFinite(speedMph)) return '';
  const knots = speedMph * 0.868976;
  const rounded = Math.round(knots / 5) * 5;
  if (rounded < 5) {
    return `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="3.4" fill="none" stroke="${C.barb}" stroke-width="1.6"/>`;
  }
  const a = (direction * Math.PI) / 180;
  // Shaft points toward the direction the wind is coming FROM.
  const ux = Math.sin(a);
  const uy = -Math.cos(a);
  // Feathers extend toward lower pressure (clockwise perpendicular in the northern hemisphere).
  const vx = -uy;
  const vy = ux;
  const length = 21;
  const tipX = x + ux * length;
  const tipY = y + uy * length;

  let feathers = '';
  let remaining = rounded;
  let offset = 0;

  while (remaining >= 50) {
    const bx = tipX - ux * offset;
    const by = tipY - uy * offset;
    const ex = bx - ux * 7;
    const ey = by - uy * 7;
    const fx = bx + vx * 8;
    const fy = by + vy * 8;
    feathers += `<path d="M${fx.toFixed(1)} ${fy.toFixed(1)}L${bx.toFixed(1)} ${by.toFixed(1)}L${ex.toFixed(1)} ${ey.toFixed(1)}Z" fill="${C.barb}"/>`;
    remaining -= 50;
    offset += 8;
  }
  while (remaining >= 10) {
    const bx = tipX - ux * offset;
    const by = tipY - uy * offset;
    feathers += `<path d="M${bx.toFixed(1)} ${by.toFixed(1)}l${(vx * 7).toFixed(1)} ${(vy * 7).toFixed(1)}"/>`;
    remaining -= 10;
    offset += 4.6;
  }
  if (remaining >= 5) {
    const bx = tipX - ux * offset;
    const by = tipY - uy * offset;
    feathers += `<path d="M${bx.toFixed(1)} ${by.toFixed(1)}l${(vx * 4).toFixed(1)} ${(vy * 4).toFixed(1)}"/>`;
  }

  return `<g stroke="${C.barb}" stroke-width="1.55" stroke-linecap="round" stroke-linejoin="round">
    <line x1="${x.toFixed(1)}" y1="${y.toFixed(1)}" x2="${tipX.toFixed(1)}" y2="${tipY.toFixed(1)}"/>
    ${feathers}
  </g>`;
}

/* ------------------------------------------------------------------ *
 *  Chart chrome
 * ------------------------------------------------------------------ */

function nightRects(panel, bands) {
  return bands.map(([start, end]) => {
    const x1 = xForOffset(start);
    const x2 = xForOffset(end);
    return `<rect x="${x1.toFixed(1)}" y="${panel.plotTop}" width="${(x2 - x1).toFixed(1)}" height="${panel.height}" fill="${C.night}"/>`;
  }).join('');
}

function verticalGrid(panel) {
  let out = '';
  for (const offset of TICK_OFFSETS) {
    if (offset === 0 || offset === 24) continue;
    const x = xForOffset(offset);
    if (offset === MIDNIGHT_OFFSET) continue;
    out += `<line x1="${x.toFixed(1)}" y1="${panel.plotTop}" x2="${x.toFixed(1)}" y2="${panel.plotBottom}" stroke="${C.grid}" stroke-width="1"/>`;
  }
  const midnightX = xForOffset(MIDNIGHT_OFFSET);
  out += `<line x1="${midnightX.toFixed(1)}" y1="${panel.plotTop}" x2="${midnightX.toFixed(1)}" y2="${panel.plotBottom}" stroke="${C.gridStrong}" stroke-width="1.2" stroke-dasharray="4 5"/>`;
  return out;
}

function panelBase(panel, clipId, bands) {
  return `
    <rect x="${PLOT_X}" y="${panel.plotTop}" width="${PLOT_W}" height="${panel.height}" rx="12" fill="#f8f4ec" stroke="rgba(23,50,74,.08)" stroke-width="1"/>
    <g clip-path="url(#${clipId})">
      ${nightRects(panel, bands)}
      ${verticalGrid(panel)}
    </g>`;
}

function xAxisLabels(panel, compact = false) {
  return TICK_OFFSETS.map((offset) => {
    const x = xForOffset(offset);
    const anchor = offset === 0 ? 'start' : offset === 24 ? 'end' : 'middle';
    const label = formatHour12((5 + offset) % 24);
    return `<text x="${x.toFixed(1)}" y="${panel.plotBottom + 19}" text-anchor="${anchor}" class="${compact ? 'c-axis c-axis--small' : 'c-axis'}">${label}</text>`;
  }).join('');
}

function legendItem(x, y, color, label, dashed = false) {
  const swatch = dashed
    ? `<line x1="${x}" y1="${y - 4}" x2="${x + 15}" y2="${y - 4}" stroke="${color}" stroke-width="2.4" stroke-linecap="round" stroke-dasharray="4 3"/>`
    : `<line x1="${x}" y1="${y - 4}" x2="${x + 15}" y2="${y - 4}" stroke="${color}" stroke-width="2.6" stroke-linecap="round"/>`;
  return `${swatch}<text x="${x + 21}" y="${y}" class="c-legend">${label}</text>`;
}

function panelHeader(panel, title, items) {
  const titleWidth = title.length * 8.4;
  let x = titleWidth + 26;
  let legend = '';
  for (const item of items) {
    legend += legendItem(x, panel.headerY, item.color, item.label, item.dashed);
    x += 21 + item.label.length * 5.85 + 18;
  }
  return `<text x="0" y="${panel.headerY}" class="c-title">${title}</text>${legend}`;
}

/* ------------------------------------------------------------------ *
 *  Main chart builder
 * ------------------------------------------------------------------ */

export function buildChart({ hours, startDate, endDate, latitude, longitude, timezone, unit }) {
  const unitText = unitLabels(unit);
  const td = (value) => Math.round(displayTempF(value, unit));
  const wd = (value) => Math.round(displayWindMph(value, unit));
  const startLocal = `${startDate}T05:00:00`;
  const startSerial = serialMinutes(startLocal);
  const bands = nightBands(startDate, latitude, longitude, timezone);

  /* ----- Layout ----- */
  const panels = {};
  let cursor = 30;

  const addPanel = (key, height) => {
    const panel = { key, top: cursor, headerY: cursor + 17, plotTop: cursor + 42, plotBottom: cursor + 42 + height, height };
    panels[key] = panel;
    cursor = panel.plotBottom + 34;
    return panel;
  };

  addPanel('temp', 176);
  addPanel('wind', 150);
  addPanel('moist', 138);
  panels.precip = { key: 'precip', top: cursor, headerY: cursor + 17 };
  let subCursor = cursor + 30;

  /* ----- Series + scales ----- */
  const hasChill = hours.some((h) => h.chillF != null);
  const hasGust = hours.some((h) => h.gust != null);

  const hourViews = hours.map((hour) => {
    const offsetHours = (serialMinutes(hour.local) - startSerial) / 60;
    // Each hour is one forecast period; centre its dot/bar in a 24-slot band so
    // the first and last hours never sit half-outside the panel.
    const x = X0 + ((offsetHours + 0.5) / 24) * PLOT_W;
    return {
      hour,
      x,
      off: offsetHours,
      temp: hour.tempF == null ? null : td(hour.tempF),
      dew: hour.dewF == null ? null : td(hour.dewF),
      chill: hour.chillF == null ? null : td(hour.chillF),
      wind: hour.windSpeed == null ? null : wd(hour.windSpeed),
      gust: hour.gust == null ? null : wd(hour.gust),
    };
  });

  const tempValues = [];
  const windValues = [0];
  for (const v of hourViews) {
    if (v.temp != null) tempValues.push(v.temp);
    if (v.dew != null) tempValues.push(v.dew);
    if (v.chill != null) tempValues.push(v.chill);
    if (v.wind != null) windValues.push(v.wind);
    if (v.gust != null) windValues.push(v.gust);
  }
  const tempScale = niceScale(tempValues, { padding: 0.14, target: 5 });
  const windScale = (() => {
    const peak = Math.max(0, ...windValues.filter((v) => Number.isFinite(v)));
    const top = Math.max(10, peak * 1.08);
    let step = 5;
    if (top > 30) step = 10;
    if (top > 60) step = 20;
    if (top > 100) step = 50;
    const hi = Math.ceil(top / step) * step;
    const ticks = [];
    for (let v = 0; v <= hi + step * 1e-6; v += step) ticks.push(v);
    return { min: 0, max: hi, step, ticks };
  })();
  const percentScale = { min: 0, max: 100, ticks: [0, 25, 50, 75, 100] };

  const mapY = (value, scale, panel) =>
    panel.plotBottom - ((value - scale.min) / (scale.max - scale.min)) * (panel.plotBottom - panel.plotTop);

  const activePrecip = activePrecipTypes(hours);

  // Precip panels need their heights before the SVG height is known.
  const precipPanels = activePrecip.map((type) => {
    const top = subCursor + 22;
    const panel = {
      key: `precip-${type.key}`,
      type,
      top: subCursor,
      miniHeaderY: top - 8,
      plotTop: top,
      plotBottom: top + 54,
      height: 54,
    };
    subCursor = panel.plotBottom + 25;
    return panel;
  });
  const height = Math.ceil(precipPanels.length ? subCursor + 4 : subCursor + 46 + 16);
  const lastPlotBottom = precipPanels.length ? precipPanels[precipPanels.length - 1].plotBottom : panels.moist.plotBottom;

  const coords = new Map();
  const hourEntries = [];

  for (const view of hourViews) {
    const { hour, x } = view;
    const entry = {
      id: hour.id,
      x,
      dots: [],
      bars: [],
    };

    entry.tempY = view.temp == null ? null : mapY(view.temp, tempScale, panels.temp);
    entry.dewY = view.dew == null ? null : mapY(view.dew, tempScale, panels.temp);
    entry.chillY = view.chill == null ? null : mapY(view.chill, tempScale, panels.temp);
    entry.windY = view.wind == null ? null : mapY(view.wind, windScale, panels.wind);
    entry.gustY = view.gust == null ? null : mapY(view.gust, windScale, panels.wind);
    entry.rhY = hour.rh == null ? null : mapY(hour.rh, percentScale, panels.moist);
    entry.popY = hour.pop == null ? null : mapY(hour.pop, percentScale, panels.moist);
    entry.skyY = hour.sky == null ? null : mapY(hour.sky, percentScale, panels.moist);

    if (entry.tempY != null) entry.dots.push({ x, y: entry.tempY, color: C.temp });
    if (entry.dewY != null) entry.dots.push({ x, y: entry.dewY, color: C.dew });
    if (entry.chillY != null) entry.dots.push({ x, y: entry.chillY, color: C.chill });
    if (entry.windY != null) entry.dots.push({ x, y: entry.windY, color: C.wind });
    if (entry.gustY != null) entry.dots.push({ x, y: entry.gustY, color: C.gust });
    if (entry.rhY != null) entry.dots.push({ x, y: entry.rhY, color: C.rh });
    if (entry.popY != null) entry.dots.push({ x, y: entry.popY, color: C.pop });
    if (entry.skyY != null) entry.dots.push({ x, y: entry.skyY, color: C.sky });

    coords.set(hour.id, entry);
    hourEntries.push({ id: hour.id, x, local: hour.local, hour: hour.hour, date: hour.date });
  }

  /* ----- Shared SVG bits ----- */
  const dateStrip = (() => {
    const midnightX = xForOffset(MIDNIGHT_OFFSET);
    const firstCenter = (X0 + midnightX) / 2;
    const secondCenter = (midnightX + X1) / 2;
    return `
      <text x="${firstCenter.toFixed(1)}" y="15" text-anchor="middle" class="c-date">${formatDateLong(startDate).toUpperCase()}</text>
      <text x="${secondCenter.toFixed(1)}" y="15" text-anchor="middle" class="c-date">${formatDateLong(endDate).toUpperCase()}</text>
      <line x1="${midnightX.toFixed(1)}" y1="3" x2="${midnightX.toFixed(1)}" y2="${DATE_LINE_Y}" stroke="${C.gridStrong}" stroke-width="1.2" stroke-dasharray="4 5"/>
      <line x1="${X0}" y1="${DATE_LINE_Y}" x2="${X1}" y2="${DATE_LINE_Y}" stroke="${C.grid}" stroke-width="1"/>
    `;
  })();

  const defs = `<defs>
    <clipPath id="waldis-clip-temp"><rect x="${PLOT_X}" y="${panels.temp.plotTop}" width="${PLOT_W}" height="${panels.temp.height}" rx="12"/></clipPath>
    <clipPath id="waldis-clip-wind"><rect x="${PLOT_X}" y="${panels.wind.plotTop}" width="${PLOT_W}" height="${panels.wind.height}" rx="12"/></clipPath>
    <clipPath id="waldis-clip-moist"><rect x="${PLOT_X}" y="${panels.moist.plotTop}" width="${PLOT_W}" height="${panels.moist.height}" rx="12"/></clipPath>
    ${precipPanels.map((p) => `<clipPath id="waldis-clip-${p.key}"><rect x="${PLOT_X}" y="${p.plotTop}" width="${PLOT_W}" height="${p.height}" rx="12"/></clipPath>`).join('')}
  </defs>`;

  /* ----- Temperature panel ----- */
  const tempPanel = panels.temp;
  const tempYFor = (value) => mapY(value, tempScale, tempPanel);
  let tempBody = '';

  // horizontal grid + y ticks
  let tempGrid = '';
  let tempTicks = '';
  for (const tick of tempScale.ticks) {
    const y = tempYFor(tick);
    if (y < tempPanel.plotTop - 0.5 || y > tempPanel.plotBottom + 0.5) continue;
    tempGrid += `<line x1="${X0}" y1="${y.toFixed(1)}" x2="${X1}" y2="${y.toFixed(1)}" stroke="${tick === tempScale.min ? C.gridStrong : C.grid}" stroke-width="1"/>`;
    tempTicks += `<text x="${X0 - 9}" y="${(y + 4).toFixed(1)}" text-anchor="end" class="c-axis">${fmtTick(tick)}°</text>`;
  }

  const tempSeries = [
    { key: 'temp', color: C.temp, label: `Temperature (${unitText.temp})`, prefer: 'above', hitKey: 'tempY' },
    { key: 'dew', color: C.dew, label: 'Dew point', prefer: 'below', hitKey: 'dewY' },
  ];
  if (hasChill) tempSeries.push({ key: 'chill', color: C.chill, label: 'Wind chill', prefer: 'above', hitKey: 'chillY' });

  let tempLines = '';
  let tempDots = '';
  let tempLabels = '';
  for (const series of tempSeries) {
    const points = hourEntries.map((h) => ({ x: h.x, y: coords.get(h.id)[series.hitKey] }));
    tempLines += lineSvg(points, series.color);
    tempDots += dotsSvg(points, series.color);
  }
  for (const entry of hourEntries) {
    const placed = [];
    const c = coords.get(entry.id);
    for (const series of tempSeries) {
      const y = c[series.hitKey];
      if (y == null) continue;
      const value = hourViews.find((v) => v.hour.id === entry.id)[series.key];
      tempLabels += labelSvg({ x: entry.x, y, text: `${value}°`, color: series.color, prefer: series.prefer, plotTop: tempPanel.plotTop, plotBottom: tempPanel.plotBottom }, placed);
    }
  }

  const firstView = hourViews[0];
  const missingNote = firstView && firstView.off > 0.25
    ? `<text x="${((X0 + firstView.x) / 2).toFixed(1)}" y="${(tempPanel.plotTop + tempPanel.height / 2 - 5).toFixed(1)}" text-anchor="middle" class="c-empty">Earlier hours have passed</text>
       <text x="${((X0 + firstView.x) / 2).toFixed(1)}" y="${(tempPanel.plotTop + tempPanel.height / 2 + 11).toFixed(1)}" text-anchor="middle" class="c-empty c-empty--small">Forecast picks up at ${formatHour12(firstView.hour.hour)}</text>`
    : '';

  const tempHeader = panelHeader(tempPanel, 'Temperature', tempSeries.map((s) => ({ color: s.color, label: s.label })));
  tempBody = `
    ${tempHeader}
    ${panelBase(tempPanel, 'waldis-clip-temp', bands)}
    <g clip-path="url(#waldis-clip-temp)">${tempGrid}</g>
    ${tempTicks}
    ${missingNote}
    <g clip-path="url(#waldis-clip-temp)">${tempLines}</g>
    ${tempDots}
    ${tempLabels}
    ${xAxisLabels(tempPanel)}`;

  /* ----- Wind panel ----- */
  const windPanel = panels.wind;
  const windY = (value) => mapY(value, windScale, windPanel);
  let windGrid = '';
  let windTicks = '';
  for (const tick of windScale.ticks) {
    const y = windY(tick);
    if (y < windPanel.plotTop - 0.5 || y > windPanel.plotBottom + 0.5) continue;
    windGrid += `<line x1="${X0}" y1="${y.toFixed(1)}" x2="${X1}" y2="${y.toFixed(1)}" stroke="${tick === 0 ? C.gridStrong : C.grid}" stroke-width="1"/>`;
    windTicks += `<text x="${X0 - 9}" y="${(y + 4).toFixed(1)}" text-anchor="end" class="c-axis">${fmtTick(tick)}</text>`;
  }

  const windSeries = [{ key: 'wind', color: C.wind, label: `Sustained (${unitText.wind})`, prefer: 'below', hitKey: 'windY' }];
  if (hasGust) windSeries.push({ key: 'gust', color: C.gust, label: `Gusts (${unitText.wind})`, prefer: 'above', hitKey: 'gustY' });

  let windLines = '';
  let windDots = '';
  let windBarbs = '';
  let windLabels = '';
  for (const series of windSeries) {
    const points = hourEntries.map((h) => ({ x: h.x, y: coords.get(h.id)[series.hitKey] }));
    windLines += lineSvg(points, series.color);
    windDots += dotsSvg(points, series.color);
  }
  for (const entry of hourEntries) {
    const c = coords.get(entry.id);
    const hour = hours.find((h) => h.id === entry.id);
    if (c.windY != null) {
      windBarbs += windBarbSvg(entry.x, c.windY, hour.windDir, hour.windSpeed);
    }
  }
  for (const entry of hourEntries) {
    const placed = [];
    const c = coords.get(entry.id);
    const view = hourViews.find((v) => v.hour.id === entry.id);
    for (const series of windSeries) {
      const y = c[series.hitKey];
      if (y == null) continue;
      windLabels += labelSvg({ x: entry.x, y, text: String(view[series.key]), color: series.color, prefer: series.prefer, plotTop: windPanel.plotTop, plotBottom: windPanel.plotBottom }, placed);
    }
  }

  const windHeader = panelHeader(windPanel, 'Wind', windSeries.map((s) => ({ color: s.color, label: s.label })));
  const windBody = `
    ${windHeader}
    ${panelBase(windPanel, 'waldis-clip-wind', bands)}
    <g clip-path="url(#waldis-clip-wind)">${windGrid}${windLines}</g>
    ${windTicks}
    <g clip-path="url(#waldis-clip-wind)">${windBarbs}</g>
    ${windDots}
    ${windLabels}
    ${xAxisLabels(windPanel)}`;

  /* ----- Sky & moisture panel ----- */
  const moistPanel = panels.moist;
  const moistY = (value) => mapY(value, percentScale, moistPanel);
  let moistGrid = '';
  let moistTicks = '';
  for (const tick of percentScale.ticks) {
    const y = moistY(tick);
    moistGrid += `<line x1="${X0}" y1="${y.toFixed(1)}" x2="${X1}" y2="${y.toFixed(1)}" stroke="${tick === 0 ? C.gridStrong : C.grid}" stroke-width="1"/>`;
    moistTicks += `<text x="${X0 - 9}" y="${(y + 4).toFixed(1)}" text-anchor="end" class="c-axis">${tick}%</text>`;
  }

  const moistSeries = [
    { key: 'rh', color: C.rh, label: 'Relative humidity', prefer: 'below', hitKey: 'rhY' },
    { key: 'pop', color: C.pop, label: 'Precip. potential', prefer: 'above', hitKey: 'popY' },
    { key: 'sky', color: C.sky, label: 'Sky cover', prefer: 'above', hitKey: 'skyY' },
  ];
  const moistDrawOrder = [moistSeries[2], moistSeries[0], moistSeries[1]];

  let moistLines = '';
  let moistDots = '';
  let moistLabels = '';
  for (const series of moistSeries) {
    const points = hourEntries.map((h) => ({ x: h.x, y: coords.get(h.id)[series.hitKey] }));
    moistLines += lineSvg(points, series.color);
    moistDots += dotsSvg(points, series.color);
  }
  for (const entry of hourEntries) {
    const placed = [];
    const c = coords.get(entry.id);
    const hour = hours.find((h) => h.id === entry.id);
    for (const series of moistDrawOrder) {
      const y = c[series.hitKey];
      const value = series.key === 'sky' ? hour.sky : series.key === 'rh' ? hour.rh : hour.pop;
      if (y == null || value == null) continue;
      moistLabels += labelSvg({ x: entry.x, y, text: `${Math.round(value)}%`, color: series.color, prefer: series.prefer, plotTop: moistPanel.plotTop, plotBottom: moistPanel.plotBottom }, placed);
    }
  }

  const moistHeader = panelHeader(moistPanel, 'Sky & moisture', moistSeries.map((s) => ({ color: s.color, label: s.label })));
  const moistBody = `
    ${moistHeader}
    ${panelBase(moistPanel, 'waldis-clip-moist', bands)}
    <g clip-path="url(#waldis-clip-moist)">${moistGrid}${moistLines}</g>
    ${moistTicks}
    ${moistDots}
    ${moistLabels}
    ${xAxisLabels(moistPanel)}`;

  /* ----- Precipitation panels ----- */
  let precipBody = '';
  const precipHeader = `<text x="0" y="${panels.precip.headerY}" class="c-title">Precipitation chances</text>
    <text x="${X1}" y="${panels.precip.headerY}" text-anchor="end" class="c-legend">Categorical outlook: SChc → Chc → Lkly → Ocnl</text>`;

  if (!precipPanels.length) {
    const top = subCursor;
    precipBody = `
      <rect x="${PLOT_X}" y="${top}" width="${PLOT_W}" height="46" rx="12" fill="#f8f4ec" stroke="rgba(23,50,74,.08)" stroke-width="1"/>
      <text x="${(X0 + X1) / 2}" y="${top + 28}" text-anchor="middle" class="c-note">No rain, snow, thunder, freezing rain, or sleet signaled in this window.</text>`;
  } else {
    const barTopBase = 8;
    const barBottomInset = 5;
    const barBottom = (p) => p.plotBottom - barBottomInset;
    const levelY = (p, level) => {
      const top = p.plotTop + barTopBase;
      const bottom = barBottom(p);
      return bottom - (level / 4) * (bottom - top);
    };

    precipPanels.forEach((p) => {
      let grid = '';
      let categoryTicks = '';
      for (let level = 1; level <= 4; level += 1) {
        const y = levelY(p, level);
        grid += `<line x1="${X0}" y1="${y.toFixed(1)}" x2="${X1}" y2="${y.toFixed(1)}" stroke="${level === 1 ? C.gridStrong : C.grid}" stroke-width="1"/>`;
        categoryTicks += `<text x="${X0 - 8}" y="${(y + 3.5).toFixed(1)}" text-anchor="end" class="c-axis c-axis--small">${COVERAGE_LEVELS[level]}</text>`;
      }
      grid += `<line x1="${X0}" y1="${barBottom(p)}" x2="${X1}" y2="${barBottom(p)}" stroke="${C.gridStrong}" stroke-width="1"/>`;

      let bars = '';
      let labels = '';
      for (const entry of hourEntries) {
        const hour = hours.find((h) => h.id === entry.id);
        const info = precipForHour(hour).get(p.type.key);
        if (!info) continue;
        const top = levelY(p, info.level);
        const bottom = barBottom(p);
        const xL = entry.x - BAR_WIDTH / 2;
        const xR = entry.x + BAR_WIDTH / 2;
        const radius = Math.max(0, Math.min(5, bottom - top));
        const d = `M${xL.toFixed(1)} ${bottom.toFixed(1)} V${(top + radius).toFixed(1)} Q${xL.toFixed(1)} ${top.toFixed(1)} ${(xL + radius).toFixed(1)} ${top.toFixed(1)} H${(xR - radius).toFixed(1)} Q${xR.toFixed(1)} ${top.toFixed(1)} ${xR.toFixed(1)} ${(top + radius).toFixed(1)} V${bottom.toFixed(1)} Z`;
        bars += `<path d="${d}" fill="${p.type.color}" opacity=".92" data-precip="${p.type.key}"><title>${p.type.label}: ${info.name} (${info.range}) at ${formatHour12(hour.hour)}</title></path>`;
        labels += `<text x="${entry.x.toFixed(1)}" y="${(top - 5).toFixed(1)}" text-anchor="middle" class="c-label" fill="${p.type.color}">${info.pct}%</text>`;
        coords.get(entry.id).bars.push({ x: entry.x, top, bottom, width: BAR_WIDTH, color: p.type.color });
      }

      precipBody += `
        <circle cx="${X0 + 5}" cy="${(p.miniHeaderY - 4).toFixed(1)}" r="4.2" fill="${p.type.color}"/>
        <text x="${X0 + 15}" y="${p.miniHeaderY}" class="c-subhead">${p.type.label}</text>
        <text x="${X1}" y="${p.miniHeaderY}" text-anchor="end" class="c-legend">Peak: ${p.type.peak.name} (${p.type.peak.range})</text>
        <rect x="${PLOT_X}" y="${p.plotTop}" width="${PLOT_W}" height="${p.height}" rx="12" fill="#f8f4ec" stroke="rgba(23,50,74,.08)" stroke-width="1"/>
        <g clip-path="url(#waldis-clip-${p.key})">
          ${nightRects(p, bands)}
          ${verticalGrid(p)}
          ${grid}
          ${bars}
          ${labels}
        </g>
        ${categoryTicks}
        ${xAxisLabels(p, true)}`;
    });
  }

  const svg = `<svg class="chart-svg" id="chart" viewBox="0 0 ${CHART_WIDTH} ${height}" width="${CHART_WIDTH}" height="${height}" tabindex="0" role="img" aria-label="Hourly forecast graph from 5 AM to 5 AM showing temperature, wind, sky and moisture, and precipitation chances. Use left and right arrow keys to inspect each hour.">
    ${defs}
    ${dateStrip}
    ${tempBody}
    ${windBody}
    ${moistBody}
    ${precipHeader}
    ${precipBody}
    <g id="chart-hover" aria-hidden="true"></g>
  </svg>`;

  return {
    svg,
    meta: {
      width: CHART_WIDTH,
      height,
      plotLeft: X0,
      plotRight: X1,
      hours: hourEntries,
      coords,
      hoverTop: tempPanel.plotTop,
      hoverBottom: lastPlotBottom,
    },
  };
}

/* Hover layer markup: crosshair through every panel, dots on every series at the
   selected hour, and an outline around any precipitation bar. */
export function hoverMarkup(meta, hourId) {
  const c = meta.coords.get(hourId);
  if (!c) return '';
  let out = `<line class="c-crosshair" x1="${c.x.toFixed(1)}" y1="${meta.hoverTop}" x2="${c.x.toFixed(1)}" y2="${meta.hoverBottom}"/>`;
  for (const bar of c.bars) {
    out += `<rect x="${(bar.x - bar.width / 2 - 2).toFixed(1)}" y="${(bar.top - 2).toFixed(1)}" width="${bar.width + 4}" height="${(bar.bottom - bar.top + 2).toFixed(1)}" rx="6" fill="none" stroke="${C.ink}" stroke-width="1.5" opacity=".65"/>`;
  }
  for (const dot of c.dots) {
    out += `<circle cx="${dot.x.toFixed(1)}" cy="${dot.y.toFixed(1)}" r="4.5" fill="#fffdf9" stroke="${dot.color}" stroke-width="2.5"/>`;
  }
  return out;
}
