import assert from 'node:assert/strict';
import { test } from 'node:test';
import { SpriteSet } from '../src/sprites.js';

// Serves civs/<id>.json with this generation; records what was asked.
function serve(generation) {
  const asked = [];
  globalThis.fetch = async (url) => {
    asked.push(url);
    return { ok: true, json: async () => ({ buildings: {}, units: {}, rubble: {}, generation }) };
  };
  return asked;
}

test('civilization files of another generation than the manifest are left out', async () => {
  const manifest = { version: 3, tilePx: 64, civs: ['1', '2'], frames: [], pages: [], generation: 'abc' };
  const asked = serve('abc');
  const same = new SpriteSet(manifest, '/sprites');
  await same.loadCivs([1]);
  assert.deepEqual(asked, ['/sprites/civs/1.json?g=abc']);
  assert.ok(same.civs[1]);

  serve('new');
  const other = new SpriteSet(manifest, '/sprites');
  await other.loadCivs([2]);
  assert.equal(other.civs[2], undefined, 'drawn with its own shapes, not the wrong frames');
});

test('a manifest without a generation takes its civilization files as before', async () => {
  const asked = serve(undefined);
  const s = new SpriteSet({ version: 3, tilePx: 64, civs: ['1'], frames: [], pages: [] }, '/sprites');
  await s.loadCivs([1]);
  assert.deepEqual(asked, ['/sprites/civs/1.json']);
  assert.ok(s.civs[1]);
});

test('an open gate and the works are of the civilization drawn', () => {
  const s = new SpriteSet({
    tilePx: 64, frames: [], pages: [],
    civs: {
      1: { buildings: { 487: {} }, sites: { 109: [1, 2, 3] }, open: { 487: 10 } },
      2: { buildings: { 487: {} }, sites: {}, open: { 487: 20 } },
      3: { buildings: {} }, // an extraction from before they were there
    },
  }, '/sprites');
  assert.equal(s.openGate(2, 487), 20);
  assert.deepEqual(s.site(1, 621), [1, 2, 3], 'a built town center is the starting one');
  assert.equal(s.site(3, 12), null);
  assert.equal(s.openGate(3, 487), null);
  assert.equal(s.bird(96), null);
  s.sharedCiv = 1;
  assert.equal(s.openGate(2, 487), 10, 'one architecture for all');
});
