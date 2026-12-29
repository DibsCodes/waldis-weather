/* Waldi's Weather — hourly forecast graphs built from weather.gov data. */

import {
  CoverageError,
  NWS_COUNTRIES,
  activePrecipTypes,
  addDays,
  cardinal,
  cleanText,
  clockInZone,
  dateInZone,
  displayTempF,
  displayWindMph,
  fetchDwml,
  fetchNwsPoint,
  formatDateLong,
  formatDateShort,
  formatHour12,
  formatMonthDay,
  formatWeekday,
  hoursInWindow,
  parseDwml,
  parseLocal,
  placeLabel,
  unitLabels,
  windowOffsets,
} from './nws.js';
import { SERIES_COLORS, buildChart, hoverMarkup } from './chart.js';

const STORAGE = {
  place: 'waldis-weather:graph:place:v1',
  cache: 'waldis-weather:graph:cache:v1',
  unit: 'waldis-weather:graph:unit:v1',
  recent: 'waldis-weather:graph:recent:v1',
};

const DEFAULT_PLACE = {
  latitude: 40.9312,
  longitude: -73.8988,
  name: 'Yonkers',
  admin1: 'New York',
  timezone: 'America/New_York',
  countryCode: 'US',
};

const GEOCODE_URL = 'https://geocoding-api.open-meteo.com/v1/search';
const IP_URL = 'https://get.geojs.io/v1/ip/geo.json';

const state = {
  place: null,
  data: null,
  fetchedAt: 0,
  unit: 'f',
  recent: [],
  dayOffset: 0,
  availableOffsets: [],
  window: null,
  chart: null,
  selectedId: null,
  attemptPlace: null,
  requestId: 0,
  refreshing: false,
  search: { items: [], active: -1, mode: 'recent', query: '' },
  searchSeq: 0,
  searchAbort: null,
  searchTimer: 0,
  toastTimer: 0,
};

const $ = (id) => document.getElementById(id);

const els = {
  loadingState: $('loadingState'),
  errorState: $('errorState'),
  errorTitle: $('errorTitle'),
  errorCopy: $('errorCopy'),
  retryBtn: $('retryBtn'),
  appView: $('appView'),
  toast: $('toast'),
  placeName: $('placeName'),
  placeSub: $('placeSub'),
  prevDay: $('prevDay'),
  nextDay: $('nextDay'),
  dayNavMain: $('dayNavMain'),
  dayNavSub: $('dayNavSub'),
  statsGrid: $('statsGrid'),
  refreshBtn: $('refreshBtn'),
  updatedLabel: $('updatedLabel'),
  officeLabel: $('officeLabel'),
  readout: $('readout'),
  readoutDate: $('readoutDate'),
  readoutHour: $('readoutHour'),
  readoutItems: $('readoutItems'),
  notice: $('notice'),
  chartScroller: $('chartScroller'),
  chartStage: $('chartStage'),
  sourceLink: $('sourceLink'),
  searchWrap: $('searchWrap'),
  searchInput: $('searchInput'),
  searchResults: $('searchResults'),
  locateBtn: $('locateBtn'),
  unitButtons: Array.from(document.querySelectorAll('.unit-toggle button')),
};

/* ------------------------------------------------------------------ *
 *  Small helpers
 * ------------------------------------------------------------------ */

const escapeHtml = (value) =>
  String(value ?? '').replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));

function readJson(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

function writeJson(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* Private browsing or a full quota should not break the forecast. */
  }
}

function readText(key) {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeText(key, value) {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* Ignore. */
  }
}

function flagEmoji(countryCode) {
  const code = String(countryCode || '').trim().toUpperCase();
  if (!/^[A-Z]{2}$/.test(code)) return '🇺🇸';
  return String.fromCodePoint(...[...code].map((ch) => 0x1f1e6 + ch.charCodeAt(0) - 65));
}

function normalizePlace(raw) {
  return {
    latitude: Number(raw.latitude),
    longitude: Number(raw.longitude),
    name: String(raw.name || '').trim(),
    admin1: String(raw.admin1 || '').trim(),
    timezone: String(raw.timezone || '').trim(),
    countryCode: String(raw.countryCode || raw.country_code || 'US').trim().toUpperCase(),
  };
}

function zonedNow(timeZone) {
  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
    }).formatToParts(new Date());
    const get = (type) => parts.find((p) => p.type === type)?.value;
    return {
      date: `${get('year')}-${get('month')}-${get('day')}`,
      hour: Number(get('hour')),
      minute: Number(get('minute')),
    };
  } catch {
    const now = new Date();
    return {
      date: `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`,
      hour: now.getHours(),
      minute: now.getMinutes(),
    };
  }
}

function showToast(message) {
  els.toast.textContent = message;
  els.toast.classList.add('is-visible');
  clearTimeout(state.toastTimer);
  state.toastTimer = setTimeout(() => els.toast.classList.remove('is-visible'), 4300);
}

/* ------------------------------------------------------------------ *
 *  URL <-> place
 * ------------------------------------------------------------------ */

