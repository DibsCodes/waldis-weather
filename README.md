# Waldi's Weather

A **5 AM → 5 AM** forecast tape built from the hand-drawn sketch and public browser-fetchable data — **no backend**.

**Live app:** https://dibscodes.github.io/waldis-weather/

![Waldi's Weather forecast tape](assets/screenshot.jpg)

## What's on the screen

The page is fixed and sized to fit the viewport. Only the graphs slide — like a tape moving under two viewing windows.

- **Top bar** — Waldi's Weather mark + a **°F / °C** toggle.
- **Day header** — place name, relative day ("Today · Tuesday"), weather icon, high/low temperatures.
- **Day controls** — `◀ Prev day` · **date label** (e.g. `Wed, Dec 30`) · `Next day ▶`, with a **Today** button under the date to jump back to the present day.
- **Temperature + humidity tape** (top viewing window) — Catmull-Rom spline curves through hourly points, hourly dots, value labels (`43°`, `78%`), night shading, thin vertical gridlines every hour with tick marks at both ends, a top time ruler labelled every 3 hours and a bottom time ruler shared with the precipitation tape. **TEMP** and **HUMIDITY** toggles sit underneath.
- **Precipitation tape** (bottom viewing window) — precipitation percentage as the height of a smooth Catmull-Rom curve, area shaded by type (**rain** green, **snow** blue, **thunder** gold), hourly dots and percentage labels, night shading, thin vertical gridlines every hour with tick marks at both ends, and total bars along the bottom. **RAIN**, **SNOW**, and **THUNDER** toggles sit underneath.

Value labels show every hour on wide screens and thin to every 2–3 hours on narrow screens so numbers never collide. Toggles and units are remembered locally; toggling everything off shows a short prompt instead of an empty graph.

## How the tape moves

- Swipe or drag **either chart window** (touch or mouse), use **Prev day / Next day**, or focus a chart window and press `←` / `→`.
- Only the forecast tape translates: curves, dots, labels, night shading, totals bars and time rulers slide together as one continuous strip, connected across every 5 AM day boundary. The header, date controls, toggles, viewing-window frames, left/right Y-axis labels and horizontal gridlines stay exactly where they are. The date label, weather icon, high/low and footnote update to the day nearest the window centre as the tape slides.
- A quick flick moves one day from where the gesture started; a slow drag settles on whichever day is nearest. There is light rubber-band resistance past the first and last day.
- Days run from today through the last complete 5 AM → 5 AM window the weather.gov forecast covers (currently about seven days); Prev/Next disable at the ends.
- **Today** jumps back to the present day's 5 AM → 5 AM tape.
- Both viewing windows show the same tape offset, so temperature/humidity and precipitation always stay aligned.

Charts are drawn directly on the warm paper background (no cards, borders or shadows around them), so the tape slides seamlessly through the fixed window. Both chart heights adapt to the visible viewport (and shrink their padding and chrome on short windows) so the whole page fits on screen without scrolling; the header, nav, toggles and axes stay fixed.

## Past + forecast blend (no backend)

Today's tape segment is assembled in the browser from two free sources:

| Part of today | Source | What it provides |
|---|---|---|
| Elapsed hours (5 AM → the current hour) | [Open-Meteo](https://open-meteo.com/) `past_days=1` hourly history | Temperature, relative humidity, precipitation probability, precipitation amount, weather code |
| Current hour → 5 AM tomorrow | weather.gov hourly digital forecast (DWML) | Temperature, relative humidity, probability of precipitation, QPF, weather type/coverage, sky cover |

On today's segment the elapsed portion is drawn faded with a dashed **NOW** marker; future days use the weather.gov forecast only. Everything is fetched directly from the browser — no server, cron job, or database.

### How the precipitation graph works

- With all three type toggles on, the curve height at each hour is the NWS probability of precipitation for hours where rain, snow, or thunder is forecast. When multiple types share an hour, the area is split vertically in proportion to their categorical coverage weights (`SChc` 15%, `Chc` 40%, `Lkly` 65%, `Ocnl` 65%, `Definite` 90% — the midpoints of the ranges weather.gov shows on its graph).
- For past hours, precipitation probability and amount come from Open-Meteo's recent history; type is inferred from its weather code and rain/snow amounts.
- Turning a type off removes that type's share of the hourly area/QPF and scales the curve to the types still shown.
- **Totals for every selected type:** each contiguous wet period gets a bar whose QPF is apportioned by type weight for that period. A single-type period reads e.g. `Rain 0.18 in`; a mixed period lists each selected type, e.g. `Rain 0.01 · Snow 0.01 in` (or `Rain 0.4 · Snow 0.2 mm`). The bar itself is split into colored type segments for mixed periods. Turning a type off removes it from both the bar and the label.
- **Readable labels:** if the full label fits inside its bar it sits there; otherwise it goes on the first free row directly below the bars — centred under its bar (nudged in bounds) or tucked beside it, with up to three rows reserved. The time axis sits below those rows.
- Only **rain, snow, and thunder** are graphed, matching the three toggles in the sketch. Freezing rain, sleet, and hours where the NWS gives a probability without a specific precipitation type are not shaded.
- **Mixed-type QPF is an apportioned estimate.** weather.gov's digital forecast gives total QPF plus categorical type coverage, not separate rain/snow/liquid amounts, so a mixed period's per-type totals are split by each hour's type weights.

Label placement (value labels, axes, time rulers and totals labels) is checked for overlap and clipping across multiple locations, screen widths (320–1440px), viewport heights (568–1024px) and both °F and °C. The whole page is checked to fit the visible viewport at each size.

## Data notes and limits

- **United States only.** weather.gov's National Weather Service data covers the US and its territories.
- **Past data is recent model history, not a specific airport station.** It keeps the whole tape consistent and supplies precipitation probability, which station observations do not. It can differ slightly from the forecast at the NOW boundary.
- **If Open-Meteo is unavailable**, the app still renders today's forecast portion and the footnote changes to "Past hours are unavailable right now".
- **Night shading** is calculated locally from the date and coordinates with the NOAA sunrise/sunset approximation; it is accurate to within a few minutes and skipped where the sun does not rise or set.
- **Refreshing:** the page refetches every 15 minutes while visible and when you return to the tab after 15+ minutes. The most recent forecast/history is cached in `localStorage` for the current day so reopening paints immediately, then refreshes silently. Fetches only happen while the page is open — there is no background sync.
- **Day icon** comes from the noon hour of that 5 AM → 5 AM day (or the nearest daytime hour): forecast weather types/sky cover for future hours, Open-Meteo weather code for elapsed hours.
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

First visit: the app approximates the city from the IP address (geo.js) and falls back to Yonkers, NY; the result is saved locally. There is no search or location button, matching the sketch.

To open a specific place, add latitude/longitude to the URL (name, state, and IANA time zone are optional; they are resolved through the NWS points API if omitted):

```text
?lat=47.6062&lon=-122.3321&name=Seattle&state=Washington&tz=America/Los_Angeles
```

URL parameters are read on load and left untouched.

## Project layout

```text
index.html            Fixed page: top bar, day header/nav, two chart windows, toggles, states
css/styles.css        Warm paper background, tape windows, pills, nav/Today button, safe areas
js/nws.js             weather.gov DWML + Open-Meteo history fetch/parse, night bands, type mapping,
                      blended 5 AM → 5 AM day builder
js/chart.js           Multi-day SVG tapes: cubic lines, dots, labels, night shading, shaded
                      precipitation area, multi-type totals bars, time rulers, weather icons
js/app.js             Tape offset + drag/flick animation, fixed header/day UI, toggles, units,
                      caching, refresh
assets/fonts/         Self-hosted Fraunces + Inter (SIL OFL; licenses included)
assets/favicon.svg    Favicon
assets/apple-touch-icon.png  Home Screen icon
assets/screenshot.jpg README preview
```
