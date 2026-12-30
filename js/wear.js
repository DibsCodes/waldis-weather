/* What to wear: a small model that turns one drive's weather into a layer
   (none / sweater / jacket) plus rain gear, and learns from corrections.

   Layer score = cold·w + damp·w + wet·w + bias. Above 0 it is sweater weather,
   above `gap` it is jacket weather. The starting weights put a dry-air sweater
   below about 62 °F and a jacket below about 48 °F.

   Corrections are kept as a log and the model is always re-fitted from the
   starting weights, so changing or undoing an answer leaves no trace behind. */

export const LAYERS = ['none', 'sweater', 'jacket'];

export const DEFAULT_MODEL = {
  cold: 1, damp: 0.35, wet: 0.5, bias: 0, gap: 1.4,
  rainChance: 2, rainAmount: 0.6, rainBias: -0.9,
};

const LOG_LIMIT = 150;
const PASSES = 3;
const MAX_STEP = 0.25; // per pass, in score units: one answer moves a cutoff by about 7 °F at most
const MARGIN = 0.12;
const MIN_CHANCE = 10; // below this chance rain gear is never suggested

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

/* Damp air feels colder when it is cool and warmer when it is hot. */
function layerFeatures({ tempF, rh, pop }) {
  return {
    cold: (62 - tempF) / 10,
    damp: ((clamp(rh ?? 50, 0, 100) - 50) / 50) * clamp((70 - tempF) / 15, -1, 1),
    wet: clamp(pop || 0, 0, 100) / 100,
    bias: 1,
  };
}

function rainFeatures({ pop, qpf }) {
  return {
    rainChance: clamp(pop || 0, 0, 100) / 100,
    rainAmount: Math.min(1, (qpf || 0) / 0.1),
    rainBias: 1,
  };
}

const score = (model, features) => Object.entries(features).reduce((sum, [key, v]) => sum + model[key] * v, 0);

export function predict(model, weather) {
  const z = score(model, layerFeatures(weather));
  const layer = z >= model.gap ? 'jacket' : z >= 0 ? 'sweater' : 'none';
  const rain = (weather.pop || 0) >= MIN_CHANCE && score(model, rainFeatures(weather)) >= 0;
  return { layer, rain };
}

/* Mostly shift the cutoffs; change how much each ingredient matters more slowly. */
const RATE = { cold: 0.12, damp: 0.2, wet: 0.3, bias: 1, rainChance: 0.4, rainAmount: 0.3, rainBias: 1 };

/* Move the score just far enough toward `direction` (±1) to clear the cutoff. */
function nudge(model, features, cutoff, direction) {
  const miss = MARGIN - direction * (score(model, features) - cutoff);
  if (miss <= 0) return;
  const step = Math.min(MAX_STEP, miss);
  const norm = Object.entries(features).reduce((sum, [key, v]) => sum + RATE[key] * v * v, 0);
  for (const [key, v] of Object.entries(features)) model[key] += (direction * step * RATE[key] * v) / norm;
}

function learnLayer(model, weather, layer) {
  const features = layerFeatures(weather);
  if (layer === 'none') nudge(model, features, 0, -1);
  if (layer === 'jacket') nudge(model, features, model.gap, 1);
  if (layer === 'sweater') {
    const z = score(model, features);
    if (z < MARGIN) nudge(model, features, 0, 1);
    // Too warm for a jacket moves only the jacket cutoff, not the sweater one.
    else if (z > model.gap - MARGIN) model.gap += Math.min(MAX_STEP, z - model.gap + MARGIN);
  }
  model.cold = clamp(model.cold, 0.4, 2);
  model.damp = clamp(model.damp, 0, 1.2);
  model.wet = clamp(model.wet, 0, 1.5);
  model.gap = clamp(model.gap, 0.4, 5);
}

function learnRain(model, weather, wanted) {
  if ((weather.pop || 0) < MIN_CHANCE) return; // Nothing in the forecast to learn from.
  nudge(model, rainFeatures(weather), 0, wanted ? 1 : -1);
  model.rainChance = clamp(model.rainChance, 0.5, 4);
  model.rainAmount = clamp(model.rainAmount, 0, 2);
}

export function fitModel(log) {
  const model = { ...DEFAULT_MODEL };
  for (let pass = 0; pass < PASSES; pass += 1) {
    for (const entry of log) {
      if (LAYERS.includes(entry.layer)) learnLayer(model, entry.weather, entry.layer);
      if (typeof entry.rain === 'boolean') learnRain(model, entry.weather, entry.rain);
    }
  }
  return model;
}

/* One entry per day and drive: a new answer replaces the earlier one. */
export function addAnswer(log, answer) {
  const earlier = log.find((e) => e.date === answer.date && e.leg === answer.leg);
  const rest = log.filter((e) => e !== earlier);
  return [...rest, { ...earlier, ...answer }].slice(-LOG_LIMIT);
}

