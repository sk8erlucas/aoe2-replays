// Animated GIF encoder, without the DOM (tested in Node): RGBA frames in, the
// bytes of a looping GIF out. For short clips to share where a video can't go
// (forums, chats that only animate GIFs).
//
// Each frame gets its own 255-colour palette (median cut over what changed),
// and pixels that look the same as when they were last written are left
// transparent: the previous frame shows through, and long runs of them pack
// small. A frame with nothing new only lengthens the one before.

const TRANSPARENT = 255; // the palette index left for "unchanged"
const COLORS = 255;
// Channels closer than this to the colour a pixel had when it was last written
// count as unchanged. Small, and against that colour (not the frame before), so
// slow changes can't pile up unseen.
const SAME = 6;
const MIN_CODE_SIZE = 8;
const MAX_CODES = 4096;

export class GifEncoder {
  /** `width` × `height` frames; the GIF loops forever. */
  constructor(width, height) {
    this.width = width;
    this.height = height;
    this.chunks = [];
    this.written = new Uint8Array(width * height * 3); // each pixel's colour when it was last written
    this.started = false;
    this.pending = null; // the last frame, written once its delay is known
    this.indices = new Uint8Array(width * height);
    this.lzw = new LzwWriter();
    this.#header();
  }

  /** Adds a frame (`rgba`: width × height × 4 bytes) shown for `delayMs`. */
  addFrame(rgba, delayMs) {
    const { width: w, height: h, written } = this;
    const first = !this.started;
    this.started = true;
    // What changed, and the box around it.
    let x0 = w;
    let y0 = h;
    let x1 = -1;
    let y1 = -1;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const i = y * w + x;
        if (!first && same(rgba, i * 4, written, i * 3)) continue;
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        y1 = y;
      }
    }
    if (x1 < 0) {
      // Nothing new: the frame before stays on longer.
      if (this.pending) this.pending.delay += delayMs;
      return;
    }
    const bw = x1 - x0 + 1;
    const bh = y1 - y0 + 1;
    const palette = medianCut(rgba, w, x0, y0, bw, bh, first ? null : written);
    const map = new NearestColor(palette);
    const indices = this.indices.subarray(0, bw * bh);
    let transparent = false;
    for (let y = 0; y < bh; y++) {
      for (let x = 0; x < bw; x++) {
        const i = (y0 + y) * w + x0 + x;
        const o = y * bw + x;
        if (!first && same(rgba, i * 4, written, i * 3)) {
          indices[o] = TRANSPARENT;
          transparent = true;
          continue;
        }
        indices[o] = map.index(rgba[i * 4], rgba[i * 4 + 1], rgba[i * 4 + 2]);
        written[i * 3] = rgba[i * 4];
        written[i * 3 + 1] = rgba[i * 4 + 1];
        written[i * 3 + 2] = rgba[i * 4 + 2];
      }
    }
    this.#flush();
    this.pending = { delay: delayMs, transparent, image: this.#image(x0, y0, bw, bh, palette, indices) };
  }

  /** The finished GIF, as byte chunks (a Blob or a Buffer takes them as they are). */
  finish() {
    this.#flush();
    this.chunks.push(Uint8Array.of(0x3b));
    return this.chunks;
  }

  #flush() {
    const p = this.pending;
    if (!p) return;
    this.pending = null;
    // Graphic control: keep what is under it (disposal 1), its delay, its transparent index.
    const cs = Math.max(2, Math.round(p.delay / 10));
    this.chunks.push(Uint8Array.of(0x21, 0xf9, 4, (1 << 2) | (p.transparent ? 1 : 0), cs & 0xff, cs >> 8, TRANSPARENT, 0));
    this.chunks.push(p.image);
  }

  #header() {
    const { width: w, height: h } = this;
    this.chunks.push(Uint8Array.of(
      0x47, 0x49, 0x46, 0x38, 0x39, 0x61, // GIF89a
      w & 0xff, w >> 8, h & 0xff, h >> 8,
      0, 0, 0, // no global palette
      // Loop forever (the NETSCAPE2.0 extension every player reads).
      0x21, 0xff, 11, 0x4e, 0x45, 0x54, 0x53, 0x43, 0x41, 0x50, 0x45, 0x32, 0x2e, 0x30, 3, 1, 0, 0, 0,
    ));
  }

  #image(x, y, w, h, palette, indices) {
    const head = Uint8Array.of(0x2c, x & 0xff, x >> 8, y & 0xff, y >> 8, w & 0xff, w >> 8, h & 0xff, h >> 8, 0x87); // local palette of 256
    const table = new Uint8Array(256 * 3);
    table.set(palette.subarray(0, Math.min(palette.length, 256 * 3)));
    const data = this.lzw.encode(indices);
    const out = new Uint8Array(head.length + table.length + data.length);
    out.set(head);
    out.set(table, head.length);
    out.set(data, head.length + table.length);
    return out;
  }
}

function same(rgba, i, written, j) {
  return Math.abs(rgba[i] - written[j]) <= SAME && Math.abs(rgba[i + 1] - written[j + 1]) <= SAME && Math.abs(rgba[i + 2] - written[j + 2]) <= SAME;
}

