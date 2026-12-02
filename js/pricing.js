// Pricing logic. Pure functions, no DOM and no fetch, so it runs in the
// browser and in the Node tests.
//
// price = clamp(base × (1 + UPLIFT × tanh(S / S0)), floor, ceiling)
// S     = sum of species weights of detections within DETECTION_RADIUS_KM in
//         the look-back window (DETECTION_WINDOW_H by default), plus COLLAR_BONUS for each collared
//         animal within COLLAR_RADIUS_KM in the last COLLAR_WINDOW_H.

// Species that must never affect a price or show on the map. A price that
// rises near a lodge would tell a poacher where the animal is.
export const SENSITIVE_SPECIES = new Set(['Diceros bicornis']);

export const isSensitive = (scientificName) => SENSITIVE_SPECIES.has(scientificName);

// Weight per detection event. Rare species weigh more.
export const SPECIES_WEIGHTS = {
  'Panthera pardus': 5,
  'Acinonyx jubatus': 5,
  'Panthera leo': 4,
  'Loxodonta africana': 2,
  'Syncerus caffer': 1.5,
  'Giraffa tippelskirchi': 1,
  'Crocuta crocuta': 1,
  'Equus quagga': 0.5,
  'Phacochoerus africanus': 0.5,
  'Connochaetes taurinus': 0.3,
  'Aepyceros melampus': 0.3,
  'Eudorcas thomsonii': 0.3,
};
export const DEFAULT_WEIGHT = 1;

export const COLLAR_BONUS = 5;
export const S0 = 40;
export const UPLIFT = 0.3;
export const DETECTION_RADIUS_KM = 2;
export const DETECTION_WINDOW_H = 7 * 24;
export const COLLAR_RADIUS_KM = 1;
export const COLLAR_WINDOW_H = 24;

const EARTH_RADIUS_KM = 6371.0088;
const MS_PER_HOUR = 3600 * 1000;
const MOVEBANK_TIME = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}(\.\d+)?$/;

// Milliseconds since epoch from a Date, a number, an ISO 8601 string or a
// Movebank timestamp ("2026-12-02 07:00:00.000", always UTC).
export function toMs(time) {
  if (typeof time === 'number') return time;
  if (time instanceof Date) return time.getTime();
  const iso = MOVEBANK_TIME.test(time) ? `${time.replace(' ', 'T')}Z` : time;
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) throw new Error(`Cannot read time: ${time}`);
  return ms;
}

export function haversineKm(lat1, lon1, lat2, lon2) {
  const rad = (deg) => (deg * Math.PI) / 180;
  const dLat = rad(lat2 - lat1);
  const dLon = rad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.sqrt(a));
}

// True when a time lies in the window (now - hours, now].
export function inWindow(time, now, hours) {
  const age = toMs(now) - toMs(time);
  return age >= 0 && age < hours * MS_PER_HOUR;
}

// Wildlife score of one lodge. Each detection event adds its species weight
// once. The count of animals in the event does not multiply, otherwise one
// large herd outweighs every rare species. detectionWindowH is the look-back
// window for detections. The window for collared animals is fixed.
export function wildlifeScore(
  lodge,
  deployments,
  observations,
  fixes,
  now,
  detectionWindowH = DETECTION_WINDOW_H,
) {
  const distanceTo = (lat, lon) => haversineKm(lodge.latitude, lodge.longitude, lat, lon);

  const nearby = new Set(
    deployments
      .filter((d) => distanceTo(d.latitude, d.longitude) <= DETECTION_RADIUS_KM)
      .map((d) => d.deploymentID),
  );

  let detectionScore = 0;
  for (const obs of observations) {
    if (isSensitive(obs.scientificName)) continue;
    if (!nearby.has(obs.deploymentID)) continue;
    if (!inWindow(obs.eventStart, now, detectionWindowH)) continue;
    detectionScore += SPECIES_WEIGHTS[obs.scientificName] ?? DEFAULT_WEIGHT;
  }

  const animalsNearby = new Set();
  for (const fix of fixes) {
    if (isSensitive(fix['individual-taxon-canonical-name'])) continue;
    if (!inWindow(fix.timestamp, now, COLLAR_WINDOW_H)) continue;
    if (distanceTo(fix['location-lat'], fix['location-long']) > COLLAR_RADIUS_KM) continue;
    animalsNearby.add(fix['individual-local-identifier']);
  }
  const collarScore = animalsNearby.size * COLLAR_BONUS;

  return { score: detectionScore + collarScore, detectionScore, collarScore };
}

// Nightly price in whole USD.
export function nightlyPrice(lodge, score) {
  const raw = lodge.baseRate * (1 + UPLIFT * Math.tanh(score / S0));
  return Math.round(Math.min(lodge.ceiling, Math.max(lodge.floor, raw)));
}

// One row per lodge: the lodge fields plus score, detectionScore,
// collarScore and price. The map and the table both use this.
export function priceLodges(
  { lodges, deployments, observations, fixes },
  now,
  detectionWindowH = DETECTION_WINDOW_H,
) {
  return lodges.map((lodge) => {
    const scores = wildlifeScore(lodge, deployments, observations, fixes, now, detectionWindowH);
    return { ...lodge, ...scores, price: nightlyPrice(lodge, scores.score) };
  });
}
