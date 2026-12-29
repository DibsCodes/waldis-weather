/* Data + time helpers for Waldi's Weather.
   Forecast: weather.gov hourly digital forecast (DWML, the feed behind the NWS graph).
   Recent history: Open-Meteo's past_days hourly data, used only for hours that have
   already happened today. Both are fetched directly from the browser. */

export const NWS_COUNTRIES = new Set(['US', 'PR', 'VI', 'GU', 'AS', 'MP']);

export const STATE_ABBR = {
  Alabama: 'AL', Alaska: 'AK', Arizona: 'AZ', Arkansas: 'AR', California: 'CA', Colorado: 'CO',
  Connecticut: 'CT', Delaware: 'DE', 'District of Columbia': 'DC', Florida: 'FL', Georgia: 'GA',
  Hawaii: 'HI', Idaho: 'ID', Illinois: 'IL', Indiana: 'IN', Iowa: 'IA', Kansas: 'KS', Kentucky: 'KY',
  Louisiana: 'LA', Maine: 'ME', Maryland: 'MD', Massachusetts: 'MA', Michigan: 'MI', Minnesota: 'MN',
  Mississippi: 'MS', Missouri: 'MO', Montana: 'MT', Nebraska: 'NE', Nevada: 'NV', 'New Hampshire': 'NH',
  'New Jersey': 'NJ', 'New Mexico': 'NM', 'New York': 'NY', 'North Carolina': 'NC', 'North Dakota': 'ND',
  Ohio: 'OH', Oklahoma: 'OK', Oregon: 'OR', Pennsylvania: 'PA', 'Rhode Island': 'RI',
  'South Carolina': 'SC', 'South Dakota': 'SD', Tennessee: 'TN', Texas: 'TX', Utah: 'UT', Vermont: 'VT',
  Virginia: 'VA', Washington: 'WA', 'West Virginia': 'WV', Wisconsin: 'WI', Wyoming: 'WY',
  'Puerto Rico': 'PR', 'U.S. Virgin Islands': 'VI', Guam: 'GU', 'American Samoa': 'AS',
  'Northern Mariana Islands': 'MP',
};

/* `sleet` and `other` have no toggle of their own. `other` marks hours where the
   NWS gives a chance of precipitation without naming a type. */
export const PRECIP_ORDER = ['rain', 'snow', 'thunder', 'sleet', 'other'];

export const PRECIP_META = {
  rain: { label: 'Rain', color: '#4f9a6b' },
  snow: { label: 'Snow', color: '#4d8fd6' },
  thunder: { label: 'Thunder', color: '#e0a23a' },
  sleet: { label: 'Sleet', color: '#8d74b8' },
  other: { label: 'Precip', color: '#94a1ab' },
};

export const TEMP_COLOR = '#d6532b';
export const HUMID_COLOR = '#2f7fb4';

/* Midpoints of the NWS categorical coverage ranges shown in the graph hover text. */
export const COVERAGE_PCT = {
  'slight chance': 15,
  isolated: 15,
  patchy: 15,
  chance: 40,
  scattered: 40,
  areas: 40,
  likely: 65,
  numerous: 65,
  occasional: 65,
  definite: 90,
};

export class CoverageError extends Error {
  constructor(message = 'This location is outside weather.gov coverage.') {
    super(message);
    this.name = 'CoverageError';
  }
}

/* ------------------------------------------------------------------ *
 *  Dates and time (wall-clock helpers; no timezone drift)
 * ------------------------------------------------------------------ */

const pad2 = (n) => String(n).padStart(2, '0');

export function parseLocal(localIso) {
  if (!localIso) return null;
  const [datePart, timePart = '00:00:00'] = String(localIso).split('T');
  const [y, m, d] = datePart.split('-').map(Number);
  const [hh, mm] = timePart.split(':').map(Number);
  return new Date(y, m - 1, d, hh || 0, mm || 0);
}

