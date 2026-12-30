/* The "what to wear" page: fills the static markup in index.html, handles the
   drive times and corrections, and keeps both in localStorage. */

import { cleanText, displayTempF, formatHour12, formatTemp, formatWeekday, placeLabel } from './nws.js?v=20261229j';
import { conditionIconSvg, conditionLabel } from './chart.js?v=20261229j';
import { garmentSvg } from './wear-art.js?v=20261229j';
import { addAnswer, cutoffs, fitModel, LAYERS, outfitFor, peakOf, predict, removeAnswer, slotFor, summarize, weatherAt } from './wear.js?v=20261229j';

const STORAGE_KEY = 'waldis-weather:app:wear:v1';
const DEFAULT_TIMES = { going: '07:00', home: '16:00' };
const LEGS = ['going', 'home'];
const clock = (time) => formatHour12(Number(time.slice(0, 2))).replace(' ', `:${time.slice(3)} `);
const isTime = (value) => /^([01]\d|2[0-3]):[0-5]\d$/.test(String(value));

export function createWear({ root, read, write, toast, inputs, timeError, openSettings }) {
  const $ = (selector, parent = root) => parent.querySelector(selector);
  const stops = Object.fromEntries(['going', 'peak', 'home'].map((key) => [key, $(`[data-stop="${key}"]`)]));
  const list = $('.timeline');
  const resetBtn = $('#wearReset');

  const saved = read(STORAGE_KEY, null) || {};
  const times = { ...DEFAULT_TIMES };
  for (const leg of LEGS) if (isTime(saved.times?.[leg])) times[leg] = saved.times[leg];
  if (slotFor(times.home) <= slotFor(times.going)) Object.assign(times, DEFAULT_TIMES);
  let log = Array.isArray(saved.log) ? saved.log.filter((e) => e && e.weather && LEGS.includes(e.leg)) : [];
  let model = fitModel(log);
  let context = null;
  let shown = {};
  let resetTimer = 0;

  const save = () => write(STORAGE_KEY, { times, log });
  const answerFor = (leg) => log.find((e) => e.date === context.day.startDate && e.leg === leg);

  function readLeg(leg) {
    const weather = weatherAt(context.day, times[leg]);
    if (!weather) return null;
    const answer = answerFor(leg);
    const guess = predict(model, weather);
    const choice = { layer: answer?.layer ?? guess.layer, rain: answer?.rain ?? guess.rain };
    return { weather, choice, answer, outfit: outfitFor(weather, choice) };
  }

  function renderLeg(leg) {
    const el = stops[leg];
    const info = shown[leg];
    const timeBtn = $('.stop-time', el);
    timeBtn.textContent = clock(times[leg]);
    timeBtn.setAttribute('aria-label', `${clock(times[leg])}, change time`);
    $('.stop-body', el).hidden = !info;
    $('.stop-missing', el).hidden = Boolean(info);
    if (!info) return;
    const { weather, choice, answer, outfit } = info;
    $('.stop-art', el).innerHTML = outfit.art.map(garmentSvg).join('');
    $('.stop-pick', el).textContent = outfit.label;
    const facts = [formatTemp(weather.tempF, context.unit)];
    if (weather.rh != null) facts.push(`${Math.round(weather.rh)}% humidity`);
    facts.push(`${Math.round(weather.pop)}% chance of ${weather.wetKind}`);
    $('.stop-facts', el).textContent = facts.join(' · ');
    el.querySelectorAll('[data-layer]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.layer === choice.layer)));
    $('[data-rain]', el).setAttribute('aria-pressed', String(choice.rain));
    $('.stop-learned', el).hidden = !answer;
  }

  function renderPeak() {
    const el = stops.peak;
    const peak = peakOf(context.day);
    el.hidden = !peak;
    if (!peak) return;
    $('.stop-time', el).textContent = formatHour12(peak.hour);
    $('.stop-icon', el).innerHTML = conditionIconSvg(peak.kind);
    $('.stop-pick', el).textContent = `${formatTemp(peak.tempF, context.unit)} and ${conditionLabel(peak.kind).toLowerCase()}`;
    // Keep the three stops in time order; the warmest hour can fall outside the workday.
    const before = peak.slot < slotFor(times.going) ? stops.going : peak.slot > slotFor(times.home) ? null : stops.home;
    if (el.nextElementSibling !== before) list.insertBefore(el, before);
  }

  function renderModel() {
    const at = cutoffs(model);
    const degrees = (f) => `${Math.round(displayTempF(f, context.unit))}°`;
    const learned = log.length ? `Learned from ${log.length} ${log.length === 1 ? 'answer' : 'answers'}. ` : '';
    $('#wearModel').textContent = `${learned}Sweater below about ${degrees(at.sweater)}, jacket below about ${degrees(at.jacket)}. Damp air and rain raise both.`;
    resetBtn.hidden = !log.length;
    resetBtn.textContent = 'Start over';
    clearTimeout(resetTimer);
    resetTimer = 0;
  }

  function render(next = context) {
    if (!next?.day) return;
    context = next;
    shown = { going: readLeg('going'), home: readLeg('home') };
    $('#wearPlace').textContent = `${placeLabel(context.place)} · ${cleanText(formatWeekday(context.day.startDate))}`;
    const { title, note } = summarize(shown.going, shown.home);
    $('#wearTitle').textContent = title;
    $('#wearNote').textContent = note;
    const both = LEGS.map((leg) => shown[leg]).filter(Boolean);
    const heaviest = [...both].sort((a, b) => LAYERS.indexOf(b.choice.layer) - LAYERS.indexOf(a.choice.layer))[0];
    const art = new Set(heaviest?.outfit.art || ['tee']);
    if (both.some((info) => info.outfit.art.includes('umbrella'))) art.add('umbrella');
    $('#wearArt').innerHTML = [...art].map(garmentSvg).join('');
    LEGS.forEach(renderLeg);
    renderPeak();
    renderModel();
  }

  function answer(leg, change) {
    const info = shown[leg];
    if (!info) return;
    const before = info.choice;
    const confirmed = Object.entries(change).every(([key, value]) => before[key] === value);
    log = addAnswer(log, { date: context.day.startDate, leg, weather: info.weather, ...change });
    model = fitModel(log);
    save();
    render();
    toast(confirmed ? 'Good to know. Waldi will keep doing that.' : 'Got it. Waldi will adjust next time.');
  }

  /* Both fields are checked together, so moving to a new shift can pass through
     an impossible pair without either field being reset. */
  function commitTimes() {
    const next = { going: inputs.going.value, home: inputs.home.value };
    const complete = isTime(next.going) && isTime(next.home);
    const ordered = complete && slotFor(next.home) > slotFor(next.going);
    timeError.textContent = !complete ? 'Enter both times.'
      : ordered ? '' : 'Leaving for home has to come after leaving for work, and before 5 AM.';
    if (!ordered) return;
    for (const leg of LEGS) {
      if (next[leg] === times[leg]) continue;
      times[leg] = next[leg];
      // An answer belongs to the weather it was given for.
      if (context) log = removeAnswer(log, context.day.startDate, leg);
    }
    model = fitModel(log);
    save();
    render();
  }

  /* Show the times in use, dropping anything left half-edited. */
  function syncTimes() {
    for (const leg of LEGS) inputs[leg].value = times[leg];
    timeError.textContent = '';
  }

  LEGS.forEach((leg) => {
    const el = stops[leg];
    el.querySelectorAll('[data-layer]').forEach((b) => b.addEventListener('click', () => answer(leg, { layer: b.dataset.layer })));
    $('[data-rain]', el).addEventListener('click', () => answer(leg, { rain: !shown[leg].choice.rain }));
    $('.stop-undo', el).addEventListener('click', () => {
      log = removeAnswer(log, context.day.startDate, leg);
      model = fitModel(log);
      save();
      render();
      $(`[data-layer="${shown[leg].choice.layer}"]`, el).focus();
    });
    $('.stop-time', el).addEventListener('click', () => openSettings(inputs[leg]));
    inputs[leg].addEventListener('input', commitTimes);
  });

  resetBtn.addEventListener('click', () => {
    if (!resetTimer) {
      resetBtn.textContent = 'Tap again to forget everything';
      resetTimer = setTimeout(renderModel, 4000);
      return;
    }
    log = [];
    model = fitModel(log);
    save();
    render();
    toast('Back to Waldi’s starting guesses.');
  });

  return { render, syncTimes };
}
