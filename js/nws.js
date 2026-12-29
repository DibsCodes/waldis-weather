/* Data access + helpers for weather.gov's hourly "digital" forecast (the feed behind
   the NWS hourly graph view). Everything stays client-side: both weather.gov
   endpoints allow cross-origin reads. */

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

export class CoverageError extends Error {
  constructor(message = 'This location is outside weather.gov coverage.') {
    super(message);
    this.name = 'CoverageError';
  }
}

/* ------------------------------------------------------------------ *
 *  Dates, times and units (all wall-clock helpers avoid timezone drift)
 * ------------------------------------------------------------------ */

export function parseLocal(localIso) {
  if (!localIso) return null;
  const [datePart, timePart = '00:00:00'] = String(localIso).split('T');
  const [y, m, d] = datePart.split('-').map(Number);
  const [hh, mm] = timePart.split(':').map(Number);
  return new Date(y, m - 1, d, hh || 0, mm || 0);
}

export function addDays(isoDate, days) {
  const date = parseLocal(`${isoDate}T12:00:00`);
  date.setDate(date.getDate() + days);
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function cleanText(value) {
  return String(value ?? '').replace(/[\u202f\u00a0]/g, ' ');
}

export function formatDateLong(isoDate) {
  const date = parseLocal(`${isoDate}T12:00:00`);
  return cleanText(new Intl.DateTimeFormat('en-US', { weekday: 'long', month: 'long', day: 'numeric' }).format(date));
}

export function formatDateShort(isoDate) {
  const date = parseLocal(`${isoDate}T12:00:00`);
  return cleanText(new Intl.DateTimeFormat('en-US', { weekday: 'short', month: 'short', day: 'numeric' }).format(date));
}

export function formatMonthDay(isoDate) {
  const date = parseLocal(`${isoDate}T12:00:00`);
  return cleanText(new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric' }).format(date));
}

export function formatWeekday(isoDate, style = 'long') {
  const date = parseLocal(`${isoDate}T12:00:00`);
  return cleanText(new Intl.DateTimeFormat('en-US', { weekday: style }).format(date));
}

export function formatHour12(hour) {
  const h = ((Math.round(Number(hour)) % 24) + 24) % 24;
  return `${h % 12 || 12} ${h < 12 ? 'AM' : 'PM'}`;
}

export function dateOfLocal(localIso) {
  return String(localIso).slice(0, 10);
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
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }
}

export function clockInZone(date, timeZone) {
  try {
    return cleanText(new Intl.DateTimeFormat('en-US', { timeZone, hour: 'numeric', minute: '2-digit' }).format(date));
  } catch {
    return cleanText(new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: '2-digit' }).format(date));
  }
}

/* Converts between °F/mph (what the feed uses) and what the visitor wants to see. */
export function displayTempF(fahrenheit, unit) {
  return unit === 'c' ? (fahrenheit - 32) * 5 / 9 : fahrenheit;
}

export function displayWindMph(mph, unit) {
  return unit === 'c' ? mph * 1.609344 : mph;
}

export function unitLabels(unit) {
  return unit === 'c' ? { temp: '°C', wind: 'km/h' } : { temp: '°F', wind: 'mph' };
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
 *  NWS point lookup (for browser geolocation / raw coordinates)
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
    gridId: props.gridId || '',
    gridX: props.gridX,
    gridY: props.gridY,
  };
}

/* ------------------------------------------------------------------ *
 *  The hourly digital forecast (DWML), linked as "Get as XML" on the
 *  weather.gov hourly graph page and generated from the same NDFD data.
 * ------------------------------------------------------------------ */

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
  const dews = getByType('temperature', 'dew point');
  const chills = getByType('temperature', 'wind chill');
  const pops = valueTexts(findParam('probability-of-precipitation'));
  const winds = getByType('wind-speed', 'sustained');
  const gusts = getByType('wind-speed', 'gust');
  const dirs = valueTexts(findParam('direction', 'wind'));
  const skies = valueTexts(findParam('cloud-amount', 'total'));
  const humidities = valueTexts(findParam('humidity', 'relative'));
  const qpfs = valueTexts(findParam('hourly-qpf'));

  const weatherParam = findParam('weather');
  const weatherSlots = weatherParam ? Array.from(weatherParam.children) : [];

  const hours = starts.map((iso, i) => {
    const local = iso.slice(0, 19);
    const weatherConditions = weatherSlots[i];
    const weather = weatherConditions
      ? Array.from(weatherConditions.children)
          .filter((el) => el.localName === 'value')
          .map((el) => ({
            type: (el.getAttribute('weather-type') || '').toLowerCase(),
            coverage: (el.getAttribute('coverage') || '').toLowerCase(),
          }))
          .filter((w) => w.type)
      : [];

    return {
      id: i,
      iso,
      local,
      offset: iso.slice(19),
      date: local.slice(0, 10),
      hour: Number(local.slice(11, 13)),
      tempF: toNumberOrNull(temps[i]),
      dewF: toNumberOrNull(dews[i]),
      chillF: toNumberOrNull(chills[i]),
      pop: toNumberOrNull(pops[i]),
      windSpeed: toNumberOrNull(winds[i]),
      gust: toNumberOrNull(gusts[i]),
      windDir: toNumberOrNull(dirs[i]),
      sky: toNumberOrNull(skies[i]),
      rh: toNumberOrNull(humidities[i]),
      qpf: toNumberOrNull(qpfs[i]),
      weather,
    };
  });

  const location = root.querySelector('location');
  const point = location?.querySelector('point');
  const description =
    location?.querySelector('area-description')?.textContent.trim() ||
    location?.querySelector('description')?.textContent.trim() ||
    location?.querySelector('city')?.textContent.trim() ||
    '';

  return {
    created: root.querySelector('creation-date')?.textContent.trim() || '',
    center: root.querySelector('source > production-center')?.textContent.trim() || 'National Weather Service',
    description,
    point: point ? { latitude: Number(point.getAttribute('latitude')), longitude: Number(point.getAttribute('longitude')) } : null,
    hours,
  };
}

