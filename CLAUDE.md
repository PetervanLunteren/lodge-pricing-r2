# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this is

Demo of dynamic nightly prices for five fictional safari lodges in the Maasai Mara. A lodge gets more expensive when there is more wildlife near it. All data is synthetic.

Live at https://petervanlunteren.github.io/lodge-pricing-r2/. GitHub Pages serves the root of `main`, so every push to `main` is a deploy.

## Commands

```
python3 -m http.server 8000                        # serve the page, open http://localhost:8000
npm test                                           # all tests
node --test --test-name-pattern="rhino" tests/     # tests whose name matches a pattern
python3 scripts/generate_data.py                   # regenerate data/ with the current hour as "now"
python3 scripts/generate_data.py --now 2026-12-02T15:00:00+03:00   # reproduce the committed data
```

There is nothing to install, build or lint. The page must be served over http, because browsers do not load ES modules and JSON from `file://`.

## Hard constraints

* **Plain files only.** No framework, no bundler, no build step, no npm dependencies. Leaflet comes from a CDN with SRI hashes in `index.html`. `package.json` exists only to set `"type": "module"` so Node can import `js/pricing.js` in the tests.
* **Sensitive species never affect a price and never show on the map.** A price that rises near a lodge would tell a poacher where a rhino is. The only list is `SENSITIVE_SPECIES` in `js/pricing.js`. It is enforced in two places with the same `isSensitive()`: `wildlifeScore` skips these species, and `loadData` in `js/app.js` drops their rows before anything is priced or drawn. Removing a species from `SPECIES_WEIGHTS` does not exclude it, because unknown species get `DEFAULT_WEIGHT`.
* The rhino rows stay in `data/observations.json` on purpose, to show that the filter works. This is acceptable only because the data is synthetic.

## Architecture

Data flows one way:

`scripts/generate_data.py` → `data/*.json` → `js/app.js` (fetch, filter sensitive species) → `priceLodges()` in `js/pricing.js` → map and table.

* **`js/pricing.js`** is pure: no DOM, no fetch, no Leaflet. It holds the formula, every constant (weights, S0, radii, time windows) and the time and distance helpers. The same file runs in the browser and in the Node tests. Keep it pure.
* **`js/app.js`** is display only. The map and the table both render the one result of `priceLodges()`, so they cannot drift. It imports the windows and helpers from `pricing.js` and does not copy them. Display concerns such as common names and marker colours live here.
* **`scripts/generate_data.py`** uses the standard library only, with a fixed seed. Lodges, camera traps and collared animals are declared as tables at the top. Traps and animal home ranges are placed as km offsets from a lodge, which decides which traps fall inside the 2 km radius.

## Pricing rules that are not obvious from the formula

`price = clamp(base × (1 + 0.3 × tanh(S / S0)), floor, ceiling)`

* **"Now" is `generatedAt` from `data/meta.json`, not the browser clock.** With the real clock every score drops to zero a week after generating.
* **A detection adds its species weight once.** `count` is shown in popups but does not multiply the score, otherwise one large herd outweighs every rare species.
* **The collar bonus is given once per animal** that has at least one fix within 1 km in the last 24 hours.
* **The slider only changes the look-back window for detections**, passed as `detectionWindowH` to `priceLodges()`. The 24 hour window for collared animals and `S0` stay fixed, so a long window pushes every lodge towards its maximum.
* **The floor never binds** unless it is set above the base rate, because `tanh` is not negative here. One lodge has a ceiling below 1.3 × base so the ceiling clamp is visible.
* `S0` was tuned by hand on the generated data so the lodges spread over the price range. Check the spread again after changing the generator or the weights.

## Data formats

* Camera traps use Camtrap DP field names: `deploymentID`, `eventStart` (ISO 8601 with offset), `scientificName`, `count`.
* Collars use Movebank field names with hyphens, such as `individual-local-identifier` and `location-lat`. Movebank timestamps are UTC without a zone marker (`2026-12-02 07:00:00.000`). `toMs()` in `pricing.js` reads both formats, so use it for every time comparison.

## Tests

`tests/pricing.test.js` has unit cases on a made-up lodge, plus one test that prices the real files in `data/` with and without the rhino rows and requires identical results. That test depends on the generator always writing a rhino detection near a lodge in the last week (the forced row at CT02 in `make_observations`). Keep that row when changing the generator.
