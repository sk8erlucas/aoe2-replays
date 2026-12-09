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