// Up to 255 colours for the pixels of the box that changed (all of them
// without `written`), on a 32-level-per-channel histogram: the box of bins with
// the most pixels times its widest spread is cut at its median, again and again.
// Returns them as [r, g, b, ...].
function medianCut(rgba, width, x0, y0, bw, bh, written) {
  const counts = new Uint32Array(32768);
  for (let y = 0; y < bh; y++) {
    for (let x = 0; x < bw; x++) {
      const i = (y0 + y) * width + x0 + x;
      if (written && same(rgba, i * 4, written, i * 3)) continue;
      counts[((rgba[i * 4] >> 3) << 10) | ((rgba[i * 4 + 1] >> 3) << 5) | (rgba[i * 4 + 2] >> 3)]++;
    }
  }
  const bins = [];
  for (let k = 0; k < counts.length; k++) if (counts[k]) bins.push(k);
  const channel = (k, c) => (k >> (10 - c * 5)) & 31;
  const boxOf = (list) => {
    const lo = [31, 31, 31];
    const hi = [0, 0, 0];
    let n = 0;
    for (const k of list) {
      for (let c = 0; c < 3; c++) {
        const v = channel(k, c);
        if (v < lo[c]) lo[c] = v;
        if (v > hi[c]) hi[c] = v;
      }
      n += counts[k];
    }
    const spread = [hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]];
    const c = spread.indexOf(Math.max(...spread));
    return { list, n, c, score: spread[c] * n };
  };
  const boxes = [boxOf(bins)];
  while (boxes.length < COLORS) {
    let best = -1;
    for (let b = 0; b < boxes.length; b++) if (boxes[b].list.length > 1 && (best < 0 || boxes[b].score > boxes[best].score)) best = b;
    if (best < 0) break;
    const { list, n, c } = boxes[best];
    list.sort((a, b) => channel(a, c) - channel(b, c));
    let half = 0;
    let cut = 1;
    for (; cut < list.length - 1; cut++) {
      half += counts[list[cut - 1]];
      if (half >= n / 2) break;
    }
    boxes.splice(best, 1, boxOf(list.slice(0, cut)), boxOf(list.slice(cut)));
  }
  const palette = new Uint8Array(boxes.length * 3);
  boxes.forEach((box, b) => {
    let r = 0;
    let g = 0;
    let bl = 0;
    for (const k of box.list) {
      r += (channel(k, 0) * 8 + 4) * counts[k];
      g += (channel(k, 1) * 8 + 4) * counts[k];
      bl += (channel(k, 2) * 8 + 4) * counts[k];
    }
    const n = Math.max(1, box.n);
    palette[b * 3] = Math.round(r / n);
    palette[b * 3 + 1] = Math.round(g / n);
    palette[b * 3 + 2] = Math.round(bl / n);
  });
  return palette;
}

// The palette entry closest to a colour, looked up once per histogram bin.
class NearestColor {
  constructor(palette) {
    this.palette = palette;
    this.size = palette.length / 3;
    this.cache = new Int16Array(32768).fill(-1);
  }

  index(r, g, b) {
    const k = ((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3);
    let found = this.cache[k];
    if (found >= 0) return found;
    const p = this.palette;
    let best = Infinity;
    found = 0;
    for (let i = 0; i < this.size; i++) {
      const dr = p[i * 3] - r;
      const dg = p[i * 3 + 1] - g;
      const db = p[i * 3 + 2] - b;
      const d = dr * dr * 2 + dg * dg * 4 + db * db * 3;
      if (d < best) {
        best = d;
        found = i;
      }
    }
    this.cache[k] = found;
    return found;
  }
}

// GIF's LZW, 8-bit codes to begin with, in sub-blocks of 255 bytes.
class LzwWriter {
  constructor() {
    this.codes = new Int16Array(MAX_CODES * 256);
    this.stamps = new Uint32Array(MAX_CODES * 256); // entry valid when it equals `generation`
    this.generation = 0;
  }

  encode(indices) {
    const clear = 1 << MIN_CODE_SIZE;
    const end = clear + 1;
    const bytes = new ByteSink();
    let bits = 0;
    let used = 0;
    let size = MIN_CODE_SIZE + 1;
    const put = (code) => {
      bits |= code << used;
      used += size;
      while (used >= 8) {
        bytes.push(bits & 0xff);
        bits >>>= 8;
        used -= 8;
      }
    };
    const { codes, stamps } = this;
    let next = end + 1;
    let generation = ++this.generation;
    put(clear);
    let prefix = indices[0];
    for (let i = 1; i < indices.length; i++) {
      const k = indices[i];
      const key = (prefix << 8) | k;
      if (stamps[key] === generation) {
        prefix = codes[key];
        continue;
      }
      put(prefix);
      if (next === MAX_CODES) {
        put(clear);
        next = end + 1;
        size = MIN_CODE_SIZE + 1;
        generation = ++this.generation;
      } else {
        if (next >= 1 << size) size++;
        codes[key] = next++;
        stamps[key] = generation;
      }
      prefix = k;
    }
    put(prefix);
    put(end);
    if (used > 0) bytes.push(bits & 0xff);
    // Minimum code size, the data in sub-blocks, a zero-length block.
    const data = bytes.view();
    const blocks = Math.ceil(data.length / 255);
    const out = new Uint8Array(1 + data.length + blocks + 1);
    out[0] = MIN_CODE_SIZE;
    let o = 1;
    for (let i = 0; i < data.length; i += 255) {
      const n = Math.min(255, data.length - i);
      out[o++] = n;
      out.set(data.subarray(i, i + n), o);
      o += n;
    }
    out[o] = 0;
    return out;
  }
}

class ByteSink {
  constructor() {
    this.buf = new Uint8Array(1 << 16);
    this.length = 0;
  }

  push(b) {
    if (this.length === this.buf.length) {
      const bigger = new Uint8Array(this.buf.length * 2);
      bigger.set(this.buf);
      this.buf = bigger;
    }
    this.buf[this.length++] = b;
  }

  view() {
    return this.buf.subarray(0, this.length);
  }
}