export function addDays(isoDate, days) {
  const [y, m, d] = isoDate.split('-').map(Number);
  const date = new Date(Date.UTC(y, m - 1, d + days));
  return `${date.getUTCFullYear()}-${pad2(date.getUTCMonth() + 1)}-${pad2(date.getUTCDate())}`;
}

export function cleanText(value) {
  return String(value ?? '').replace(/[\u202f\u00a0]/g, ' ');
}

export function formatDateShort(isoDate) {
  const date = parseLocal(`${isoDate}T12:00:00`);
  return cleanText(new Intl.DateTimeFormat('en-US', { weekday: 'short', month: 'short', day: 'numeric' }).format(date));
}

export function formatWeekday(isoDate, style = 'long') {
  const date = parseLocal(`${isoDate}T12:00:00`);
  return cleanText(new Intl.DateTimeFormat('en-US', { weekday: style }).format(date));
}

export function formatHour12(hour) {
  const h = ((Math.round(Number(hour)) % 24) + 24) % 24;
  return `${h % 12 || 12} ${h < 12 ? 'AM' : 'PM'}`;
}

export function dateInZone(date, timeZone) {
  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone, year: 'numeric', month: '2-digit', day: '2-digit',
    }).formatToParts(date);
    const get = (type) => parts.find((p) => p.type === type)?.value;
    return `${get('year')}-${get('month')}-${get('day')}`;
  } catch {
    const d = new Date();
    return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
  }
}

export function zonedNow(timeZone, date = new Date()) {
  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
    }).formatToParts(date);
    const get = (type) => parts.find((p) => p.type === type)?.value;
    const day = `${get('year')}-${get('month')}-${get('day')}`;
    const hour = Number(get('hour'));
    const minute = Number(get('minute'));
    return {
      date: day,
      hour,
      minute,
      time: `${day}T${pad2(hour)}:${pad2(minute)}:00`,
      hourStart: `${day}T${pad2(hour)}:00:00`,
    };
  } catch {
    const d = date;
    const day = `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
    const hour = d.getHours();
    const minute = d.getMinutes();
    return {
      date: day,
      hour,
      minute,
      time: `${day}T${pad2(hour)}:${pad2(minute)}:00`,
      hourStart: `${day}T${pad2(hour)}:00:00`,
    };
  }
}

/* Local wall-clock time for the i-th hour of a 5 AM → 5 AM window. */
export function wallSlotLocal(startDate, addHours) {
  const [y, m, d] = startDate.split('-').map(Number);
  const date = new Date(Date.UTC(y, m - 1, d, 5 + addHours, 0, 0));
  return `${date.getUTCFullYear()}-${pad2(date.getUTCMonth() + 1)}-${pad2(date.getUTCDate())}T${pad2(date.getUTCHours())}:00:00`;
}

/* True for wall-clock hours that never happen: 2 AM on the night clocks spring forward. */
function isSkippedHour(localIso, timeZone) {
  if (!timeZone) return false;
  const date = localIso.slice(0, 10);
  const asUtc = serialLocal(localIso) * 60000;
  return [addDays(date, -1), addDays(date, 1)].every((day) => {
    const instant = new Date(asUtc - offsetHoursForZone(timeZone, day) * 3600000);
    return zonedNow(timeZone, instant).hourStart !== localIso;
  });
}

/* Stand-in for a skipped hour, so the curves stay connected across it. */
function bridgeHour(before, after, local) {
  const mid = (a, b) => (a == null || b == null ? a ?? b : (a + b) / 2);
  return {
    ...before,
    local,
    date: local.slice(0, 10),
    hour: Number(local.slice(11, 13)),
    tempF: mid(before.tempF, after.tempF),
    rh: mid(before.rh, after.rh),
    pop: mid(before.pop, after.pop),
    qpf: 0,
    snowIn: before.snowIn == null ? null : 0,
  };
}

function serialLocal(localIso) {
  const d = parseLocal(localIso);
  return Date.UTC(d.getFullYear(), d.getMonth(), d.getDate(), d.getHours(), d.getMinutes()) / 60000;
}

/* ------------------------------------------------------------------ *
 *  Display units
 * ------------------------------------------------------------------ */

export function displayTempF(fahrenheit, unit) {
  return unit === 'c' ? (fahrenheit - 32) * 5 / 9 : fahrenheit;
}

export function formatTemp(fahrenheit, unit) {
  if (fahrenheit == null || !Number.isFinite(Number(fahrenheit))) return '—';
  return `${Math.round(displayTempF(Number(fahrenheit), unit))}°`;
}

export function formatPrecip(inches, unit) {
  const value = Math.max(0, Number(inches) || 0);
  if (unit === 'c') {
    const mm = value * 25.4;
    if (value > 0 && mm < 0.05) return '<0.1 mm';
    return `${mm.toFixed(1)} mm`;
  }
  if (value > 0 && value < 0.005) return '<0.01 in';
  return `${value.toFixed(2)} in`;
}

export function placeLabel(place) {
  if (!place) return '';
  const name = String(place.name || '').trim();
  const rawAdmin = String(place.admin1 || '').trim();
  const admin = STATE_ABBR[rawAdmin] || rawAdmin;
  if (admin && admin.toLowerCase() !== name.toLowerCase()) return `${name}, ${admin}`;
  return name || admin || 'Your location';
}

/* ------------------------------------------------------------------ *
 *  NWS point lookup + hourly digital forecast (DWML)
 * ------------------------------------------------------------------ */

export async function fetchNwsPoint(latitude, longitude) {
  const url = `https://api.weather.gov/points/${Number(latitude).toFixed(4)},${Number(longitude).toFixed(4)}`;
  let response;
  try {
    response = await fetch(url, { headers: { Accept: 'application/geo+json' } });
  } catch {
    throw new Error('Could not reach the National Weather Service.');
  }
  if (response.status === 404 || response.status === 400) throw new CoverageError();
  if (!response.ok) throw new Error(`National Weather Service lookup failed (${response.status}).`);
  const payload = await response.json();
  const props = payload?.properties;
  if (!props) throw new CoverageError();
  const rel = props.relativeLocation?.properties || {};
  return {
    city: rel.city || '',
    state: rel.state || '',
    timeZone: props.timeZone || 'America/New_York',
    gridUrl: props.forecastGridData || '',
  };
}