function readUrlPlace() {
  const params = new URLSearchParams(window.location.search);
  const lat = Number(params.get('lat'));
  const lon = Number(params.get('lon'));
  if (!params.has('lat') || !params.has('lon') || !Number.isFinite(lat) || !Number.isFinite(lon)) return null;
  if (Math.abs(lat) > 90 || Math.abs(lon) > 180) return null;
  return {
    latitude: lat,
    longitude: lon,
    name: params.get('name') || '',
    admin1: params.get('state') || '',
    timezone: params.get('tz') || '',
    countryCode: 'US',
  };
}

function writeUrlPlace(place) {
  try {
    const params = new URLSearchParams();
    params.set('lat', Number(place.latitude).toFixed(4));
    params.set('lon', Number(place.longitude).toFixed(4));
    if (place.name) params.set('name', place.name);
    if (place.admin1) params.set('state', place.admin1);
    if (place.timezone) params.set('tz', place.timezone);
    window.history.replaceState(null, '', `${window.location.pathname}?${params.toString()}`);
  } catch {
    /* History can be unavailable in embedded previews. */
  }
}

/* ------------------------------------------------------------------ *
 *  Loading weather.gov data
 * ------------------------------------------------------------------ */

async function resolvePlace(raw) {
  let place = normalizePlace(raw);
  if (!place.name || !place.timezone) {
    const info = await fetchNwsPoint(place.latitude, place.longitude);
    place = {
      ...place,
      name: info.city || place.name || 'Your location',
      admin1: info.state || place.admin1 || '',
      timezone: info.timeZone,
      countryCode: 'US',
    };
  }
  return place;
}

function saveCache(place, xml, fetchedAt) {
  writeJson(STORAGE.cache, { place, xml, fetchedAt });
}

function setRefreshing(value) {
  state.refreshing = value;
  els.refreshBtn.classList.toggle('is-refreshing', value);
  els.refreshBtn.disabled = value;
  if (state.data) els.appView.setAttribute('aria-busy', value ? 'true' : 'false');
}

async function loadPlace(rawPlace, { silent = false, showErrorOnFail = true, remember = false } = {}) {
  const reqId = ++state.requestId;
  state.attemptPlace = rawPlace;
  setRefreshing(true);

  try {
    const place = await resolvePlace(rawPlace);
    const xml = await fetchDwml(place.latitude, place.longitude);
    const data = parseDwml(xml);
    if (reqId !== state.requestId) return false;

    const samePlace = Boolean(
      state.place &&
      Math.abs(state.place.latitude - place.latitude) < 0.001 &&
      Math.abs(state.place.longitude - place.longitude) < 0.001
    );

    state.place = place;
    state.data = data;
    state.fetchedAt = Date.now();
    if (!samePlace) {
      state.dayOffset = 0;
      state.selectedId = null;
    }
    writeJson(STORAGE.place, place);
    saveCache(place, xml, state.fetchedAt);
    if (remember) addRecent(place);
    writeUrlPlace(place);
    renderAll({ resetSelection: !samePlace, resetScroll: !samePlace });
    return true;
  } catch (error) {
    if (reqId !== state.requestId) return false;
    const coverage = error instanceof CoverageError;
    if (state.data) {
      if (!silent) {
        showToast(coverage
          ? 'Waldi’s hourly graphs cover US locations only.'
          : 'Couldn’t refresh from weather.gov. Showing the last forecast.');
      }
    } else if (showErrorOnFail) {
      showError(coverage ? 'coverage' : 'network');
    }
    return false;
  } finally {
    if (reqId === state.requestId) setRefreshing(false);
  }
}

function showLoading() {
  els.loadingState.hidden = false;
  els.errorState.hidden = true;
  els.appView.hidden = true;
}

function showError(kind) {
  els.loadingState.hidden = true;
  els.appView.hidden = true;
  els.errorState.hidden = false;
  if (kind === 'coverage') {
    els.errorTitle.textContent = 'Outside weather.gov’s map';
    els.errorCopy.textContent = 'Waldi’s hourly graphs use National Weather Service data, which covers the United States and its territories. Search for a US city or town above.';
    els.retryBtn.hidden = true;
  } else {
    els.errorTitle.textContent = 'Waldi lost the signal';
    els.errorCopy.textContent = 'weather.gov didn’t answer just now. Check your connection and try again.';
    els.retryBtn.hidden = false;
  }
}

/* ------------------------------------------------------------------ *
 *  Rendering
 * ------------------------------------------------------------------ */

function syncUnitButtons() {
  els.unitButtons.forEach((button) => {
    button.setAttribute('aria-pressed', button.dataset.unit === state.unit ? 'true' : 'false');
  });
}

function dayPrefixForOffset(offset, startDate) {
  if (offset === 0) return 'Today';
  if (offset === 1) return 'Tomorrow';
  if (offset === -1) return 'Yesterday';
  return formatWeekday(startDate, 'long');
}

