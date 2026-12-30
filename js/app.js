/* Waldi's Weather: a fixed page with two viewing windows; only the forecast
   tape slides horizontally underneath them. Forecast data from weather.gov,
   recent history from Open-Meteo — all client-side, no backend. */

import {
  CoverageError,
  NWS_COUNTRIES,
  buildDays,
  fetchDwml,
  fetchHistory,
  fetchNwsPoint,
  fetchSnowBlocks,
  formatDateShort,
  formatTemp,
  formatWeekday,
  parseDwml,
  placeLabel,
  zonedNow,
} from './nws.js?v=20261229j';
import {
  buildPrecipTape,
  buildTempTape,
  conditionIconSvg,
  conditionLabel,
} from './chart.js?v=20261229j';
import { createPager, swipeAxis } from './swipe.js?v=20261229j';
import { createWear } from './wear-ui.js?v=20261229j';

const STORAGE = {
  place: 'waldis-weather:app:place:v2',
  cache: 'waldis-weather:app:cache:v3',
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
const CHART_MAX_TEMP = 266;
const CHART_MAX_PRECIP = 296;
const CHART_MIN_TEMP = 112;
const CHART_MIN_PRECIP = 148;

const state = {
  place: null,
  data: null,
  history: null,
  snow: null,
  fetchedAt: 0,
  unit: 'f',
  toggles: { ...DEFAULT_TOGGLES },
  days: [],
  now: null,
  index: 0,
  width: 0,
  tempH: 0,
  precipH: 0,
  plotW: 0,
  offsetDays: 0,
  animRaf: 0,
  animTo: null,
  drag: null,
  tapes: [],
  historyFailed: false,
  requestId: 0,
  refreshing: false,
  attemptPlace: null,
  linked: false,
  resizeTimer: 0,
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
  main: $('main'),
  wearView: $('wearView'),
  openWear: $('openWear'),
  settings: $('settings'),
  openSettings: $('openSettings'),
  closeSettings: $('closeSettings'),
  closeWear: $('closeWear'),
  shell: document.querySelector('.app-shell'),
  topbar: document.querySelector('.topbar'),
  placeName: $('placeName'),
  dayRelative: $('dayRelative'),
  linkedBar: $('linkedBar'),
  goHome: $('goHome'),
  saveHome: $('saveHome'),
  dayIcon: $('dayIcon'),
  dayHigh: $('dayHigh'),
  dayLow: $('dayLow'),
  prevDay: $('prevDay'),
  nextDay: $('nextDay'),
  todayBtn: $('todayBtn'),
  navDate: $('navDate'),
  tempWindow: $('tempWindow'),
  precipWindow: $('precipWindow'),
  footnote: $('footnote'),
  unitButtons: Array.from(document.querySelectorAll('.unit-toggle button')),
  toggleButtons: Array.from(document.querySelectorAll('.toggle-pill')),
  toast: $('toast'),
};

/* ------------------------------------------------------------------ *
 *  Small helpers
 * ------------------------------------------------------------------ */

const clamp = (value, lo, hi) => Math.min(hi, Math.max(lo, value));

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

const pager = createPager({
  main: els.main,
  graphs: els.appView,
  wear: els.wearView,
  reducedMotion: prefersReducedMotion,
  onSettle: (page) => (page === 'wear' ? els.wearView : els.appView).focus({ preventScroll: true }),
});

const wear = createWear({
  root: els.wearView,
  read: readJson,
  write: writeJson,
  toast: showToast,
  inputs: { going: $('timeGoing'), home: $('timeHome') },
  timeError: $('timeError'),
  openSettings,
});

function openSettings(focusEl) {
  if (els.settings.open) return;
  wear.syncTimes();
  els.settings.showModal();
  if (focusEl instanceof HTMLElement) focusEl.focus();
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

function samePoint(a, b) {
  return Boolean(a && b
    && Math.abs(Number(a.latitude) - Number(b.latitude)) < 0.001
    && Math.abs(Number(a.longitude) - Number(b.longitude)) < 0.001);
}

/* A ?lat=…&lon=… link is a visit, not a move: it never replaces the saved
   location unless the viewer chooses to save it. */
function syncLinkedBar() {
  els.linkedBar.hidden = !state.linked;
  if (!state.linked) return;
  const saved = readJson(STORAGE.place, null);
  els.goHome.textContent = saved ? `Back to ${placeLabel(saved)}` : 'Back to my location';
}

function saveLinkedAsHome() {
  if (!state.place) return;
  writeJson(STORAGE.place, state.place);
  try {
    localStorage.removeItem(STORAGE.cache); // It holds the old home's forecast.
  } catch {
    /* Ignore. */
  }
  state.linked = false;
  syncLinkedBar();
  renderTapes();
  showToast(`${placeLabel(state.place)} is now your home location.`);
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

function syncToggleButtons() {
  els.toggleButtons.forEach((button) => {
    const key = button.dataset.toggle;
    button.setAttribute('aria-pressed', state.toggles[key] ? 'true' : 'false');
  });
}

function setRefreshing(value) {
  state.refreshing = value;
  if (state.data) els.appView.setAttribute('aria-busy', value ? 'true' : 'false');
}

function saveCache(place, xml, history, snow, today, fetchedAt) {
  writeJson(STORAGE.cache, {
    place,
    xml,
    history: history ? [...history.entries()] : null,
    snow,
    today,
    fetchedAt,
  });
}

function stopMotion() {
  if (state.animRaf) cancelAnimationFrame(state.animRaf);
  state.animRaf = 0;
  state.animTo = null;
  state.drag = null;
  els.tempWindow.classList.remove('is-dragging');
  els.precipWindow.classList.remove('is-dragging');
}

async function loadPlace(rawPlace, { silent = false, showErrorOnFail = true } = {}) {
  const reqId = ++state.requestId;
  state.attemptPlace = rawPlace;
  setRefreshing(true);

  try {
    const place = await resolvePlace(rawPlace);
    const now = zonedNow(place.timezone);
    // History only matters for the elapsed part of the current 5 AM → 5 AM window,
    // which before 5 AM is the one that began yesterday.
    const needsHistory = now.hour !== 5;

    const historyPromise = needsHistory
      ? fetchHistory(place.latitude, place.longitude, place.timezone).catch(() => null)
      : Promise.resolve(null);
    const [xml, freshHistory, freshSnow] = await Promise.all([
      fetchDwml(place.latitude, place.longitude),
      historyPromise,
      fetchSnowBlocks(place.latitude, place.longitude).catch(() => null),
    ]);
    const data = parseDwml(xml);
    if (reqId !== state.requestId) return false;

    const samePlace = samePoint(state.place, place);

    let history = needsHistory ? freshHistory : null;
    let historyFailed = false;
    if (needsHistory && !history) {
      historyFailed = true;
      if (samePlace && state.history) history = state.history;
    }

    // Keep the last known snow depths if only that request failed.
    const snow = freshSnow || (samePlace ? state.snow : null);

    const days = buildDays({
      data,
      history,
      snow,
      now,
      latitude: place.latitude,
      longitude: place.longitude,
      timeZone: place.timezone,
    });
    if (!days.length) throw new Error('No forecast hours are available for this location.');

    const previousIndex = state.index;
    stopMotion();
    state.place = place;
    state.data = data;
    state.history = history;
    state.snow = snow;
    state.historyFailed = historyFailed;
    state.fetchedAt = Date.now();
    state.now = now;
    state.days = days;
    state.index = clamp(samePlace ? previousIndex : 0, 0, days.length - 1);

    if (!state.linked) {
      writeJson(STORAGE.place, place);
      saveCache(place, xml, history, snow, now.date, state.fetchedAt);
    }

    showApp();
    renderTapes();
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
 *  Fixed header + day controls (do not move with the tape)
 * ------------------------------------------------------------------ */

function updateFootnote() {
  if (!els.footnote) return;
  const day = state.days[state.index];
  if (state.index === 0 && state.historyFailed) {
    els.footnote.textContent = 'Past hours are unavailable right now · Forecast from weather.gov';
    return;
  }
  if (day && day.hasPast) {
    els.footnote.textContent = 'Past hours blended from Open-Meteo history · Forecast from weather.gov';
    return;
  }
  els.footnote.textContent = 'Forecast from weather.gov';
}

function updateDayUI() {
  if (!state.days.length || !state.place) return;
  const index = clamp(state.index, 0, state.days.length - 1);
  const day = state.days[index];
  const weekday = formatWeekday(day.startDate, 'long');
  const dateLabel = formatDateShort(day.startDate);

  els.placeName.textContent = placeLabel(state.place);
  const relative = { '-1': 'Overnight', 0: 'Today', 1: 'Tomorrow' }[day.dayOffset];
  els.dayRelative.textContent = relative ? `${relative} · ${weekday}` : weekday;
  const overnight = state.days[0].dayOffset < 0;
  els.todayBtn.textContent = overnight ? 'Now' : 'Today';
  els.todayBtn.title = overnight ? 'Back to now' : 'Back to today';
  syncLinkedBar();
  els.navDate.textContent = dateLabel;

  const kind = day.iconKind || 'partly';
  const iconLabel = conditionLabel(kind);
  els.dayIcon.innerHTML = conditionIconSvg(kind);
  els.dayIcon.setAttribute('aria-label', iconLabel);
  els.dayIcon.title = iconLabel;
  els.dayHigh.textContent = formatTemp(day.highF, state.unit);
  els.dayLow.textContent = formatTemp(day.lowF, state.unit);

  // While the tape is animating, button limits follow the destination so rapid
  // clicks keep moving through days predictably.
  const effective = state.animRaf && state.animTo != null ? state.animTo : index;
  els.prevDay.disabled = effective <= 0;
  els.nextDay.disabled = effective >= state.days.length - 1;
  els.todayBtn.disabled = effective <= 0;

  els.tempWindow.setAttribute('aria-label', `Temperature and humidity tape for ${dateLabel}, 5 AM to 5 AM. Swipe sideways or use Prev day and Next day to move the tape.`);
  els.precipWindow.setAttribute('aria-label', `Precipitation tape for ${dateLabel}, 5 AM to 5 AM. Swipe sideways or use Prev day and Next day to move the tape.`);

  updateFootnote();
  document.title = `${placeLabel(state.place)} · ${dateLabel} · Waldi’s Weather`;
}

/* ------------------------------------------------------------------ *
 *  Tapes: build all days side by side, then slide only the tape
 * ------------------------------------------------------------------ */

function applyTapeTransforms() {
  const offsetPx = state.offsetDays * state.plotW;
  const transform = `translate(${(-offsetPx).toFixed(2)} 0)`;
  for (const tape of state.tapes) tape.setAttribute('transform', transform);
}

function viewportHeight() {
  const vv = window.visualViewport;
  return Math.max(1, Math.round((vv && vv.height) || window.innerHeight || document.documentElement.clientHeight || 0));
}

/* Space taken by everything except the two chart windows (header, nav,
   toggles, footnote, paddings), measured from the current layout. */
function measureNonChartHeight() {
  // Measured from the graph page itself, since the shell may be showing "what to wear".
  const pad = getComputedStyle(els.shell);
  const shellH = parseFloat(pad.paddingTop) + parseFloat(pad.paddingBottom)
    + els.topbar.getBoundingClientRect().height + els.appView.offsetHeight;
  const tempH = els.tempWindow.getBoundingClientRect().height;
  const precipH = els.precipWindow.getBoundingClientRect().height;
  return Math.max(0, shellH - tempH - precipH);
}

/* Fit both graphs into the visible viewport. Between the minimum and maximum
   heights they grow with the space available; tall screens keep the original
   full-size charts. Very short windows fall back to the minimum heights and
   let the page scroll. */
function targetChartHeights(nonChart) {
  const available = viewportHeight() - nonChart - 2;
  const maxTotal = CHART_MAX_TEMP + CHART_MAX_PRECIP;
  const minTotal = CHART_MIN_TEMP + CHART_MIN_PRECIP;
  if (available >= maxTotal) return { temp: CHART_MAX_TEMP, precip: CHART_MAX_PRECIP };
  if (available >= minTotal) {
    const progress = (available - minTotal) / (maxTotal - minTotal);
    const temp = Math.round(CHART_MIN_TEMP + progress * (CHART_MAX_TEMP - CHART_MIN_TEMP));
    const precip = Math.max(CHART_MIN_PRECIP, Math.floor(available - temp));
    return { temp, precip };
  }
  return { temp: CHART_MIN_TEMP, precip: CHART_MIN_PRECIP };
}

function renderTapes() {
  if (!state.days.length) return;
  stopMotion();
  // Fill the header and footnote first so the height measurement includes
  // their real content instead of the placeholder text.
  updateDayUI();
  const measured = els.tempWindow.getBoundingClientRect().width || 320;
  const W = Math.max(240, Math.round(measured));
  const heights = targetChartHeights(measureNonChartHeight());
  state.width = W;
  state.tempH = heights.temp;
  state.precipH = heights.precip;
  state.index = clamp(state.index, 0, state.days.length - 1);
  state.offsetDays = state.index;

  const tempTape = buildTempTape({
    width: W,
    height: heights.temp,
    days: state.days,
    showTemp: state.toggles.temp,
    showHumid: state.toggles.humid,
    unit: state.unit,
  });
  const precipTape = buildPrecipTape({
    width: W,
    height: heights.precip,
    days: state.days,
    show: { rain: state.toggles.rain, snow: state.toggles.snow, thunder: state.toggles.thunder },
    unit: state.unit,
  });

  els.tempWindow.style.height = `${heights.temp}px`;
  els.precipWindow.style.height = `${heights.precip}px`;
  els.tempWindow.innerHTML = tempTape.svg;
  els.precipWindow.innerHTML = precipTape.svg;
  state.plotW = tempTape.plotWidth;
  state.tapes = [
    ...els.tempWindow.querySelectorAll('.chart-tape, .chart-tape-ruler'),
    ...els.precipWindow.querySelectorAll('.chart-tape, .chart-tape-ruler'),
  ];

  applyTapeTransforms();
  syncToggleButtons();
  updateDayUI();
  // When everything fits there is nothing to scroll, so vertical swipes can turn the page.
  els.appView.classList.toggle('fits', els.topbar.getBoundingClientRect().bottom + els.appView.offsetHeight <= viewportHeight() + 1);
  wear.render({
    day: state.days.find((day) => day.dayOffset === 0) || state.days[0],
    place: state.place,
    unit: state.unit,
  });
}

function setTapeOffset(days) {
  state.offsetDays = days;
  applyTapeTransforms();
  if (!state.days.length) return;
  const nearest = clamp(Math.round(days), 0, state.days.length - 1);
  if (nearest !== state.index) {
    state.index = nearest;
    updateDayUI();
  }
}

function animateTapeToDay(targetIndex) {
  if (state.animRaf) cancelAnimationFrame(state.animRaf);
  const start = state.offsetDays;
  const target = clamp(targetIndex, 0, state.days.length - 1);
  const distance = target - start;

  const finish = () => {
    state.animRaf = 0;
    state.animTo = null;
    state.offsetDays = target;
    applyTapeTransforms();
    state.index = target;
    updateDayUI();
  };

  if (Math.abs(distance) < 0.0005 || prefersReducedMotion()) {
    finish();
    return;
  }

  const duration = clamp(260 + Math.abs(distance) * 90, 260, 560);
  const t0 = performance.now();
  state.animTo = target;
  updateDayUI();

  const step = (now) => {
    const progress = Math.min(1, (now - t0) / duration);
    const eased = 1 - (1 - progress) ** 3;
    setTapeOffset(start + distance * eased);
    if (progress < 1) {
      state.animRaf = requestAnimationFrame(step);
    } else {
      finish();
    }
  };
  state.animRaf = requestAnimationFrame(step);
}

function goToIndex(target) {
  if (!state.days.length) return;
  animateTapeToDay(clamp(target, 0, state.days.length - 1));
}

function goToRelative(delta) {
  const base = state.animRaf && state.animTo != null ? state.animTo : state.index;
  goToIndex(base + delta);
}

/* ------------------------------------------------------------------ *
 *  Swipe / drag: only the tape moves under the fixed viewing windows
 * ------------------------------------------------------------------ */

function onPointerDown(event) {
  if (state.days.length < 2) return;
  if (event.pointerType === 'mouse' && event.button !== 0) return;
  if (state.animRaf) {
    cancelAnimationFrame(state.animRaf);
    state.animRaf = 0;
    state.animTo = null;
    updateDayUI();
  }
  state.drag = {
    pointerId: event.pointerId,
    el: event.currentTarget,
    startX: event.clientX,
    startY: event.clientY,
    axis: null,
    startOffset: state.offsetDays,
    lastX: event.clientX,
    lastT: performance.now(),
    velocity: 0,
    moved: false,
  };
  event.currentTarget.classList.add('is-dragging');
  try {
    event.currentTarget.setPointerCapture(event.pointerId);
  } catch {
    /* Pointer capture is best-effort. */
  }
  if (event.pointerType === 'mouse') event.preventDefault();
}

function onPointerMove(event) {
  const drag = state.drag;
  if (!drag || event.pointerId !== drag.pointerId) return;
  const plotW = state.plotW;
  if (!plotW) return;
  const now = performance.now();
  const dx = event.clientX - drag.startX;
  // An upward swipe turns the page instead of sliding the tape.
  if (!drag.axis) {
    const dy = event.clientY - drag.startY;
    const axis = swipeAxis(dx, dy);
    if (!axis) return;
    drag.axis = axis === 'y' && dy < 0 ? 'y' : 'x';
  }
  if (drag.axis === 'y') return;
  if (Math.abs(dx) > 3) drag.moved = true;

  const dt = now - drag.lastT;
  if (dt > 0) {
    const instant = (event.clientX - drag.lastX) / dt;
    drag.velocity = drag.velocity * 0.65 + instant * 0.35;
    drag.lastX = event.clientX;
    drag.lastT = now;
  }

  const maxOffset = state.days.length - 1;
  let raw = drag.startOffset - dx / plotW;
  // Light resistance when pulling past the first or last day.
  if (raw < 0) raw *= 0.32;
  else if (raw > maxOffset) raw = maxOffset + (raw - maxOffset) * 0.32;

  setTapeOffset(raw);
  if (event.cancelable) event.preventDefault();
}

function settleDrag(cancelled) {
  const drag = state.drag;
  if (!drag) return;
  state.drag = null;
  drag.el.classList.remove('is-dragging');
  if (!state.plotW) return;

  const maxIndex = state.days.length - 1;
  const startIndex = clamp(Math.round(drag.startOffset), 0, maxIndex);
  const current = state.offsetDays;
  const nearest = clamp(Math.round(current), 0, maxIndex);
  const idle = performance.now() - drag.lastT;
  const velocity = cancelled || idle > 90 ? 0 : drag.velocity;

  let target = nearest;
  if (!drag.moved) {
    target = startIndex;
  } else if (Math.abs(velocity) > 0.28) {
    // One swipe advances one day from where the gesture began, even on a long,
    // fast drag across most of the viewing window.
    target = clamp(startIndex + (velocity < 0 ? 1 : -1), 0, maxIndex);
  }
  animateTapeToDay(target);
}

function onPointerUp(event) {
  const drag = state.drag;
  if (!drag || event.pointerId !== drag.pointerId) return;
  try {
    drag.el.releasePointerCapture(event.pointerId);
  } catch {
    /* Already released. */
  }
  settleDrag(false);
}

function onPointerCancel(event) {
  const drag = state.drag;
  if (!drag || event.pointerId !== drag.pointerId) return;
  settleDrag(true);
}

function onWindowKeydown(event) {
  if (event.key === 'ArrowLeft') {
    event.preventDefault();
    goToRelative(-1);
  } else if (event.key === 'ArrowRight') {
    event.preventDefault();
    goToRelative(1);
  } else if (event.key === 'ArrowUp') {
    event.preventDefault();
    pager.go('wear');
  }
}

/* ------------------------------------------------------------------ *
 *  Units, toggles, resize, boot
 * ------------------------------------------------------------------ */

function setUnit(unit) {
  if ((unit !== 'c' && unit !== 'f') || state.unit === unit) {
    syncUnitButtons();
    return;
  }
  state.unit = unit;
  writeText(STORAGE.unit, unit);
  syncUnitButtons();
  if (state.days.length) renderTapes();
}

function onToggleClick(event) {
  const button = event.currentTarget;
  const key = button.dataset.toggle;
  if (!(key in state.toggles)) return;
  state.toggles[key] = !state.toggles[key];
  writeJson(STORAGE.toggles, state.toggles);
  syncToggleButtons();
  if (state.days.length) renderTapes();
}

function onResize() {
  clearTimeout(state.resizeTimer);
  state.resizeTimer = setTimeout(() => {
    if (!state.days.length) return;
    const nextWidth = Math.max(240, Math.round(els.tempWindow.getBoundingClientRect().width || 0));
    const heights = targetChartHeights(measureNonChartHeight());
    if (nextWidth === state.width && heights.temp === state.tempH && heights.precip === state.precipH) return;
    if (state.animRaf) {
      cancelAnimationFrame(state.animRaf);
      state.animRaf = 0;
      if (state.animTo != null) state.index = clamp(state.animTo, 0, state.days.length - 1);
      state.animTo = null;
    }
    renderTapes();
  }, 140);
}

function bindEvents() {
  els.unitButtons.forEach((button) => {
    button.addEventListener('click', () => setUnit(button.dataset.unit));
  });
  els.toggleButtons.forEach((button) => {
    button.addEventListener('click', onToggleClick);
  });

  els.openSettings.addEventListener('click', () => openSettings());
  els.closeSettings.addEventListener('click', () => els.settings.close());
  els.settings.addEventListener('click', (event) => {
    // Clicks on the backdrop land on the dialog itself, outside its box.
    const box = els.settings.getBoundingClientRect();
    const inside = event.clientX >= box.left && event.clientX <= box.right && event.clientY >= box.top && event.clientY <= box.bottom;
    if (event.target === els.settings && event.detail && !inside) els.settings.close();
  });
  els.openWear.addEventListener('click', () => pager.go('wear'));
  els.closeWear.addEventListener('click', () => pager.go('graphs'));
  els.wearView.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') pager.go('graphs');
  });

  els.retryBtn.addEventListener('click', () => {
    if (state.attemptPlace) loadPlace(state.attemptPlace);
    else boot();
  });

  els.saveHome.addEventListener('click', saveLinkedAsHome);
  els.prevDay.addEventListener('click', () => goToRelative(-1));
  els.nextDay.addEventListener('click', () => goToRelative(1));
  els.todayBtn.addEventListener('click', () => goToIndex(0));

  [els.tempWindow, els.precipWindow].forEach((win) => {
    win.addEventListener('pointerdown', onPointerDown);
    win.addEventListener('pointermove', onPointerMove);
    win.addEventListener('pointerup', onPointerUp);
    win.addEventListener('pointercancel', onPointerCancel);
    win.addEventListener('lostpointercapture', onPointerCancel);
    win.addEventListener('keydown', onWindowKeydown);
  });

  window.addEventListener('resize', onResize);
  if (window.visualViewport) window.visualViewport.addEventListener('resize', onResize);

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && state.place && state.data && !state.refreshing && Date.now() - state.fetchedAt > 15 * 60 * 1000) {
      loadPlace(state.place, { silent: true });
    }
  });
}

async function boot() {
  const urlPlace = readUrlPlace();
  if (urlPlace) {
    state.linked = !samePoint(urlPlace, readJson(STORAGE.place, null));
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
      const snow = Array.isArray(cache.snow) ? cache.snow : null;
      const days = buildDays({
        data,
        history,
        snow,
        now,
        latitude: cachedPlace.latitude,
        longitude: cachedPlace.longitude,
        timeZone: cachedPlace.timezone,
      });
      if (cache.today === now.date && days.length && days[0].full) {
        state.place = cachedPlace;
        state.data = data;
        state.history = history;
        state.snow = snow;
        state.fetchedAt = Number(cache.fetchedAt) || Date.now();
        state.now = now;
        state.days = days;
        state.historyFailed = false;
        state.index = 0;
        showApp();
        renderTapes();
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
  syncToggleButtons();

  bindEvents();

  if (document.fonts && document.fonts.ready) {
    document.fonts.ready.then(() => {
      if (state.days.length) onResize();
    });
  }

  setInterval(() => {
    if (state.place && state.data && !state.refreshing && document.visibilityState !== 'hidden') {
      loadPlace(state.place, { silent: true });
    }
  }, 15 * 60 * 1000);

  boot();
}

init();