/* Forecast snow depth, the same numbers weather.gov prints on its hourly graph.
   Returns [{ start, hours, inches }] blocks, usually 6 hours each. */
export async function fetchSnowBlocks(latitude, longitude) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const { gridUrl } = await fetchNwsPoint(latitude, longitude);
    if (!gridUrl) return null;
    const response = await fetch(gridUrl, { signal: controller.signal });
    if (!response.ok) return null;
    const layer = (await response.json())?.properties?.snowfallAmount;
    if (!Array.isArray(layer?.values) || !layer.values.length) return null;
    const perInch = String(layer.uom || '').endsWith(':cm') ? 2.54 : 25.4;
    return layer.values.map(({ validTime, value }) => {
      const [start, duration = ''] = String(validTime).split('/');
      const match = duration.match(/^P(?:(\d+)D)?(?:T(?:(\d+)H)?)?/) || [];
      return {
        start: Date.parse(start),
        hours: Number(match[1] || 0) * 24 + Number(match[2] || 0),
        inches: Math.max(0, Number(value) || 0) / perInch,
      };
    }).filter((block) => Number.isFinite(block.start) && block.hours > 0);
  } finally {
    clearTimeout(timer);
  }
}

/* Spread each block over its hours in proportion to the snow water forecast in
   them, so a block adds up to weather.gov's number. Hours already gone keep an
   even share. The result has no entry for hours beyond the published blocks. */
