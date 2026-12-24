// Game terrain textures made by tools/sprites/terrain.py (terrain.json + WebP).
// Each texture is a top-down square that repeats every `tiles` map tiles; the
// renderer projects it onto the isometric ground.

export class TerrainSet {
  static async load(baseUrl) {
    const res = await fetch(`${baseUrl}/terrain.json`, { cache: 'no-cache' });
    if (!res.ok) throw new Error(`terrain manifest: HTTP ${res.status}`);
    return new TerrainSet(await res.json(), baseUrl);
  }

  constructor(manifest, baseUrl) {
    this.m = manifest;
    this.base = baseUrl;
    this.images = new Map(); // texture name -> Promise<HTMLImageElement | null>
  }

  /** Texture name for a terrain id, or null. */
  textureOf(terrainId) {
    return this.m.terrains[terrainId] ?? null;
  }

  /**
   * Loads the textures of these terrain ids. Resolves to
   * Map<terrain id, { name, image, tiles, color }>; ids without a texture are left out.
   */
  async prepare(terrainIds) {
    const out = new Map();
    await Promise.all([...terrainIds].map(async (id) => {
      const name = this.textureOf(id);
      const entry = name && this.m.textures[name];
      if (!entry) return;
      const image = await this.#image(name, entry[0]);
      if (image) out.set(id, { name, image, tiles: entry[1], color: entry[2] });
    }));
    return out;
  }

  /**
   * How the terrains of these ids meet: Map<terrain id, { priority, sheet, mask }> with the
   * grey levels blend.js reads, or null without the game's masks (older extraction).
   */
  async prepareBlends(terrainIds) {
    if (!this.m.blend) return null;
    const out = new Map();
    await Promise.all([...terrainIds].map(async (id) => {
      const found = this.m.blend[id];
      if (!found) return;
      const [priority, kind, mask] = found;
      const [sheet, noise] = await Promise.all([this.#levels(this.m.blends[kind]), mask ? this.#levels(this.m.masks[mask]) : null]);
      if (sheet) out.set(id, { priority, sheet, mask: noise });
    }));
    return out;
  }

  // The grey levels of a mask, row by row, or null if it did not load.
  async #levels(file) {
    const image = file && await this.#image(file, file);
    if (!image) return null;
    const canvas = document.createElement('canvas');
    canvas.width = image.naturalWidth;
    canvas.height = image.naturalHeight;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return null;
    ctx.drawImage(image, 0, 0);
    const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height);
    return Uint8Array.from({ length: data.length / 4 }, (_, i) => data[i * 4]);
  }

  #image(name, file) {
    let p = this.images.get(name);
    if (!p) {
      // Up to three tries: a flaky download should not leave the ground flat.
      const attempt = (left) => new Promise((resolve) => {
        const img = new Image();
        img.onload = () => resolve(img);
        img.onerror = () => resolve(left > 0
          ? new Promise((r) => setTimeout(r, 800)).then(() => attempt(left - 1))
          : null);
        img.src = `${this.base}/${file}`;
      });
      p = attempt(2);
      this.images.set(name, p);
    }
    return p;
  }
}
