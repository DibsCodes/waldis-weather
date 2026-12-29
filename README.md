# Waldi's Weather

A clearer, interactive recreation of the [weather.gov hourly forecast graph](https://forecast.weather.gov/MapClick.php?lat=40.93&lon=-73.90&unit=0&lg=english&FcstType=graphical), built from the same National Weather Service data the NWS graph uses.

**Live app:** https://dibscodes.github.io/waldis-weather/

![Waldi's Weather hourly forecast graph for Yonkers, NY](assets/screenshot.jpg)

The graph is drawn for a single forecast day running **5 AM → 5 AM** in the location's local time. You can step to the next or previous day, switch between °F/mph and °C/km/h, search for any US city or town, or use your current location.

## What's on the graph

Everything is one synchronized SVG on a shared 5 AM → 5 AM clock:

- **Temperature** — temperature, dew point and wind chill lines with hourly labels, plus night shading.
- **Wind** — sustained speed and gusts (when forecast), with standard wind barbs showing direction.
- **Sky & moisture** — relative humidity, precipitation potential and sky cover.
- **Precipitation chances** — categorical NDFD outlook bars (`SChc` / `Chc` / `Lkly` / `Ocnl`) for whichever types appear in the window: rain, thunder, snow, freezing rain and/or sleet.

Hover or tap the graph to move the inspector across hours. The graph is also keyboard-friendly: focus it and use `←` / `→`, `Home` / `End`.

Above the graph, four tiles summarize the window: high/low, peak precipitation chance, peak wind, and cloud cover.

## Where the data comes from

Everything is fetched directly from the browser — there is no backend.

| Piece | Source |
|---|---|
| Hourly forecast values | weather.gov "digital" forecast DWML (`forecast.weather.gov/MapClick.php?...&FcstType=digitalDWML`), linked as **Get as XML** on the NWS hourly graph page. It is generated from the same NDFD hourly forecast that draws the NWS graph. |
| Temperature, dew point, wind chill, wind speed/gust, wind direction, sky cover, relative humidity, POP, QPF, weather type/coverage | DWML parameters |
| Precipitation type/coverage → `SChc`/`Chc`/`Lkly`/`Ocnl` | NDFD categorical coverage values from the DWML `weather` parameter |
| Coordinates → city/state/time zone (for raw coordinates / browser geolocation) | `api.weather.gov/points` |
| City search | [Open-Meteo geocoding](https://open-meteo.com/en/docs/geocoding-api), filtered to populated places in the US and territories |
| First-visit approximate location | [geojs.io](https://get.geojs.io/) IP lookup, falling back to Yonkers, NY |
| Night shading | Approximate NOAA sunrise/sunset equations using the forecast's time zone |

### About the numbers

- The general **Precipitation potential** line and the **Precip chance** tile use the exact NWS probability of precipitation (0–100%) from the DWML feed.
- The **Precipitation chances** bars use NDFD's categorical coverage levels. The percentages printed on the bars are the midpoints of the NWS category ranges used by the graph hover text: slight chance 10–20% → 15%, chance 30–50% → 40%, likely 60–70% → 65%, occasional 60–70% → 65%, definite 80–100% → 90%. Each panel notes its peak category and range.
- `API` values arrive in °F and mph (weather.gov's default for `unit=0`), and the page converts them for display when °C/km/h is selected.
- weather.gov only issues forecasts for the **United States and its territories**, so search and geolocation are limited to those places.

## Why today's graph can start after 5 AM

The NWS digital forecast only contains current and future hours — it cannot forecast this morning's weather after it has already happened. The 5 AM → 5 AM window for **Today** always keeps its full 24-hour axis, but when you open it after 5 AM, the forecast line begins at the first available hour and earlier hours are marked as passed. The **See tomorrow's full window** button (or the day arrows) shows the next complete 5 AM → 5 AM forecast.

Before 5 AM local time, today's window is complete. A cached forecast is only painted if it still covers the current window, so an old cache never shows as current.

## Run locally

There is no build step or package install. Because the app uses ES modules, serve the folder over HTTP rather than opening `index.html` directly:

```sh
cd waldis-weather
python3 -m http.server 8000
# open http://localhost:8000
```

Deployment is static hosting; the live site runs on GitHub Pages from `main`.

## URL parameters

The current place is kept in the URL so you can link to a location:

```text
?lat=47.6062&lon=-122.3321&name=Seattle&state=Washington&tz=America/Los_Angeles
```

`name`, `state`, and `tz` are optional; if the time zone or name is missing the app resolves them through `api.weather.gov/points`.

## Project layout

```text
index.html            Page shell, controls, loading/error states
css/styles.css        Layout, typography, cards, chart SVG text styles, responsive rules
js/nws.js             weather.gov fetches, DWML parser, 5 AM–5 AM windows, solar/night bands, precip categories
js/chart.js           SVG chart builder (panels, axes, labels, wind barbs, night shading, hover layer)
js/app.js             State, location/search, rendering, inspector interaction, caching
assets/fonts/         Self-hosted Fraunces + Inter (SIL OFL; licenses included)
assets/favicon.svg    App icon
```

## Notes and limits

- Forecast data refreshes automatically every 15 minutes while the tab is visible, and manually with the refresh button.
- The chart is intentionally wider than a phone screen; on narrow displays it pans horizontally and starts scrolled to the inspected hour.
- Sunrise/sunset shading is calculated locally and is approximate (within a few minutes).
- The last available forecast day depends on how far the NWS hourly feed extends (roughly seven days).
- This is an independent project, not affiliated with NOAA or the National Weather Service.