function snowDepthByHour(blocks, forecastByLocal, timeZone) {
  const depth = new Map();
  if (!timeZone) return depth;
  for (const block of blocks || []) {
    const locals = Array.from({ length: block.hours }, (_, i) => zonedNow(timeZone, new Date(block.start + i * 3600000)).hourStart);
    const forecast = locals.map((local) => forecastByLocal.get(local) || null);
    const left = forecast.filter(Boolean).length;
    const snowWater = forecast.map((hour) => {
      if (!hour) return 0;
      const types = forecastTypesFor(hour);
      const total = types.reduce((sum, t) => sum + t.weight, 0);
      return total ? (hour.qpf || 0) * (types.find((t) => t.key === 'snow')?.weight || 0) / total : 0;
    });
    const water = forecast.map((hour) => hour?.qpf || 0);
    const present = forecast.map((hour) => (hour ? 1 : 0));
    const weights = [snowWater, water, present].find((list) => list.some((v) => v > 0)) || present;
    const weightTotal = weights.reduce((sum, v) => sum + v, 0);
    locals.forEach((local, i) => {
      const inches = forecast[i]
        ? block.inches * (left / block.hours) * (weights[i] / weightTotal)
        : block.inches / block.hours;
      depth.set(local, (depth.get(local) || 0) + inches);
    });
  }
  return depth;
}

export async function fetchDwml(latitude, longitude) {
  const params = new URLSearchParams({
    lat: Number(latitude).toFixed(4),
    lon: Number(longitude).toFixed(4),
    unit: '0',
    lg: 'english',
    FcstType: 'digitalDWML',
  });
  const url = `https://forecast.weather.gov/MapClick.php?${params.toString()}`;
  let response;
  try {
    response = await fetch(url);
  } catch {
    throw new Error('Could not reach weather.gov.');
  }
  if (response.status === 400 || response.status === 404) throw new CoverageError();
  if (!response.ok) throw new Error(`weather.gov returned an error (${response.status}).`);
  const buffer = await response.arrayBuffer();
  return new TextDecoder('iso-8859-1').decode(buffer);
}

function valueTexts(element) {
  if (!element) return [];
  return Array.from(element.children).map((child) => child.textContent.trim());
}

function toNumberOrNull(text) {
  if (text === '' || text === undefined || text === null) return null;
  const value = Number(text);
  return Number.isFinite(value) ? value : null;
}

export function parseDwml(xmlText) {
  const doc = new DOMParser().parseFromString(xmlText, 'text/xml');
  const root = doc.documentElement;
  if (!root || root.localName !== 'dwml' || doc.querySelector('parsererror')) {
    throw new CoverageError('weather.gov did not return an hourly forecast for this point.');
  }

  const params = Array.from(root.querySelectorAll('parameters > *'));
  if (!params.length) throw new CoverageError('weather.gov did not return an hourly forecast for this point.');

  const layoutKey = params[0]?.getAttribute('time-layout');
  const layouts = Array.from(root.querySelectorAll('time-layout'));
  const layout = layouts.find((l) => l.querySelector('layout-key')?.textContent.trim() === layoutKey) || layouts[0];
  const starts = layout ? Array.from(layout.querySelectorAll('start-valid-time')).map((el) => el.textContent.trim()) : [];
  if (!starts.length) throw new Error('The forecast arrived without any hours.');

  const findParam = (tag, type) => params.find((el) => el.localName === tag && (type === undefined || el.getAttribute('type') === type));
  const getByType = (tag, type) => valueTexts(findParam(tag, type));

  const temps = getByType('temperature', 'hourly');
  const pops = valueTexts(findParam('probability-of-precipitation'));
  const skies = valueTexts(findParam('cloud-amount', 'total'));
  const humidities = valueTexts(findParam('humidity', 'relative'));
  const qpfs = valueTexts(findParam('hourly-qpf'));

  // Each weather slot holds <weather-conditions> with type/coverage values (rain, snow,
  // thunderstorms, etc.). A bare numeric <value>, when present, is a WMO weather code.
  const weatherParam = findParam('weather');
  const weatherSlots = weatherParam ? Array.from(weatherParam.children) : [];

  const hours = starts.map((iso, i) => {
    const local = iso.slice(0, 19);
    const conditions = weatherSlots[i];
    const weatherValues = conditions ? Array.from(conditions.querySelectorAll('value')) : [];
    const weather = weatherValues
      .filter((el) => el.getAttribute('weather-type'))
      .map((el) => ({
        type: (el.getAttribute('weather-type') || '').toLowerCase(),
        coverage: (el.getAttribute('coverage') || '').toLowerCase(),
      }));
    const codeValue = weatherValues.find((el) => !el.getAttribute('weather-type') && el.textContent.trim() !== '');
    const weatherCode = codeValue ? toNumberOrNull(codeValue.textContent.trim()) : null;

    return {
      id: i,
      iso,
      local,
      offset: iso.slice(19),
      date: local.slice(0, 10),
      hour: Number(local.slice(11, 13)),
      tempF: toNumberOrNull(temps[i]),
      pop: toNumberOrNull(pops[i]),
      sky: toNumberOrNull(skies[i]),
      rh: toNumberOrNull(humidities[i]),
      qpf: toNumberOrNull(qpfs[i]),
      weatherCode,
      weather,
    };
  });

  const location = root.querySelector('location');
  const point = location?.querySelector('point');

  return {
    created: root.querySelector('creation-date')?.textContent.trim() || '',
    center: root.querySelector('source > production-center')?.textContent.trim() || 'National Weather Service',
    point: point ? { latitude: Number(point.getAttribute('latitude')), longitude: Number(point.getAttribute('longitude')) } : null,
    hours,
  };
}