export function removeAnswer(log, date, leg) {
  return log.filter((e) => !(e.date === date && e.leg === leg));
}

/* Dry-air temperatures (°F) where each layer starts. */
export function cutoffs(model) {
  return {
    sweater: 62 + (10 * model.bias) / model.cold,
    jacket: 62 + (10 * (model.bias - model.gap)) / model.cold,
  };
}

/* ------------------------------------------------------------------ *
 *  Weather at one moment of a 5 AM → 5 AM day
 * ------------------------------------------------------------------ */

/* Hours after 5 AM for a "HH:MM" time. */
export function slotFor(time) {
  const [h, m] = String(time).split(':').map(Number);
  return ((h - 5 + 24) % 24) + (m || 0) / 60;
}

export function weatherAt(day, time) {
  const slot = slotFor(time);
  const i = Math.floor(slot);
  const f = slot - i;
  const a = day?.hours[i];
  if (!a || a.tempF == null) return null;
  const b = day.hours[i + 1];
  const mix = (x, y) => (x == null ? y ?? null : y == null ? x : x + (y - x) * f);
  // A drive that starts late in the hour runs into the next one: plan for the wetter.
  const wetter = f >= 0.5 && b && b.pop > a.pop ? b : a;
  const types = wetter.types || [];
  const top = [...types].sort((p, q) => q.weight - p.weight)[0]?.key;
  const tempF = mix(a.tempF, b?.tempF);
  return {
    tempF,
    rh: mix(a.rh, b?.rh),
    pop: wetter.pop || 0,
    qpf: wetter.qpf || 0,
    wetKind: top === 'other' || !top ? (tempF <= 33 ? 'snow' : 'rain') : top === 'thunder' ? 'rain' : top,
    kind: wetter.kind,
  };
}

export function peakOf(day) {
  let best = null;
  (day?.hours || []).forEach((hour, slot) => {
    if (hour && hour.tempF != null && (!best || hour.tempF > best.tempF)) best = { slot, hour: hour.hour, tempF: hour.tempF, rh: hour.rh, kind: hour.kind };
  });
  return best;
}

/* ------------------------------------------------------------------ *
 *  Clothes for a layer + rain-gear choice
 * ------------------------------------------------------------------ */

export function outfitFor(weather, { layer, rain }) {
  const freezing = weather.tempF < 35;
  const frozen = weather.wetKind === 'snow' || weather.wetKind === 'sleet';
  if (!rain) {
    if (layer === 'jacket') return freezing ? { art: ['puffer'], label: 'Warm winter jacket' } : { art: ['jacket'], label: 'Jacket' };
    if (layer === 'sweater') return { art: ['sweater'], label: 'Sweater' };
    return { art: ['tee'], label: 'No extra layer' };
  }
  if (frozen) {
    if (layer === 'jacket') return { art: ['puffer'], label: 'Hooded winter jacket' };
    if (layer === 'sweater') return { art: ['sweater', 'raincoat'], label: 'Sweater and hooded jacket' };
    return { art: ['raincoat'], label: 'Hooded jacket' };
  }
  if (layer === 'jacket') {
    return weather.qpf >= 0.1
      ? { art: ['raincoat', 'umbrella'], label: 'Hooded rain jacket and umbrella' }
      : { art: ['raincoat'], label: 'Hooded rain jacket' };
  }
  if (layer === 'sweater') return { art: ['sweater', 'umbrella'], label: 'Sweater and umbrella' };
  return { art: ['tee', 'umbrella'], label: 'Just an umbrella' };
}

const lower = (text) => text.charAt(0).toLowerCase() + text.slice(1);

/* Each side is { choice: { layer, rain }, outfit } or null when data is missing. */
export function summarize(going, home) {
  if (!going || !home) {
    const only = going || home;
    return only ? { title: only.outfit.label, note: going ? 'for the drive in.' : 'for the drive home.' } : { title: 'No forecast for your drives', note: '' };
  }
  const extraLayer = LAYERS.indexOf(home.choice.layer) > LAYERS.indexOf(going.choice.layer);
  const extraRain = home.choice.rain && !going.choice.rain;
  if (going.outfit.label === home.outfit.label) {
    return going.choice.layer === 'none' && !going.choice.rain
      ? { title: 'No jacket needed', note: 'You’re fine as you are, both ways.' }
      : { title: going.outfit.label, note: 'For the drive in and the drive home.' };
  }
  const title = `${going.outfit.label} going in, ${lower(home.outfit.label)} coming home`;
  if (extraLayer || extraRain) return { title, note: 'Pack for the drive home before you leave.' };
  return { title, note: 'It gets easier later, so dress for the morning.' };
}