function renderAll({ resetSelection = false, resetScroll = false } = {}) {
  if (!state.data || !state.place) return;

  els.loadingState.hidden = true;
  els.errorState.hidden = true;
  els.appView.hidden = false;

  state.availableOffsets = windowOffsets(state.data, state.place.timezone);
  if (!state.availableOffsets.includes(state.dayOffset)) {
    state.dayOffset = state.availableOffsets.includes(0) ? 0 : (state.availableOffsets[0] ?? 0);
  }

  const today = dateInZone(new Date(), state.place.timezone);
  const startDate = addDays(today, state.dayOffset);
  const endDate = addDays(startDate, 1);
  const hours = hoursInWindow(state.data, startDate);
  state.window = { today, startDate, endDate, hours };
  if (resetSelection) state.selectedId = null;

  els.placeName.textContent = placeLabel(state.place);
  const prefix = state.dayOffset === 0 || state.dayOffset === 1 ? `${dayPrefixForOffset(state.dayOffset, startDate)} · ` : '';
  els.placeSub.textContent = `${prefix}${formatDateLong(startDate)}, 5 AM → ${formatDateLong(endDate)}, 5 AM`;

  renderDayNav();
  renderStats();
  renderChartCard({ resetScroll });
  updateSourceLink();

  document.title = `${placeLabel(state.place)} · 5 AM–5 AM forecast · Waldi’s Weather`;
}

function renderDayNav() {
  const { startDate } = state.window;
  const offset = state.dayOffset;
  els.dayNavMain.textContent = offset === 0 ? 'Today' : offset === 1 ? 'Tomorrow' : offset === -1 ? 'Yesterday' : formatWeekday(startDate, 'long');
  els.dayNavSub.textContent = formatMonthDay(startDate);
  els.prevDay.disabled = !state.availableOffsets.includes(offset - 1);
  els.nextDay.disabled = !state.availableOffsets.includes(offset + 1);
}

const STAT_ICONS = {
  temp: '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M10 13.6V5.5a2 2 0 1 1 4 0v8.1a4 4 0 1 1-4 0Z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/><circle cx="12" cy="17.2" r="1.7" fill="currentColor"/></svg>',
  rain: '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M12 3.5c3.2 4 5.5 7 5.5 10a5.5 5.5 0 0 1-11 0c0-3 2.3-6 5.5-10Z" fill="currentColor"/></svg>',
  wind: '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M3 8.5h10.5a2.75 2.75 0 1 0-2.7-3.3M3 12.5h15.5a2.75 2.75 0 1 1-2.7 3.3M3 16.5h7.5a2.5 2.5 0 1 1-2.4 3" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  sky: '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M7.5 18.5h9.2a4.3 4.3 0 0 0 .8-8.5 6.2 6.2 0 0 0-11.6-1.4 5 5 0 0 0 1.6 9.9Z" fill="currentColor"/></svg>',
};

function renderStats() {
  const hours = state.window?.hours || [];
  if (!hours.length) {
    els.statsGrid.innerHTML = '';
    return;
  }
  const unit = state.unit;
  const u = unitLabels(unit);
  const td = (f) => Math.round(displayTempF(f, unit));
  const wd = (mph) => Math.round(displayWindMph(mph, unit));

  const temps = hours.map((h) => h.tempF).filter((v) => v != null);
  const chills = hours.map((h) => h.chillF).filter((v) => v != null);
  const dews = hours.map((h) => h.dewF).filter((v) => v != null);
  const pops = hours.map((h) => h.pop).filter((v) => v != null);
  const winds = hours.filter((h) => h.windSpeed != null);
  const gusts = hours.filter((h) => h.gust != null);
  const skies = hours.map((h) => h.sky).filter((v) => v != null);
  const rhs = hours.map((h) => h.rh).filter((v) => v != null);

  const highTemp = temps.length ? Math.max(...temps) : null;
  const lowTemp = temps.length ? Math.min(...temps) : null;
  let tempSub = 'No temperature data';
  if (chills.length) tempSub = `Wind chill as low as ${td(Math.min(...chills))}°`;
  else if (dews.length) tempSub = `Dew point ${td(Math.min(...dews))}°–${td(Math.max(...dews))}°`;

  const peakPop = pops.length ? Math.max(...pops) : null;
  const active = activePrecipTypes(hours);
  let precipSub = 'No rain, snow, or storms signaled';
  if (active.length) precipSub = active.map((t) => `${t.label} ${t.peak.name.toLowerCase()}`).join(' · ');
  else if (peakPop != null && peakPop >= 10) precipSub = 'Light precipitation possible';

  const maxWind = winds.length ? Math.max(...winds.map((h) => h.windSpeed)) : null;
  const gustPeak = gusts.length ? gusts.reduce((a, b) => (b.gust > a.gust ? b : a)) : null;
  const windPeak = winds.length ? winds.reduce((a, b) => (b.windSpeed > a.windSpeed ? b : a)) : null;
  const windDir = cardinal((gustPeak || windPeak)?.windDir);
  let windValue = '—';
  let windLabel = 'Peak wind';
  let windSub = '';
  if (gustPeak) {
    windLabel = 'Wind gust';
    windValue = `${wd(gustPeak.gust)} ${u.wind}`;
    windSub = `Sustained ${wd(maxWind)} ${u.wind} · ${windDir} winds`;
  } else if (windPeak) {
    windValue = `${wd(windPeak.windSpeed)} ${u.wind}`;
    windSub = `${windDir} winds`;
  }

  const maxSky = skies.length ? Math.max(...skies) : null;
  const skySub = rhs.length ? `Humidity ${Math.round(Math.min(...rhs))}–${Math.round(Math.max(...rhs))}%` : '';

  const tiles = [
    {
      cls: 'temp',
      icon: STAT_ICONS.temp,
      label: 'High / low',
      value: temps.length ? `${td(highTemp)}° / ${td(lowTemp)}°` : '—',
      sub: tempSub,
    },
    {
      cls: 'rain',
      icon: STAT_ICONS.rain,
      label: 'Precip chance',
      value: peakPop == null ? '—' : `${Math.round(peakPop)}%`,
      sub: precipSub,
    },
    {
      cls: 'wind',
      icon: STAT_ICONS.wind,
      label: windLabel,
      value: windValue,
      sub: windSub,
    },
    {
      cls: 'sky',
      icon: STAT_ICONS.sky,
      label: 'Cloud cover',
      value: maxSky == null ? '—' : `${Math.round(maxSky)}%`,
      sub: skySub,
    },
  ];

  els.statsGrid.innerHTML = tiles.map((tile) => `
    <article class="stat stat--${tile.cls}">
      <div class="stat-top">
        <span class="stat-icon" aria-hidden="true">${tile.icon}</span>
        <span class="stat-label">${tile.label}</span>
      </div>
      <p class="stat-value">${tile.value}</p>
      <p class="stat-sub">${tile.sub}</p>
    </article>`).join('');
}

