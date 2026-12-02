#!/Users/peter/miniforge3/envs/claude-env/bin/python
"""Generate the synthetic demo data in data/.

Usage: scripts/generate_data.py [--now 2026-12-02T10:00:00+03:00]

Everything is made up. The seed is fixed, so the same --now gives the same files.
"""

import argparse
import json
import math
import random
from datetime import datetime, timedelta, timezone
from pathlib import Path

SEED = 42
EAT = timezone(timedelta(hours=3))  # East Africa Time
DATA_DIR = Path(__file__).resolve().parent.parent / "data"
KM_PER_DEG_LAT = 110.574
KM_PER_DEG_LON = 111.320

LODGES = [
    {"name": "Kijito Bend Camp", "latitude": -1.280, "longitude": 35.170,
     "baseRate": 520, "floor": 450, "ceiling": 620},
    {"name": "Mwamba Ridge Lodge", "latitude": -1.275, "longitude": 35.235,
     "baseRate": 450, "floor": 380, "ceiling": 600},
    {"name": "Nyasi Plains Camp", "latitude": -1.325, "longitude": 35.185,
     "baseRate": 380, "floor": 320, "ceiling": 500},
    {"name": "Korongo Hollow Lodge", "latitude": -1.330, "longitude": 35.240,
     "baseRate": 300, "floor": 260, "ceiling": 400},
    {"name": "Twiga Hill Camp", "latitude": -1.261, "longitude": 35.235,
     "baseRate": 420, "floor": 360, "ceiling": 550},
]

# deploymentID, anchor lodge index, km north, km east, mean events per day
TRAPS = [
    ("CT01", 0, 0.5, 0.3, 3.5),
    ("CT02", 0, -1.0, 0.7, 3.0),
    ("CT03", 0, 0.9, -1.4, 2.5),
    ("CT04", 1, 0.4, -0.6, 3.0),
    ("CT05", 1, -1.3, 0.9, 2.0),
    ("CT06", 2, 0.8, 0.9, 2.5),
    ("CT07", 3, 2.0, -1.6, 3.0),
    ("CT08", 2, -2.4, -0.8, 2.0),
    ("CT09", 0, -2.6, 2.8, 2.5),
    ("CT10", 1, -3.0, -2.5, 3.0),
    ("CT11", 3, -0.5, -3.0, 2.0),
    ("CT12", 1, 2.5, 1.0, 1.5),
]

# scientificName, relative frequency, max group size
SPECIES = [
    ("Aepyceros melampus", 20, 25),        # impala
    ("Eudorcas thomsonii", 15, 30),        # Thomson's gazelle
    ("Connochaetes taurinus", 14, 60),     # blue wildebeest
    ("Equus quagga", 14, 20),              # plains zebra
    ("Phacochoerus africanus", 8, 5),      # common warthog
    ("Giraffa tippelskirchi", 6, 6),       # Masai giraffe
    ("Syncerus caffer", 6, 30),            # African buffalo
    ("Crocuta crocuta", 6, 4),             # spotted hyena
    ("Loxodonta africana", 5, 12),         # African elephant
    ("Panthera leo", 3, 5),                # lion
    ("Panthera pardus", 1.5, 1),           # leopard
    ("Acinonyx jubatus", 1.5, 3),          # cheetah
]

RHINO = "Diceros bicornis"
RHINO_TRAPS = ("CT02", "CT09")
RHINO_DAILY_CHANCE = 0.08

# id, tag, taxon, anchor lodge index, km north, km east
ANIMALS = [
    ("EL01", "T-3101", "Loxodonta africana", 2, 0.3, 0.4),
    ("EL02", "T-3102", "Loxodonta africana", 1, -3.5, -3.0),
    ("LI01", "T-3201", "Panthera leo", 3, 0.3, -0.3),
    ("LI02", "T-3202", "Panthera leo", 0, 1.5, 2.5),
    ("CH01", "T-3301", "Acinonyx jubatus", 1, 1.0, 1.2),
]

# taxon: (pull towards home per hour, random step in km per hour)
MOVEMENT = {
    "Loxodonta africana": (0.05, 0.40),
    "Panthera leo": (0.08, 0.25),
    "Acinonyx jubatus": (0.05, 0.50),
}

