/* Waldi's Weather: a swipeable 5 AM → 5 AM forecast with toggles, built from
   weather.gov forecast data and Open-Meteo recent history (no backend). */

import {
  CoverageError,
  HUMID_COLOR,
  NWS_COUNTRIES,
  PRECIP_META,
  TEMP_COLOR,
  buildDays,
  fetchDwml,
  fetchHistory,
  fetchNwsPoint,
  formatTemp,
  parseDwml,
  placeLabel,
  zonedNow,
} from './nws.js';
import {
  buildPrecipChart,
  buildTempChart,
  conditionIconSvg,
  conditionLabel,
} from './chart.js';

const STORAGE = {
  place: 'waldis-weather:app:place:v2',
  cache: 'waldis-weather:app:cache:v2',
  unit: 'waldis-weather:app:unit:v1',
  toggles: 'waldis-weather:app:toggles:v1',
};

const DEFAULT_PLACE = {
  latitude: 40.9312,
  longitude: -73.8988,
  name: 'Yonkers',
  admin1: 'New York',
  timezone: 'America/New_York',
  countryCode: 'US',
};

const DEFAULT_TOGGLES = { temp: true, humid: true, rain: true, snow: true, thunder: true };
const IP_URL = 'https://get.geojs.io/v1/ip/geo.json';

const ARROW_UP = '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M12 19V6M6.6 11.4 12 6l5.4 5.4" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/></svg>';
const ARROW_DOWN = '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M12 5v13M6.6 12.6 12 18l5.4-5.4" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/></svg>';
const TRI_LEFT = '<svg viewBox="0 0 16 16" aria-hidden="true" focusable="false"><path d="M10.6 3.2 4.4 8l6.2 4.8Z" fill="currentColor"/></svg>';
const TRI_RIGHT = '<svg viewBox="0 0 16 16" aria-hidden="true" focusable="false"><path d="M5.4 3.2 11.6 8l-6.2 4.8Z" fill="currentColor"/></svg>';

const state = {
  place: null,
  data: null,
  history: null,
  fetchedAt: 0,
  unit: 'f',
  toggles: { ...DEFAULT_TOGGLES },
  days: [],
  now: null,
  pageIndex: 0,
  historyFailed: false,
  requestId: 0,
  refreshing: false,
  attemptPlace: null,
  suppressScroll: false,
  trackWidth: 0,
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
  track: $('dayTrack'),
  footnote: $('footnote'),
  unitButtons: Array.from(document.querySelectorAll('.unit-toggle button')),
  toast: $('toast'),
};

/* ------------------------------------------------------------------ *
 *  Small helpers
 * ------------------------------------------------------------------ */

const clamp = (value, lo, hi) => Math.min(hi, Math.max(lo, value));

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
    /* Storage can be unavailable or full; the app still works. */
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