function nwsUpdatedText() {
  if (state.data?.created) {
    const created = parseLocal(state.data.created.slice(0, 19));
    if (created) {
      const time = cleanText(new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: '2-digit' }).format(created));
      return `Updated ${time}`;
    }
  }
  return `Updated ${clockInZone(new Date(state.fetchedAt), state.place.timezone)}`;
}

function updateSourceLink() {
  const params = new URLSearchParams({
    lat: state.data.point?.latitude ?? state.place.latitude,
    lon: state.data.point?.longitude ?? state.place.longitude,
    unit: '0',
    lg: 'english',
    FcstType: 'graphical',
  });
  els.sourceLink.href = `https://forecast.weather.gov/MapClick.php?${params.toString()}`;
}

function zonedNowLocal() {
  const now = zonedNow(state.place.timezone);
  return `${now.date}T${String(now.hour).padStart(2, '0')}:${String(now.minute).padStart(2, '0')}:00`;
}

function defaultHourId() {
  const meta = state.chart;
  if (!meta?.hours.length) return null;
  const { startDate, endDate } = state.window;
  const startLocal = `${startDate}T05:00:00`;
  const endLocal = `${endDate}T05:00:00`;
  const nowLocal = zonedNowLocal();

  if (nowLocal >= startLocal && nowLocal < endLocal) {
    const exact = meta.hours.find((h) => h.local.slice(0, 13) === nowLocal.slice(0, 13));
    if (exact) return exact.id;
    const upcoming = meta.hours.find((h) => h.local >= nowLocal);
    if (upcoming) return upcoming.id;
    return meta.hours[meta.hours.length - 1].id;
  }
  const first = meta.hours.find((h) => h.local >= startLocal);
  return (first || meta.hours[0]).id;
}

function renderNotice() {
  const { hours, startDate, endDate } = state.window;
  const first = hours[0];
  if (!first) {
    els.notice.hidden = true;
    els.notice.innerHTML = '';
    return;
  }
  const windowStart = `${startDate}T05:00:00`;
  if (first.local <= windowStart) {
    els.notice.hidden = true;
    els.notice.innerHTML = '';
    return;
  }
  const nextOffset = state.dayOffset + 1;
  let button = '';
  if (state.availableOffsets.includes(nextOffset)) {
    const nextName = nextOffset === 0
      ? 'today'
      : nextOffset === 1
        ? 'tomorrow'
        : formatWeekday(addDays(state.window.today, nextOffset), 'long');
    button = `<button type="button" class="notice-link" id="noticeNextBtn">See ${nextName}’s full window <span aria-hidden="true">→</span></button>`;
  }
  els.notice.innerHTML = `<span class="notice-text">Earlier hours of this 5 AM–5 AM window have already passed, so the forecast picks up at <strong>${formatHour12(first.hour)}</strong>.</span>${button}`;
  els.notice.hidden = false;
}