/* ------------------------------------------------------------------ *
 *  Recent history (Open-Meteo past_days) — used only for elapsed hours
 * ------------------------------------------------------------------ */

export async function fetchHistory(latitude, longitude, timeZone) {
  const params = new URLSearchParams({
    latitude: Number(latitude).toFixed(4),
    longitude: Number(longitude).toFixed(4),
    hourly: 'temperature_2m,relative_humidity_2m,precipitation_probability,precipitation,rain,showers,snowfall,weather_code',
    past_days: '1',
    forecast_days: '1',
    timezone: timeZone || 'auto',
    temperature_unit: 'fahrenheit',
    precipitation_unit: 'inch',
  });
  const response = await fetch(`https://api.open-meteo.com/v1/forecast?${params.toString()}`);
  if (!response.ok) throw new Error(`Open-Meteo history failed (${response.status}).`);
  const data = await response.json();
  const hourly = data?.hourly;
  if (!hourly || !Array.isArray(hourly.time)) throw new Error('Open-Meteo history response was incomplete.');
  const num = (value) => (value === null || value === undefined || !Number.isFinite(Number(value)) ? null : Number(value));
  const map = new Map();
  // Temperature and humidity are readings at the timestamp, but precipitation values
  // (and the weather code derived from them) describe the hour before it. The hour
  // starting at time[i] therefore takes its precipitation from the next entry.
  for (let i = 0; i < hourly.time.length; i += 1) {
    const p = i + 1;
    const key = `${hourly.time[i]}:00`;
    map.set(key, {
      tempF: num(hourly.temperature_2m?.[i]),
      rh: num(hourly.relative_humidity_2m?.[i]),
      pop: num(hourly.precipitation_probability?.[p]),
      precipIn: num(hourly.precipitation?.[p]) ?? 0,
      rainIn: num(hourly.rain?.[p]) ?? 0,
      showersIn: num(hourly.showers?.[p]) ?? 0,
      snowfallIn: num(hourly.snowfall?.[p]) ?? 0,
      weatherCode: num(hourly.weather_code?.[p]),
    });
  }
  return map;
}

/* ------------------------------------------------------------------ *
 *  Night shading (approximate NOAA sunrise/sunset, in hours from 5 AM)
 * ------------------------------------------------------------------ */