/* ------------------------------------------------------------------ *
 *  The 5 AM → 5 AM forecast window
 * ------------------------------------------------------------------ */

export function windowBounds(startDate) {
  const endDate = addDays(startDate, 1);
  return {
    startDate,
    endDate,
    startLocal: `${startDate}T05:00:00`,
    endLocal: `${endDate}T05:00:00`,
  };
}

export function hoursInWindow(data, startDate) {
  if (!data) return [];
  const { startLocal, endLocal } = windowBounds(startDate);
  return data.hours.filter((hour) => hour.local >= startLocal && hour.local < endLocal);
}

export function windowOffsets(data, timezone) {
  const today = dateInZone(new Date(), timezone);
  const offsets = [];
  for (let offset = -2; offset <= 8; offset += 1) {
    const startDate = addDays(today, offset);
    if (hoursInWindow(data, startDate).length) offsets.push(offset);
  }
  return offsets;
}

/* ------------------------------------------------------------------ *
 *  Night shading (approximate NOAA sunrise/sunset)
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

/* Returns night bands as [startHour, endHour] offsets from the 5 AM window start. */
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
 *  Precipitation types and categorical coverage (NDFD categories)
 * ------------------------------------------------------------------ */

export const PRECIP_TYPES = [
  { key: 'rain', label: 'Rain', color: '#2f8a55' },
  { key: 'thunder', label: 'Thunder', color: '#c94436' },
  { key: 'snow', label: 'Snow', color: '#2f8fd0' },
  { key: 'freezing-rain', label: 'Freezing rain', color: '#8557b5' },
  { key: 'sleet', label: 'Sleet', color: '#d6852a' },
];

export const COVERAGE_INFO = {
  'slight chance': { level: 1, name: 'Slight chance', range: '10–20%', pct: 15 },
  isolated: { level: 1, name: 'Isolated', range: '10–20%', pct: 15 },
  patchy: { level: 1, name: 'Patchy', range: '10–20%', pct: 15 },
  chance: { level: 2, name: 'Chance', range: '30–50%', pct: 40 },
  scattered: { level: 2, name: 'Scattered', range: '30–50%', pct: 40 },
  areas: { level: 2, name: 'Areas', range: '30–50%', pct: 40 },
  likely: { level: 3, name: 'Likely', range: '60–70%', pct: 65 },
  numerous: { level: 3, name: 'Numerous', range: '60–70%', pct: 65 },
  occasional: { level: 4, name: 'Occasional', range: '60–70%', pct: 65 },
  definite: { level: 4, name: 'Definite', range: '80–100%', pct: 90 },
};

export const COVERAGE_LEVELS = ['', 'SChc', 'Chc', 'Lkly', 'Ocnl'];

export function precipKeyForWeatherType(type) {
  const t = String(type || '').toLowerCase();
  if (!t) return null;
  if (t.includes('thunder')) return 'thunder';
  if (t.includes('freezing rain') || t.includes('freezing drizzle')) return 'freezing-rain';
  if (t.includes('sleet') || t.includes('ice pellets')) return 'sleet';
  if (t.includes('snow') || t.includes('flurr')) return 'snow';
  if (t.includes('rain') || t.includes('drizzle') || t.includes('shower')) return 'rain';
  return null;
}

/* For one hour: Map<typeKey, {level, name, range, pct, rawCoverage}>. */
export function precipForHour(hour) {
  const result = new Map();
  for (const condition of hour.weather || []) {
    const key = precipKeyForWeatherType(condition.type);
    const info = COVERAGE_INFO[condition.coverage];
    if (!key || !info) continue;
    const previous = result.get(key);
    if (!previous || info.level > previous.level) {
      result.set(key, { ...info, rawCoverage: condition.coverage });
    }
  }
  return result;
}

export function activePrecipTypes(hours) {
  const maps = hours.map((hour) => precipForHour(hour));
  const active = [];
  for (const type of PRECIP_TYPES) {
    let peak = null;
    for (const map of maps) {
      const info = map.get(type.key);
      if (info && (!peak || info.level > peak.level)) peak = info;
    }
    if (peak) active.push({ ...type, peak });
  }
  return active;
}

export function cardinal(degrees) {
  if (degrees == null || !Number.isFinite(Number(degrees))) return '';
  const names = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
  return names[Math.round((((Number(degrees) % 360) + 360) % 360) / 45) % 8];
}