function renderChartCard({ resetScroll = false } = {}) {
  const { hours, startDate, endDate } = state.window;
  const prevScroll = els.chartScroller.scrollLeft;

  els.updatedLabel.textContent = nwsUpdatedText();
  els.officeLabel.textContent = `NWS ${state.data.center}`;

  if (!hours.length) {
    state.chart = null;
    els.chartStage.innerHTML = '<div class="chart-empty">No forecast hours are available in this 5 AM–5 AM window yet.</div>';
    els.readout.hidden = true;
    els.notice.hidden = true;
    return;
  }

  const chart = buildChart({
    hours,
    startDate,
    endDate,
    latitude: state.place.latitude,
    longitude: state.place.longitude,
    timezone: state.place.timezone,
    unit: state.unit,
  });

  state.chart = chart.meta;
  els.chartStage.innerHTML = chart.svg;
  if (resetScroll) els.chartScroller.scrollLeft = 0;
  else els.chartScroller.scrollLeft = prevScroll;
  els.readout.hidden = false;

  renderNotice();

  let id = state.selectedId;
  if (!state.chart.hours.some((h) => h.id === id)) id = defaultHourId();
  selectHour(id);
  if (resetScroll || prevScroll === 0) scrollChartToSelection();
}

/* On narrow screens the graph pans sideways; start with the inspected hour in view
   so a partially elapsed day does not open on the empty morning. */
function scrollChartToSelection() {
  if (!state.chart) return;
  const scrollerW = els.chartScroller.clientWidth;
  if (els.chartScroller.scrollWidth <= scrollerW + 4) return;
  const entry = state.chart.coords.get(state.selectedId) || state.chart.hours[0];
  if (!entry) return;
  const svg = els.chartStage.querySelector('.chart-svg');
  const svgWidth = svg ? svg.getBoundingClientRect().width : els.chartStage.getBoundingClientRect().width;
  const targetX = (entry.x / state.chart.width) * svgWidth;
  const max = els.chartScroller.scrollWidth - scrollerW;
  const wanted = Math.min(max, Math.max(0, targetX - scrollerW * 0.32));
  els.chartScroller.scrollLeft = wanted;
}

function readoutChip(color, label, value, extra = '') {
  return `<span class="rchip"><span class="rdot" style="background:${color}"></span><span class="rlabel">${label}</span><strong>${value}</strong>${extra ? `<span class="rextra">${extra}</span>` : ''}</span>`;
}

function readoutItems(hour) {
  const unit = state.unit;
  const u = unitLabels(unit);
  const td = (f) => Math.round(displayTempF(f, unit));
  const wd = (mph) => Math.round(displayWindMph(mph, unit));
  const chips = [];

  if (hour.tempF != null) {
    const feels = hour.chillF != null && td(hour.chillF) !== td(hour.tempF) ? `feels ${td(hour.chillF)}°` : '';
    chips.push(readoutChip(SERIES_COLORS.temp, 'Temp', `${td(hour.tempF)}°`, feels));
  }
  if (hour.dewF != null) chips.push(readoutChip(SERIES_COLORS.dew, 'Dew point', `${td(hour.dewF)}°`));
  if (hour.windSpeed != null) {
    const gust = hour.gust != null ? `gusts ${wd(hour.gust)} ${u.wind}` : '';
    chips.push(readoutChip(SERIES_COLORS.wind, 'Wind', `${cardinal(hour.windDir)} ${wd(hour.windSpeed)} ${u.wind}`, gust));
  }
  if (hour.pop != null) chips.push(readoutChip(SERIES_COLORS.pop, 'Rain', `${Math.round(hour.pop)}%`));
  if (hour.sky != null) chips.push(readoutChip(SERIES_COLORS.sky, 'Sky', `${Math.round(hour.sky)}%`));
  if (hour.rh != null) chips.push(readoutChip(SERIES_COLORS.rh, 'Humidity', `${Math.round(hour.rh)}%`));
  return chips.join('');
}

function selectHour(hourId) {
  if (!state.chart || hourId == null) return;
  const entry = state.chart.coords.get(hourId);
  if (!entry) return;
  state.selectedId = hourId;

  const layer = els.chartStage.querySelector('#chart-hover');
  if (layer) layer.innerHTML = hoverMarkup(state.chart, hourId);

  const hour = state.data.hours.find((h) => h.id === hourId);
  if (!hour) return;
  els.readoutDate.textContent = formatDateShort(hour.date);
  els.readoutHour.textContent = formatHour12(hour.hour);
  els.readoutItems.innerHTML = readoutItems(hour);
}

function goToDayOffset(offset) {
  if (!state.availableOffsets.includes(offset) || offset === state.dayOffset) return;
  state.dayOffset = offset;
  state.selectedId = null;
  renderAll({ resetSelection: true, resetScroll: true });
}

/* ------------------------------------------------------------------ *
 *  Chart pointer + keyboard inspection
 * ------------------------------------------------------------------ */

function onChartPointer(event) {
  if (!state.chart) return;
  // On touch, taps select an hour while swipes stay free to pan/scroll the page.
  if (event.pointerType === 'touch' && event.type === 'pointermove') return;
  const svg = els.chartStage.querySelector('.chart-svg');
  if (!svg) return;
  const rect = svg.getBoundingClientRect();
  if (!rect.width) return;
  const x = ((event.clientX - rect.left) / rect.width) * state.chart.width;
  if (x < state.chart.plotLeft - 24 || x > state.chart.plotRight + 24) return;

  let best = null;
  let bestDistance = Infinity;
  for (const entry of state.chart.hours) {
    const distance = Math.abs(entry.x - x);
    if (distance < bestDistance) {
      best = entry;
      bestDistance = distance;
    }
  }
  if (best && best.id !== state.selectedId) selectHour(best.id);
}

