# Waldi's Weather

A swipeable **5 AM → 5 AM** forecast graph, built from the sketch in `Downloads` and powered entirely by public browser-fetchable data — **no backend**.

**Live app:** https://dibscodes.github.io/waldis-weather/

![Waldi's Weather forecast graph](assets/screenshot.jpg)

## What's on the screen

Only what the sketch calls for:

- **Top bar** — Waldi's Weather mark + a **°F / °C** toggle.
- **Day header** — place name, date ("Today · Tue, Dec 29"), weather icon, high/low temperatures, and **Prev day / Next day** controls.
- **Temperature + humidity chart** — two smooth lines on a shared clock, with **TEMP** and **HUMID** toggle pills underneath.
- **Precipitation chart** — precipitation percentage as the height of a smooth curve; the area under it is shaded by precipitation type (**rain** green, **snow** blue, **thunder** gold). Underneath are **RAIN**, **SNOW**, and **THUNDER** toggle pills and, along the bottom of the graph, a totals bar for each precipitation period, labelled with the dominant type and total amount (inches or mm), like weather.gov's QPF bars.

Swipe the day left or right on a phone (or use Prev day / Next day). Each page is a full 5 AM → 5 AM day. Pages stop at the last day with a complete forecast window from weather.gov, and **Next day** disables there.

Toggles and units are remembered locally. Toggling a type off removes its share of the precipitation area and recalculates the totals bar; toggling both temperature and humidity off (or all precipitation types off) shows a short prompt instead of an empty graph.

## Past + forecast blend (no backend)

Today's page is assembled in the browser from two free sources:

| Part of today | Source | What it provides |
|---|---|---|
| Elapsed hours (5 AM → the current hour) | [Open-Meteo](https://open-meteo.com/) `past_days=1` hourly history | Temperature, relative humidity, precipitation probability, precipitation amount, weather code |
| Current hour → 5 AM tomorrow | weather.gov hourly digital forecast (DWML) | Temperature, relative humidity, probability of precipitation, QPF, weather type/coverage, sky cover |

On today's page the elapsed portion is drawn faded, with a dashed **NOW** line marking the handoff to the darker forecast portion. Future day pages use the weather.gov forecast only.

Everything is fetched directly from the browser. There is no server, cron job, or database.

### How the precipitation graph works

- With all three type toggles on, the curve height at each hour is the NWS probability of precipitation for hours where rain, snow, or thunder is forecast. When multiple types share an hour, the area is split vertically in proportion to their categorical coverage weights (`SChc` 15%, `Chc` 40%, `Lkly` 65%, `Ocnl` 65%, `Definite` 90% — the midpoints of the ranges weather.gov shows on its graph).
- For past hours, the precipitation probability and amount come from Open-Meteo's recent history; type is inferred from its weather code and rain/snow amounts.
- Turning a type off removes that hour's share for the disabled type and scales the height to the shown types, so the area always matches the enabled toggles.
- The totals bar under the curve groups contiguous hours with precipitation into events. Each bar sums hourly QPF (forecast) / precipitation (history) for the shown types and shows the dominant type plus the total, e.g. `Rain 0.18 in` or `0.3 mm`. Very narrow single-hour bars tuck their amount label beside the bar.
- Only **rain, snow, and thunder** are graphed, matching the three toggles in the sketch. Freezing rain, sleet, and hours where the NWS gives a probability without a specific precipitation type are not shaded.

## Data notes and limits

- **United States only.** weather.gov's National Weather Service data covers the US and its territories.
- **Past data is recent model history, not a specific airport station.** It keeps the whole graph consistent and supplies precipitation probability, which station observations do not. It can differ slightly from the forecast at the NOW boundary.
- **If Open-Meteo is unavailable**, the app still renders today's forecast portion and the footnote changes to "Past hours are unavailable right now".
- **Precipitation totals** on forecast hours use the NWS QPF field; past hours use Open-Meteo precipitation. Amounts are shown in inches for °F and millimetres for °C.
- **Refreshing:** the page refetches every 15 minutes while visible and when you return to the tab after 15+ minutes. The most recent forecast/history is cached in `localStorage` for the current day so reopening paints immediately, then refreshes silently. Fetches only happen when the page is open — there is no background sync.
- **Day icon** comes from the noon hour of that 5 AM → 5 AM page (or the nearest daytime hour): forecast weather types/sky cover for future hours, Open-Meteo weather code for elapsed hours.
- weather.gov's `digitalDWML` endpoint is the "Get as XML" link on the hourly graph view, not the formal `api.weather.gov` JSON API; it could change independently. `api.weather.gov` is only used to resolve a name/time zone for bare coordinate URLs.
- This is an independent project, not affiliated with NOAA or the National Weather Service.

## Run locally

No build step or dependencies. Because the app uses ES modules, serve the folder over HTTP:

```sh
cd waldis-weather
python3 -m http.server 8000
# open http://localhost:8000
```

The live site is deployed from `main` to GitHub Pages.

## Location

First visit: the app approximates the city from the IP address (geo.js) and falls back to Yonkers, NY. The result is saved locally. No search or location button is shown, since the sketch doesn't call for one.

To open a specific place, add latitude/longitude to the URL (name, state, and IANA time zone are optional; they are resolved through the NWS points API if omitted):

```text
?lat=47.6062&lon=-122.3321&name=Seattle&state=Washington&tz=America/Los_Angeles
```

URL parameters are read on load and left untouched.

## Project layout

```text
index.html            App shell: top bar, unit toggle, loading/error states, day track
css/styles.css        Dotted-paper panels, pills, swipe track, responsive + safe-area layout
js/nws.js             weather.gov DWML fetch/parse, Open-Meteo history fetch, type mapping,
                      blended 5 AM → 5 AM day builder
js/chart.js           Temperature/humidity SVG, precipitation area SVG, totals bars, weather icons
js/app.js             Day paging/swipe state, toggles, units, caching, refresh
assets/fonts/         Self-hosted Fraunces + Inter (SIL OFL; licenses included)
assets/favicon.svg    Favicon
assets/apple-touch-icon.png  Home Screen icon
assets/screenshot.jpg README preview
```
