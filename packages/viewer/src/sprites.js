// Game sprites from the atlases made by tools/sprites (manifest.json + WebP pages).
// Pages load on first use; until then (or if a sprite is missing) the renderer
// falls back to its own shapes. Player color comes from a mask that says what to
// dye, once per color and cached.
//
// Memory, not download size, is what breaks phones: a page takes width x height
// x 4 bytes once decoded. So below high quality the viewer uses half-size pages
// and one architecture for everyone, and pages not drawn for a while are
// released when the decoded total passes the quality's budget.

// Built town centers use a different id than the starting one.
const BUILDING_ALIASES = { 621: 109 };
const RETRIES = 4;
const SHADOW_ALPHA = 150; // shadows are baked in more transparent than this
const IDLE_FRAMES = 30; // a page not drawn for this many frames can be released

/**
 * Dyes grey cloth: its shades and lights stay, in the player's colour (#rrggbb), as opaque
 * as the mask is bright. Both are RGBA pixels; the first is changed in place. How the game
 * mixes them is estimated.
 */
export function dye(cloth, mask, color) {
  const rgb = [1, 3, 5].map((i) => parseInt(color.slice(i, i + 2), 16));
  for (let i = 0; i < cloth.length; i += 4) {
    const grey = (cloth[i] + cloth[i + 1] + cloth[i + 2]) / 3;
    for (let c = 0; c < 3; c++) {
      cloth[i + c] = grey < 128 ? (2 * grey * rgb[c]) / 255 : 255 - (2 * (255 - grey) * (255 - rgb[c])) / 255;
    }
    cloth[i + 3] = mask[i + 3] ? mask[i] : 0;
  }
}

/** Leaves of an image ({ data, width, height }) only its outline, in `color`; its shadow is not part of it. */
export function trace(image, color) {
  const { data, width: w, height: h } = image;
  const rgb = [1, 3, 5].map((i) => parseInt(color.slice(i, i + 2), 16));
  const solid = Uint8Array.from({ length: w * h }, (_, i) => (data[i * 4 + 3] > SHADOW_ALPHA ? 1 : 0));
  for (let i = 0; i < solid.length; i++) {
    const x = i % w;
    const inside = x > 0 && x < w - 1 && solid[i - 1] && solid[i + 1] && solid[i - w] && solid[i + w];
    data.set(solid[i] && !inside ? [...rgb, 255] : [0, 0, 0, 0], i * 4);
  }
}

export class SpriteSet {
  static async load(baseUrl) {
    // Revalidate every time: atlas names carry a content hash, the manifest does not.
    const res = await fetch(`${baseUrl}/manifest.json`, { cache: 'no-cache' });
    if (!res.ok) throw new Error(`sprites manifest: HTTP ${res.status}`);
    return new SpriteSet(await res.json(), baseUrl);
  }