function solarLocalHours(isoDate, latitude, longitude, offsetHours, sunrise) {
  const date = parseLocal(`${isoDate}T12:00:00`);
  const start = new Date(date.getFullYear(), 0, 0);
  const dayOfYear = Math.floor((date - start) / 86400000);
  const rad = (deg) => (deg * Math.PI) / 180;
  const deg = (r) => (r * 180) / Math.PI;
  const lngHour = longitude / 15;
  const t = dayOfYear + (((sunrise ? 6 : 18) - lngHour) / 24);
  const M = 0.9856 * t - 3.289;
  let L = (M + 1.916 * Math.sin(rad(M)) + 0.02 * Math.sin(rad(2 * M)) + 282.634) % 360;
  if (L < 0) L += 360;
  let RA = deg(Math.atan(0.91764 * Math.tan(rad(L)))) % 360;
  if (RA < 0) RA += 360;
  RA += Math.floor(L / 90) * 90 - Math.floor(RA / 90) * 90;
  RA /= 15;
  const sinDec = 0.39782 * Math.sin(rad(L));
  const cosDec = Math.cos(Math.asin(sinDec));
  const cosH = (Math.cos(rad(90.833)) - sinDec * Math.sin(rad(latitude))) / (cosDec * Math.cos(rad(latitude)));
  if (cosH > 1 || cosH < -1) return null;
  let H = sunrise ? 360 - deg(Math.acos(cosH)) : deg(Math.acos(cosH));
  H /= 15;
  const T = H + RA - 0.06571 * t - 6.622;
  const UT = (((T - lngHour) % 24) + 24) % 24;
  return (((UT + offsetHours) % 24) + 24) % 24;
}

function offsetHoursForZone(timeZone, isoDate) {
  try {
    const date = new Date(`${isoDate}T12:00:00Z`);
    const parts = new Intl.DateTimeFormat('en-US', { timeZone, timeZoneName: 'longOffset' }).formatToParts(date);
    const name = parts.find((p) => p.type === 'timeZoneName')?.value || '';
    const match = name.match(/GMT([+-])(\d{1,2})(?::(\d{2}))?/);
    if (!match) return 0;
    return (match[1] === '-' ? -1 : 1) * (Number(match[2]) + Number(match[3] || 0) / 60);
  } catch {
    return 0;
  }
}

/* Night bands as [startHour, endHour] offsets from the 5 AM window start. */
export function nightBands(startDate, latitude, longitude, timeZone) {
  const endDate = addDays(startDate, 1);
  const off1 = offsetHoursForZone(timeZone, startDate);
  const off2 = offsetHoursForZone(timeZone, endDate);
  const sr1 = solarLocalHours(startDate, latitude, longitude, off1, true);
  const ss1 = solarLocalHours(startDate, latitude, longitude, off1, false);
  const sr2 = solarLocalHours(endDate, latitude, longitude, off2, true);
  const bands = [];
  const add = (a, b) => {
    const start = Math.max(0, a);
    const end = Math.min(24, b);
    if (end - start > 0.03) bands.push([start, end]);
  };

  if (sr1 != null) add(0, sr1 - 5);
  if (ss1 != null) {
    const end = sr2 != null ? 24 + sr2 - 5 : 24;
    add(ss1 - 5, end);
  }
  return bands;
}

/* ------------------------------------------------------------------ *
 *  Precipitation typing (forecast + recent history)
 * ------------------------------------------------------------------ */

const isSleet = (type) => type.includes('sleet') || type.includes('ice pellet');

function forecastTypesFor(hour) {
  const weights = new Map();
  let sleet = 0;
  for (const condition of hour.weather || []) {
    const type = String(condition.type || '').toLowerCase();
    let key = null;
    if (type.includes('thunder')) key = 'thunder';
    else if (type.includes('snow') || type.includes('flurr')) key = 'snow';
    else if (type.includes('rain') || type.includes('drizzle') || type.includes('shower')) key = 'rain';
    const weight = COVERAGE_PCT[condition.coverage] || 20;
    if (!key && isSleet(type)) sleet = Math.max(sleet, weight);
    if (!key) continue;
    weights.set(key, Math.max(weights.get(key) || 0, weight));
  }
  // Sleet mixed with a named type stays part of that type, so its totals don't change.
  if (!weights.size && sleet) weights.set('sleet', sleet);
  return normalizeTypes([...weights.entries()].map(([key, weight]) => ({ key, weight })));
}

