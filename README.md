# lodge-pricing-r2

Demo of dynamic nightly prices for five fictional safari lodges in a made-up conservancy in the Maasai Mara, Kenya. A lodge gets more expensive when there is more wildlife near it.

All data is synthetic. The lodges, camera traps and animals do not exist.

## Run

Plain files, no build step and nothing to install. The page needs a web server, because browsers do not load modules and data from `file://`.

```
python3 -m http.server 8000
```

Then open http://localhost:8000.

## Pricing

```
price = clamp(base × (1 + 0.3 × tanh(S / S0)), floor, ceiling)
```

S is the wildlife score of a lodge:

* Each camera trap detection within 2 km in the last 7 days adds the weight of its species. Rare species weigh more. The number of animals in a detection does not multiply, otherwise one large herd outweighs every rare species.
* Each collared animal with a position within 1 km in the last 24 hours adds a fixed bonus.

The slider on the page changes the 7 days to any window from 1 to 30 days and prices update live. S0 stays the same, so a long window pushes every lodge towards its maximum.

The logic and all its constants are in `js/pricing.js`.

"Now" is the time the data was generated (`data/meta.json`), not the clock of the browser. Otherwise every score drops to zero a week after generating.

## Sensitive species

Black rhino is in the camera trap data, but it never affects a price and never shows on the map. A price that rises near a lodge would tell a poacher where a rhino is. The list is `SENSITIVE_SPECIES` in `js/pricing.js`.

The rhino rows are still in `data/observations.json`, and the browser downloads that file. That is acceptable here because the data is synthetic. With real data, filter before publishing.

## Test

```
npm test
```

Uses the test runner that comes with Node 18 or newer. There are no dependencies.

## Data

| File | Contents | Field names |
| --- | --- | --- |
| `data/lodges.json` | 5 lodges with base rate, floor and ceiling in USD | own |
| `data/deployments.json` | 12 camera traps | Camtrap DP |
| `data/observations.json` | detections of the last 30 days | Camtrap DP |
| `data/collars.json` | hourly positions of 5 collared animals, last 7 days | Movebank |
| `data/meta.json` | time of generation and seed | own |

Regenerate with a new reference time:

```
python3 scripts/generate_data.py
```

The seed is fixed. Pass `--now 2026-12-02T15:00:00+03:00` to get the same files again.