  /**
   * Fetches the sprite lists of these civilizations (civs/<id>.json), once each.
   * A match only needs its own civilizations; the rest stay on the server.
   */
  async loadCivs(civIds) {
    if (!Array.isArray(this.m.civs)) return; // older manifest: everything is inline
    await Promise.all([...new Set(civIds)].map((id) => this.#loadCiv(id)));
  }

  #loadCiv(id) {
    if (id == null || !this.m.civs.some((c) => String(c) === String(id))) return null;
    // Its frame indices are the manifest's: ask for that generation, and leave out
    // another (a deploy since the manifest came) rather than draw the wrong frames.
    const generation = this.m.generation;
    const query = generation ? `?g=${encodeURIComponent(generation)}` : '';
    this.civLoads[id] ??= fetch(`${this.base}/civs/${id}.json${query}`, { cache: 'no-cache' })
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.json();
      })
      .then((civ) => {
        if (civ?.generation !== generation) return; // its own shapes until the page is reloaded
        this.civs[id] = civ;
        this.onLoad?.();
      })
      .catch(() => {
        // Flaky network: allow another try a little later.
        setTimeout(() => delete this.civLoads[id], 2000);
      });
    return this.civLoads[id];
  }

  // A civilization's sprite lists; if not here yet, start fetching them (redraw on arrival).
  #civ(id) {
    const civ = this.civs[id];
    if (!civ && Array.isArray(this.m.civs)) this.#loadCiv(id);
    return civ;
  }

  constructor(manifest, baseUrl) {
    this.m = manifest;
    // Version 3 lists civilization ids and keeps their data in civs/<id>.json.
    this.civs = Array.isArray(manifest.civs) ? {} : manifest.civs;
    this.civLoads = {};
    this.base = baseUrl;
    this.tilePx = manifest.tilePx;
    this.pages = new Map(); // page index -> { base, mask, requested, loading, tints, used }
    this.onLoad = null;
    this.lowRes = false;
    this.sharedCiv = null;
    this.budget = Infinity; // decoded bytes kept
    this.clock = 0; // frames drawn, for least-recently-used release
  }

  /**
   * Quality settings: { lowRes, sharedCiv, atlasMB } (see quality.js). Changing
   * resolution drops every page: they are fetched again at the new size.
   */
  setQuality({ lowRes = false, sharedCiv = null, atlasMB = Infinity } = {}) {
    const low = lowRes && Array.isArray(this.m.pagesLow);
    if (low !== this.lowRes) {
      for (const index of [...this.pages.keys()]) this.#release(index);
      this.lowRes = low;
    }
    this.sharedCiv = sharedCiv;
    if (sharedCiv != null && Array.isArray(this.m.civs)) this.#loadCiv(sharedCiv);
    this.budget = atlasMB * 1024 * 1024;
  }

  /** Page images requested and not here yet (for a loading indicator). */
  get pending() {
    let n = 0;
    for (const page of this.pages.values()) n += page.loading.size;
    return n;
  }

  /** Decoded size of the loaded pages and their tints, in bytes (approximate). */
  get decodedBytes() {
    let total = 0;
    for (const page of this.pages.values()) total += this.#bytes(page);
    return total;
  }

  #bytes(page) {
    let total = 0;
    for (const img of [page.base, page.mask]) if (img) total += img.naturalWidth * img.naturalHeight * 4;
    for (const c of page.tints.values()) total += c.width * c.height * 4;
    return total;
  }

  /**
   * Call after drawing a frame: while the decoded total is over budget,
   * releases the pages not drawn lately, oldest first.
   */
  endFrame() {
    this.clock++;
    if (!Number.isFinite(this.budget) || this.clock % 10) return;
    let total = this.decodedBytes;
    if (total <= this.budget) return;
    const idle = [...this.pages.entries()]
      .filter(([, page]) => page.used < this.clock - IDLE_FRAMES)
      .sort((a, b) => a[1].used - b[1].used);
    for (const [index, page] of idle) {
      if (total <= this.budget) break;
      total -= this.#bytes(page);
      this.#release(index);
    }
  }

  #release(index) {
    const page = this.pages.get(index);
    if (!page) return;
    for (const img of [page.base, page.mask, ...page.loading]) {
      if (!img) continue;
      img.onload = img.onerror = null;
      img.removeAttribute('src');
    }
    this.pages.delete(index);
  }

  // Each image (base, mask) is requested the first time a frame needs it.
  // `files` is [base file, mask file or null], named with a content hash.
  #page(index, withMask) {
    let page = this.pages.get(index);
    if (!page) {
      page = { base: null, mask: null, requested: new Set(), loading: new Set(), tints: new Map(), used: 0 };
      this.pages.set(index, page);
    }
    page.used = this.clock;
    const [baseFile, maskFile] = (this.lowRes ? this.m.pagesLow : this.m.pages)[index];
    const load = (file, slot) => {
      if (!file || page.requested.has(slot)) return;
      page.requested.add(slot);
      const img = new Image();
      page.loading.add(img);
      img.onload = () => {
        page.loading.delete(img);
        page[slot] = img;
        this.onLoad?.();
      };
      // A failed download (flaky network) is retried on a later frame, a bit later each time.
      img.onerror = () => {
        page.loading.delete(img);
        const tries = (page.tries ?? 0) + 1;
        page.tries = tries;
        if (tries <= RETRIES) setTimeout(() => page.requested.delete(slot), 1000 * tries);
      };
      img.src = `${this.base}/${file}`;
    };
    load(baseFile, 'base');
    if (withMask) load(maskFile, 'mask');
    return page;
  }

  /**
   * A drawable frame (by manifest index), or null while its page is loading.
   * (sx, sy, sw, sh): source rectangle in the page image; (w, h, ax, ay): size
   * and anchor in full-size sprite pixels, whatever the page resolution.
   */
  frame(key) {
    const f = this.m.frames[key];
    if (!f) return null;
    const [p, x, y, w, h, ax, ay, m] = f;
    const page = this.#page(p, m === 1);
    if (!page.base || (m === 1 && !page.mask)) return null;
    const r = this.lowRes ? 0.5 : 1;
    return {
      sx: x * r, sy: y * r, sw: w * r, sh: h * r, w, h, ax, ay,
      image: page.base, mask: m === 1 ? page.mask : null, page,
    };
  }

  /** What a frame shows in the player's `color` (cached with its page), to draw over it, or null. */
  tint(frame, key, color) {
    return this.#made(frame, `${key}|${color}`, () => {
      const cloth = this.#pixels(frame, frame.image);
      const mask = this.#pixels(frame, frame.mask);
      if (!cloth || !mask) return null;
      dye(cloth.data, mask.data, color);
      return cloth;
    });
  }

  /** The outline of a frame in `color`, cached like its tint, or null. */
  outline(frame, key, color) {
    return this.#made(frame, `${key}|${color}|line`, () => {
      const image = this.#pixels(frame, frame.image);
      if (image) trace(image, color);
      return image;
    });
  }

  // A canvas made from a frame's pixels once, and released with its page. Null out of
  // canvas memory: the sprite is drawn without it.
  #made(frame, id, make) {
    let canvas = frame.page.tints.get(id);
    if (!canvas) {
      const image = make();
      canvas = image && document.createElement('canvas');
      if (!canvas) return null;
      canvas.width = image.width;
      canvas.height = image.height;
      const ctx = canvas.getContext('2d');
      if (!ctx) return null;
      ctx.putImageData(image, 0, 0);
      frame.page.tints.set(id, canvas);
    }
    return canvas;
  }

  #pixels(frame, image) {
    this.reader ??= document.createElement('canvas').getContext('2d', { willReadFrequently: true });
    if (!this.reader) return null;
    const w = Math.max(1, Math.ceil(frame.sw));
    const h = Math.max(1, Math.ceil(frame.sh));
    this.reader.canvas.width = w;
    this.reader.canvas.height = h;
    this.reader.drawImage(image, frame.sx, frame.sy, frame.sw, frame.sh, 0, 0, w, h);
    return this.reader.getImageData(0, 0, w, h);
  }

  /** [[frame index, dx, dy], ...] for a building of a civilization at an age (1-4). */
  building(civId, typeId, age) {
    return this.#byAge(civId, typeId, age, 'buildings');
  }

  // What the civilization whose architecture is drawn has in `kind` for a building, at its last change up to `age`.
  #byAge(civId, typeId, age, kind) {
    const id = BUILDING_ALIASES[typeId] ?? typeId;
    // Below high quality everyone shares one architecture (tinted per player);
    // buildings it does not have (unique ones) keep the owner's own.
    const shared = this.sharedCiv != null ? this.#civ(this.sharedCiv) : null;
    const ages = (shared?.buildings?.[id] ? shared : this.#civ(civId))?.[kind]?.[id];
    if (!ages) return null;
    for (let a = age; a >= 1; a--) if (ages[a] != null) return ages[a];
    return null;
  }

  /** Where the game burns a building, [particle, x, y] in sprite pixels, at `level` 1 to 3 (effects.js), or null. */
  fires(civId, typeId, age, level) {
    return this.#byAge(civId, typeId, age, 'fires')?.[level - 1] ?? null;
  }

  /** Flags on a building, [{ frames, ms, at: [x, y] }]: always there, or while someone is `inside`. */
  flags(civId, typeId, age, inside = false) {
    return this.#byAge(civId, typeId, age, inside ? 'garrison' : 'flags') ?? [];
  }

  /** The snow lying around a building that stands on it, a key or null. */
  snow(civId, typeId, age) {
    return this.#byAge(civId, typeId, age, 'snow');
  }

  /** The frames of a civilization's gather point flag, or null. */
  rally(civId) {
    const frames = this.#civ(civId)?.rally;
    return frames?.length ? frames : null;
  }

  /** A projectile: { frames: [[key per tilt] per angle], shadow (the same), ms of a spin }, or null. */
  shot(graphic) {
    return this.m.shots?.[graphic] ?? null;
  }

  /** A particle's key `ms` after it began, at `turn` (0..1 of a circle) if it has directions: null when it is over, undefined if there is none. */
  fx(name, ms, turn = 0) {
    const f = this.m.fx?.[name];
    if (!f) return undefined;
    if (ms < 0 || (!f.loop && ms >= f.ms)) return null;
    const frames = Array.isArray(f.frames[0]) ? f.frames[Math.round(turn * f.frames.length) % f.frames.length] : f.frames;
    return frames[Math.floor(((ms % f.ms) / f.ms) * frames.length)];
  }

  /** How opaque a particle is drawn. */
  fxAlpha(name) {
    return this.m.fx?.[name]?.alpha ?? 1;
  }

  /** The game's stages of this building going up, [frame index per stage] (walls: per shape), or null. */
  site(civId, typeId) {
    return this.#civ(civId)?.sites?.[BUILDING_ALIASES[typeId] ?? typeId] ?? null;
  }

  /** The door of a gate when open: it takes the place of the closed one, the part at (0, 0). */
  openGate(civId, typeId) {
    // Of the architecture building() draws.
    const shared = this.sharedCiv != null ? this.#civ(this.sharedCiv) : null;
    return (shared?.buildings?.[typeId] ? shared : this.#civ(civId))?.open?.[typeId] ?? null;
  }

  /** Rubble left by a building of a civilization at an age, or null. */
  rubble(civId, typeId, age) {
    const ages = this.#civ(civId)?.rubble?.[BUILDING_ALIASES[typeId] ?? typeId];
    if (!ages) return null;
    for (let a = age; a >= 1; a--) if (ages[a] != null) return ages[a];
    return null;
  }

  /**
   * { idle: [key per angle], walk: [[keys per angle]], attack: [[keys per angle]],
   * fall: [[keys per angle]], over fallMs, body: the same, sinking into the ground }
   */
  unit(civId, typeId) {
    return this.#civ(civId)?.units?.[typeId] ?? null;
  }

  /** Villager job animations: { task, walk, carry, attack (hunters) }, each [[keys per angle]]. */
  villager(sex, role) {
    return this.m.villagers?.[sex]?.[role] ?? null;
  }

  /** A fish's frame at time t, shifted by `phase` (0..1): a key, null while it is under water, or undefined without sprite. */
  fish(typeId, t, phase) {
    const f = this.m.fish?.[typeId];
    return f && f.frames[Math.floor((t / f.ms + phase) * f.frames.length) % f.frames.length];
  }

  /** A bird's flapping, [[keys per angle]] over `ms`, or null. */
  bird(typeId) {
    return this.m.birds?.[typeId] ?? null;
  }

  /**
   * How an animal that gives food moves: { walk, idle } (grazing), each
   * { frames: [[keys per angle]], ms: the whole cycle }; null without them.
   */
  animal(typeId) {
    return this.m.animals?.[typeId] ?? null;
  }

  /** Keys for a gaia object (tree variants, animal angles, a mine). */
  gaia(typeId) {
    return this.m.gaia[typeId] ?? null;
  }
}