function onChartKeydown(event) {
  if (!state.chart?.hours.length) return;
  if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
  event.preventDefault();
  const entries = state.chart.hours;
  let index = entries.findIndex((entry) => entry.id === state.selectedId);
  if (index < 0) index = 0;
  if (event.key === 'ArrowLeft') index = Math.max(0, index - 1);
  else if (event.key === 'ArrowRight') index = Math.min(entries.length - 1, index + 1);
  else if (event.key === 'Home') index = 0;
  else if (event.key === 'End') index = entries.length - 1;
  selectHour(entries[index].id);
}

/* ------------------------------------------------------------------ *
 *  Search (US places only, since weather.gov's forecast covers the US)
 * ------------------------------------------------------------------ */

function hideSearch() {
  els.searchResults.hidden = true;
  els.searchInput.setAttribute('aria-expanded', 'false');
  els.searchInput.removeAttribute('aria-activedescendant');
  state.search.items = [];
  state.search.active = -1;
}

function closeSearch() {
  state.searchSeq += 1;
  clearTimeout(state.searchTimer);
  if (state.searchAbort) {
    state.searchAbort.abort();
    state.searchAbort = null;
  }
  hideSearch();
}

function showSearchNote(html) {
  state.search.items = [];
  state.search.active = -1;
  els.searchResults.innerHTML = html;
  els.searchResults.hidden = false;
  els.searchInput.setAttribute('aria-expanded', 'true');
  els.searchInput.removeAttribute('aria-activedescendant');
}

function searchMeta(item) {
  if (item.countryCode === 'US') return item.admin1 || item.country || 'United States';
  return [item.admin1, item.country].filter(Boolean).join(', ') || 'United States';
}

function searchOptionsHtml(items) {
  return items.map((item, index) => `
    <button type="button" class="search-option" role="option" id="search-option-${index}" data-index="${index}" aria-selected="false" tabindex="-1">
      <span class="search-flag" aria-hidden="true">${flagEmoji(item.countryCode)}</span>
      <span class="search-option-copy">
        <span class="search-option-name">${escapeHtml(item.name)}</span>
        <span class="search-option-meta">${escapeHtml(searchMeta(item))}</span>
      </span>
    </button>`).join('');
}

function openSearchList(items, heading, mode, query = '') {
  state.search.items = items;
  state.search.active = -1;
  state.search.mode = mode;
  state.search.query = query;
  els.searchResults.innerHTML = `<div class="search-group-label">${escapeHtml(heading)}</div>${searchOptionsHtml(items)}`;
  els.searchResults.hidden = false;
  els.searchInput.setAttribute('aria-expanded', 'true');
  els.searchInput.removeAttribute('aria-activedescendant');
}

function setActiveOption(index) {
  const count = state.search.items.length;
  if (!count) return;
  const next = (index + count) % count;
  state.search.active = next;
  els.searchResults.querySelectorAll('.search-option').forEach((option) => {
    const active = Number(option.dataset.index) === next;
    option.classList.toggle('is-active', active);
    option.setAttribute('aria-selected', active ? 'true' : 'false');
    if (active) {
      els.searchInput.setAttribute('aria-activedescendant', option.id);
      option.scrollIntoView({ block: 'nearest' });
    }
  });
}

function geocodeItem(raw) {
  return {
    latitude: Number(raw.latitude),
    longitude: Number(raw.longitude),
    name: String(raw.name || '').trim(),
    admin1: String(raw.admin1 || '').trim(),
    timezone: String(raw.timezone || '').trim(),
    countryCode: String(raw.country_code || '').trim().toUpperCase(),
    country: String(raw.country || '').trim(),
    featureCode: String(raw.feature_code || '').trim().toUpperCase(),
  };
}

async function runSearch(query) {
  if (query !== els.searchInput.value.trim()) return;
  const seq = ++state.searchSeq;
  if (state.searchAbort) state.searchAbort.abort();
  const controller = new AbortController();
  state.searchAbort = controller;

  showSearchNote('<div class="search-note"><span class="mini-spinner" aria-hidden="true"></span><span>Sniffing out US places…</span></div>');

  try {
    const params = new URLSearchParams({ name: query, count: '12', language: 'en', format: 'json' });
    const response = await fetch(`${GEOCODE_URL}?${params.toString()}`, { signal: controller.signal });
    if (!response.ok) throw new Error(`Search failed (${response.status})`);
    const payload = await response.json();
    if (seq !== state.searchSeq) return;

    const seen = new Set();
    const items = [];
    for (const raw of payload.results || []) {
      const item = geocodeItem(raw);
      if (!item.name || !NWS_COUNTRIES.has(item.countryCode)) continue;
      if (item.featureCode && !item.featureCode.startsWith('PPL')) continue; // cities, towns, villages only
      if (!Number.isFinite(item.latitude) || !Number.isFinite(item.longitude)) continue;
      const key = `${item.name}|${item.admin1}`.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      items.push(item);
      if (items.length >= 6) break;
    }

    if (!items.length) {
      showSearchNote(`<div class="search-note"><span>No US places found for <strong>“${escapeHtml(query)}”</strong>. weather.gov hourly graphs cover the United States and its territories.</span></div>`);
      return;
    }
    openSearchList(items, 'US places', 'results', query);
  } catch (error) {
    if (error && error.name === 'AbortError') return;
    if (seq === state.searchSeq) {
      showSearchNote('<div class="search-note"><span>Search isn’t answering right now. Check your connection and try again.</span></div>');
    }
  }
}