/* Map a WMO weather code (Open-Meteo history) to an icon family. */
export function conditionFromCode(code) {
  const c = Number(code);
  if (code === null || code === undefined || !Number.isFinite(c)) return 'cloudy';
  if (c === 0) return 'clear';
  if (c === 1 || c === 2) return 'partly';
  if (c === 3) return 'cloudy';
  if (c === 45 || c === 48) return 'fog';
  if (c >= 51 && c <= 57) return 'drizzle';
  if ((c >= 61 && c <= 67) || (c >= 80 && c <= 82)) return 'rain';
  if ((c >= 71 && c <= 77) || c === 85 || c === 86) return 'snow';
  if (c >= 95) return 'thunder';
  return 'cloudy';
}

function conditionFromForecast(hour) {
  const types = (hour.weather || []).map((w) => String(w.type || '').toLowerCase());
  if (types.some((t) => t.includes('thunder'))) return 'thunder';
  if (types.some((t) => t.includes('snow') || t.includes('flurr'))) return 'snow';
  if (types.some((t) => t.includes('rain') || t.includes('drizzle') || t.includes('shower'))) return 'rain';
  if (types.some(isSleet)) return 'sleet';
  const sky = hour.sky == null ? 0 : hour.sky;
  if (sky >= 78) return 'cloudy';
  if (sky >= 35) return 'partly';
  return 'clear';
}

const SNOW_CODES = new Set([71, 72, 73, 74, 75, 76, 77, 85, 86]);
const RAIN_CODES = new Set([51, 52, 53, 54, 55, 61, 62, 63, 64, 65, 80, 81, 82]);
const THUNDER_CODES = new Set([95, 96, 99]);

function pastTypesFor(om) {
  const code = om.weatherCode == null ? null : Number(om.weatherCode);
  const rainAmount = (om.rainIn || 0) + (om.showersIn || 0);
  // Open-Meteo's snowfall is depth at a fixed 7:1; convert to water to compare with rain.
  const snowAmount = (om.snowfallIn || 0) / 7;
  if (THUNDER_CODES.has(code)) return [{ key: 'thunder', weight: 1 }];

  const types = [];
  if (SNOW_CODES.has(code) || snowAmount > 0) types.push({ key: 'snow', weight: snowAmount > 0 ? snowAmount : 1 });
  if (RAIN_CODES.has(code) || rainAmount > 0) types.push({ key: 'rain', weight: rainAmount > 0 ? rainAmount : 1 });
  return types;
}

function normalizeTypes(types) {
  const merged = new Map();
  for (const entry of types) {
    if (!PRECIP_META[entry.key] || !(entry.weight > 0)) continue;
    merged.set(entry.key, (merged.get(entry.key) || 0) + entry.weight);
  }
  return [...merged.entries()].map(([key, weight]) => ({ key, weight }));
}

function withUntyped(types, pop) {
  return types.length || !(pop > 0) ? types : [{ key: 'other', weight: 1 }];
}

function hourFromForecast(fh, source, snowIn = null) {
  return {
    local: fh.local,
    date: fh.date,
    hour: fh.hour,
    tempF: fh.tempF,
    rh: fh.rh,
    pop: fh.pop == null ? 0 : fh.pop,
    types: withUntyped(forecastTypesFor(fh), fh.pop),
    qpf: fh.qpf == null ? 0 : fh.qpf,
    snowIn, // depth; null when weather.gov hasn't published one
    kind: conditionFromForecast(fh),
    source,
  };
}

function hourFromHistory(om, local) {
  const pop = om.pop == null ? 0 : om.pop;
  return {
    local,
    date: local.slice(0, 10),
    hour: Number(local.slice(11, 13)),
    tempF: om.tempF,
    rh: om.rh,
    pop,
    types: withUntyped(normalizeTypes(pastTypesFor(om)), pop),
    qpf: om.precipIn || 0,
    snowIn: om.snowfallIn || 0,
    kind: conditionFromCode(om.weatherCode),
    source: 'past',
  };
}