function prefersReducedMotion() {
  return Boolean(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
}

function showToast(message) {
  if (!els.toast) return;
  els.toast.textContent = message;
  els.toast.classList.add('is-visible');
  clearTimeout(state.toastTimer);
  state.toastTimer = setTimeout(() => els.toast.classList.remove('is-visible'), 4000);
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

/* ------------------------------------------------------------------ *
 *  Place: URL parameters, saved place, first-visit IP location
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

/* ------------------------------------------------------------------ *
 *  Loading forecast + history
 * ------------------------------------------------------------------ */

function syncUnitButtons() {
  els.unitButtons.forEach((button) => {
    button.setAttribute('aria-pressed', button.dataset.unit === state.unit ? 'true' : 'false');
  });
}

function setRefreshing(value) {
  state.refreshing = value;
  if (state.data) els.appView.setAttribute('aria-busy', value ? 'true' : 'false');
}

function saveCache(place, xml, history, today, fetchedAt) {
  writeJson(STORAGE.cache, {
    place,
    xml,
    history: history ? [...history.entries()] : null,
    today,
    fetchedAt,
  });
}

async function loadPlace(rawPlace, { silent = false, showErrorOnFail = true } = {}) {
  const reqId = ++state.requestId;
  state.attemptPlace = rawPlace;
  setRefreshing(true);

  try {
    const place = await resolvePlace(rawPlace);
    const now = zonedNow(place.timezone);
    const needsHistory = now.hour > 5;

    // History only matters for the elapsed part of today's 5 AM → 5 AM window.
    const historyPromise = needsHistory
      ? fetchHistory(place.latitude, place.longitude, place.timezone).catch(() => null)
      : Promise.resolve(null);
    const [xml, freshHistory] = await Promise.all([
      fetchDwml(place.latitude, place.longitude),
      historyPromise,
    ]);
    const data = parseDwml(xml);
    if (reqId !== state.requestId) return false;

    const samePlace = Boolean(
      state.place &&
      Math.abs(state.place.latitude - place.latitude) < 0.001 &&
      Math.abs(state.place.longitude - place.longitude) < 0.001
    );

    let history = needsHistory ? freshHistory : null;
    let historyFailed = false;
    if (needsHistory && !history) {
      historyFailed = true;
      if (samePlace && state.history) history = state.history;
    }

    const days = buildDays({
      data,
      history,
      now,
      latitude: place.latitude,
      longitude: place.longitude,
      timeZone: place.timezone,
    });
    if (!days.length) throw new Error('No forecast hours are available for this location.');

    state.place = place;
    state.data = data;
    state.history = history;
    state.historyFailed = historyFailed;
    state.fetchedAt = Date.now();
    state.now = now;
    state.days = days;
    if (!samePlace) state.pageIndex = 0;
    state.pageIndex = clamp(state.pageIndex, 0, days.length - 1);

    writeJson(STORAGE.place, place);
    saveCache(place, xml, history, now.date, state.fetchedAt);

    showApp();
    renderPages();
    updateFootnote();
    document.title = `${placeLabel(place)} · Waldi’s Weather`;
    return true;
  } catch (error) {
    if (reqId !== state.requestId) return false;
    const coverage = error instanceof CoverageError;
    if (state.data) {
      if (!silent) showToast(coverage ? 'Those graphs only cover places in the United States.' : 'Couldn’t refresh from weather.gov. Showing the last forecast.');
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

function showApp() {
  els.loadingState.hidden = true;
  els.errorState.hidden = true;
  els.appView.hidden = false;
}

function showError(kind) {
  els.loadingState.hidden = true;
  els.appView.hidden = true;
  els.errorState.hidden = false;
  if (kind === 'coverage') {
    els.errorTitle.textContent = 'Outside weather.gov’s map';
    els.errorCopy.textContent = 'Waldi’s Weather uses National Weather Service data, which covers the United States and its territories.';
    els.retryBtn.hidden = true;
  } else {
    els.errorTitle.textContent = 'Waldi lost the signal';
    els.errorCopy.textContent = 'weather.gov didn’t answer just now. Check your connection and try again.';
    els.retryBtn.hidden = false;
  }
}

/* ------------------------------------------------------------------ *
 *  Pages + charts
 * ------------------------------------------------------------------ */

function togglePill(key, label, color) {
  return `<button type="button" class="toggle-pill" data-toggle="${key}" aria-pressed="${state.toggles[key] ? 'true' : 'false'}" style="--dot:${color}"><span class="tdot" aria-hidden="true"></span>${label}</button>`;
}

function pageShellHtml(day, index) {
  const total = state.days.length;
  const placeText = escapeHtml(placeLabel(state.place));
  const dateText = escapeHtml(day.dateLabel);
  const kind = day.iconKind || 'partly';
  const iconLabel = escapeHtml(conditionLabel(kind));
  const high = escapeHtml(formatTemp(day.highF, state.unit));
  const low = escapeHtml(formatTemp(day.lowF, state.unit));

  return `<section class="day-page" data-page="${index}" aria-label="${dateText} forecast">
    <div class="day-head">
      <div class="day-where">
        <p class="place">${placeText}</p>
        <p class="day-date">${dateText}</p>
      </div>
      <div class="day-brief">
        <span class="day-icon" role="img" aria-label="${iconLabel}" title="${iconLabel}">${conditionIconSvg(kind)}</span>
        <div class="day-temps">
          <span class="day-hi">${ARROW_UP}<span class="sr-only">High </span>${high}</span>
          <span class="day-lo">${ARROW_DOWN}<span class="sr-only">Low </span>${low}</span>
        </div>
      </div>
    </div>

    <div class="day-nav">
      <button class="day-nav-btn" type="button" data-nav="-1"${index === 0 ? ' disabled' : ''} aria-label="Previous day">${TRI_LEFT}<span>Prev day</span></button>
      <button class="day-nav-btn" type="button" data-nav="1"${index === total - 1 ? ' disabled' : ''} aria-label="Next day"><span>Next day</span>${TRI_RIGHT}</button>
    </div>

    <div class="panel panel--temp">
      <div class="chart-slot chart-slot--temp" data-page="${index}"></div>
    </div>
    <div class="toggles" role="group" aria-label="Temperature and humidity">
      ${togglePill('temp', 'Temp', TEMP_COLOR)}
      ${togglePill('humid', 'Humid', HUMID_COLOR)}
    </div>

    <div class="panel panel--precip">
      <div class="chart-slot chart-slot--precip" data-page="${index}"></div>
    </div>
    <div class="toggles" role="group" aria-label="Precipitation types">
      ${togglePill('rain', 'Rain', PRECIP_META.rain.color)}
      ${togglePill('snow', 'Snow', PRECIP_META.snow.color)}
      ${togglePill('thunder', 'Thunder', PRECIP_META.thunder.color)}
    </div>
  </section>`;
}

function capturePageFromScroll() {
  const w = els.track.clientWidth;
  if (!w || !state.days.length) return;
  state.pageIndex = clamp(Math.round(els.track.scrollLeft / w), 0, state.days.length - 1);
}

function applyActivePage() {
  const pages = els.track.querySelectorAll('.day-page');
  pages.forEach((page, index) => {
    const active = index === state.pageIndex;
    page.classList.toggle('is-active', active);
    if (active) {
      page.removeAttribute('inert');
      page.removeAttribute('aria-hidden');
    } else {
      page.setAttribute('inert', '');
      page.setAttribute('aria-hidden', 'true');
    }
  });
  updateFootnote();
}

function renderPages({ syncFromScroll = false, focusToggle = null } = {}) {
  if (!state.days.length) return;
  if (syncFromScroll) capturePageFromScroll();
  state.pageIndex = clamp(state.pageIndex, 0, state.days.length - 1);

  els.track.innerHTML = state.days.map((day, index) => pageShellHtml(day, index)).join('');

  const firstSlot = els.track.querySelector('.chart-slot--temp');
  const rawWidth = firstSlot ? firstSlot.getBoundingClientRect().width : 0;
  const chartWidth = Math.max(240, Math.round(rawWidth || 320));

  state.days.forEach((day, index) => {
    const tempSlot = els.track.querySelector(`.chart-slot--temp[data-page="${index}"]`);
    const precipSlot = els.track.querySelector(`.chart-slot--precip[data-page="${index}"]`);
    if (tempSlot) {
      tempSlot.innerHTML = buildTempChart({
        width: chartWidth,
        hours: day.hours,
        showTemp: state.toggles.temp,
        showHumid: state.toggles.humid,
        unit: state.unit,
        nowOffsetHours: day.nowOffsetHours,
        uid: String(index),
        dateLabel: day.dateLabel,
        nightBands: day.nightBands || [],
      });
    }
    if (precipSlot) {
      precipSlot.innerHTML = buildPrecipChart({
        width: chartWidth,
        hours: day.hours,
        show: { rain: state.toggles.rain, snow: state.toggles.snow, thunder: state.toggles.thunder },
        unit: state.unit,
        nowOffsetHours: day.nowOffsetHours,
        uid: String(index),
        dateLabel: day.dateLabel,
        nightBands: day.nightBands || [],
      });
    }
  });

  state.trackWidth = els.track.clientWidth;
  els.track.scrollLeft = state.pageIndex * state.trackWidth;
  applyActivePage();

  if (focusToggle) {
    const button = els.track.querySelector(`.day-page[data-page="${focusToggle.page}"] .toggle-pill[data-toggle="${focusToggle.key}"]`);
    if (button) button.focus({ preventScroll: true });
  }
}

function updateFootnote() {
  if (!els.footnote) return;
  const day = state.days[state.pageIndex];
  if (state.pageIndex === 0 && state.historyFailed) {
    els.footnote.textContent = 'Past hours are unavailable right now · Forecast from weather.gov';
    return;
  }
  if (day && day.hasPast) {
    els.footnote.textContent = 'Past hours blended from Open-Meteo history · Forecast from weather.gov';
    return;
  }
  els.footnote.textContent = 'Forecast from weather.gov';
}

function goToPage(target) {
  const count = state.days.length;
  if (!count) return;
  const index = clamp(target, 0, count - 1);
  const width = els.track.clientWidth;
  if (!width) return;
  const left = index * width;
  if (Math.abs(els.track.scrollLeft - left) < 2) return;
  els.track.scrollTo({ left, behavior: prefersReducedMotion() ? 'auto' : 'smooth' });
}

function setUnit(unit) {
  if ((unit !== 'c' && unit !== 'f') || state.unit === unit) {
    syncUnitButtons();
    return;
  }
  state.unit = unit;
  writeText(STORAGE.unit, unit);
  syncUnitButtons();
  if (state.days.length) renderPages({ syncFromScroll: true });
}

/* ------------------------------------------------------------------ *
 *  Events
 * ------------------------------------------------------------------ */

let scrollRaf = 0;
let resizeTimer = 0;

function onTrackScroll() {
  if (state.suppressScroll) return;
  if (scrollRaf) return;
  scrollRaf = requestAnimationFrame(() => {
    scrollRaf = 0;
    if (!state.days.length) return;
    const width = els.track.clientWidth;
    if (!width) return;
    const index = clamp(Math.round(els.track.scrollLeft / width), 0, state.days.length - 1);
    if (index !== state.pageIndex) {
      state.pageIndex = index;
      applyActivePage();
    }
  });
}

function onTrackClick(event) {
  const toggle = event.target.closest('.toggle-pill');
  if (toggle) {
    const key = toggle.dataset.toggle;
    if (!(key in state.toggles)) return;
    const page = toggle.closest('.day-page');
    const pageIndex = Number(page?.dataset.page ?? state.pageIndex);
    state.toggles[key] = !state.toggles[key];
    writeJson(STORAGE.toggles, state.toggles);
    renderPages({ syncFromScroll: true, focusToggle: { page: pageIndex, key } });
    return;
  }

  const nav = event.target.closest('.day-nav-btn');
  if (nav) {
    const page = nav.closest('.day-page');
    const pageIndex = Number(page?.dataset.page);
    const direction = Number(nav.dataset.nav);
    const width = els.track.clientWidth;
    if (!width || !Number.isFinite(direction)) return;
    const current = Number.isFinite(pageIndex) ? pageIndex : Math.round(els.track.scrollLeft / width);
    goToPage(current + direction);
  }
}

function onResize() {
  clearTimeout(resizeTimer);
  state.suppressScroll = true;
  resizeTimer = setTimeout(() => {
    const widthChanged = els.track.clientWidth !== state.trackWidth;
    if (widthChanged && state.days.length) {
      renderPages();
    }
    state.suppressScroll = false;
  }, 140);
}

function bindEvents() {
  els.unitButtons.forEach((button) => {
    button.addEventListener('click', () => setUnit(button.dataset.unit));
  });

  els.retryBtn.addEventListener('click', () => {
    if (state.attemptPlace) loadPlace(state.attemptPlace);
    else boot();
  });

  els.track.addEventListener('click', onTrackClick);
  els.track.addEventListener('scroll', onTrackScroll, { passive: true });
  window.addEventListener('resize', onResize);

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && state.place && state.data && !state.refreshing && Date.now() - state.fetchedAt > 15 * 60 * 1000) {
      capturePageFromScroll();
      loadPlace(state.place, { silent: true });
    }
  });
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
      const history = Array.isArray(cache.history) ? new Map(cache.history) : null;
      const now = zonedNow(cachedPlace.timezone);
      const days = buildDays({
        data,
        history,
        now,
        latitude: cachedPlace.latitude,
        longitude: cachedPlace.longitude,
        timeZone: cachedPlace.timezone,
      });
      if (cache.today === now.date && days.length && days[0].full) {
        state.place = cachedPlace;
        state.data = data;
        state.history = history;
        state.fetchedAt = Number(cache.fetchedAt) || Date.now();
        state.now = now;
        state.days = days;
        state.historyFailed = false;
        state.pageIndex = 0;
        showApp();
        renderPages();
        updateFootnote();
        document.title = `${placeLabel(cachedPlace)} · Waldi’s Weather`;
        loadPlace(state.place, { silent: true });
        return;
      }
    } catch {
      /* Stale or unreadable cache: fall through to a fresh load. */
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
  if (state.requestId > 0) return;
  if (ipPlace) {
    const ok = await loadPlace(ipPlace, { showErrorOnFail: false });
    if (ok) return;
  }
  if (state.requestId > 0) return;
  await loadPlace(DEFAULT_PLACE);
}

function init() {
  const savedUnit = readText(STORAGE.unit);
  state.unit = savedUnit === 'c' ? 'c' : 'f';
  syncUnitButtons();

  const savedToggles = readJson(STORAGE.toggles, null);
  if (savedToggles && typeof savedToggles === 'object') {
    for (const key of Object.keys(DEFAULT_TOGGLES)) {
      if (typeof savedToggles[key] === 'boolean') state.toggles[key] = savedToggles[key];
    }
  }

  bindEvents();

  setInterval(() => {
    if (state.place && state.data && !state.refreshing && document.visibilityState !== 'hidden') {
      capturePageFromScroll();
      loadPlace(state.place, { silent: true });
    }
  }, 15 * 60 * 1000);

  boot();
}

init();