function addRecent(place) {
  const clean = normalizePlace(place);
  state.recent = [
    clean,
    ...state.recent.filter((item) => !(Math.abs(item.latitude - clean.latitude) < 0.01 && Math.abs(item.longitude - clean.longitude) < 0.01)),
  ].slice(0, 5);
  writeJson(STORAGE.recent, state.recent);
}

async function chooseSearchItem(item) {
  if (!item) return;
  const previousName = state.place?.name || '';
  const chosenName = item.name;
  closeSearch();
  els.searchInput.blur();
  els.searchInput.value = chosenName;
  const ok = await loadPlace(item, { remember: true });
  if (ok) {
    if (state.place) els.searchInput.value = state.place.name;
  } else {
    els.searchInput.value = state.place ? state.place.name : previousName;
  }
}

function onSearchInput() {
  const query = els.searchInput.value.trim();
  clearTimeout(state.searchTimer);
  state.searchSeq += 1;
  if (state.searchAbort) {
    state.searchAbort.abort();
    state.searchAbort = null;
  }

  if (query.length === 0) {
    hideSearch();
    if (state.recent.length) openSearchList(state.recent, 'Recent places', 'recent');
    return;
  }
  if (query.length < 2) {
    hideSearch();
    return;
  }
  state.searchTimer = setTimeout(() => runSearch(query), 260);
}

function onSearchFocus() {
  const query = els.searchInput.value.trim();
  if (query.length >= 2) {
    if (!els.searchResults.hidden && state.search.mode === 'results' && state.search.query === query) return;
    runSearch(query);
  } else if (query.length === 0) {
    if (state.recent.length) openSearchList(state.recent, 'Recent places', 'recent');
    else hideSearch();
  }
}

function onSearchKeydown(event) {
  const { key } = event;
  if (key === 'ArrowDown') {
    if (els.searchResults.hidden) {
      onSearchFocus();
      if (els.searchResults.hidden) return;
    }
    event.preventDefault();
    setActiveOption(state.search.active + 1);
  } else if (key === 'ArrowUp') {
    if (els.searchResults.hidden) return;
    event.preventDefault();
    setActiveOption(state.search.active - 1);
  } else if (key === 'Enter') {
    event.preventDefault();
    if (state.search.active >= 0 && state.search.items[state.search.active]) {
      chooseSearchItem(state.search.items[state.search.active]);
      return;
    }
    const query = els.searchInput.value.trim();
    if (query.length < 2) return;
    if (state.search.mode === 'results' && state.search.query === query && state.search.items.length && !els.searchResults.hidden) {
      chooseSearchItem(state.search.items[0]);
      return;
    }
    clearTimeout(state.searchTimer);
    runSearch(query).then(() => {
      if (state.search.mode === 'results' && state.search.query === query && state.search.items.length && !els.searchResults.hidden) {
        chooseSearchItem(state.search.items[0]);
      }
    });
  } else if (key === 'Escape') {
    closeSearch();
    els.searchInput.blur();
  } else if (key === 'Tab') {
    closeSearch();
  }
}

/* ------------------------------------------------------------------ *
 *  Location, units and events
 * ------------------------------------------------------------------ */