/* ------------------------------------------------------------------ *
 *  Build the swipeable 5 AM → 5 AM pages
 * ------------------------------------------------------------------ */

export function buildDays({ data, history, snow = null, now, latitude = null, longitude = null, timeZone = '' }) {
  const forecastByLocal = new Map(data.hours.map((hour) => [hour.local, hour]));
  const snowDepth = snowDepthByHour(snow, forecastByLocal, timeZone);
  const days = [];
  // Before 5 AM the current hour still belongs to the tape that began yesterday.
  const lead = now.hour < 5 ? -1 : 0;

  for (let offset = 0; offset <= 7; offset += 1) {
    const dayOffset = offset + lead;
    const startDate = addDays(now.date, dayOffset);
    const endDate = addDays(startDate, 1);
    const endLocal = `${endDate}T05:00:00`;
    const bands = latitude != null && longitude != null
      ? nightBands(startDate, Number(latitude), Number(longitude), timeZone)
      : [];
    const hours = [];
    const skipped = [];
    let forecastComplete = true;
    let hasAny = false;

    for (let i = 0; i < 24; i += 1) {
      const local = wallSlotLocal(startDate, i);
      const isPast = offset === 0 && local < now.hourStart;
      const forecastHour = forecastByLocal.get(local) || null;
      const historyHour = isPast ? history?.get(local) || null : null;
      let built = null;

      if (isPast) {
        if (historyHour) built = hourFromHistory(historyHour, local);
        else if (forecastHour) built = hourFromForecast(forecastHour, 'past', snowDepth.get(local));
      } else if (forecastHour) {
        built = hourFromForecast(forecastHour, 'forecast', snowDepth.get(local));
      }

      if (!built && isSkippedHour(local, timeZone)) skipped.push(i);
      else if (!isPast && !forecastHour) forecastComplete = false;
      if (built) hasAny = true;
      hours.push(built);
    }
    for (const i of skipped) {
      if (hours[i - 1] && hours[i + 1]) hours[i] = bridgeHour(hours[i - 1], hours[i + 1], wallSlotLocal(startDate, i));
    }

    if (offset === 0 && !hasAny) break;
    if (offset > 0 && !forecastComplete) break;

    let nowOffsetHours = null;
    if (offset === 0) {
      const startLocal = `${startDate}T05:00:00`;
      const startMin = serialLocal(startLocal);
      const nowMin = serialLocal(now.time);
      const endMin = serialLocal(endLocal);
      if (nowMin >= startMin && nowMin < endMin) nowOffsetHours = (nowMin - startMin) / 60;
    }

    const temperatures = hours.filter(Boolean).map((h) => h.tempF).filter((v) => v != null && Number.isFinite(v));
    const noonHour = hours[7];
    const iconHour = noonHour && noonHour.kind
      ? noonHour
      : hours.find((h) => h && h.hour >= 9 && h.hour <= 17) || hours.find(Boolean) || null;

    let dateLabel;
    if (dayOffset === -1) dateLabel = `Overnight · ${formatDateShort(startDate)}`;
    else if (dayOffset === 0) dateLabel = `Today · ${formatDateShort(startDate)}`;
    else if (dayOffset === 1) dateLabel = `Tomorrow · ${formatDateShort(startDate)}`;
    else dateLabel = formatDateShort(startDate);

    days.push({
      offset,
      dayOffset,
      startDate,
      endDate,
      startLocal: `${startDate}T05:00:00`,
      endLocal,
      hours,
      highF: temperatures.length ? Math.max(...temperatures) : null,
      lowF: temperatures.length ? Math.min(...temperatures) : null,
      iconKind: iconHour ? iconHour.kind : 'partly',
      nightBands: bands,
      nowOffsetHours,
      dateLabel,
      hasPast: hours.some((h) => h && h.source === 'past'),
      full: hours.every(Boolean),
      forecastComplete,
    });

    if (offset === 0 && !forecastComplete) break;
  }

  return days;
}
