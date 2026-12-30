# Waldi's Weather

A **5 AM → 5 AM** forecast tape built from the hand-drawn sketch and public browser-fetchable data — **no backend**.

**Live app:** https://dibscodes.github.io/waldis-weather/

![Waldi's Weather forecast tape](assets/screenshot.jpg)

## What's on the screen

The page is fixed and sized to fit the viewport. Only the graphs slide — like a tape moving under two viewing windows.

- **Top bar** — Waldi's Weather mark + a menu button that opens **Settings**: units (°F/inches or °C/mm) and the times you leave for work and for home. Changes apply and save immediately.
- **Day header** — place name, relative day ("Today · Tuesday"), weather icon, high/low temperatures.
- **Day controls** — `◀ Prev day` · **date label** (e.g. `Wed, Dec 30`) · `Next day ▶`, with a **Today** button under the date to jump back to the present day.
- **Temperature + humidity tape** (top viewing window) — Catmull-Rom spline curves through hourly points, hourly dots, value labels (`43°`, `78%`), night shading, thin vertical gridlines every hour with tick marks at both ends, a top time ruler labelled every 3 hours and a bottom time ruler shared with the precipitation tape. **TEMP** and **HUMIDITY** toggles sit underneath.
- **Precipitation tape** (bottom viewing window) — precipitation percentage as the height of a smooth Catmull-Rom curve, area shaded by type (**rain** green, **snow** blue, **thunder** gold), hourly dots and percentage labels, night shading, thin vertical gridlines every hour with tick marks at both ends, total bars along the bottom, and an hourly tick ruler above the bottom time labels. **RAIN**, **SNOW**, and **THUNDER** toggles sit underneath.

Value labels show every hour on wide screens and thin to every 2–3 hours on narrow screens so numbers never collide. Toggles and units are remembered locally; toggling everything off shows a short prompt instead of an empty graph.

## How the tape moves

- Swipe or drag **either chart window** (touch or mouse), use **Prev day / Next day**, or focus a chart window and press `←` / `→`.
- Only the forecast tape translates: curves, dots, labels, night shading, totals bars and time rulers slide together as one continuous strip, connected across every 5 AM day boundary. The header, date controls, toggles, viewing-window frames, left/right Y-axis labels and horizontal gridlines stay exactly where they are. The date label, weather icon, high/low and footnote update to the day nearest the window centre as the tape slides.
- A quick flick moves one day from where the gesture started; a slow drag settles on whichever day is nearest. There is light rubber-band resistance past the first and last day.
- Between midnight and 5 AM the tape opens on the one that began the previous morning (labelled **Overnight**), because that is where the current hour is. The **Today** button reads **Now** during those hours.
- Days run from today through the last complete 5 AM → 5 AM window the weather.gov forecast covers (currently about seven days); Prev/Next disable at the ends.
- **Today** jumps back to the present day's 5 AM → 5 AM tape.
- Both viewing windows show the same tape offset, so temperature/humidity and precipitation always stay aligned.

Charts are drawn directly on the warm paper background (no cards, borders or shadows around them), so the tape slides seamlessly through the fixed window. Both chart heights adapt to the visible viewport (and shrink their padding and chrome on short windows) so the whole page fits on screen without scrolling; the header, nav, toggles and axes stay fixed.

## What to wear

Swipe up on the graphs (or tap **What to wear**, or press `↑` with a chart focused) to swap them for today's clothing page. Pull down, tap **Back to the graphs** or press `Esc` to return.

- A vertical timeline shows **leave for work**, the **warmest** hour and **leave for home**, in time order. Drive times default to 7:00 AM and 4:00 PM, are changed in Settings (tap a time on the timeline to jump there) and are saved locally.
- Each drive gets no layer, a **sweater** or a **jacket** from a small score built from temperature, humidity and precipitation chance. Damp air counts as colder when it is cool and warmer when it is hot. The starting point is a sweater below about 62 °F and a jacket below about 48 °F in dry air.
- Rain gear is a second score from precipitation chance and hourly amount: an umbrella without a jacket, a hooded rain jacket with one, both in heavy rain, and a hood instead of an umbrella in snow. It is never suggested below a 10% chance.
- **Corrections:** tap what you would wear and the weights shift just enough to agree, up to a limit per answer so one odd day can't swing it far. Tapping the choice already shown confirms it. Answers stay in `localStorage` on that device (the latest 150), and the model is re-fitted from the starting weights each time, so **Undo** and **Start over** are exact.
- Wind is not part of the score.

## Past + forecast blend (no backend)

Today's tape segment is assembled in the browser from two free sources:

| Part of today | Source | What it provides |
|---|---|---|
| Elapsed hours (5 AM → the current hour) | [Open-Meteo](https://open-meteo.com/) `past_days=1` hourly history | Temperature, relative humidity, precipitation probability, precipitation amount, weather code |
| Current hour → 5 AM tomorrow | weather.gov hourly digital forecast (DWML) | Temperature, relative humidity, probability of precipitation, QPF, weather type/coverage, sky cover |

On today's segment the elapsed portion is drawn faded with a dashed **NOW** marker; future days use the weather.gov forecast only. Everything is fetched directly from the browser — no server, cron job, or database.

### How the precipitation graph works

- With all three type toggles on, the curve height at each hour is the NWS probability of precipitation for hours where rain, snow, or thunder is forecast. When multiple types share an hour, the area is split vertically in proportion to their categorical coverage weights (`SChc` 15%, `Chc` 40%, `Lkly` 65%, `Ocnl` 65%, `Definite` 90% — the midpoints of the ranges weather.gov shows on its graph).
- Open-Meteo stamps precipitation at the end of the hour it covers, so the app moves it back one hour to line up with the forecast.
- For past hours, precipitation probability and amount come from Open-Meteo's recent history; type is inferred from its weather code and rain/snow amounts.
- Hours where the NWS gives a chance without naming a type are drawn in **grey**, and sleet-only hours in **purple**. They have no toggle of their own and show whenever Rain or Snow is on.
- Turning a type off removes that type's share of the hourly area/QPF and scales the curve to the types still shown.
- **Totals for every selected type:** each contiguous wet period gets a bar whose QPF is apportioned by type weight for that period. A single-type period reads e.g. `Rain 0.18 in`; a mixed period lists each selected type, e.g. `Rain 0.08 · Snow 3.3 in` (or `Rain 2.0 mm · Snow 8.4 cm`). The bar itself is split into colored type segments for mixed periods. Turning a type off removes it from both the bar and the label.
- **Readable labels:** if the full label fits inside its bar it sits there; otherwise it goes on the first free row directly below the bars — centred under its bar (nudged in bounds) or tucked beside it, with up to three rows reserved. The time axis sits below those rows.
- Only **rain, snow, and thunder** have toggles, matching the sketch. Freezing rain counts as rain; sleet mixed with another type counts as that type. Grey (untyped) hours are left out of the totals.
- **Snow totals are snow depth**, from the `api.weather.gov` gridpoint `snowfallAmount` forecast, which is what weather.gov prints on its hourly graph (inches, or cm in °C). It comes in 6-hour blocks, which are spread over the hours where snow is forecast. If no depth is available for an hour, its snow is labelled as melted water instead, e.g. `Snow 0.30 in water`. Past snow depth comes from Open-Meteo.
- **Mixed-type QPF is an apportioned estimate.** weather.gov's digital forecast gives total QPF plus categorical type coverage, not separate liquid amounts, so a mixed period's rain and thunder totals are split by each hour's type weights.

Label placement (value labels, axes, time rulers and totals labels) is checked for overlap and clipping across multiple locations, screen widths (320–1440px), viewport heights (568–1024px) and both °F and °C. The whole page is checked to fit the visible viewport at each size.

## Data notes and limits

- **United States only.** weather.gov's National Weather Service data covers the US and its territories.
- **Past data is recent model history, not a specific airport station.** It keeps the whole tape consistent and supplies precipitation probability, which station observations do not. It can differ slightly from the forecast at the NOW boundary.
- **If Open-Meteo is unavailable**, the app still renders today's forecast portion and the footnote changes to "Past hours are unavailable right now".
- **Daylight saving:** on the night clocks spring forward, 2 AM does not exist. That slot is bridged from the hours either side.
- **Night shading** is calculated locally from the date and coordinates with the NOAA sunrise/sunset approximation; it is accurate to within a few minutes and skipped where the sun does not rise or set.
- **Refreshing:** the page refetches every 15 minutes while visible and when you return to the tab after 15+ minutes. The most recent forecast/history is cached in `localStorage` for the current day so reopening paints immediately, then refreshes silently. Fetches only happen while the page is open — there is no background sync.
- **Day icon** comes from the noon hour of that 5 AM → 5 AM day (or the nearest daytime hour): forecast weather types/sky cover for future hours, Open-Meteo weather code for elapsed hours.
- weather.gov's `digitalDWML` endpoint is the "Get as XML" link on the hourly graph view, not the formal `api.weather.gov` JSON API; it could change independently. `api.weather.gov` supplies snow depth and resolves a name/time zone for bare coordinate URLs.
- This is an independent project, not affiliated with NOAA or the National Weather Service.

## Run locally

No build step or dependencies. Because the app uses ES modules, serve the folder over HTTP:

```sh
cd waldis-weather
python3 -m http.server 8000
# open http://localhost:8000
```

The live site is deployed from `main` to GitHub Pages. When icons change, bump the `?v=` tag in `index.html` and `manifest.webmanifest` so installed copies fetch them.

## Location

First visit: the app approximates the city from the IP address (get.geojs.io) and falls back to Yonkers, NY; the result is saved locally. There is no search or location button, matching the sketch.

To open a specific place, add latitude/longitude to the URL (name, state, and IANA time zone are optional; they are resolved through the NWS points API if omitted):

```text
?lat=47.6062&lon=-122.3321&name=Seattle&state=Washington&tz=America/Los_Angeles
```

A link is only a visit: it does not replace the saved location. While one is open, **Back to …** returns home and **Save as home** makes the linked place the saved location.

## Project layout

```text
index.html            Fixed page: top bar, day header/nav, two chart windows, toggles, states
css/styles.css        Warm paper background, tape windows, pills, nav/Today button, safe areas
js/nws.js             weather.gov DWML + Open-Meteo history fetch/parse, night bands, type mapping,
                      blended 5 AM → 5 AM day builder
js/chart.js           Multi-day SVG tapes: cubic lines, dots, labels, night shading, shaded
                      precipitation area, multi-type totals bars, time rulers, weather icons
js/wear.js            Clothing model: scores, learning from corrections, outfit wording
js/wear-ui.js         "What to wear" page: timeline, drive times, correction buttons
js/wear-art.js        SVG clothing artwork
js/swipe.js           Vertical page turn between the graphs and "what to wear"
js/app.js             Tape offset + drag/flick animation, fixed header/day UI, toggles, units,
                      caching, refresh
assets/fonts/         Self-hosted Fraunces + Inter (SIL OFL; licenses included)
manifest.webmanifest  Name, colours and icons for the installed web app
assets/favicon.svg    Favicon and in-app logo (icon-sad.svg on the error screen)
assets/icon-*.png     Installed-app icons, including a maskable one for Android
assets/apple-touch-icon.png  Home Screen icon
assets/screenshot.jpg README preview
```
