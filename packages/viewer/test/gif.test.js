import assert from 'node:assert/strict';
import { test } from 'node:test';

import { GifEncoder } from '../src/gif.js';

// A plain GIF decoder, written apart from the encoder: frames as they show on
// screen (RGB), with their delays.
function decode(bytes) {
  let p = 0;
  const u8 = () => bytes[p++];
  const u16 = () => bytes[p++] | (bytes[p++] << 8);
  assert.equal(String.fromCharCode(...bytes.subarray(0, 6)), 'GIF89a');
  p = 6;
  const width = u16();
  const height = u16();
  const flags = u8();
  p += 2;
  assert.equal(flags & 0x80, 0, 'no global palette');
  const screen = new Uint8Array(width * height * 3);
  const frames = [];
  let loops = false;
  let gce = { delay: 0, transparent: null };
  const blocks = () => {
    const parts = [];
    for (let n = u8(); n; n = u8()) {
      parts.push(...bytes.subarray(p, p + n));
      p += n;
    }
    return Uint8Array.from(parts);
  };
  for (;;) {
    const kind = u8();
    if (kind === 0x3b) break;
    if (kind === 0x21) {
      const label = u8();
      const data = blocks();
      if (label === 0xf9) gce = { delay: (data[1] | (data[2] << 8)) * 10, transparent: data[0] & 1 ? data[3] : null };
      if (label === 0xff) loops = String.fromCharCode(...data.subarray(0, 11)) === 'NETSCAPE2.0';
      continue;
    }
    assert.equal(kind, 0x2c);
    const [x, y, w, h] = [u16(), u16(), u16(), u16()];
    const packed = u8();
    assert.ok(packed & 0x80, 'local palette');
    const table = bytes.subarray(p, p + 3 * (2 << (packed & 7)));
    p += table.length;
    const min = u8();
    const indices = lzwDecode(blocks(), min, w * h);
    for (let i = 0; i < w * h; i++) {
      const k = indices[i];
      if (k === gce.transparent) continue;
      const o = ((y + Math.floor(i / w)) * width + x + (i % w)) * 3;
      screen.set(table.subarray(k * 3, k * 3 + 3), o);
    }
    frames.push({ rgb: screen.slice(), delay: gce.delay, box: [x, y, w, h] });
    gce = { delay: 0, transparent: null };
  }
  return { width, height, frames, loops };
}

function lzwDecode(data, min, count) {
  const clear = 1 << min;
  const end = clear + 1;
  let size = min + 1;
  let dict = [];
  const reset = () => {
    dict = Array.from({ length: clear + 2 }, (_, i) => (i < clear ? [i] : []));
    size = min + 1;
  };
  reset();
  const out = [];
  let bits = 0;
  let used = 0;
  let i = 0;
  let prev = null;
  for (;;) {
    while (used < size) {
      bits |= data[i++] << used;
      used += 8;
    }
    const code = bits & ((1 << size) - 1);
    bits >>>= size;
    used -= size;
    if (code === clear) {
      reset();
      prev = null;
      continue;
    }
    if (code === end) break;
    let entry;
    if (code < dict.length) entry = dict[code];
    else entry = [...prev, prev[0]];
    out.push(...entry);
    if (prev) dict.push([...prev, entry[0]]);
    prev = entry;
    if (dict.length === 1 << size && size < 12) size++;
  }
  assert.equal(out.length, count);
  return out;
}

const frame = (w, h, paint) => {
  const rgba = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const [r, g, b] = paint(x, y);
      rgba.set([r, g, b, 255], (y * w + x) * 4);
    }
  }
  return rgba;
};

const gif = (enc) => {
  const chunks = enc.finish();
  return Uint8Array.from(chunks.flatMap((c) => [...c]));
};

function close(rgb, rgba, tolerance) {
  let worst = 0;
  for (let i = 0, j = 0; i < rgb.length; i += 3, j += 4) {
    for (let c = 0; c < 3; c++) worst = Math.max(worst, Math.abs(rgb[i + c] - rgba[j + c]));
  }
  assert.ok(worst <= tolerance, `off by ${worst}`);
}

test('frames come back as they went in, changes only where something changed', () => {
  const w = 40;
  const h = 30;
  const a = frame(w, h, (x, y) => [x * 6, y * 8, 120]);
  const b = frame(w, h, (x, y) => (x >= 10 && x < 15 && y >= 5 && y < 9 ? [250, 20, 20] : [x * 6, y * 8, 120]));
  const enc = new GifEncoder(w, h);
  enc.addFrame(a, 100);
  enc.addFrame(b, 100);
  enc.addFrame(b, 100); // nothing new: the one before stays longer
  enc.addFrame(a, 100);
  const out = decode(gif(enc));
  assert.equal(out.width, w);
  assert.equal(out.height, h);
  assert.ok(out.loops);
  assert.equal(out.frames.length, 3);
  assert.deepEqual(out.frames.map((f) => f.delay), [100, 200, 100]);
  // Only the red square is in the second frame.
  assert.deepEqual(out.frames[1].box, [10, 5, 5, 4]);
  // 1200 colours in 255 (900 bins of the histogram): a little off.
  close(out.frames[0].rgb, a, 16);
  close(out.frames[1].rgb, b, 16);
  close(out.frames[2].rgb, a, 16);
});

test('many colours and long images: the palette and the LZW table fill up', () => {
  const w = 160;
  const h = 120;
  let seed = 7;
  const rand = () => (seed = (seed * 1103515245 + 12345) % 2 ** 31) % 256;
  const noise = frame(w, h, () => [rand(), rand(), rand()]);
  const smooth = frame(w, h, (x, y) => [x, y * 2, (x + y) % 256]);
  const enc = new GifEncoder(w, h);
  enc.addFrame(noise, 50);
  enc.addFrame(smooth, 50);
  const out = decode(gif(enc));
  assert.equal(out.frames.length, 2);
  // Noise in 255 colours is rough, but every pixel is decoded where it belongs.
  close(out.frames[0].rgb, noise, 80);
  close(out.frames[1].rgb, smooth, 24);
});
