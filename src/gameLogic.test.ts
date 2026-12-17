import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

function loadLogicFromIndexHtml() {
  const htmlPath = path.resolve(process.cwd(), 'index.html');
  const html = fs.readFileSync(htmlPath, 'utf-8');
  const scriptMatches = [...html.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/gi)];
  assert.ok(scriptMatches.length >= 1, 'Expected inline <script> tag in index.html');
  const scriptCode = scriptMatches[scriptMatches.length - 1][1];

  const sandbox: Record<string, unknown> = {
    Math,
    Number,
    String,
    Array,
    Object,
    JSON,
    console,
    globalThis: {} as Record<string, unknown>
  };
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(scriptCode, sandbox);

  const logic = (sandbox as { LondonGuessrLogic?: Record<string, any> }).LondonGuessrLogic;
  assert.ok(logic, 'LondonGuessrLogic should be exported in non-DOM environment');
  return logic;
}

const logic = loadLogicFromIndexHtml();

test('dataset includes at least 12 valid London, ON locations with 3 clues each', () => {
  assert.ok(logic.LOCATIONS.length >= 12);
  const seenIds = new Set<string>();
  for (const loc of logic.LOCATIONS) {
    assert.ok(loc.id && !seenIds.has(loc.id), `Unique id required for ${loc.name}`);
    seenIds.add(loc.id);
    assert.equal(loc.coords.length, 2);
    const [lat, lng] = loc.coords;
    assert.ok(lat >= 42.85 && lat <= 43.13, `Latitude in London bounds for ${loc.name}`);
    assert.ok(lng >= -81.45 && lng <= -81.03, `Longitude in London bounds for ${loc.name}`);
    assert.equal(loc.clues.length, 3, `Expected 3 clues for ${loc.name}`);
    for (const clue of loc.clues) {
      assert.ok(typeof clue === 'string' && clue.trim().length > 20);
    }
    assert.ok(typeof loc.fact === 'string' && loc.fact.trim().length > 20);
  }
});

test('haversineMeters computes accurate distances', () => {
  assert.equal(logic.haversineMeters([42.9882, -81.2494], [42.9882, -81.2494]), 0);
  // Victoria Park to Covent Garden Market (~650m)
  const dist = logic.haversineMeters([42.9882, -81.2494], [42.9825, -81.2512]);
  assert.ok(dist > 550 && dist < 750, `Expected ~650m, got ${dist}`);
});

test('calculateRoundScore scales by clue count and distance', () => {
  assert.equal(logic.calculateRoundScore(0, 1), 1000);
  assert.equal(logic.calculateRoundScore(150, 1), 1000);
  assert.equal(logic.calculateRoundScore(100, 2), 800);
  assert.equal(logic.calculateRoundScore(100, 3), 600);

  const oneKmScore = logic.calculateRoundScore(1000, 1);
  const fourKmScore = logic.calculateRoundScore(4000, 1);
  assert.ok(oneKmScore > 650 && oneKmScore < 850);
  assert.ok(fourKmScore > 180 && fourKmScore < 320);
  assert.ok(oneKmScore > fourKmScore);

  assert.equal(logic.calculateRoundScore(12500, 1), 0);
});

test('formatDistance formats meters and kilometers cleanly', () => {
  assert.equal(logic.formatDistance(42), '42 m');
  assert.equal(logic.formatDistance(999), '999 m');
  assert.equal(logic.formatDistance(1000), '1.00 km');
  assert.equal(logic.formatDistance(2456), '2.46 km');
});

test('getRankBadge returns appropriate rank tiers', () => {
  assert.equal(logic.getRankBadge(4500).title, 'Forest City Legend');
  assert.equal(logic.getRankBadge(3500).title, 'Downtown Insider');
  assert.equal(logic.getRankBadge(2200).title, 'Thames Wanderer');
  assert.equal(logic.getRankBadge(1200).title, 'Lost Tourist');
});

test('shuffleArray returns a new permutation without mutating input', () => {
  const input = [1, 2, 3, 4, 5];
  const out = logic.shuffleArray(input, () => 0.3);
  assert.deepEqual(input, [1, 2, 3, 4, 5]);
  assert.equal(out.length, input.length);
  assert.deepEqual([...out].sort(), [1, 2, 3, 4, 5]);
});

test('buildShareText creates Wordle-style summary', () => {
  const sample = [
    { distanceMeters: 90, points: 1000, maxPossible: 1000 },
    { distanceMeters: 1500, points: 495, maxPossible: 800 }
  ];
  const share = logic.buildShareText(sample, 1495, 'Lost Tourist');
  assert.match(share, /LondonGuessr — 1,495 \/ 5,000/);
  assert.match(share, /Rank: Lost Tourist/);
  assert.match(share, /🟨 R1: 1000 pts \(90 m\)/);
  assert.match(share, /🟦 R2: 495 pts \(1\.50 km\)/);
});
