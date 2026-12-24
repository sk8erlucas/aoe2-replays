import assert from 'node:assert/strict';
import { test } from 'node:test';
import { dye, SpriteSet, trace } from '../src/sprites.js';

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

test('cloth is dyed with its shades, only where the mask says', () => {
  const cloth = Uint8ClampedArray.from([40, 40, 40, 255, 128, 128, 128, 255, 220, 220, 220, 255, 90, 60, 30, 255]);
  const mask = Uint8ClampedArray.from([255, 255, 255, 255, 255, 255, 255, 255, 100, 100, 100, 255, 0, 0, 0, 0]);
  dye(cloth, mask, '#0000ff');
  const px = (i) => [...cloth.slice(i * 4, i * 4 + 4)];
  assert.deepEqual(px(0), [0, 0, 80, 255], 'dark cloth, dark blue');
  assert.deepEqual(px(1), [1, 1, 255, 255]);
  assert.ok(px(2)[0] > 180 && px(2)[2] === 255 && px(2)[3] === 100, 'a light stays light, half dyed');
  assert.equal(px(3)[3], 0);
});

test('particles, flags and fires come by age, of the architecture drawn', () => {
  const s = new SpriteSet({
    tilePx: 72, frames: [], pages: [],
    fx: {
      fire: { frames: [1, 2, 3], ms: 300, loop: 1, alpha: 1 },
      smoke: { frames: [4, 5], ms: 200, loop: 0, alpha: 0.7 },
      flash: { frames: [[6], [7], [8], [9]], ms: 100, loop: 0, alpha: 1 },
    },
    civs: { 1: { buildings: { 109: {} }, fires: { 109: { 1: [[['fire', 3, -4]], [], []], 3: [[['fire', 9, 9]], [], []] } } } },
  }, '/sprites');
  assert.deepEqual([0, 150, 299, 350].map((ms) => s.fx('fire', ms)), [1, 2, 3, 1]);
  assert.deepEqual([-1, 0, 150, 250].map((ms) => s.fx('smoke', ms)), [null, 4, 5, null]);
  assert.deepEqual([0, 0.25, 0.9].map((turn) => s.fx('flash', 0, turn)), [6, 7, 6]);
  assert.equal(s.fx('none', 0), undefined);
  assert.deepEqual(s.fires(1, 621, 2, 1), [['fire', 3, -4]], 'as it was until the next change');
  assert.deepEqual(s.fires(1, 109, 4, 1), [['fire', 9, 9]]);
  assert.deepEqual(s.flags(1, 109, 4), []);
});

test('an outline goes around the figure, not around its shadow', () => {
  const alpha = [115, 255, 255, 255, 0, 255, 255, 255, 0, 255, 255, 255]; // 4 x 3, a shadow at the left
  const image = { width: 4, height: 3, data: Uint8ClampedArray.from(alpha.flatMap((a) => [9, 9, 9, a])) };
  trace(image, '#ff0000');
  assert.deepEqual(Array.from({ length: 12 }, (_, i) => image.data[i * 4 + 3]), [0, 255, 255, 255, 0, 255, 0, 255, 0, 255, 255, 255]);
  assert.deepEqual([...image.data.slice(4, 8)], [255, 0, 0, 255]);
});