DETECTION_DAYS = 30
FIX_HOURS = 7 * 24
BURN_IN_HOURS = 50


def offset(lodge, north_km, east_km):
    """Latitude and longitude at a distance north and east of a lodge."""
    lat = lodge["latitude"] + north_km / KM_PER_DEG_LAT
    lon = lodge["longitude"] + east_km / (KM_PER_DEG_LON * math.cos(math.radians(lat)))
    return round(lat, 5), round(lon, 5)


def poisson(rng, mean):
    limit, k, p = math.exp(-mean), 0, 1.0
    while True:
        p *= rng.random()
        if p <= limit:
            return k
        k += 1


def make_deployments():
    rows = []
    for dep_id, lodge_idx, north, east, _ in TRAPS:
        lat, lon = offset(LODGES[lodge_idx], north, east)
        rows.append({"deploymentID": dep_id, "latitude": lat, "longitude": lon})
    return rows


def make_observations(rng, now):
    names = [s[0] for s in SPECIES]
    freqs = [s[1] for s in SPECIES]
    max_group = {s[0]: s[2] for s in SPECIES}
    rows = []

    def add(dep_id, day, name, count):
        when = now - timedelta(days=day, seconds=rng.randrange(86400))
        rows.append({
            "deploymentID": dep_id,
            "eventStart": when.isoformat(timespec="seconds"),
            "scientificName": name,
            "count": count,
        })

    for dep_id, _, _, _, rate in TRAPS:
        for day in range(DETECTION_DAYS):
            for _ in range(poisson(rng, rate)):
                name = rng.choices(names, weights=freqs)[0]
                add(dep_id, day, name, rng.randint(1, max_group[name]))
            if dep_id in RHINO_TRAPS and rng.random() < RHINO_DAILY_CHANCE:
                add(dep_id, day, RHINO, rng.randint(1, 2))

    # One certain rhino detection close to a lodge in the last week, so the
    # tests on the sensitive species filter always have something to filter.
    add("CT02", 2, RHINO, 1)

    rows.sort(key=lambda r: datetime.fromisoformat(r["eventStart"]))
    return rows


def make_fixes(rng, now):
    rows = []
    for animal_id, tag, taxon, lodge_idx, home_n, home_e in ANIMALS:
        pull, step = MOVEMENT[taxon]
        north, east = home_n, home_e
        for hour in range(-BURN_IN_HOURS, FIX_HOURS):
            north += pull * (home_n - north) + rng.gauss(0, step)
            east += pull * (home_e - east) + rng.gauss(0, step)
            if hour < 0:
                continue
            when = now - timedelta(hours=FIX_HOURS - 1 - hour)
            lat, lon = offset(LODGES[lodge_idx], north, east)
            rows.append({
                "timestamp": when.astimezone(timezone.utc).strftime("%Y-%m-%d %H:%M:%S.000"),
                "location-lat": lat,
                "location-long": lon,
                "individual-local-identifier": animal_id,
                "tag-local-identifier": tag,
                "individual-taxon-canonical-name": taxon,
            })
    return rows


def write(name, rows):
    """One record per line, so diffs stay readable."""
    body = ",\n".join(json.dumps(r, ensure_ascii=False) for r in rows)
    (DATA_DIR / name).write_text(f"[\n{body}\n]\n", encoding="utf-8")
    print(f"{name}: {len(rows)} rows")


def main():
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--now", help="reference time, ISO 8601. Default: the current hour.")
    args = parser.parse_args()

    if args.now:
        now = datetime.fromisoformat(args.now).astimezone(EAT)
    else:
        now = datetime.now(EAT).replace(minute=0, second=0, microsecond=0)

    rng = random.Random(SEED)
    DATA_DIR.mkdir(exist_ok=True)
    write("lodges.json", LODGES)
    write("deployments.json", make_deployments())
    write("observations.json", make_observations(rng, now))
    write("collars.json", make_fixes(rng, now))
    meta = {"generatedAt": now.isoformat(timespec="seconds"), "seed": SEED}
    (DATA_DIR / "meta.json").write_text(json.dumps(meta, indent=2) + "\n", encoding="utf-8")
    print(f"meta.json: generatedAt {meta['generatedAt']}")


if __name__ == "__main__":
    main()