async function locateByIp() {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 3500);
  try {
    const response = await fetch(IP_URL, { signal: controller.signal });
    if (!response.ok) return null;
    const data = await response.json();
    const latitude = Number(data.latitude);
    const longitude = Number(data.longitude);
    const countryCode = String(data.country_code || '').toUpperCase();
    if (!Number.isFinite(latitude) || !Number.isFinite(longitude) || !NWS_COUNTRIES.has(countryCode)) return null;
    return {
      latitude,
      longitude,
      name: String(data.city || data.region || '').trim(),
      admin1: String(data.region || '').trim(),
      timezone: String(data.timezone || '').trim(),
      countryCode,
    };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

function useMyLocation() {
  if (!('geolocation' in navigator)) {
    showToast('This browser can’t share your location. Search for a US city instead.');
    return;
  }
  els.locateBtn.classList.add('is-locating');
  els.locateBtn.disabled = true;
  els.locateBtn.setAttribute('aria-busy', 'true');

  const finish = () => {
    els.locateBtn.classList.remove('is-locating');
    els.locateBtn.disabled = false;
    els.locateBtn.removeAttribute('aria-busy');
  };

  navigator.geolocation.getCurrentPosition(
    async (position) => {
      finish();
      const raw = {
        latitude: position.coords.latitude,
        longitude: position.coords.longitude,
        name: '',
        admin1: '',
        timezone: '',
        countryCode: 'US',
      };
      const ok = await loadPlace(raw);
      if (ok) els.searchInput.value = '';
    },
    (error) => {
      finish();
      let message = 'Waldi couldn’t get a fix on your location. Try searching for a US city instead.';
      if (error && error.code === 1) message = 'Location access is off. Turn it on in your browser or search for a city.';
      if (error && error.code === 3) message = 'Location took too long. Give it another go or search for a city.';
      showToast(message);
    },
    { enableHighAccuracy: false, timeout: 10000, maximumAge: 300000 }
  );
}

function setUnit(unit) {
  if (unit !== 'c' && unit !== 'f') return;
  if (state.unit === unit) {
    syncUnitButtons();
    return;
  }
  state.unit = unit;
  writeText(STORAGE.unit, unit);
  syncUnitButtons();
  if (state.data) {
    const keepScroll = els.chartScroller.scrollLeft;
    renderAll();
    els.chartScroller.scrollLeft = keepScroll;
  }
}

async function refreshForecast() {
  if (state.refreshing) return;
  if (state.place) await loadPlace(state.place, { silent: false });
  else await boot();
}

async function boot() {
  const urlPlace = readUrlPlace();
  if (urlPlace) {
    showLoading();
    await loadPlace(urlPlace);
    return;
  }

  const cache = readJson(STORAGE.cache, null);
  if (cache && cache.place && cache.xml) {
    try {
      const cachedPlace = normalizePlace(cache.place);
      const data = parseDwml(cache.xml);
      // Only paint from cache if it still covers the current 5 AM → 5 AM window.
      if (!hoursInWindow(data, dateInZone(new Date(), cachedPlace.timezone)).length) throw new Error('Stale cache');
      state.place = cachedPlace;
      state.data = data;
      state.fetchedAt = Number(cache.fetchedAt) || Date.now();
      renderAll();
      loadPlace(state.place, { silent: true });
      return;
    } catch {
      /* Corrupt or stale cache: fall through to a fresh load. */
    }
  }

  const saved = readJson(STORAGE.place, null);
  if (saved && Number.isFinite(Number(saved.latitude)) && Number.isFinite(Number(saved.longitude))) {
    showLoading();
    await loadPlace(saved);
    return;
  }

  showLoading();
  const ipPlace = await locateByIp();
  if (state.requestId > 0) return; // The visitor searched while we were locating them.
  if (ipPlace) {
    const ok = await loadPlace(ipPlace, { showErrorOnFail: false });
    if (ok) return;
  }
  if (state.requestId > 0) return;
  await loadPlace(DEFAULT_PLACE);
}

function bindEvents() {
  els.unitButtons.forEach((button) => {
    button.addEventListener('click', () => setUnit(button.dataset.unit));
  });

  els.refreshBtn.addEventListener('click', refreshForecast);
  els.retryBtn.addEventListener('click', () => {
    if (state.attemptPlace) loadPlace(state.attemptPlace);
    else boot();
  });

  els.prevDay.addEventListener('click', () => goToDayOffset(state.dayOffset - 1));
  els.nextDay.addEventListener('click', () => goToDayOffset(state.dayOffset + 1));

  els.notice.addEventListener('click', (event) => {
    if (event.target.closest('#noticeNextBtn')) goToDayOffset(state.dayOffset + 1);
  });

  els.chartStage.addEventListener('pointermove', onChartPointer);
  els.chartStage.addEventListener('pointerdown', onChartPointer);
  els.chartStage.addEventListener('keydown', onChartKeydown);

  els.locateBtn.addEventListener('click', useMyLocation);

  els.searchInput.addEventListener('input', onSearchInput);
  els.searchInput.addEventListener('keydown', onSearchKeydown);
  els.searchInput.addEventListener('focus', onSearchFocus);
  els.searchInput.addEventListener('click', () => {
    if (els.searchResults.hidden) onSearchFocus();
  });

  document.addEventListener('pointerdown', (event) => {
    if (!els.searchWrap.contains(event.target)) closeSearch();
  });

  els.searchResults.addEventListener('click', (event) => {
    const option = event.target.closest('.search-option');
    if (!option) return;
    const item = state.search.items[Number(option.dataset.index)];
    if (item) chooseSearchItem(item);
  });

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && state.place && state.data && !state.refreshing && Date.now() - state.fetchedAt > 15 * 60 * 1000) {
      loadPlace(state.place, { silent: true });
    }
  });
}

function init() {
  const savedUnit = readText(STORAGE.unit);
  state.unit = savedUnit === 'c' ? 'c' : 'f';
  syncUnitButtons();

  const savedRecent = readJson(STORAGE.recent, []);
  state.recent = Array.isArray(savedRecent)
    ? savedRecent.filter((item) => item && item.name && Number.isFinite(Number(item.latitude)) && Number.isFinite(Number(item.longitude))).map(normalizePlace)
    : [];

  bindEvents();

  setInterval(() => {
    if (state.place && state.data && !state.refreshing && document.visibilityState !== 'hidden') {
      loadPlace(state.place, { silent: true });
    }
  }, 15 * 60 * 1000);

  boot();
}

init();
