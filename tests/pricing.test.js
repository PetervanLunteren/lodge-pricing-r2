import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import {
  COLLAR_BONUS,
  DEFAULT_WEIGHT,
  S0,
  SPECIES_WEIGHTS,
  UPLIFT,
  haversineKm,
  isSensitive,
  nightlyPrice,
  priceLodges,
  toMs,
  wildlifeScore,
} from '../js/pricing.js';

const NOW = '2026-12-02T10:00:00+03:00';
const RHINO = 'Diceros bicornis';
const KM_LAT = 1 / 110.574; // degrees of latitude per km

const lodge = { name: 'Test', latitude: -1.3, longitude: 35.2, baseRate: 400, floor: 300, ceiling: 600 };
const trapAt = (id, km) => ({ deploymentID: id, latitude: lodge.latitude + km * KM_LAT, longitude: lodge.longitude });
const obs = (deploymentID, scientificName, hoursAgo = 1, count = 1) => ({
  deploymentID,
  scientificName,
  count,
  eventStart: new Date(toMs(NOW) - hoursAgo * 3600e3).toISOString(),
});
const fix = (id, km, hoursAgo, taxon = 'Panthera leo') => ({
  timestamp: new Date(toMs(NOW) - hoursAgo * 3600e3).toISOString().replace('T', ' ').replace('Z', ''),
  'location-lat': lodge.latitude + km * KM_LAT,
  'location-long': lodge.longitude,
  'individual-local-identifier': id,
  'individual-taxon-canonical-name': taxon,
});
const near = trapAt('NEAR', 1);
const far = trapAt('FAR', 3);
const score = (observations, fixes = []) => wildlifeScore(lodge, [near, far], observations, fixes, NOW);

test('haversineKm', () => {
  assert.equal(haversineKm(-1.3, 35.2, -1.3, 35.2), 0);
  // One degree of longitude on the equator is about 111.19 km.
  assert.ok(Math.abs(haversineKm(0, 0, 0, 1) - 111.19) < 0.05);
});

test('toMs reads ISO and Movebank timestamps', () => {
  assert.equal(toMs('2026-12-02T10:00:00+03:00'), toMs('2026-12-02 07:00:00.000'));
  assert.throws(() => toMs('not a time'));
});

test('score is zero without data', () => {
  assert.deepEqual(score([]), { score: 0, detectionScore: 0, collarScore: 0 });
});

test('detections count only within 2 km and within 7 days', () => {
  assert.equal(score([obs('NEAR', 'Panthera leo')]).score, SPECIES_WEIGHTS['Panthera leo']);
  assert.equal(score([obs('FAR', 'Panthera leo')]).score, 0);
  assert.equal(score([obs('NEAR', 'Panthera leo', 7 * 24 - 1)]).score, SPECIES_WEIGHTS['Panthera leo']);
  assert.equal(score([obs('NEAR', 'Panthera leo', 7 * 24 + 1)]).score, 0);
  assert.equal(score([obs('NEAR', 'Panthera leo', -1)]).score, 0, 'detection in the future');
});

test('the look-back window for detections can be changed', () => {
  const tenDaysOld = [obs('NEAR', 'Panthera leo', 10 * 24)];
  const windowScore = (days) => wildlifeScore(lodge, [near], tenDaysOld, [], NOW, days * 24).score;
  assert.equal(windowScore(7), 0);
  assert.equal(windowScore(30), SPECIES_WEIGHTS['Panthera leo']);
  assert.equal(score(tenDaysOld).score, windowScore(7), 'the default is 7 days');
  // The window for collared animals stays 24 hours.
  assert.equal(wildlifeScore(lodge, [near], [], [fix('A', 0.5, 48)], NOW, 30 * 24).collarScore, 0);
  const data = { lodges: [lodge], deployments: [near], observations: tenDaysOld, fixes: [] };
  assert.ok(priceLodges(data, NOW, 30 * 24)[0].price > priceLodges(data, NOW)[0].price);
});

test('rare species weigh more than common species', () => {
  assert.ok(score([obs('NEAR', 'Panthera pardus')]).score > score([obs('NEAR', 'Aepyceros melampus')]).score);
});

test('unknown species get the default weight', () => {
  assert.equal(score([obs('NEAR', 'Orycteropus afer')]).score, DEFAULT_WEIGHT);
});

test('the count of animals in an event does not change the score', () => {
  assert.equal(
    score([obs('NEAR', 'Connochaetes taurinus', 1, 300)]).score,
    score([obs('NEAR', 'Connochaetes taurinus', 1, 1)]).score,
  );
});

test('collar bonus is given once per animal within 1 km in the last 24 hours', () => {
  assert.equal(score([], [fix('A', 0.5, 1), fix('A', 0.6, 2), fix('A', 0.4, 3)]).collarScore, COLLAR_BONUS);
  assert.equal(score([], [fix('A', 0.5, 1), fix('B', 0.5, 1)]).collarScore, 2 * COLLAR_BONUS);
  assert.equal(score([], [fix('A', 1.5, 1)]).collarScore, 0, 'too far');
  assert.equal(score([], [fix('A', 0.5, 25)]).collarScore, 0, 'too old');
});

test('score is the sum of detections and collar bonus', () => {
  const result = score([obs('NEAR', 'Panthera leo')], [fix('A', 0.5, 1)]);
  assert.equal(result.score, result.detectionScore + result.collarScore);
  assert.equal(result.score, SPECIES_WEIGHTS['Panthera leo'] + COLLAR_BONUS);
});

test('sensitive species never change score or price', () => {
  assert.ok(isSensitive(RHINO));
  assert.equal(SPECIES_WEIGHTS[RHINO], undefined);
  const base = [obs('NEAR', 'Panthera leo')];
  const withRhino = [...base, obs('NEAR', RHINO), obs('NEAR', RHINO, 30, 2)];
  assert.deepEqual(score(withRhino), score(base));
  assert.deepEqual(score([], [fix('R', 0.5, 1, RHINO)]), score([]));
});

test('price is the base rate at score zero and rises with the score', () => {
  assert.equal(nightlyPrice(lodge, 0), lodge.baseRate);
  assert.ok(nightlyPrice(lodge, 20) > nightlyPrice(lodge, 10));
  assert.equal(nightlyPrice(lodge, S0), Math.round(lodge.baseRate * (1 + UPLIFT * Math.tanh(1))));
  assert.equal(nightlyPrice(lodge, 1e6), Math.round(lodge.baseRate * (1 + UPLIFT)));
});

test('price is clamped to floor and ceiling', () => {
  assert.equal(nightlyPrice({ ...lodge, ceiling: 450 }, 1e6), 450);
  assert.equal(nightlyPrice({ ...lodge, floor: 420 }, 0), 420);
});

test('real data: prices are the same with and without the rhino rows', () => {
  const load = (name) => JSON.parse(readFileSync(new URL(`../data/${name}.json`, import.meta.url), 'utf8'));
  const data = {
    lodges: load('lodges'),
    deployments: load('deployments'),
    observations: load('observations'),
    fixes: load('collars'),
  };
  const now = load('meta').generatedAt;
  const withoutRhino = data.observations.filter((o) => o.scientificName !== RHINO);
  assert.ok(withoutRhino.length < data.observations.length, 'the data should hold rhino rows');

  const rows = priceLodges(data, now);
  assert.deepEqual(rows, priceLodges({ ...data, observations: withoutRhino }, now));
  assert.equal(rows.length, data.lodges.length);
  for (const row of rows) {
    assert.ok(row.price >= row.floor && row.price <= row.ceiling);
  }
});
