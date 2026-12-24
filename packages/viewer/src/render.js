// Isometric canvas renderer and camera. Swap the draw* methods for sprites
// later without touching the camera or the engine.
//
// Projection (2:1 isometric): a tile is 2 units wide and 1 unit tall.
//   u = x - y            (screen right)
//   v = (x + y) / 2 - z  (screen down; z = ground height)
// on the engine's map, which is the game's turned so that this shows it as the
// game does: game (0, 0) at the left corner (see orientation.js).

import { ANIMAL_COLOR, FALLEN_MS, PLAYER_COLORS, RESOURCE_COLORS, SPRITE_COLORS, TERRAIN_COLORS, TREE_FALL_MS } from './palette.js';
import { BIRD_HEIGHT } from './birds.js';
import { drawDust, drawFlames, drawImpact, drawSmoke, fireLevel } from './effects.js';
import { QUALITY_SETTINGS } from './quality.js';
import { DEFAULT_ROOM } from './crowd.js';
import { Fog, SEEN } from './fog.js';
import { tileSides } from './pathing.js';
import { Spread } from './spread.js';
import { ELEVATION_UNITS, Relief, splitsAcross } from './relief.js';
import { CELL, spill, spillsOver } from './blend.js';
import { CAMERA_JUMP, relicAt } from './engine.js';

// How dark the fog is: never seen (black, like the game) and seen before.
const FOG_UNSEEN = 255;
const FOG_EXPLORED = 130;
// The fog is worked out again at most this often (game ms).
const FOG_STEP_MS = 500;

// How high each kind of shot arcs, per tile it flies: stones are lobbed, bullets go almost straight.
const SHOT_ARCS = { arrow: 0.12, stone: 0.3, boulder: 0.4, bolt: 0.08, ball: 0.1, bullet: 0.02, fire: 0.15 };
// The same for every frame of a shot (a stone keeps its shape), from its seed.
const jitter = (seed, i) => {
  const v = Math.sin(seed * 12.9898 + i * 78.233) * 43758.5453;
  return v - Math.floor(v);
};
// Unit class (game data) -> a common unit whose sprite stands in for units
// without their own, such as civilization unique units.
// What a villager is doing (engine activity) -> job animation in the sprites.
const VILLAGER_JOBS = {
  tree: 'lumberjack', gold: 'miner_gold', stone: 'miner_stone', berries: 'forager', build: 'builder', farm: 'farmer',
  hunt: 'hunter', shepherd: 'shepherd',
};
// Wall sprites have one frame per shape; which one depends on the neighbouring wall tiles.
const WALL_SHAPE = { x: 1, y: 0, pillar: 2, horizontal: 3, vertical: 4 };
const VILLAGER_TYPES = new Set([83, 293]);
const HOUSE = 70;
const MAP_ANGLES = 16; // directions the map's units face (`variant`)
const STUMP = { tree: 415, bamboo: 737, baobab: 1634, lush: 1985 }; // what a felled tree leaves (object types)
const FELLED = { tree: 1539, bamboo: 1540, baobab: 1541, lush: 1542 }; // a tree lying down, while its wood is taken
const treeKind = (name) => (/Lush Bamboo/.test(name) ? 'lush' : /Bamboo/.test(name) ? 'bamboo' : /Baobab/.test(name) ? 'baobab' : 'tree');
const BLOW_MS = 700; // an attack animation, and a cycle of steps, when the game data doesn't say
const WALK_MS = 700;
// How long the game takes over each job's animation (ms), and over a villager's steps.
const JOB_MS = { tree: 1500, gold: 1500, stone: 1500, berries: 3000, build: 750, farm: 3000, hunt: 1500, shepherd: 3000 };
const VILLAGER_WALK_MS = 876;
const DROP_MS = 550; // game time a fallen unit takes to hit the ground, without the game's graphics
const PLAIN_FALLEN_MS = 9000; // ...and until it is gone
const SETUP_FADE = 0.3; // share of a trebuchet's (un)packing its two looks blend for
const DOT_FALLEN_MS = 1500; // from afar
const BODY_STEPS = [0.35, 0.6]; // share of a body's time at which it has sunk one step more
const RELIC_MONK = 286;
const DUST_MS = 1600; // game time the dust of a razed building hangs, drawn by us
const RAZED_SMOKE_MS = 6000; // the game's own
const WAKE_MS = 1500; // how long a ship's wake shows, and how often it leaves another
const WAKE_STEP_MS = 250;
const CART_EMPTY = 128; // trade carts: another type while they bring goods home
const CART_FULL = 204;
const AMONG_TREES = 4; // neighbours with trees, of 8, that make a tile part of the forest
// Resources the game marks on its minimap.
const MINIMAP_RESOURCES = { gold: '#ffc700', stone: '#a8a8a8', berries: '#a5d64c', relic: '#ffffff' };
const NO_FIRE = /Wall|Gate|Palisade|Farm|Pasture|Fish Trap/; // buildings that don't burn
const MACHINES = new Set([2, 13, 20, 21, 22, 35, 51, 53, 54, 55]); // unit classes that break up rather than fall over

const CLASS_STAND_IN = {
  0: 4, // archer
  4: 83, // civilian
  6: 74, // infantry
  12: 38, // cavalry
  13: 280, // siege weapon
  18: 125, // monk
  36: 39, // cavalry archer
  44: 5, // hand cannoneer
  47: 448, // scout cavalry
  2: 17, // trade cog
  20: 545, // transport ship
  21: 13, // fishing ship
  22: 21, // warship
  53: 21,
};
const CLOSE_TILE_PX = 64; // tile width on screen at the default close zoom
const MAX_TILE_PX = 160;
const DETAIL_SCALE = 5; // from this scale on, trees and resources are drawn as objects
const AUTO_HOLD_MS = 3500; // auto camera keeps a target at least this long (real time, any speed)
const AUTO_MIN_MOVE = 8; // tiles: a new hotspot closer than this only nudges the camera
const AUTO_RESEEK_MS = 15_000; // game time: a jump in the timeline picks a new target right away
const CAMERA_SPEED = 4; // higher = snappier camera
// Close-up ground is drawn in square chunks at the zoom's resolution and cached.
const CHUNK_PX = 512;
const CHUNKS_PER_FRAME = 1;
// Largest canvas area some browsers allow (iOS Safari: 4096 x 4096); bigger ones fail to draw.
const MAX_CANVAS_AREA = 16_000_000; // render budget, so zooming never stalls a frame
const FARM_TERRAIN = 7; // the game's farm ground ("Farm1"), drawn under farm buildings
const DEAD_FARM_TERRAIN = 8;
const FARM_STAGES = [29, 30, 31]; // the same while it is being built
const SITE_TERRAIN = 29; // bare earth under a building going up
const CANOPY_RGB = [38, 66, 30]; // forest seen from afar, where trees are not drawn
const GRASS_RGB = hexToRgb(TERRAIN_COLORS.grass);
const SPILLS_KEPT = 6000; // tiles of terrain borders kept drawn (4 KB each)
const SLOPE_LIGHT = 0.45; // how much slopes brighten or darken, per unit of height they climb in a tile
const LEVEL_LIGHT = 0.02; // higher ground is a bit brighter, per level
// Health bars over units and buildings, like the game's: which ones show them.
export const HEALTH_BAR_MODES = ['damaged', 'all', 'off'];
const HEALTH_FULL = '#3dbb3d';
const HEALTH_LOST = '#9b1c1c';
const WATER_DRIFT = 0.12; // tiles per game second the water surface drifts
const WATER_SHIMMER = 1.6; // how strong the moving lights and shades of the water are
const GAIA_TINT = '#ffffff'; // unowned herdables (sheep, geese): their player-colour layer

function hexToRgb(hex) {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function shade([r, g, b], k) {
  const c = (v) => Math.max(0, Math.min(255, Math.round(v * k)));
  return `rgb(${c(r)},${c(g)},${c(b)})`;
}

// Deterministic per-object noise in [0, 1).
function hash(n) {
  let x = (n | 0) ^ 0x9e3779b9;
  x = Math.imul(x ^ (x >>> 16), 0x85ebca6b);
  x = Math.imul(x ^ (x >>> 13), 0xc2b2ae35);
  return ((x ^ (x >>> 16)) >>> 0) / 4294967296;
}

export class Renderer {
  constructor(canvas, replay, { quality = 'high' } = {}) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.replay = replay;
    this.mines = replay.mines;
    this.marked = replay.resources.filter((r) => MINIMAP_RESOURCES[r.category]); // on the minimap
    const { size, elevation } = replay.data.map;
    this.size = size;
    this.relief = new Relief(size, elevation);
    // Tiles with trees: some jungles are "forest" ground all over, clearings too.
    // A forest also has the odd tile without one: those among trees count.
    const trees = new Uint8Array(size * size);
    for (const o of replay.resources) {
      if (o.category === 'tree') trees[Math.floor(o.y) * size + Math.floor(o.x)] = 1;
    }
    this.wooded = trees.map((tree, i) => {
      if (tree) return 1;
      const x = i % size;
      const y = (i - x) / size;
      let around = 0;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          if (x + dx >= 0 && x + dx < size) around += trees[(y + dy) * size + x + dx] ?? 0;
        }
      }
      return around >= AMONG_TREES ? 1 : 0;
    });
    this.maxElevation = elevation.reduce((m, e) => Math.max(m, e), 0);
    this.elevPad = this.maxElevation * ELEVATION_UNITS;
    this.quality = QUALITY_SETTINGS[quality] ? quality : 'high';
    this.q = QUALITY_SETTINGS[this.quality];
    this.k = this.#baseK();
    this.base = this.#buildBaseLayer();
    /** The minimap's look, like the game's three modes: 'color', 'gray' or 'none' (no terrain). */
    this.minimapMode = 'color';
    /** What was clicked (a Unit, Building or Mine), marked on the ground like a selection in the game; null for nothing. */
    this.selection = null;
    this.dpr = 1;
    this.fixed = null; // { w, h } when not sized by the page
    this.cam = { u: 0, v: size / 2, scale: 8 };
    this.target = { ...this.cam };
    this.follow = 'auto';
    this.autoFocus = null;
    this.sprites = null;
    this.facing = new WeakMap(); // unit -> last screen direction index
    this.textures = null; // terrain id -> { name, image, tiles }
    this.scaledTextures = new Map(); // `${name}:${texels per tile}` -> canvas
    this.chunks = new Map(); // `${k}:${cu}:${cv}` -> canvas, oldest first
    this.pending = false; // chunks still to render: ask for another frame
    this.groundPatterns = new Map(); // terrain id -> pattern (#groundFill)
    this.healthBars = 'damaged';
    this.spread = new Spread({ roomOf: (type) => replay.game?.units?.[type]?.r ?? DEFAULT_ROOM, blocked: this.#blocker() });
    this.settled = null; // see #apart
  }

  /**
   * Game terrain textures (TerrainSet). Resolves once the map's textures are
   * loaded and the ground is rebuilt with them; redraw then.
   */
  async setTerrain(terrainSet) {
    this.terrainSet = terrainSet ?? null;
    if (!terrainSet || !this.q.terrain) return;
    const ground = new Set(this.replay.data.map.terrain);
    const [textures, blends] = await Promise.all([
      terrainSet.prepare(new Set([...ground, FARM_TERRAIN, DEAD_FARM_TERRAIN, ...FARM_STAGES])),
      this.q.blend ? terrainSet.prepareBlends(ground) : null,
    ]);
    if (!textures.size || !this.q.terrain || this.terrainSet !== terrainSet) return;
    this.#setTextures(textures, blends);
  }

  #setTextures(textures, blends = null) {
    this.textures = textures;
    this.blends = blends;
    this.spills = new Map(); // tiles of terrain borders, see #spillTile
    this.groundPatterns = new Map();
    this.water = null;
    this.scaledTextures.clear();
    this.chunks.clear();
    this.base = this.#buildBaseLayer();
  }

  /** Game sprites (SpriteSet) to draw with; null keeps the plain shapes. */
  setSprites(sprites) {
    this.sprites = sprites;
    sprites?.setQuality(this.q);
  }

  /**
   * 'high' | 'medium' | 'low' (see quality.js). Resolves once the ground is
   * rebuilt for it (terrain textures may need loading); redraw then.
   */
  async setQuality(quality) {
    const q = QUALITY_SETTINGS[quality];
    if (!q || quality === this.quality) return;
    this.quality = quality;
    this.q = q;
    this.sprites?.setQuality(q);
    this.resize();
    this.k = this.#baseK();
    if (!q.terrain) {
      if (this.textures) this.#setTextures(null);
      else this.base = this.#buildBaseLayer();
      return;
    }
    this.scaledTextures.clear();
    this.chunks.clear();
    this.water = null;
    if (this.textures && (this.blends || !q.blend)) this.base = this.#buildBaseLayer();
    else await this.setTerrain(this.terrainSet);
  }

  // Base layer px per unit: as sharp as the quality allows, within the canvas size browsers accept.
  #baseK() {
    const n = this.size;
    const fit = Math.sqrt(MAX_CANVAS_AREA / (2 * n * (n + this.elevPad + 1)));
    return Math.max(1, Math.min(this.q.baseK, Math.floor(8192 / (2 * n)), Math.floor(fit)));
  }

  // ---------- geometry ----------

  heightAt(x, y) {
    return this.relief.at(x, y);
  }

  /**
   * Fog of war as one player (and their team) saw it, or null for none. Their
   * enemies' units are only drawn where the team sees now; buildings where it
   * has seen before.
   */
  // 'damaged': units and buildings that lost hit points (or are going up);
  // 'all': every unit and building of a player (walls and farms only when hit); 'off'.
  setHealthBars(mode) {
    this.healthBars = HEALTH_BAR_MODES.includes(mode) ? mode : 'damaged';
  }

  setFog(player) {
    this.fogPlayer = player ?? null;
    this.fog = player == null ? null : new Fog(this.replay, player);
    this.fogGrid = null;
  }

  /** Whether (x, y) is in sight with the fog on, as last drawn (always, without fog): for sounds. */
  inSight(x, y) {
    if (!this.fog || !this.fogGrid) return true;
    return this.fog.sees(this.fogGrid.grid, x, y);
  }

  // This frame's fog grid (cached for FOG_STEP_MS of game time) and its image.
  #fogFor(t) {
    if (!this.fog) return null;
    const key = Math.floor(t / FOG_STEP_MS);
    if (this.fogGrid?.key === key) return this.fogGrid;
    const at = key * FOG_STEP_MS;
    const grid = this.fog.at(at);
    const n = this.size;
    this.fogCanvas ??= document.createElement('canvas');
    this.fogCanvas.width = n;
    this.fogCanvas.height = n;
    const fctx = this.fogCanvas.getContext('2d');
    const img = fctx.createImageData(n, n);
    for (let i = 0; i < grid.length; i++) {
      img.data[i * 4] = 11;
      img.data[i * 4 + 1] = 12;
      img.data[i * 4 + 2] = 13;
      img.data[i * 4 + 3] = grid[i] === SEEN ? 0 : grid[i] ? FOG_EXPLORED : FOG_UNSEEN;
    }
    fctx.putImageData(img, 0, 0);
    this.fogGrid = { key, grid, viewers: this.fog.viewersAt(at) };
    return this.fogGrid;
  }

  // Shown with the fog: always the players sharing vision; the rest only where seen
  // (units) or explored (buildings).
  #fogShows(fog, player, x, y, building = false) {
    if (!fog || player <= 0 || fog.viewers.has(player)) return true;
    const v = this.#fogAt(fog, x, y);
    return building ? v > 0 : v === SEEN;
  }

  // 0 never seen, SEEN right now, else seen before.
  #fogAt(fog, x, y) {
    const tx = Math.floor(x);
    const ty = Math.floor(y);
    return tx >= 0 && ty >= 0 && tx < this.size && ty < this.size ? fog.grid[ty * this.size + tx] : 0;
  }

  // Tile (x, y) maps to the screen with an affine transform (elevation aside), so
  // the fog image (one pixel per tile) is drawn in one go, smoothed.
  #drawFog(ctx, a, ox, oy) {
    ctx.save();
    ctx.imageSmoothingEnabled = true;
    ctx.transform(a, a / 2, -a, a / 2, ox, oy);
    ctx.drawImage(this.fogCanvas, 0, 0);
    ctx.restore();
  }

  uv(x, y, z = this.heightAt(x, y)) {
    return [x - y, (x + y) / 2 - z];
  }

  uvToScreen(u, v) {
    const { w, h } = this.view;
    return [(u - this.cam.u) * this.cam.scale + w / 2, (v - this.cam.v) * this.cam.scale + h / 2];
  }

  toScreen(x, y, z) {
    const [u, v] = this.uv(x, y, z);
    return this.uvToScreen(u, v);
  }

  /** Screen point to ground tile coordinates (ignores elevation). */
  toWorld(sx, sy) {
    const { w, h } = this.view;
    const u = (sx - w / 2) / this.cam.scale + this.cam.u;
    const v = (sy - h / 2) / this.cam.scale + this.cam.v;
    return [v + u / 2, v - u / 2];
  }

  /** Screen point to the ground tile coordinates seen there, hills included. */
  toGround(sx, sy) {
    const { w, h } = this.view;
    const u = (sx - w / 2) / this.cam.scale + this.cam.u;
    const v = (sy - h / 2) / this.cam.scale + this.cam.v;
    let z = 0;
    for (let i = 0; i < 4; i++) z = this.heightAt(v + z + u / 2, v + z - u / 2);
    return [v + z + u / 2, v + z - u / 2];
  }

  // ---------- base layer ----------

  #buildBaseLayer() {
    const { size: n, k } = this;
    const layer = document.createElement('canvas');
    layer.width = 2 * n * k;
    layer.height = Math.ceil((n + this.elevPad + 1) * k);
    const ctx = layer.getContext('2d');
    // Out of canvas memory (phones): a coarser layer instead of none at all.
    if (!ctx && k > 1) {
      this.k = Math.max(1, Math.floor(k / 2));
      return this.#buildBaseLayer();
    }
    // Zoomed out trees are not drawn, so forests get a canopy colour.
    if (ctx) this.#paintTerrain(ctx, k, -n, -this.elevPad, 2 * n, n + this.elevPad + 1, true);
    return layer;
  }

  // Texture resampled to `texels` per tile side, so patterns never alias.
  #scaledTexture(tex, texels) {
    const key = `${tex.name}:${texels}`;
    let canvas = this.scaledTextures.get(key);
    if (!canvas) {
      const side = tex.tiles * texels;
      canvas = document.createElement('canvas');
      canvas.width = side;
      canvas.height = side;
      const ctx = canvas.getContext('2d');
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(tex.image, 0, 0, side, side);
      this.scaledTextures.set(key, canvas);
    }
    return canvas;
  }

  /**
   * Paints the ground inside a (u, v) rectangle into ctx at k px per unit:
   * canvas point = ((u - u0) * k, (v - v0) * k).
   * `canopy`: zoomed-out look (forests coloured, borders between terrains in their plain colour).
   */
  #paintTerrain(ctx, k, u0, v0, uw, vh, canopy = false) {
    const { size: n, relief } = this;
    const { terrain, elevation } = this.replay.data.map;
    const legend = this.replay.legend.terrain ?? {};
    // Texels per tile side close to the screen's, at most the texture's own.
    const texels = Math.min(32, 2 ** Math.max(1, Math.ceil(Math.log2(k * 1.12))));
    const fills = new Map(); // terrain id -> { pattern, unit, placed } or { color }
    const fillFor = (id) => {
      let f = fills.get(id);
      if (f === undefined) {
        const tex = this.textures?.get(id);
        if (tex) {
          f = { pattern: ctx.createPattern(this.#scaledTexture(tex, texels), 'repeat'), unit: 1 / texels, placed: false };
        } else {
          f = { color: hexToRgb(TERRAIN_COLORS[legend[id]?.category] ?? TERRAIN_COLORS.grass) };
        }
        fills.set(id, f);
      }
      return f;
    };
    const px = (u) => (u - u0) * k;
    const py = (v) => (v - v0) * k;
    // The four corners at their own height: hills are slopes, as in the game, not steps.
    const diamond = (path, x, y) => {
      path.moveTo(px(x - y), py((x + y) / 2 - relief.corner(x, y))); // top
      path.lineTo(px(x + 1 - y), py((x + 1 + y) / 2 - relief.corner(x + 1, y))); // right
      path.lineTo(px(x - y), py((x + y + 2) / 2 - relief.corner(x + 1, y + 1))); // bottom
      path.lineTo(px(x - y - 1), py((x + y + 1) / 2 - relief.corner(x, y + 1))); // left
      path.closePath();
    };
    ctx.lineWidth = 1;
    const priority = (id) => this.blends?.get(id)?.priority ?? -1;
    const borders = this.q.blend && this.blends ? new Map() : null; // terrain id -> [x, y, sides, ...] it spills over
    const overlay = new Map(); // light and canopy, painted over the ground at the end
    const add = (layer, key, init, x, y, shape = diamond) => {
      let g = layer.get(key);
      if (!g) layer.set(key, (g = { path: new Path2D(), ...init() }));
      shape(g.path, x, y);
    };

    // Tiles whose diamond can reach the rectangle (raised tiles reach higher),
    // one diagonal row at a time, back to front, so nearer tiles cover the ones
    // behind them. Within a row, tiles that look the same go in one path: a few
    // fills per row instead of one per tile.
    const dMin = Math.max(0, Math.floor(2 * v0) - 3);
    const dMax = Math.min(2 * n - 2, Math.ceil(2 * (v0 + vh + this.elevPad)) + 3);
    for (let d = dMin; d <= dMax; d++) {
      const ground = new Map(); // look -> { path, style | f }
      const xMin = Math.max(0, d - n + 1, Math.ceil((d + u0 - 2) / 2));
      const xMax = Math.min(d, n - 1, Math.floor((d + u0 + uw + 2) / 2));
      for (let x = xMin; x <= xMax; x++) {
        const y = d - x;
        const i = y * n + x;
        const id = terrain[i];
        const light = relief.light(x, y) * SLOPE_LIGHT + (elevation[i] ?? 0) * LEVEL_LIGHT;
        const f = fillFor(id);
        if (!f.pattern) {
          const q = Math.round((1 + light + (hash(i) - 0.5) * 0.07) * 50) / 50;
          const bare = legend[id]?.category === 'forest' && !this.wooded[i]; // a jungle's grass
          add(ground, `${bare ? 'g' : id}|${q}`, () => ({ style: shade(bare ? GRASS_RGB : f.color, q) }), x, y);
          continue;
        }
        add(ground, id, () => ({ f }), x, y);
        if (borders) {
          for (const [over, sides] of spillsOver(terrain, n, x, y, priority)) {
            if (!borders.has(over)) borders.set(over, []);
            borders.get(over).push(x, y, sides);
          }
        }
        if (canopy && this.wooded[i]) {
          const q = Math.round((0.85 + hash(i) * 0.4 + light) * 20) / 20;
          add(overlay, `c${q}`, () => ({ style: shade(CANOPY_RGB, q), stroke: true }), x, y);
          continue;
        }
        const step = Math.round(light * 25) / 25; // few levels: each is one more blurred fill
        if (step !== 0) {
          add(overlay, `l${step}`, () => ({
            style: step > 0 ? `rgba(255,240,160,${step * 0.7})` : `rgba(16,24,34,${-step * 0.8})`, light: true,
          }), x, y);
        }
      }
      for (const g of ground.values()) {
        let style = g.style;
        if (g.f) {
          if (!g.f.placed) {
            // Texture space (texels) -> world tiles -> this canvas.
            const a = k * g.f.unit;
            g.f.pattern.setTransform(new DOMMatrix([a, a / 2, -a, a / 2, -u0 * k, -v0 * k]));
            g.f.placed = true;
          }
          style = g.f.pattern;
        }
        ctx.fillStyle = style;
        ctx.strokeStyle = style; // hides seams between diamonds
        ctx.fill(g.path);
        ctx.stroke(g.path);
      }
    }
    if (borders?.size) {
      const order = [...borders.keys()].sort((a, z) => priority(a) - priority(z));
      for (const id of order) this.#paintSpills(ctx, k, u0, v0, id, borders.get(id), texels, canopy);
    }
    // Slopes shade into each other instead of tile by tile (hard edges without canvas filters).
    const blurred = !canopy && this.q.blend && 'filter' in ctx;
    for (const g of overlay.values()) {
      ctx.fillStyle = g.style;
      if (g.light && blurred) ctx.filter = `blur(${Math.max(1, k * 0.3)}px)`;
      ctx.fill(g.path);
      if (blurred) ctx.filter = 'none';
      if (g.stroke) {
        ctx.strokeStyle = g.style;
        ctx.stroke(g.path);
      }
    }
  }

  // A terrain over the tiles next to it (`tiles`: x, y, sides, ...), as the game blends
  // them (blend.js). `plain`: its average colour instead of its texture, for the whole map
  // at once, where a layer to texture it would be too large.
  #paintSpills(ctx, k, u0, v0, id, tiles, texels, plain) {
    const tex = this.textures.get(id);
    if (!tex) return;
    let layer = ctx;
    if (!plain) {
      const { width: w, height: h } = ctx.canvas;
      if (!this.blendCanvas || this.blendCanvas.width !== w || this.blendCanvas.height !== h) {
        this.blendCanvas = document.createElement('canvas');
        this.blendCanvas.width = w;
        this.blendCanvas.height = h;
      }
      layer = this.blendCanvas.getContext('2d');
      if (!layer) return;
      layer.clearRect(0, 0, w, h);
    }
    const { relief } = this;
    const scale = k / CELL;
    // A bit larger than the tile: its ground was painted with a line around, which would
    // show between this and the terrain's own tile.
    const over = Math.min(4, (1.5 * CELL) / k);
    const put = (image, x, y, z, zx, zy) => {
      layer.setTransform(scale, scale * (0.5 - zx), -scale, scale * (0.5 - zy), (x - y - u0) * k, ((x + y) / 2 - z - v0) * k);
      layer.drawImage(image, -over, -over, CELL + 2 * over, CELL + 2 * over);
    };
    for (let i = 0; i < tiles.length; i += 3) {
      const x = tiles[i];
      const y = tiles[i + 1];
      const image = this.#spillTile(id, x, y, tiles[i + 2], plain ? tex.color : null);
      if (!image) continue;
      const a = relief.corner(x, y);
      const b = relief.corner(x + 1, y);
      const c = relief.corner(x, y + 1);
      const d = relief.corner(x + 1, y + 1);
      if (plain || a + d === b + c) {
        put(image, x, y, a, b - a, c - a);
        continue;
      }
      // A tile that folds: each of its triangles on its own slope.
      const across = splitsAcross(a, b, c, d);
      for (const half of [0, 1]) {
        const corners = across
          ? [[0, 1, c], [1, 0, b], half ? [1, 1, d] : [0, 0, a]]
          : [[0, 0, a], [1, 1, d], half ? [0, 1, c] : [1, 0, b]];
        layer.save();
        layer.setTransform(1, 0, 0, 1, 0, 0);
        layer.beginPath();
        corners.forEach(([i1, j1, z], n) => layer[n ? 'lineTo' : 'moveTo']((x + i1 - y - j1 - u0) * k, ((x + i1 + y + j1) / 2 - z - v0) * k));
        layer.clip();
        if (across) put(image, x, y, half ? b + c - d : a, half ? d - c : b - a, half ? d - b : c - a);
        else put(image, x, y, a, half ? d - c : b - a, half ? c - a : d - b);
        layer.restore();
      }
    }
    layer.setTransform(1, 0, 0, 1, 0, 0);
    if (plain) return;
    const a = k / texels;
    const pattern = layer.createPattern(this.#scaledTexture(tex, texels), 'repeat');
    pattern.setTransform(new DOMMatrix([a, a / 2, -a, a / 2, -u0 * k, -v0 * k]));
    layer.globalCompositeOperation = 'source-in';
    layer.fillStyle = pattern;
    layer.fillRect(0, 0, layer.canvas.width, layer.canvas.height);
    layer.globalCompositeOperation = 'source-over';
    ctx.drawImage(layer.canvas, 0, 0);
  }

  // The part of a tile a terrain covers from `sides`, in white or `color`. Kept: the
  // same few hundred come back all over the map.
  #spillTile(id, x, y, sides, color) {
    const key = `${id}:${sides}:${x % 12}:${y % 12}:${color ?? ''}`; // 12: runs of 3 tiles, masks of 4
    let canvas = this.spills.get(key);
    if (!canvas) {
      const { sheet, mask } = this.blends.get(id);
      const alpha = spill(sheet, mask, sides, x, y);
      canvas = document.createElement('canvas');
      canvas.width = canvas.height = CELL;
      const cctx = canvas.getContext('2d');
      if (!cctx) return null;
      const img = cctx.createImageData(CELL, CELL);
      const [r, g, b] = color ? hexToRgb(color) : [255, 255, 255];
      for (let i = 0; i < alpha.length; i++) img.data.set([r, g, b, alpha[i]], i * 4);
      cctx.putImageData(img, 0, 0);
      if (this.spills.size >= SPILLS_KEPT) this.spills.clear();
      this.spills.set(key, canvas);
    }
    return canvas;
  }

  // Close up, the base layer is too coarse: draw cached chunks at the zoom's resolution.
  #drawGroundDetail() {
    this.pending = false;
    if (!this.textures || !this.q.chunks) return false;
    const scale = this.cam.scale;
    const devicePx = scale * this.dpr;
    if (devicePx <= this.k * 1.5) return false;
    const k = Math.min(this.q.chunkK, 2 ** Math.ceil(Math.log2(devicePx)));
    const span = CHUNK_PX / k; // (u, v) units per chunk
    const { w, h } = this.view;
    const uA = this.cam.u - w / 2 / scale;
    const uB = this.cam.u + w / 2 / scale;
    const vA = this.cam.v - h / 2 / scale;
    const vB = this.cam.v + h / 2 / scale;
    let budget = CHUNKS_PER_FRAME;
    const ctx = this.ctx;
    ctx.imageSmoothingEnabled = true;
    for (let cv = Math.floor(vA / span); cv <= Math.floor(vB / span); cv++) {
      for (let cu = Math.floor(uA / span); cu <= Math.floor(uB / span); cu++) {
        const key = `${k}:${cu}:${cv}`;
        let chunk = this.chunks.get(key);
        if (chunk) {
          this.chunks.delete(key); // re-inserted below: most recently used goes last
        } else if (budget > 0) {
          budget--;
          chunk = document.createElement('canvas');
          chunk.width = CHUNK_PX;
          chunk.height = CHUNK_PX;
          const cctx = chunk.getContext('2d');
          if (!cctx) return false; // out of canvas memory: keep the coarse ground
          this.#paintTerrain(cctx, k, cu * span, cv * span, span, span);
        } else {
          this.pending = true; // the base layer shows through until it is drawn
          continue;
        }
        this.chunks.set(key, chunk);
        // Snap edges to whole pixels so neighbouring chunks never leave a gap.
        const [x0, y0] = this.uvToScreen(cu * span, cv * span);
        const [x1, y1] = this.uvToScreen((cu + 1) * span, (cv + 1) * span);
        const sx = Math.floor(x0);
        const sy = Math.floor(y0);
        ctx.drawImage(chunk, sx, sy, Math.ceil(x1) - sx, Math.ceil(y1) - sy);
      }
    }
    while (this.chunks.size > this.q.chunks) this.chunks.delete(this.chunks.keys().next().value);
    return true;
  }

  // Open water (not its shore, so the coast keeps its soft edge): the water
  // texture again, drifting with game time, over the cached ground.
  #drawWaterMotion(t) {
    if (!this.water) {
      const { terrain } = this.replay.data.map;
      const legend = this.replay.legend.terrain ?? {};
      const n = this.size;
      // "Water, Shallow" is the game's ordinary water, though the parser files it under shallows.
      const isWater = (x, y) => {
        if (x < 0 || y < 0 || x >= n || y >= n) return true;
        const t = legend[terrain[y * n + x]];
        return t?.category === 'water' || t?.category === 'deep_water' || /^Water\b/.test(t?.name ?? '');
      };
      const tiles = [];
      let tex = null;
      for (let y = 0; y < n; y++) {
        for (let x = 0; x < n; x++) {
          if (!isWater(x, y)) continue;
          tex ??= this.textures.get(terrain[y * n + x]) ?? null;
          if (isWater(x - 1, y) && isWater(x + 1, y) && isWater(x, y - 1) && isWater(x, y + 1)) tiles.push(x, y);
        }
      }
      this.water = { tiles, pattern: tex && this.#ripples(this.#scaledTexture(tex, 32)) };
    }
    const { tiles, pattern } = this.water;
    if (!pattern || !tiles.length) return;
    const b = this.#visibleBounds(1);
    const path = new Path2D();
    let any = false;
    for (let i = 0; i < tiles.length; i += 2) {
      const x = tiles[i];
      const y = tiles[i + 1];
      if (x < b.x0 || x > b.x1 || y < b.y0 || y > b.y1) continue;
      const top = this.toScreen(x, y);
      const right = this.toScreen(x + 1, y);
      const bottom = this.toScreen(x + 1, y + 1);
      const left = this.toScreen(x, y + 1);
      path.moveTo(top[0], top[1]);
      path.lineTo(right[0], right[1]);
      path.lineTo(bottom[0], bottom[1]);
      path.lineTo(left[0], left[1]);
      path.closePath();
      any = true;
    }
    if (!any) return;
    const s = this.cam.scale;
    const { w, h } = this.view;
    const a = s / 32;
    const drift = (t / 1000) * WATER_DRIFT * 32; // in texels
    pattern.setTransform(new DOMMatrix([a, a / 2, -a, a / 2, w / 2 - this.cam.u * s, h / 2 - this.cam.v * s])
      .translate(drift, drift * 0.4));
    this.ctx.fillStyle = pattern;
    this.ctx.fill(path);
  }

  // The lights and shades of a water texture, without its colour: moving them leaves
  // every kind of water as blue as it is, and no tile shows.
  #ripples(texture) {
    const { width: w, height: h } = texture;
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.drawImage(texture, 0, 0);
    const img = ctx.getImageData(0, 0, w, h);
    const { data } = img;
    let mean = 0;
    for (let i = 0; i < data.length; i += 4) mean += data[i] + data[i + 1] + data[i + 2];
    mean /= data.length / 4;
    for (let i = 0; i < data.length; i += 4) {
      const off = ((data[i] + data[i + 1] + data[i + 2] - mean) / 3) * WATER_SHIMMER;
      data[i] = data[i + 1] = data[i + 2] = off > 0 ? 255 : 0;
      data[i + 3] = Math.min(90, Math.abs(off));
    }
    ctx.putImageData(img, 0, 0);
    return this.ctx.createPattern(canvas, 'repeat');
  }

  // ---------- camera ----------

  /** Size in CSS pixels: the canvas on the page, or the fixed one of an export. */
  get view() {
    return this.fixed ?? { w: this.canvas.clientWidth, h: this.canvas.clientHeight };
  }

  /** Draw at an exact size in pixels, for a canvas that is not on the page (video export). */
  setFixedSize(w, h) {
    this.fixed = { w, h };
    this.canvas.width = w;
    this.canvas.height = h;
    this.dpr = 1;
  }

  resize() {
    if (this.fixed) return;
    const dpr = Math.min(this.q.maxDpr, window.devicePixelRatio || 1);
    const { w, h } = this.view;
    this.canvas.width = Math.round(w * dpr);
    this.canvas.height = Math.round(h * dpr);
    this.dpr = dpr;
  }

  get minScale() {
    const { w, h } = this.view;
    return Math.min(w / (2 * this.size), h / (this.size + this.elevPad)) * 0.95;
  }

  get maxScale() {
    return MAX_TILE_PX / 2;
  }

  /** Whole map in view. */
  fit() {
    this.follow = null;
    this.target = { u: 0, v: this.size / 2 - this.elevPad / 2, scale: this.minScale };
  }

  /** Close zoom on a tile, like in-game. `instant` skips the camera glide. */
  centerOn(x, y, { scale = this.target.scale, instant = false } = {}) {
    const [u, v] = this.uv(x, y);
    this.target = { u, v, scale: Math.min(this.maxScale, Math.max(this.minScale, scale)) };
    if (instant) this.cam = { ...this.target };
  }

  closeScale() {
    // Phones: a bit farther, or a 390 px screen shows only a couple of buildings.
    return (this.view.w < 600 ? CLOSE_TILE_PX * 0.7 : CLOSE_TILE_PX) / 2;
  }

  /** null (free), 'auto', 'recorder' (where the recorder was looking), or a player number. */
  setFollow(mode) {
    this.follow = mode;
    this.autoFocus = null;
    this.recorderAt = null;
  }

  zoomAt(sx, sy, factor) {
    const scale = Math.min(this.maxScale, Math.max(this.minScale, this.target.scale * factor));
    const { w, h } = this.view;
    // Keep the point under the cursor fixed, unless the camera is following something.
    if (this.follow == null) {
      const u = (sx - w / 2) / this.cam.scale + this.cam.u;
      const v = (sy - h / 2) / this.cam.scale + this.cam.v;
      this.target.u = u - (sx - w / 2) / scale;
      this.target.v = v - (sy - h / 2) / scale;
      this.cam.u = this.target.u;
      this.cam.v = this.target.v;
    }
    this.target.scale = scale;
    this.cam.scale = scale;
  }

  pan(dx, dy) {
    this.follow = null;
    this.cam.u -= dx / this.cam.scale;
    this.cam.v -= dy / this.cam.scale;
    this.target.u = this.cam.u;
    this.target.v = this.cam.v;
  }

  /** Move the camera toward its target. dtMs is real time; t is game time. */
  update(dtMs, t) {
    if (this.follow === 'auto') {
      // Stay on the busiest place for a few real seconds, then look again; only
      // travel when the action has really moved elsewhere.
      const auto = this.autoFocus;
      const seeked = auto && Math.abs(t - auto.t) > AUTO_RESEEK_MS;
      if (auto && !seeked) auto.held += dtMs;
      if (!auto || seeked || auto.held >= AUTO_HOLD_MS) {
        const spot = this.replay.hotspot(t);
        if (spot) {
          const far = !auto || seeked || Math.hypot(spot.x - auto.x, spot.y - auto.y) >= AUTO_MIN_MOVE;
          this.autoFocus = far
            ? { x: spot.x, y: spot.y, t, held: 0 }
            : { ...auto, x: auto.x + (spot.x - auto.x) * 0.5, y: auto.y + (spot.y - auto.y) * 0.5, t, held: 0 };
        } else if (auto) {
          auto.held = 0;
          auto.t = t;
        }
      } else {
        auto.t = t;
      }
      const f = this.autoFocus ?? this.replay.focusOf(this.replay.players[0]?.number, t);
      if (f) this.#aim(f.x, f.y);
    } else if (this.follow === 'recorder') {
      const f = this.replay.cameraAt(t);
      if (f) {
        this.#aim(f.x, f.y);
        // It jumps where the recorder's did, rather than flying over the map.
        const last = this.recorderAt;
        this.recorderAt = f;
        if (last && Math.hypot(f.x - last.x, f.y - last.y) > CAMERA_JUMP) {
          this.cam.u = this.target.u;
          this.cam.v = this.target.v;
        }
      }
    } else if (typeof this.follow === 'number') {
      const f = this.replay.focusOf(this.follow, t);
      this.#aim(f.x, f.y);
    }
    const a = 1 - Math.exp((-CAMERA_SPEED * dtMs) / 1000);
    const moved = Math.abs(this.cam.u - this.target.u) + Math.abs(this.cam.v - this.target.v) > 0.01
      || Math.abs(this.cam.scale - this.target.scale) > 0.01;
    this.cam.u += (this.target.u - this.cam.u) * a;
    this.cam.v += (this.target.v - this.cam.v) * a;
    this.cam.scale += (this.target.scale - this.cam.scale) * a;
    return moved || this.pending;
  }

  #aim(x, y) {
    const [u, v] = this.uv(x, y);
    this.target.u = u;
    this.target.v = v;
  }

  // ---------- drawing ----------

  playerColor(number) {
    const p = this.replay.playerByNumber.get(number);
    return p ? PLAYER_COLORS[p.color_id] ?? '#ffffff' : ANIMAL_COLOR;
  }

  // What the game paints in its sprites.
  #spriteColor(number) {
    const p = this.replay.playerByNumber.get(number);
    return p ? SPRITE_COLORS[p.color_id] ?? '#ffffff' : GAIA_TINT;
  }

  #visibleBounds(margin = 4) {
    const { w, h } = this.view;
    const corners = [[0, 0], [w, 0], [0, h], [w, h]].map(([sx, sy]) => this.toWorld(sx, sy));
    const xs = corners.map((c) => c[0]);
    const ys = corners.map((c) => c[1]);
    return {
      x0: Math.min(...xs) - margin, x1: Math.max(...xs) + margin + this.elevPad * 2,
      y0: Math.min(...ys) - margin, y1: Math.max(...ys) + margin + this.elevPad * 2,
    };
  }

  /** Draws the frame; `pointer` (CSS px) shows the rally flag of the building under it. */
  draw(state, { pointer = null } = {}) {
    state = this.#apart(state);
    const { ctx } = this;
    const s = this.cam.scale;
    const { w, h } = this.view;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.fillStyle = '#0b0c0d';
    ctx.fillRect(0, 0, w, h);

    const [bx, by] = this.uvToScreen(-this.size, -this.elevPad);
    ctx.imageSmoothingEnabled = !!this.textures;
    ctx.drawImage(this.base, bx, by, (this.base.width / this.k) * s, (this.base.height / this.k) * s);
    if (this.#drawGroundDetail() && this.q.water) this.#drawWaterMotion(state.t);

    const b = this.#visibleBounds();
    const inView = (x, y) => x >= b.x0 && x <= b.x1 && y >= b.y0 && y <= b.y1;
    const detail = s >= DETAIL_SCALE;
    const fog = this.#fogFor(state.t);

    // Painter's algorithm: everything that stands up is sorted by depth.
    const items = [];
    for (let r of this.replay.resources) {
      if (r.moves) {
        // A relic picked up, put in a monastery or dropped again.
        const at = relicAt(r, state.t);
        if (at.hidden) continue;
        r = { ...r, x: at.x, y: at.y };
      }
      if (!inView(r.x, r.y)) continue;
      const gone = r.depletedAt <= state.t;
      if (r.category === 'tree' && !detail) continue; // forest terrain already reads as forest
      if (gone && state.t >= r.stumpUntil) continue;
      if (r.category === 'fish' && !detail) continue;
      items.push({ depth: r.x + r.y, draw: () => (gone ? this.#drawStump(r) : r.cutAt + TREE_FALL_MS <= state.t && this.#drawFelled(r) ? null : r.category === 'fish' ? this.#drawFish(r, state.t) : this.#drawResource(r, detail)) });
    }
    if (detail) {
      for (const d of this.replay.decorations) {
        if (inView(d.x, d.y) && (this.q.rubble || this.#isCliff(d))) items.push({ depth: d.x + d.y, draw: () => this.#drawDecoration(d) });
      }
    }
    for (const it of state.buildings) {
      const bd = it.building;
      if (!inView(bd.x, bd.y) || !this.#fogShows(fog, bd.player, bd.x, bd.y, true)) continue;
      // Farms lie flat on the ground: under everything that stands on them.
      const flat = this.replay.objectName(bd.typeId) === 'Farm';
      items.push({
        depth: flat ? -Infinity : bd.x + bd.y + bd.size / 2,
        draw: () => {
          this.top = Infinity;
          this.#drawBuilding(bd, it.progress, state, it.planned);
          if (detail && !it.planned && it.health != null) this.#drawFire(bd, it.health / Math.max(0.05, it.progress), state.t);
          if (bd.locks && this.replay.gateLocked(bd, state.t)) this.#drawLock(bd);
          if (detail && bd.inside && this.replay.insideOf(bd, state.t)) this.#drawGarrisonFlag(bd, state.t);
          this.#queueBar(it.health, bd.x, bd.y, bd.size, flat || bd.size <= 1);
        },
      });
    }
    for (const bd of state.ruins ?? []) {
      if (!inView(bd.x, bd.y)) continue;
      items.push({ depth: -Infinity, draw: () => this.#drawRuin(bd, state) });
      const smoking = state.t - bd.removedAt;
      const since = smoking / DUST_MS;
      if (detail && this.q.effects && smoking >= 0 && smoking < RAZED_SMOKE_MS && !/Farm/.test(this.replay.objectName(bd.typeId))) {
        items.push({ depth: bd.x + bd.y + bd.size, draw: () => {
          const smoke = bd.size > 3 ? 'smoke_large' : bd.size > 2 ? 'smoke_medium' : bd.size > 1 ? 'smoke_small' : 'smoke_tiny';
          const at = this.toScreen(bd.x, bd.y);
          if (this.#fx(`${smoke}_ground`, smoking, ...at)) {
            this.#fx(smoke, smoking, ...at);
            return;
          }
          if (since >= 1) return;
          const [x, y] = this.toScreen(bd.x, bd.y);
          drawDust(ctx, x, y - s * 0.3, s * Math.max(1, bd.size * 0.8), since, bd.x + bd.y);
          ctx.globalAlpha = 1;
        } });
      }
    }
    for (const u of state.units) {
      if (!inView(u.x, u.y) || !this.#fogShows(fog, u.unit.player, u.x, u.y)) continue;
      if (u.flying) {
        // Over everything; from afar they would only be noise.
        if (detail) items.push({ depth: Infinity, draw: () => this.#drawBird(u, state.t) });
        continue;
      }
      items.push({
        // Whoever lies on the ground goes under those still standing there.
        depth: u.x + u.y - (u.fading == null ? 0 : 0.6),
        draw: () => {
          this.top = Infinity;
          this.#drawUnit(u, state, detail);
          if (u.fading == null) this.#queueBar(u.health, u.x, u.y, 0, false);
        },
      });
    }
    this.walls = null; // wall shapes depend on this frame's neighbours
    this.bars = detail && this.healthBars !== 'off' ? [] : null;
    items.sort((a, z) => (a.depth === z.depth ? 0 : a.depth - z.depth));

    const hit = pointer && this.pick(state, pointer.x, pointer.y);
    // Where the unit under the pointer is going: the game shows no orders on the ground.
    if (hit?.kind === 'unit' && hit.moving && !hit.trip && hit.unit.player > 0) this.#drawPath(hit, state);
    if (hit && detail) this.#drawOutline(hit);
    const chosen = this.selection && detail ? this.selectedAt(state) : null;
    const objectOf = (h) => h && (h.unit ?? h.building ?? h.mine);
    if (chosen && objectOf(chosen) !== objectOf(hit)) this.#drawOutline(chosen);
    for (const it of items) it.draw();
    if (detail) this.#drawHidden(state, inView);
    if (detail) this.#drawShots(state, inView, fog);
    this.#drawBars();
    ctx.globalAlpha = 1;
    if (fog) this.#drawFog(ctx, s, w / 2 - this.cam.u * s, h / 2 - this.cam.v * s);
    this.sprites?.endFrame();
    for (const f of this.replay.flaresAt(state.t, this.fogPlayer)) {
      if (inView(f.x, f.y)) this.#drawFlare(ctx, ...this.toScreen(f.x, f.y), Math.max(14, s * 1.6), f);
    }
    if (hit?.kind === 'building') this.#drawRally(hit.building, state);
  }

  /** The selection as it is at this state (a Hit, like pick's), or null if it isn't on the map now or can't be seen. */
  selectedAt(state) {
    const sel = this.selection;
    if (!sel) return null;
    state = this.#apart(state);
    const fog = this.fog ? this.#fogFor(state.t) : null;
    const u = state.units.find((it) => it.unit === sel);
    if (u) return u.fading == null && this.#fogShows(fog, sel.player, u.x, u.y) ? { kind: 'unit', ...u } : null;
    const b = state.buildings.find((it) => it.building === sel);
    if (b) return this.#fogShows(fog, sel.player, sel.x, sel.y, true) ? { kind: 'building', ...b } : null;
    if (this.mines.includes(sel) && sel.depletedAt > state.t && (!fog || this.#fogAt(fog, sel.x, sel.y) === SEEN)) return { kind: 'mine', mine: sel };
    return null;
  }

  // What is under the pointer, marked on the ground like a selection in the game:
  // a ring around a unit's feet, the footprint of a building.
  #drawOutline(hit) {
    const { ctx } = this;
    const s = this.cam.scale;
    const trace = () => {
      ctx.beginPath();
      if (hit.kind === 'unit') {
        const [x, y] = this.toScreen(hit.x, hit.y);
        // Tiles are twice as wide as they are tall on screen.
        const r = Math.max(0.3, (this.replay.game?.units?.[hit.typeId]?.r ?? 0.2) * 1.5) * s * Math.SQRT2;
        ctx.ellipse(x, y, r, r / 2, 0, 0, Math.PI * 2);
        return;
      }
      const o = hit.building ?? hit.mine;
      const half = (o.size ?? 1) / 2;
      const corners = [[-half, -half], [half, -half], [half, half], [-half, half]];
      corners.forEach(([i, j], n) => ctx[n ? 'lineTo' : 'moveTo'](...this.toScreen(o.x + i, o.y + j)));
      ctx.closePath();
    };
    if (hit.kind === 'unit' && (hit.flying || hit.fading != null)) return;
    ctx.globalAlpha = 1;
    for (const [color, width] of [['rgba(0,0,0,0.5)', 3], ['#fff', 1.25]]) {
      ctx.strokeStyle = color;
      ctx.lineWidth = width;
      trace();
      ctx.stroke();
    }
  }

  // Someone is garrisoned inside: a small flag of its player waves over it, as in the game.
  #drawGarrisonFlag(b, t) {
    const { ctx } = this;
    const s = this.cam.scale;
    const [cx, cy] = this.toScreen(b.x, b.y);
    if (this.#drawFlags(b, t, true)) return;
    const x = cx + s * 0.18 * b.size;
    const top = Number.isFinite(this.top) ? this.top : cy - s * (0.5 + b.size * 0.6);
    const h = s * 0.75;
    const y = top + h * 0.6; // its foot on the roof
    const w = s * 0.55;
    ctx.globalAlpha = 1;
    ctx.strokeStyle = '#3b2a1a';
    ctx.lineWidth = Math.max(1, s / 24);
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x, y - h);
    ctx.stroke();
    const wave = (i) => Math.sin(t / 220 + (b.id ?? b.x) - i * 1.6) * s * 0.05 * i;
    const cloth = h * 0.45;
    ctx.beginPath();
    ctx.moveTo(x, y - h);
    for (let i = 1; i <= 4; i++) ctx.lineTo(x + (w * i) / 4, y - h + wave(i / 2));
    for (let i = 4; i >= 0; i--) ctx.lineTo(x + (w * i) / 4, y - h + cloth + wave(i / 2));
    ctx.closePath();
    ctx.fillStyle = this.playerColor(b.player);
    ctx.fill();
    ctx.strokeStyle = 'rgba(0,0,0,0.5)';
    ctx.lineWidth = 1;
    ctx.stroke();
  }

  // The game's flags over a building: its own (gates), or the one that says someone is `inside`.
  #drawFlags(b, t, inside = false) {
    const civ = this.#civ(b.player);
    const flags = civ != null && this.sprites ? this.sprites.flags(civ, b.drawAs ?? b.typeId, this.replay.ageAt(b.player, t), inside) : [];
    const [x, y] = this.toScreen(b.x, b.y);
    const { top } = this;
    flags.forEach((f, i) => {
      const at = Math.floor(((t / f.ms + hash(b.x * 91 + b.y + i)) % 1) * f.frames.length);
      this.#blit(f.frames[f.ms ? at : 0], x, y, this.#spriteColor(b.player), ...f.at);
    });
    this.top = top; // the health bar goes over the roof, not over the flag
    return flags.length > 0;
  }

  // One of the game's particles, `ms` after it began, on screen point (x, y); (ox, oy) in
  // sprite pixels. False if it is not in the sprites (then we draw our own).
  #fx(name, ms, x, y, { turn = 0, ox = 0, oy = 0 } = {}) {
    const key = name ? this.sprites?.fx(name, ms, turn) : undefined;
    if (key === undefined) return false;
    if (key == null) return true;
    const { ctx, top } = this;
    const alpha = ctx.globalAlpha;
    ctx.globalAlpha = alpha * this.sprites.fxAlpha(name);
    this.#blit(key, x, y, null, ox, oy);
    ctx.globalAlpha = alpha;
    this.top = top;
    return true;
  }

  // The state with its units apart from each other (spread.js), once per state.
  #apart(state) {
    if (this.settled?.of !== state && this.settled?.state !== state) this.settled = { of: state, state: this.spread.apply(state) };
    return this.settled.state;
  }

  // Tiles nobody is pushed into: water (land, for ships), trees still up and buildings.
  #blocker() {
    const { size, replay } = this;
    const sides = tileSides(replay.data.map, replay.legend.terrain);
    const until = new Float64Array(size * size); // when the last tree or building on it goes
    const from = new Float64Array(size * size).fill(Infinity);
    const put = (i, t0, t1) => {
      from[i] = Math.min(from[i], t0);
      until[i] = Math.max(until[i], t1);
    };
    for (const r of replay.resources) if (r.category === 'tree') put(Math.floor(r.y) * size + Math.floor(r.x), 0, r.depletedAt);
    for (const b of replay.buildings) {
      if (/Farm|Fish Trap|Gate|Town Center|Pasture/.test(replay.objectName(b.typeId))) continue; // walked over or under
      const h = b.size / 2;
      for (let y = Math.max(0, Math.floor(b.y - h)); y < Math.min(size, b.y + h); y++) {
        for (let x = Math.max(0, Math.floor(b.x - h)); x < Math.min(size, b.x + h); x++) put(y * size + x, b.startT, b.removedAt);
      }
    }
    return (x, y, unit, t) => {
      if (x < 0 || y < 0 || x >= size || y >= size) return true;
      const i = Math.floor(y) * size + Math.floor(x);
      return sides[i] === (replay.isShip(unit.typeId) ? -1 : 1) || (from[i] <= t && t < until[i]);
    };
  }

  // A health bar over what was just drawn (its sprite's top, from #blit, or the
  // drawn shape's height), to draw after everything so nothing covers it.
  // `minor` (walls, farms): only when hit, also in 'all'.
  #queueBar(health, x, y, size, minor) {
    if (!this.bars || health == null) return;
    if (health >= 0.999 && (this.healthBars !== 'all' || minor)) return;
    const s = this.cam.scale;
    const [sx, sy] = this.toScreen(x, y);
    const top = Number.isFinite(this.top) ? this.top : sy - s * (size ? 0.5 + size * 0.6 : 1.15);
    const w = size > 1 ? Math.min(4, size) * s * 0.45 : Math.max(12, s * 0.7);
    this.bars.push({ x: sx - w / 2, y: top - Math.max(3, s * 0.12), w, health });
  }

  #drawBars() {
    if (!this.bars?.length) return;
    const { ctx } = this;
    const h = Math.max(3, Math.min(6, this.cam.scale / 12));
    ctx.globalAlpha = 1;
    for (const b of this.bars) {
      ctx.fillStyle = 'rgba(0,0,0,0.75)';
      ctx.fillRect(b.x - 1, b.y - h - 1, b.w + 2, h + 2);
      ctx.fillStyle = HEALTH_LOST;
      ctx.fillRect(b.x, b.y - h, b.w, h);
      ctx.fillStyle = HEALTH_FULL;
      ctx.fillRect(b.x, b.y - h, b.w * b.health, h);
    }
    this.bars = null;
  }

  // Arrows, stones, bolts and cannonballs in the air, on top of everything: they fly high.
  #drawShots(state, inView, fog) {
    const { shots, impacts } = this.replay.volleysAt(state);
    const { ctx } = this;
    const s = this.cam.scale;
    if (this.q.effects) {
      for (const i of impacts) {
        if (!inView(i.x, i.y) || !this.#fogShows(fog, i.player, i.x, i.y)) continue;
        const at = this.toScreen(i.x, i.y);
        ctx.globalAlpha = 1;
        if (this.#fx(i.hit, i.ms, ...at) || i.p >= 1 || !(i.big || i.stone)) continue;
        drawImpact(ctx, ...at, s * (i.big ? 1.1 : 0.7), i.p, i.seed);
      }
      ctx.globalAlpha = 1;
    }
    if (!shots.length) return;
    const point = (a, p) => {
      const x = a.x0 + (a.x1 - a.x0) * p;
      const y = a.y0 + (a.y1 - a.y0) * p;
      const rise = a.shot ? a.shot.arc * ELEVATION_UNITS : SHOT_ARCS[a.kind] ?? SHOT_ARCS.arrow;
      const arc = Math.hypot(a.x1 - a.x0, a.y1 - a.y0) * rise * 4 * p * (1 - p);
      return { x, y, screen: this.toScreen(x, y, this.heightAt(x, y) + a.z0 + (a.z1 - a.z0) * p + arc) };
    };
    ctx.save();
    ctx.globalAlpha = 1;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (const a of shots) {
      const now = point(a, a.p);
      if (!inView(now.x, now.y) || !this.#fogShows(fog, a.player, now.x, now.y)) continue;
      const [x, y] = now.screen;
      const kind = a.kind ?? 'arrow';
      const seed = a.seed ?? 0;
      if (this.#spriteShot(a, now, state.t, point)) continue;
      if (kind === 'stone' || kind === 'boulder') {
        const r = Math.max(kind === 'boulder' ? 2.5 : 2, s * (kind === 'boulder' ? 0.15 : 0.1));
        // Its shadow on the ground, so a lobbed stone reads as high up.
        const [gx, gy] = this.toScreen(now.x, now.y);
        ctx.fillStyle = 'rgba(0,0,0,0.22)';
        ctx.beginPath();
        ctx.ellipse(gx, gy, r * 0.9, r * 0.45, 0, 0, Math.PI * 2);
        ctx.fill();
        // A rough rock that tumbles as it flies.
        const turn = seed + a.p * 7;
        ctx.beginPath();
        for (let i = 0; i < 7; i++) {
          const ang = turn + (i / 7) * Math.PI * 2;
          const k = r * (0.72 + 0.28 * jitter(seed, i));
          if (i) ctx.lineTo(x + Math.cos(ang) * k, y + Math.sin(ang) * k);
          else ctx.moveTo(x + Math.cos(ang) * k, y + Math.sin(ang) * k);
        }
        ctx.closePath();
        ctx.fillStyle = '#7d705f';
        ctx.fill();
        ctx.strokeStyle = '#3d352c';
        ctx.lineWidth = Math.max(0.75, r * 0.22);
        ctx.stroke();
        ctx.fillStyle = 'rgba(196,183,160,0.8)';
        ctx.beginPath();
        ctx.arc(x - r * 0.3, y - r * 0.3, r * 0.28, 0, Math.PI * 2);
        ctx.fill();
        continue;
      }
      if (kind === 'ball' || kind === 'bullet') this.#muzzle(a, point, s, kind === 'ball');
      if (kind === 'ball') {
        const r = Math.max(1.5, s * 0.07);
        // A thin trail of smoke behind it.
        for (let i = 1; i <= 3; i++) {
          const back = a.p - i * 0.05;
          if (back < 0) break;
          const [tx, ty] = point(a, back).screen;
          ctx.fillStyle = `rgba(150,145,140,${0.35 - i * 0.09})`;
          ctx.beginPath();
          ctx.arc(tx, ty, r * (0.7 + i * 0.25), 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.fillStyle = '#1e1c1a';
        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = 'rgba(200,200,200,0.55)';
        ctx.beginPath();
        ctx.arc(x - r * 0.35, y - r * 0.35, r * 0.3, 0, Math.PI * 2);
        ctx.fill();
        continue;
      }
      if (kind === 'fire') {
        const r = Math.max(2, s * 0.1);
        ctx.fillStyle = 'rgba(255,110,20,0.55)';
        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#ffd56b';
        ctx.beginPath();
        ctx.arc(x, y, r * 0.5, 0, Math.PI * 2);
        ctx.fill();
        continue;
      }
      // Pointing where it flies: along the arc, a fixed length on screen.
      const [px, py] = point(a, Math.max(0, a.p - 0.02)).screen;
      const len = Math.hypot(x - px, y - py) || 1;
      if (kind === 'bullet') {
        const k = (s * 0.35) / len;
        ctx.strokeStyle = 'rgba(255,226,150,0.9)';
        ctx.lineWidth = Math.max(1, s / 40);
        ctx.beginPath();
        ctx.moveTo(x - (x - px) * k, y - (y - py) * k);
        ctx.lineTo(x, y);
        ctx.stroke();
        continue;
      }
      // A bolt is a heavy arrow: longer and thicker.
      const bolt = kind === 'bolt';
      const k = (s * (bolt ? 0.65 : 0.45)) / len;
      ctx.strokeStyle = bolt ? 'rgba(70,48,26,0.95)' : 'rgba(40,30,20,0.9)';
      ctx.lineWidth = Math.max(bolt ? 1.5 : 1, s / (bolt ? 16 : 30));
      ctx.beginPath();
      ctx.moveTo(x - (x - px) * k, y - (y - py) * k);
      ctx.lineTo(x, y);
      ctx.stroke();
    }
    ctx.restore();
  }

  // A projectile as the game draws it, over its shadow. False without its graphic.
  #spriteShot(a, now, t, point) {
    const look = this.sprites?.shot(a.shot?.g);
    if (!look) return false;
    const { frames, shadow, ms } = look;
    const turn = this.#screenTurn(a.x1 - a.x0, a.y1 - a.y0);
    const of = (list) => {
      const row = list[Math.round(turn * list.length) % list.length];
      // An arrow tilts along its arc; a stone spins.
      const p = list.length > 1 && !ms ? Math.min(0.999, a.p) : ms ? ((t + (a.seed ?? 0) * 37) % ms) / ms : 0;
      return row[Math.floor(p * row.length)];
    };
    const under = shadow && of(shadow);
    if (under != null) this.#blit(under, ...this.toScreen(now.x, now.y), null);
    const flown = Math.hypot(now.x - a.x0, now.y - a.y0) / a.shot.v;
    if (a.shot.muzzle && this.q.effects) this.#fx(a.shot.muzzle, flown * 1000, ...point(a, 0).screen, { turn });
    this.#blit(of(frames), ...now.screen, null);
    return true;
  }

  // Which way (dx, dy) on the map points on screen, 0..1 of a turn: 0 = right, then clockwise.
  #screenTurn(dx, dy) {
    const a = Math.atan2((dx + dy) / 2, dx - dy) / (2 * Math.PI);
    return a < 0 ? a + 1 : a;
  }

  // The flash (and, for cannons, the smoke) where a gunpowder shot left, for its first moments.
  #muzzle(a, point, s, cannon) {
    const fade = 1 - a.p / (cannon ? 0.35 : 0.25);
    if (fade <= 0) return;
    const { ctx } = this;
    const [x, y] = point(a, 0).screen;
    if (cannon) {
      ctx.fillStyle = `rgba(170,165,158,${0.45 * fade})`;
      ctx.beginPath();
      ctx.arc(x, y, Math.max(3, s * (0.18 + 0.15 * (1 - fade))), 0, Math.PI * 2);
      ctx.fill();
    }
    if (fade > 0.5) {
      ctx.fillStyle = `rgba(255,190,80,${fade})`;
      ctx.beginPath();
      ctx.arc(x, y, Math.max(1.5, s * (cannon ? 0.1 : 0.05)), 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // Units behind a building show through it as an outline in their player's colour, as in the game
  // (hunters around a boar lured behind the town center, villagers at a mill).
  #drawHidden(state, inView) {
    const s = this.cam.scale;
    const boxes = [];
    for (const it of state.buildings) {
      const { building: b, planned } = it;
      if (planned || it.progress < 1 || b.size < 2 || !inView(b.x, b.y) || this.replay.objectName(b.typeId) === 'Farm') continue;
      const h = b.size / 2;
      const [lx] = this.toScreen(b.x - h, b.y + h);
      const [rx] = this.toScreen(b.x + h, b.y - h);
      const [, by] = this.toScreen(b.x + h, b.y + h);
      const [, ty] = this.toScreen(b.x - h, b.y - h);
      boxes.push({ x0: lx, x1: rx, y0: ty - b.size * s * 1.2, y1: by, depth: b.x + b.y + b.size / 2, it });
    }
    if (!boxes.length) return;
    const behind = [];
    const covering = new Set();
    const fog = this.fog ? this.fogGrid : null;
    for (const u of state.units) {
      if (u.flying || u.fading != null || !inView(u.x, u.y) || !this.#fogShows(fog, u.unit.player, u.x, u.y)) continue;
      const [x, y] = this.toScreen(u.x, u.y);
      const mid = y - s * 0.4;
      const depth = u.x + u.y;
      const over = boxes.filter((bx) => depth < bx.depth && x > bx.x0 && x < bx.x1 && mid > bx.y0 && mid < bx.y1);
      if (!over.length) continue;
      behind.push(u);
      for (const bx of over) covering.add(bx.it);
    }
    if (!behind.length) return;
    const [lines, walls] = this.sprites ? [this.#layer(0), this.#layer(1)] : [];
    if (!lines || !walls) {
      for (const u of behind) this.#drawUnit({ ...u, ghost: 0.45 }, state, true);
      return;
    }
    // Their outlines, kept only where one of those buildings covers them.
    const { ctx } = this;
    this.ctx = walls;
    for (const it of covering) this.#spriteBuilding(it.building, 1, state);
    this.ctx = lines;
    this.outlining = true;
    for (const u of behind) this.#spriteUnit(u, state);
    this.outlining = false;
    this.ctx = ctx;
    lines.setTransform(1, 0, 0, 1, 0, 0);
    lines.globalAlpha = 1;
    lines.globalCompositeOperation = 'destination-in';
    for (let i = 0; i < 2; i++) lines.drawImage(walls.canvas, 0, 0); // twice: hardly any in their shadows
    lines.globalCompositeOperation = 'source-over';
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1;
    ctx.drawImage(lines.canvas, 0, 0);
    ctx.restore();
  }

  // An empty canvas as large as the view, to work on before drawing it. Null out of canvas memory.
  #layer(i) {
    this.layers ??= [];
    const canvas = (this.layers[i] ??= document.createElement('canvas'));
    const { width, height } = this.canvas;
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1;
    ctx.clearRect(0, 0, width, height);
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    return ctx;
  }

  // A gate its player locked: a small padlock over it (the game only says so
  // when it is selected; its look doesn't change).
  #drawLock(b) {
    const { ctx } = this;
    const s = Math.max(4, Math.min(12, this.cam.scale * 0.45));
    const [x, y0] = this.toScreen(b.x, b.y);
    const y = y0 - this.cam.scale * 1.6;
    ctx.save();
    ctx.lineWidth = Math.max(1.2, s * 0.22);
    ctx.strokeStyle = 'rgba(11, 12, 13, 0.85)';
    ctx.fillStyle = '#f3ead8';
    ctx.beginPath();
    ctx.arc(x, y - s * 0.35, s * 0.42, Math.PI, 0);
    ctx.stroke();
    ctx.fillRect(x - s * 0.65, y - s * 0.35, s * 1.3, s);
    ctx.lineWidth = Math.max(1, s * 0.12);
    ctx.strokeRect(x - s * 0.65, y - s * 0.35, s * 1.3, s);
    ctx.fillStyle = 'rgba(11, 12, 13, 0.85)';
    ctx.fillRect(x - s * 0.08, y, s * 0.16, s * 0.35);
    ctx.restore();
  }

  // Like selecting a building in the game: a dashed line to its gather point and a flag.
  #drawRally(b, state) {
    const at = this.replay.rallyAt(b, state.t);
    if (!at) return;
    const { ctx } = this;
    const s = this.cam.scale;
    const color = this.playerColor(b.player);
    const [x0, y0] = this.toScreen(b.x, b.y);
    const [x1, y1] = this.toScreen(at.x, at.y);
    ctx.save();
    ctx.strokeStyle = color;
    ctx.globalAlpha = 0.8;
    ctx.lineWidth = Math.max(1, s / 20);
    ctx.setLineDash([Math.max(3, s / 5), Math.max(3, s / 5)]);
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.lineTo(x1, y1);
    ctx.stroke();
    ctx.setLineDash([]);
    const waving = this.cam.scale >= DETAIL_SCALE && this.sprites?.rally(this.#civ(b.player));
    if (waving) {
      ctx.globalAlpha = 1;
      if (this.#blit(this.#cycle(waving, state.t, 120), x1, y1, this.#spriteColor(b.player))) {
        ctx.restore();
        return;
      }
    }
    // Pole and pennant.
    const h = Math.max(14, s * 1.1);
    ctx.globalAlpha = 1;
    ctx.strokeStyle = '#3b2a1a';
    ctx.lineWidth = Math.max(1.5, s / 16);
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x1, y1 - h);
    ctx.stroke();
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(x1, y1 - h);
    ctx.lineTo(x1 + h * 0.55, y1 - h * 0.8);
    ctx.lineTo(x1, y1 - h * 0.6);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = 'rgba(0,0,0,0.5)';
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.restore();
  }

  // A player's flare: rings closing in on the spot, in their colour.
  #drawFlare(ctx, x, y, radius, { player, p }) {
    ctx.save();
    ctx.strokeStyle = this.playerColor(player);
    for (const phase of [0, 0.5]) {
      const k = 1 - ((p * 5 + phase) % 1);
      ctx.globalAlpha = Math.min(1, 2 * (1 - p)) * (1 - k * 0.4);
      ctx.lineWidth = Math.max(1.5, radius / 10);
      ctx.beginPath();
      ctx.ellipse(x, y, radius * k, (radius * k) / 2, 0, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.restore();
  }

  // Only cliffs have a shape of their own: units walk around them. The rest are
  // plants, and markers the game doesn't show either.
  #drawDecoration(d) {
    if ((this.sprites && this.#spriteResource(d)) || !this.#isCliff(d)) return;
    const { ctx } = this;
    const size = this.replay.game?.solid?.[d.type_id] ?? [2, 2];
    const [w, h] = this.replay.data.map.turned ? [size[1], size[0]] : size;
    const z = this.heightAt(d.x, d.y);
    const ring = (k, up) => [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([i, j]) => this.toScreen(d.x + (i * w * k) / 2, d.y + (j * h * k) / 2, z + up));
    for (const [points, color] of [[ring(1, 0), '#5d5850'], [ring(0.7, 0.5), '#8b857a']]) {
      ctx.fillStyle = color;
      ctx.beginPath();
      points.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
      ctx.closePath();
      ctx.fill();
    }
  }

  #isCliff(o) {
    return /^Cliff/.test(this.replay.objectName(o.type_id));
  }

  #alpha(player, state, k = 1) {
    return (state.resigned.has(player) ? 0.4 : 1) * k;
  }

  // Fallen units lie there a while before they fade; those behind a building show faintly.
  #unitAlpha(u, state) {
    return this.#alpha(u.unit.player, state, u.fading != null ? Math.min(1, u.fading * 2.5) : u.ghost ?? 1);
  }

  #drawResource(r, detail) {
    if (detail && this.sprites && this.#spriteResource(r)) return;
    const { ctx } = this;
    const s = this.cam.scale;
    const [x, y] = this.toScreen(r.x, r.y);
    const n = hash(r.id);
    if (!detail) {
      ctx.fillStyle = RESOURCE_COLORS[r.category] ?? '#fff';
      ctx.fillRect(x - 1, y - 1, 2, 2);
      return;
    }
    if (r.category === 'tree') {
      const hgt = s * (1.5 + n * 0.6);
      const rad = s * (0.42 + n * 0.12);
      ctx.fillStyle = 'rgba(0,0,0,0.25)';
      ctx.beginPath();
      ctx.ellipse(x, y, rad * 0.9, rad * 0.45, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#5a3d22';
      ctx.fillRect(x - s * 0.06, y - hgt * 0.45, s * 0.12, hgt * 0.45);
      ctx.fillStyle = n > 0.5 ? '#24502a' : '#2c5a2c';
      ctx.beginPath();
      ctx.arc(x, y - hgt * 0.62, rad, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.10)';
      ctx.beginPath();
      ctx.arc(x - rad * 0.3, y - hgt * 0.62 - rad * 0.3, rad * 0.45, 0, Math.PI * 2);
      ctx.fill();
      return;
    }
    const color = RESOURCE_COLORS[r.category] ?? '#fff';
    if (r.category === 'berries') {
      ctx.fillStyle = '#2f6b2a';
      ctx.beginPath();
      ctx.ellipse(x, y - s * 0.2, s * 0.45, s * 0.3, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = color;
      for (let i = 0; i < 5; i++) {
        const a = n * 6 + i * 1.3;
        ctx.fillRect(x + Math.cos(a) * s * 0.28 - 1.5, y - s * 0.2 + Math.sin(a) * s * 0.15 - 1.5, 3, 3);
      }
      return;
    }
    // Gold, stone, relic: a small faceted pile.
    const rgb = hexToRgb(color);
    const pw = s * (r.category === 'relic' ? 0.25 : 0.5);
    const ph = s * (r.category === 'relic' ? 0.3 : 0.45);
    ctx.fillStyle = shade(rgb, 0.75);
    ctx.beginPath();
    ctx.moveTo(x - pw, y);
    ctx.lineTo(x, y - ph);
    ctx.lineTo(x, y + pw * 0.35);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = shade(rgb, 1.1);
    ctx.beginPath();
    ctx.moveTo(x + pw, y);
    ctx.lineTo(x, y - ph);
    ctx.lineTo(x, y + pw * 0.35);
    ctx.closePath();
    ctx.fill();
  }

  // A fish leaps now and then, each at its own time.
  #drawFish(r, t) {
    const [x, y] = this.toScreen(r.x, r.y);
    const key = this.sprites?.fish(r.type_id, t, hash(r.id));
    if (key !== undefined) {
      if (key !== null) this.#blit(key, x, y, null);
      return;
    }
    const s = this.cam.scale;
    this.ctx.fillStyle = RESOURCE_COLORS.fish;
    this.ctx.beginPath();
    this.ctx.ellipse(x, y, s * 0.14, s * 0.05, 0, 0, Math.PI * 2);
    this.ctx.fill();
  }

  // A tree already chopped down, lying there until its wood runs out. False without its sprite.
  #drawFelled(r) {
    const keys = this.sprites?.gaia(FELLED[treeKind(this.replay.objectName(r.type_id))]);
    return !!keys?.length && this.#blit(keys[Math.floor(hash(r.id) * keys.length)], ...this.toScreen(r.x, r.y), null);
  }

  // A felled tree leaves a stump.
  #drawStump(r) {
    const { ctx } = this;
    const s = this.cam.scale;
    const [x, y] = this.toScreen(r.x, r.y);
    const keys = this.sprites?.gaia(STUMP[treeKind(this.replay.objectName(r.type_id))]);
    if (keys?.length && this.#blit(keys[Math.floor(hash(r.id) * keys.length)], x, y, null)) return;
    ctx.fillStyle = '#4a321c';
    ctx.beginPath();
    ctx.ellipse(x, y - s * 0.06, s * 0.12, s * 0.07, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#b08a5a';
    ctx.beginPath();
    ctx.ellipse(x, y - s * 0.1, s * 0.1, s * 0.05, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  // Three looks: planned (a foundation nobody started: dashed outline and a
  // ghost of the building), under construction (faded, more solid as it rises)
  // and finished.
  #drawBuilding(b, progress, state, planned = false) {
    if (planned) this.#foundation(b, state);
    if (this.sprites && this.cam.scale >= DETAIL_SCALE && this.#spriteBuilding(b, progress, state, planned)) return;
    if (planned) return;
    const { ctx } = this;
    const s = this.cam.scale;
    const half = b.size / 2;
    const wall = b.size <= 1;
    const z = this.heightAt(b.x, b.y);
    const body = (wall ? 0.7 : 0.5 + b.size * 0.3) * Math.max(0.08, progress);
    const roof = wall || progress < 1 ? 0 : b.size * 0.28;
    const rgb = hexToRgb(this.playerColor(b.player));
    const P = (x, y, up = 0) => this.toScreen(x, y, z + up);
    const top = P(b.x - half, b.y - half);
    const right = P(b.x + half, b.y - half);
    const bottom = P(b.x + half, b.y + half);
    const left = P(b.x - half, b.y + half);
    const lift = body * s;
    const poly = (pts, fill, stroke = ctx.strokeStyle) => {
      ctx.fillStyle = fill;
      ctx.strokeStyle = stroke;
      ctx.beginPath();
      ctx.moveTo(pts[0][0], pts[0][1]);
      for (const p of pts.slice(1)) ctx.lineTo(p[0], p[1]);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    };
    const up = ([x, y], dy) => [x, y - dy];

    ctx.globalAlpha = this.#alpha(b.player, state);
    ctx.strokeStyle = 'rgba(0,0,0,0.55)';
    ctx.lineWidth = Math.max(1, s / 24);

    if (this.replay.objectName(b.typeId) === 'Farm') {
      // Farms are flat plots over the ground's slopes. As in the game, only pointing at them
      // (or their farmer) tells whose they are.
      const soil = this.#groundFill(progress < 1 ? FARM_STAGES[Math.min(2, Math.floor(progress * 3))] : FARM_TERRAIN);
      const edge = this.#plot(b);
      ctx.strokeStyle = 'rgba(60,40,20,0.5)';
      ctx.lineWidth = 1;
      poly(edge, soil ?? (progress < 1 ? '#8a6a3c' : '#9c7a3c'));
      if (!soil) {
        // Furrows, without the game's texture.
        ctx.strokeStyle = 'rgba(60,40,20,0.35)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        for (let i = 1; i < 4; i++) {
          ctx.moveTo(top[0] + ((left[0] - top[0]) * i) / 4, top[1] + ((left[1] - top[1]) * i) / 4);
          ctx.lineTo(right[0] + ((bottom[0] - right[0]) * i) / 4, right[1] + ((bottom[1] - right[1]) * i) / 4);
        }
        ctx.stroke();
      }
      if (!soil) {
        ctx.globalAlpha *= 0.55;
        poly(edge, 'transparent', this.playerColor(b.player));
      }
      ctx.globalAlpha = 1;
      return;
    }

    if (progress < 1) {
      // Foundation outline on the ground.
      ctx.setLineDash([Math.max(2, s / 4), Math.max(2, s / 4)]);
      poly([top, right, bottom, left], 'rgba(255,255,255,0.08)');
      ctx.setLineDash([]);
    }
    poly([left, bottom, up(bottom, lift), up(left, lift)], shade(rgb, 0.8)); // front-left wall
    poly([bottom, right, up(right, lift), up(bottom, lift)], shade(rgb, 0.6)); // front-right wall
    const t2 = up(top, lift);
    const r2 = up(right, lift);
    const b2 = up(bottom, lift);
    const l2 = up(left, lift);
    if (roof > 0) {
      const apex = up(P(b.x, b.y), lift + roof * s);
      poly([l2, b2, apex], shade(rgb, 0.95));
      poly([b2, r2, apex], shade(rgb, 0.7));
      poly([t2, l2, apex], shade(rgb, 1.15));
      poly([r2, t2, apex], shade(rgb, 0.85));
    } else {
      poly([t2, r2, b2, l2], shade(rgb, 1.1));
    }
    ctx.globalAlpha = 1;
  }

  // A ground texture of the game, laid on the ground in screen space (null if not loaded).
  #groundFill(terrainId) {
    const tex = this.textures?.get(terrainId);
    if (!tex) return null;
    let pattern = this.groundPatterns.get(terrainId);
    if (!pattern) {
      pattern = this.ctx.createPattern(this.#scaledTexture(tex, 32), 'repeat');
      this.groundPatterns.set(terrainId, pattern);
    }
    const s = this.cam.scale;
    const { w, h } = this.view;
    const a = s / 32;
    pattern.setTransform(new DOMMatrix([a, a / 2, -a, a / 2, w / 2 - this.cam.u * s, h / 2 - this.cam.v * s]));
    return pattern;
  }

  // Screen points around a building's footprint, tile by tile so it follows the slopes.
  #plot(b) {
    const h = b.size / 2;
    const n = Math.max(1, Math.round(b.size));
    const points = [];
    for (const [x, y, dx, dy] of [[-h, -h, 1, 0], [h, -h, 0, 1], [h, h, -1, 0], [-h, h, 0, -1]]) {
      for (let i = 0; i < n; i++) points.push(this.toScreen(b.x + x + (dx * i * b.size) / n, b.y + y + (dy * i * b.size) / n));
    }
    return points;
  }

  // A damaged building burns, more the fewer hit points it has left.
  #drawFire(b, health, t) {
    const level = this.q.effects ? fireLevel(health) : 0;
    if (!level || NO_FIRE.test(this.replay.objectName(b.typeId))) return;
    const { ctx } = this;
    const s = this.cam.scale;
    const [x, y] = this.toScreen(b.x, b.y);
    const seed = b.id ?? b.x * 131 + b.y;
    const civ = this.#civ(b.player);
    const spots = civ != null && this.sprites?.fires(civ, b.drawAs ?? b.typeId, this.replay.ageAt(b.player, t), level);
    if (spots?.length) {
      ctx.globalAlpha = 1;
      const lit = spots.map(([name, ox, oy], i) => this.#fx(name, t + hash(seed + i * 31) * 3000, x, y, { ox, oy }));
      if (lit.some(Boolean)) return;
    }
    const high = Math.min(Number.isFinite(this.top) ? y - this.top : b.size * s, b.size * s * 1.3);
    for (let i = 0; i < (b.size > 2 ? level * 2 - 1 : level); i++) {
      const fx = x + (hash(seed * 7 + i * 31) - 0.5) * b.size * s * 0.9;
      const fy = y - high * (0.12 + 0.45 * hash(seed * 13 + i * 17));
      const size = s * (0.45 + level * 0.18) * (b.size > 1 ? 1 : 0.7);
      drawSmoke(ctx, fx, fy - size * 0.5, size * 0.75, t, seed + i, 0.4 + level * 0.2);
      drawFlames(ctx, fx, fy, size, t, seed + i);
    }
    ctx.globalAlpha = 1;
  }

  // What a deleted building leaves: the game's rubble, or a low heap of stones.
  #drawRuin(b, state) {
    const soil = this.replay.objectName(b.typeId) === 'Farm' && this.#groundFill(DEAD_FARM_TERRAIN);
    if (soil) {
      this.ctx.fillStyle = soil;
      this.ctx.beginPath();
      this.#plot(b).forEach(([x, y], i) => (i ? this.ctx.lineTo(x, y) : this.ctx.moveTo(x, y)));
      this.ctx.closePath();
      this.ctx.fill();
      return;
    }
    if (this.sprites && this.q.rubble && this.cam.scale >= DETAIL_SCALE) {
      const civ = this.#civ(b.player);
      const key = civ != null && this.sprites.rubble(civ, b.drawAs ?? b.typeId, this.replay.ageAt(b.player, state.t));
      if (key != null) {
        if (!this.sprites.frame(key)) return; // atlas still loading
        const [sx, sy] = this.toScreen(b.x, b.y);
        this.#blit(key, sx, sy, null);
        return;
      }
    }
    const { ctx } = this;
    const s = this.cam.scale;
    const half = b.size / 2;
    const pts = [[b.x - half, b.y - half], [b.x + half, b.y - half], [b.x + half, b.y + half], [b.x - half, b.y + half]]
      .map(([x, y]) => this.toScreen(x, y));
    ctx.fillStyle = 'rgba(70,60,50,0.55)';
    ctx.beginPath();
    pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.closePath();
    ctx.fill();
    if (s < DETAIL_SCALE) return;
    ctx.fillStyle = '#7a6d5e';
    for (let i = 0; i < 4 * b.size; i++) {
      const [x, y] = this.toScreen(b.x - half + hash(i * 7 + b.x * 31) * b.size, b.y - half + hash(i * 13 + b.y * 17) * b.size);
      ctx.fillRect(x - s * 0.08, y - s * 0.06, s * 0.16, s * 0.12);
    }
  }

  // Shape of a wall tile from the walls of the same player around it (this frame).
  // Palisades join palisades (and their gates); stone and fortified walls, each other.
  #wallKind(b) {
    return /Palisade/.test(this.replay.objectName(b.typeId)) ? 'p' : 's';
  }

  #wallShape(b, state) {
    if (!this.walls) {
      this.walls = new Set();
      for (const it of state.buildings) {
        const w = it.building;
        const x = Math.round(w.x);
        const y = Math.round(w.y);
        const kind = `${w.player}${this.#wallKind(w)}`;
        if (w.size <= 1) this.walls.add(`${kind}:${x},${y}`);
        else if (/Gate/.test(this.replay.objectName(w.typeId))) {
          // A gate joins the wall on either side of it, along whichever line it is on.
          const r = Math.ceil(w.size / 2);
          for (let k = -r; k <= r; k++) {
            for (const [dx, dy] of [[k, 0], [0, k], [k, k], [k, -k]]) this.walls.add(`${kind}:${x + dx},${y + dy}`);
          }
        }
      }
    }
    const x = Math.round(b.x);
    const y = Math.round(b.y);
    const kind = `${b.player}${this.#wallKind(b)}`;
    const has = (dx, dy) => this.walls.has(`${kind}:${x + dx},${y + dy}`);
    const px = has(1, 0);
    const nx = has(-1, 0);
    const py = has(0, 1);
    const ny = has(0, -1);
    // As in the game: a run between two pieces is wall; where it ends, turns
    // or stands alone there is a post (the pillar). On a stepped line the
    // axis wins, so it reads as one run instead of a row of posts.
    if (px && nx && !py && !ny) return WALL_SHAPE.x;
    if (py && ny && !px && !nx) return WALL_SHAPE.y;
    if (px || nx || py || ny) {
      const diagonal = has(1, -1) || has(-1, 1) || has(1, 1) || has(-1, -1);
      if ((px || nx) && !(py || ny) && diagonal) return WALL_SHAPE.x;
      if ((py || ny) && !(px || nx) && diagonal) return WALL_SHAPE.y;
      return WALL_SHAPE.pillar;
    }
    const h1 = has(1, -1);
    const h2 = has(-1, 1);
    const v1 = has(1, 1);
    const v2 = has(-1, -1);
    if (h1 && h2 && !v1 && !v2) return WALL_SHAPE.horizontal;
    if (v1 && v2 && !h1 && !h2) return WALL_SHAPE.vertical;
    return WALL_SHAPE.pillar;
  }

  #drawPath(u, state) {
    const { ctx } = this;
    const [x1, y1] = this.toScreen(u.x, u.y);
    const [x2, y2] = this.toScreen(u.target.x, u.target.y);
    ctx.globalAlpha = 0.45 * this.#alpha(u.unit.player, state);
    ctx.strokeStyle = this.playerColor(u.unit.player);
    ctx.lineWidth = 1;
    ctx.setLineDash([4, 4]);
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.globalAlpha = 1;
  }

  // A fallen unit drops to one side and stays there; machines and ships sink into the ground
  // or the water. The death animations are not in our sprites.
  #drawUnit(u, state, detail) {
    if (u.fading == null) {
      // A trebuchet (un)packing: one look turns into the other half way through (the
      // game's own animation is not in our sprites).
      const k = u.setup && detail ? Math.min(1, Math.max(0, (u.setup.p - 0.5) / SETUP_FADE + 0.5)) : 1;
      if (k < 1) this.#drawStanding({ ...u, typeId: u.setup.from, ghost: (u.ghost ?? 1) * Math.min(1, 2 - 2 * k) }, state, detail);
      if (k > 0) this.#drawStanding(k < 1 ? { ...u, typeId: u.setup.to, ghost: (u.ghost ?? 1) * Math.min(1, 2 * k) } : u, state, detail);
      return;
    }
    const lying = (1 - u.fading) * FALLEN_MS;
    if (!detail) {
      if (lying < DOT_FALLEN_MS) this.#drawStanding(u, state, detail);
      return;
    }
    if (this.#spriteFallen(u, state, lying) || lying >= PLAIN_FALLEN_MS) return;
    u = { ...u, fading: 1 - lying / PLAIN_FALLEN_MS };
    const { ctx } = this;
    const [x, y] = this.toScreen(u.x, u.y);
    const p = Math.min(1, lying / DROP_MS);
    const typeId = u.typeId ?? u.unit.typeId;
    ctx.save();
    if (this.replay.isShip(typeId) || MACHINES.has(this.replay.game?.units?.[typeId]?.class)) {
      const s = this.cam.scale;
      ctx.beginPath();
      ctx.rect(x - s * 4, y - s * 6, s * 8, s * 6.4);
      ctx.clip();
      ctx.translate(0, (1 - u.fading) * s * 1.6);
    } else {
      const side = hash(u.unit.id ?? u.unit.spawnT) < 0.5 ? -1 : 1;
      ctx.translate(x, y);
      ctx.scale(1, 1 - 0.35 * p); // seen from above, a body lying down is flatter
      ctx.rotate(side * p * p * 1.45);
      ctx.translate(-x, -y);
    }
    this.#drawStanding(u, state, detail);
    ctx.restore();
  }

  // The game's own fall, then the body sinking into the ground. False without those graphics.
  #spriteFallen(u, state, lying) {
    const set = u.unit.player > 0 && this.sprites?.unit(this.#civ(u.unit.player), u.typeId ?? 83);
    if (!set?.fall) return false;
    const [x, y] = this.toScreen(u.x, u.y);
    const color = this.#spriteColor(u.unit.player);
    const angleOf = (list) => list[this.#angleIndex(u.unit, { t: u.unit.removedAt, dir: u.dir }, list.length)];
    const moving = this.q.jobs || !set.body; // low quality: straight to the body, one page less
    let keys = null;
    if (moving && lying < set.fallMs) {
      const frames = angleOf(set.fall);
      keys = frames[Math.min(frames.length - 1, Math.floor((lying / set.fallMs) * frames.length))];
    } else if (set.body) {
      const p = lying / FALLEN_MS;
      keys = angleOf(set.body)[BODY_STEPS.filter((step) => p >= step).length];
    } else if (!this.replay.isShip(u.typeId)) keys = angleOf(set.fall).at(-1);
    if (keys == null) return true; // a ship that went down
    this.ctx.globalAlpha = this.#alpha(u.unit.player, state, Math.min(1, u.fading * 4));
    this.#blit(keys, x, y, color);
    this.ctx.globalAlpha = 1;
    return true;
  }

  #drawBird(u, t) {
    const flapping = this.sprites?.bird(u.typeId);
    const keys = flapping?.frames ?? this.sprites?.gaia(u.typeId);
    if (!keys?.length) return;
    const { ctx } = this;
    const s = this.cam.scale;
    const [gx, gy] = this.toScreen(u.x, u.y);
    ctx.fillStyle = 'rgba(0,0,0,0.16)';
    ctx.beginPath();
    ctx.ellipse(gx - s * 0.6, gy + s * 0.2, s * 0.22, s * 0.08, 0, 0, Math.PI * 2);
    ctx.fill();
    const at = keys[this.#angleIndex(u.unit, u, keys.length)];
    this.#blit(flapping ? this.#cycle(at, t, flapping.ms / at.length, u.unit.id) : at, gx, gy - BIRD_HEIGHT * s, null);
  }

  #drawStanding(u, state, detail) {
    if (detail && this.sprites && this.#spriteUnit(u, state)) return;
    const { ctx } = this;
    const s = this.cam.scale;
    const [x, y] = this.toScreen(u.x, u.y);
    const gaia = u.unit.player === 0;
    const color = this.playerColor(u.unit.player);
    ctx.globalAlpha = this.#unitAlpha(u, state);
    if (!detail) {
      const r = gaia ? 1.5 : 2.5;
      ctx.fillStyle = color;
      ctx.fillRect(x - r, y - r, r * 2, r * 2);
      ctx.globalAlpha = 1;
      return;
    }
    ctx.fillStyle = 'rgba(0,0,0,0.3)';
    ctx.beginPath();
    ctx.ellipse(x, y, s * 0.3, s * 0.15, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = u.unit.approx ? 'rgba(255,255,255,0.8)' : 'rgba(0,0,0,0.7)';
    ctx.lineWidth = Math.max(1, s / 32);
    if (gaia) {
      // Animal: horizontal body and a head.
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.ellipse(x, y - s * 0.22, s * 0.3, s * 0.17, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(x + s * 0.28, y - s * 0.32, s * 0.1, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = 1;
      return;
    }
    if (this.replay.isShip(u.typeId ?? u.unit.typeId)) {
      // Ship: hull and sail.
      ctx.fillStyle = '#6b4a2b';
      ctx.beginPath();
      ctx.moveTo(x - s * 0.6, y - s * 0.3);
      ctx.lineTo(x + s * 0.6, y - s * 0.3);
      ctx.lineTo(x + s * 0.35, y + s * 0.05);
      ctx.lineTo(x - s * 0.35, y + s * 0.05);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.moveTo(x, y - s * 1.2);
      ctx.lineTo(x + s * 0.4, y - s * 0.4);
      ctx.lineTo(x, y - s * 0.4);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.globalAlpha = 1;
      return;
    }
    // Person: body and head.
    const hgt = s * 0.85;
    const bw = s * 0.32;
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.roundRect(x - bw / 2, y - hgt, bw, hgt * 0.75, bw / 3);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#e2c49b';
    ctx.beginPath();
    ctx.arc(x, y - hgt - s * 0.08, s * 0.13, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.globalAlpha = 1;
  }

  // ---------- sprites ----------

  // Draws one atlas frame with its anchor on screen point (sx, sy).
  // (ox, oy): extra offset in sprite pixels, used by sub-graphics such as walls.
  #blit(key, sx, sy, color, ox = 0, oy = 0) {
    const f = this.sprites.frame(key);
    if (!f) return false;
    const k = (2 * this.cam.scale) / this.sprites.tilePx;
    const x = sx + (ox - f.ax) * k;
    const y = sy + (oy - f.ay) * k;
    const w = f.w * k;
    const h = f.h * k;
    if (this.outlining) {
      const line = color && this.sprites.outline(f, key, color);
      if (line) this.ctx.drawImage(line, x, y, w, h);
      return true;
    }
    this.ctx.drawImage(f.image, f.sx, f.sy, f.sw, f.sh, x, y, w, h);
    this.top = Math.min(this.top ?? Infinity, y); // for its health bar (#queueBar)
    const tint = f.mask && color ? this.sprites.tint(f, key, color) : null;
    if (tint) this.ctx.drawImage(tint, x, y, w, h);
    return true;
  }

  // Animation frame at time t (`period` ms per frame); lower qualities skip frames.
  // `seed`: each unit at its own moment of it, or crowds would march and chop in step.
  #cycle(frames, t, period, seed = 0) {
    t += (seed % 97) * 53;
    const step = Math.min(this.q.frameStep, frames.length);
    const count = Math.ceil(frames.length / step);
    return frames[(Math.floor(t / (period * step)) % count) * step];
  }

  #civ(player) {
    return this.replay.playerByNumber.get(player)?.civilization_id;
  }

  // Dashed footprint in the player's colour, like a foundation in the game.
  #foundation(b, state) {
    const { ctx } = this;
    const s = this.cam.scale;
    const half = b.size / 2;
    const z = this.heightAt(b.x, b.y);
    const pts = [[b.x - half, b.y - half], [b.x + half, b.y - half], [b.x + half, b.y + half], [b.x - half, b.y + half]]
      .map(([x, y]) => this.toScreen(x, y, z));
    ctx.globalAlpha = this.#alpha(b.player, state) * 0.85;
    ctx.fillStyle = 'rgba(255,255,255,0.1)';
    ctx.strokeStyle = this.playerColor(b.player);
    ctx.lineWidth = Math.max(1, s / 20);
    ctx.setLineDash([Math.max(2, s / 5), Math.max(2, s / 6)]);
    ctx.beginPath();
    pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.globalAlpha = 1;
  }

  #spriteBuilding(b, progress, state, planned = false) {
    const civ = this.#civ(b.player);
    const parts = civ != null && this.sprites.building(civ, b.drawAs ?? b.typeId, this.replay.ageAt(b.player, state.t));
    if (!parts) return false;
    // The sprite exists but its atlas is still downloading: draw nothing rather
    // than a placeholder box that would flash and look broken.
    // Wall parts carry one key per shape, houses one per look.
    const several = parts.some(([key]) => Array.isArray(key));
    const shape = !several ? 0 : b.typeId === HOUSE ? b.variant ?? Math.floor(hash(b.x * 1000 + b.y) * 3) : this.#wallShape(b, state);
    const keyOf = (key) => (Array.isArray(key) ? key[shape] ?? key[0] : key);
    const color = this.#spriteColor(b.player);
    const stages = !planned && progress < 1 && this.sprites.site(civ, b.drawAs ?? b.typeId);
    if (stages) {
      // The game shows its stages of the works until the building is done.
      const [x, y] = this.toScreen(b.x, b.y);
      this.ctx.globalAlpha = this.#alpha(b.player, state);
      this.#blit(keyOf(stages[Math.min(stages.length - 1, Math.floor(progress * stages.length))]), x, y, color);
      this.ctx.globalAlpha = 1;
      return true;
    }
    if (parts.some(([key]) => !this.sprites.frame(keyOf(key)))) return true;
    const door = !planned && /Gate/.test(this.replay.objectName(b.typeId)) && this.sprites.openGate(civ, b.drawAs ?? b.typeId);
    const open = door && this.sprites.frame(door) && this.replay.gateOpen(b, state);
    // Planned, a ghost of the finished building; going up, it rises from the ground.
    const rising = !planned && progress < 1;
    const snow = this.#onSnow(b) ? this.sprites.snow(civ, b.drawAs ?? b.typeId, 4) : null;
    if (snow != null && !planned && !rising) this.#blit(snow, ...this.toScreen(b.x, b.y), null);
    if (rising) this.#buildingSite(b, parts.map(([key, dx, dy, ox = 0, oy = 0]) => [keyOf(key), dx, dy, ox, oy]), progress, state);
    this.ctx.globalAlpha = this.#alpha(b.player, state) * (planned ? 0.2 : 1);
    for (const [key, dx, dy, ox = 0, oy = 0] of parts) {
      // Annex offsets (town center parts) are in game tiles; the engine's map is
      // turned (see orientation.js), so game (dx, dy) is (dy, -dx) here.
      const [sx, sy] = this.toScreen(b.x + dy, b.y - dx);
      this.#blit(open && !ox && !oy ? door : keyOf(key), sx, sy, color, ox, oy);
    }
    if (rising) {
      this.ctx.restore();
      this.#scaffold(b, progress);
      this.top = Infinity; // its health bar over the site, not over a roof still to come
    } else if (!planned) this.#drawFlags(b, state.t);
    this.ctx.globalAlpha = 1;
    return true;
  }

  // Whether the ground under a building is snow.
  #onSnow(b) {
    const { terrain } = this.replay.data.map;
    const id = terrain[Math.min(this.size - 1, Math.floor(b.y)) * this.size + Math.min(this.size - 1, Math.floor(b.x))];
    return /^(Snow|Dirt, Snow|Grass, Snow)/.test(this.replay.legend.terrain?.[id]?.name ?? '');
  }

  // Bare earth under a building going up; then clips to the part of it built so far
  // (until ctx.restore()). For what has no stages of its own in the sprites.
  #buildingSite(b, parts, progress, state) {
    const { ctx } = this;
    const k = (2 * this.cam.scale) / this.sprites.tilePx;
    const plot = this.#plot(b);
    ctx.save();
    ctx.globalAlpha = this.#alpha(b.player, state) * 0.85;
    ctx.fillStyle = this.#groundFill(SITE_TERRAIN) ?? '#8a6a3c';
    ctx.beginPath();
    plot.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.closePath();
    ctx.fill();
    let top = Infinity;
    for (const [key, dx, dy, , oy] of parts) {
      top = Math.min(top, this.toScreen(b.x + dy, b.y - dx)[1] + (oy - this.sprites.frame(key).ay) * k);
    }
    // Cut level with the ground, not across the screen: what is inside a box as high as
    // the walls are by now, a little wider than the plot for what sticks out of it.
    const h = (b.size / 2) * 1.12;
    const corner = (x, y) => this.toScreen(b.x + x, b.y + y);
    const [west, south, east, north] = [corner(-h, h), corner(h, h), corner(h, -h), corner(-h, -h)];
    const rise = (north[1] - top + this.cam.scale) * (0.08 + progress * 0.92);
    ctx.beginPath();
    ctx.moveTo(west[0], west[1]);
    ctx.lineTo(south[0], south[1] + this.cam.scale * 0.3);
    ctx.lineTo(east[0], east[1]);
    ctx.lineTo(east[0], east[1] - rise);
    ctx.lineTo(north[0], north[1] - rise);
    ctx.lineTo(west[0], west[1] - rise);
    ctx.closePath();
    ctx.clip();
  }

  // Poles and planks around what is built so far.
  #scaffold(b, progress) {
    if (b.size < 2) return;
    const { ctx } = this;
    const s = this.cam.scale;
    const h = b.size / 2 - 0.1;
    const corners = [[-h, h], [h, h], [h, -h]].map(([x, y]) => this.toScreen(b.x + x, b.y + y));
    const rise = Math.min(b.size * 0.75, 0.6 + progress * b.size * 0.75) * s;
    const line = (x0, y0, x1, y1) => {
      ctx.moveTo(x0, y0);
      ctx.lineTo(x1, y1);
    };
    ctx.lineCap = 'round';
    for (const [color, width] of [['rgba(40,26,12,0.9)', Math.max(2, s / 12)], ['#9a7442', Math.max(1, s / 22)]]) {
      ctx.strokeStyle = color;
      ctx.lineWidth = width;
      ctx.beginPath();
      corners.forEach(([x, y], i) => {
        line(x, y, x, y - rise);
        const next = corners[i + 1];
        if (!next) return;
        const mx = (x + next[0]) / 2;
        const my = (y + next[1]) / 2;
        line(mx, my, mx, my - rise);
        for (const k of [0.45, 0.85]) line(x, y - rise * k, next[0], next[1] - rise * k);
      });
      ctx.stroke();
    }
    ctx.lineCap = 'butt';
  }

  // Screen direction as one of `count` angles like the game's sprites: 0 = facing right, turning clockwise.
  // `u.dir` (a walk to drop off a load) wins over the unit's path.
  #angleIndex(unit, u, count) {
    const seg = unit.segmentAt(u.t ?? 0);
    const mx = u.dir ? u.dir.dx : seg.x1 - seg.x0;
    const my = u.dir ? u.dir.dy : seg.y1 - seg.y0;
    const dx = mx - my;
    const dy = (mx + my) / 2;
    if (Math.abs(dx) + Math.abs(dy) > 1e-3) {
      const a = Math.atan2(dy, dx); // screen y grows downward, so this turns clockwise
      const idx = ((Math.round((a / (2 * Math.PI)) * count) % count) + count) % count;
      this.facing.set(unit, idx / count);
    }
    // Until it first moves, where the map had it facing.
    return Math.round((this.facing.get(unit) ?? (unit.variant ?? 0) / MAP_ANGLES) * count) % count;
  }

  #spriteUnit(u, state) {
    const unit = u.unit;
    let typeId = u.typeId ?? unit.typeId; // upgrades (Knight -> Cavalier) change it over time
    if (typeId === CART_EMPTY && u.loaded) typeId = CART_FULL;
    const withRelic = u.relic && this.sprites.unit(this.#civ(unit.player), RELIC_MONK);
    if (withRelic) typeId = RELIC_MONK;
    const color = unit.player > 0 ? this.#spriteColor(unit.player) : null;
    const [sx, sy] = this.toScreen(u.x, u.y);
    this.ctx.globalAlpha = this.#unitAlpha(u, state);
    const at = u.fading == null ? state.t : unit.removedAt; // the fallen keep facing the same way
    const seed = unit.id ?? unit.spawnT;
    let ok = false;
    if (unit.player === 0) {
      ok = this.#spriteAnimal(u, typeId, state.t, at, sx, sy, GAIA_TINT);
    } else {
      const civ = this.#civ(unit.player);
      const job = this.q.jobs && u.fading == null && this.#villagerJob(unit, state.t);
      if (job) {
        // With a load on the way to the drop site (builders carry nothing); a
        // hunter shoots the animal until it is down, then cuts it up.
        const shooting = !u.moving && job.attack && this.replay.shootsPreyAt?.(unit, state.t);
        const anim = u.loaded && job.carry ? job.carry : u.moving ? job.walk : shooting ? job.attack : job.task;
        if (anim) {
          const frames = anim[this.#angleIndex(unit, { t: at, dir: u.dir }, anim.length)];
          const lasts = u.moving ? VILLAGER_WALK_MS : JOB_MS[unit.activityAt(state.t)] ?? JOB_MS.tree;
          ok = this.#blit(this.#cycle(frames, state.t, lasts / frames.length, seed), sx, sy, color);
          this.ctx.globalAlpha = 1;
          if (ok) return true;
        }
      }
      // Herdables a player took (sheep, turkeys...) keep their animal sprite, in the player's colour.
      if (typeId != null && !this.sprites.unit(civ, typeId) && this.#animalLook(unit, typeId, state.t)?.length) {
        ok = this.#spriteAnimal(u, typeId, state.t, at, sx, sy, color);
        this.ctx.globalAlpha = 1;
        return ok;
      }
      const unitClass = this.replay.game?.units?.[typeId]?.class;
      const set = this.sprites.unit(civ, typeId ?? 83)
        ?? this.sprites.unit(civ, CLASS_STAND_IN[unitClass] ?? 74)
        ?? this.sprites.unit(civ, 83);
      if (set) {
        // Fighting, it faces its enemy, strikes and waits for its next blow.
        const swing = !u.moving && u.fading == null && unit.activityAt(state.t) === 'attack' ? this.replay.swingAt?.(unit, state.t) : null;
        const dir = u.dir ?? swing?.dir;
        if (u.moving && u.fading == null) this.#drawWake(u, typeId, dir, state.t);
        if (set.sails) {
          ok = this.#spriteShip(set, this.#angleIndex(unit, { t: at, dir }, set.idle.length), sx, sy, color);
        } else if (u.moving && set.walk) {
          const frames = set.walk[this.#angleIndex(unit, { t: at, dir: u.dir }, set.walk.length)];
          ok = this.#blit(this.#cycle(frames, state.t, (this.replay.game?.units?.[typeId]?.walk || WALK_MS) / frames.length, seed), sx, sy, color);
        } else if (this.q.jobs && set.attack && swing && (!set.idle || swing.ms < (this.replay.game?.units?.[typeId]?.blow || BLOW_MS))) {
          const frames = set.attack[this.#angleIndex(unit, { t: at, dir }, set.attack.length)];
          const count = Math.ceil(frames.length / this.q.frameStep);
          const i = Math.floor((swing.ms / (this.replay.game?.units?.[typeId]?.blow || BLOW_MS)) * count);
          ok = this.#blit(frames[Math.min(count - 1, i) * this.q.frameStep], sx, sy, color);
        } else if (set.idle) {
          ok = this.#blit(set.idle[this.#angleIndex(unit, { t: at, dir }, set.idle.length)], sx, sy, color);
        }
      }
    }
    this.ctx.globalAlpha = 1;
    return ok;
  }

  // The foam a ship leaves where it has just been.
  #drawWake(u, typeId, dir, t) {
    if (!this.q.effects || this.outlining || !this.replay.isShip(typeId)) return;
    const { ctx } = this;
    const type = this.replay.game?.units?.[typeId];
    const seg = u.unit.segmentAt(t);
    const dx = dir ? dir.dx : seg.x1 - seg.x0;
    const dy = dir ? dir.dy : seg.y1 - seg.y0;
    const far = Math.hypot(dx, dy);
    if (!far) return;
    const size = (type?.r ?? 0) > 0.45 ? 'large' : (type?.r ?? 0) > 0.3 ? 'medium' : 'small';
    const turn = this.#screenTurn(dx, dy);
    const alpha = ctx.globalAlpha;
    for (let age = WAKE_MS - (WAKE_MS - (t % WAKE_STEP_MS)) % WAKE_STEP_MS - WAKE_STEP_MS; age >= 0; age -= WAKE_STEP_MS) {
      const back = ((type?.speed ?? 1) * age) / 1000 / far;
      const at = this.toScreen(u.x - dx * back, u.y - dy * back);
      ctx.globalAlpha = alpha * (1 - age / WAKE_MS);
      this.#fx(`wake_back_${size}`, age, ...at, { turn });
      if (age < WAKE_STEP_MS) this.#fx(`wake_front_${size}`, age, ...at, { turn });
    }
    ctx.globalAlpha = alpha;
  }

  // A hull, then its sails in the game's order (each only shows at some of the angles).
  #spriteShip(set, angle, sx, sy, color) {
    if (!this.#blit(set.idle[angle], sx, sy, color)) return false;
    set.sails.forEach((keys, i) => {
      if (keys[angle] != null) this.#blit(keys[angle], sx, sy, color, ...set.sailAt[i]);
    });
    return true;
  }

  // An animal walking or grazing, as in the game, while it is alive; else (or
  // without those cycles) its still sprite or its carcass.
  #spriteAnimal(u, typeId, t, at, sx, sy, color) {
    const unit = u.unit;
    const motion = u.fading == null && !(unit.killedAt <= t) ? this.sprites.animal(typeId) : null;
    const cycle = motion && (u.moving ? motion.walk : motion.idle);
    if (cycle) {
      const frames = cycle.frames[this.#angleIndex(unit, { t: at, dir: u.dir }, cycle.frames.length)];
      if (this.#blit(this.#cycle(frames, t, cycle.ms / frames.length, unit.id ?? unit.spawnT), sx, sy, color)) return true;
    }
    const keys = this.#animalLook(unit, typeId, t);
    return !!keys?.length && this.#blit(keys[this.#angleIndex(unit, { t: at, dir: u.dir }, keys.length)], sx, sy, color);
  }

  // An animal's sprite: its carcass once hunters or shepherds brought it down.
  #animalLook(unit, typeId, t) {
    const dead = unit.killedAt <= t ? this.replay.carcassOf?.(typeId) : null;
    return (dead != null && this.sprites.gaia(dead)) || this.sprites.gaia(typeId);
  }

  #villagerJob(unit, t) {
    if (unit.typeId != null && !VILLAGER_TYPES.has(unit.typeId)) return null;
    const kind = unit.activityAt(t);
    const role = kind && VILLAGER_JOBS[kind];
    return role ? this.sprites.villager(unit.typeId === 293 ? 'female' : 'male', role) : null;
  }

  #spriteResource(r) {
    const keys = this.sprites.gaia(r.type_id);
    if (!keys?.length) return false;
    const [sx, sy] = this.toScreen(r.x, r.y);
    // Its own look, as in the match; replays parsed before December 2026 don't say which.
    return this.#blit(keys[r.variant] ?? keys[Math.floor(hash(r.id) * keys.length)], sx, sy, null);
  }

  // ---------- minimap ----------

  /** Draws the whole map, units and the current view into another canvas. */
  drawMinimap(canvas, state) {
    const ctx = canvas.getContext('2d');
    const dpr = window.devicePixelRatio || 1;
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    if (canvas.width !== Math.round(w * dpr)) {
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    const m = this.#minimapScale(w, h);
    ctx.imageSmoothingEnabled = true;
    if (this.minimapMode === 'none') {
      // Only the map's outline, dark: units and buildings stand out.
      ctx.fillStyle = '#26221d';
      ctx.beginPath();
      for (const [x, y] of [[0, 0], [this.size, 0], [this.size, this.size], [0, this.size]]) {
        const [u, v] = this.uv(x, y, 0);
        ctx.lineTo(m.ox + (u + this.size) * m.s, m.oy + (v + this.elevPad) * m.s);
      }
      ctx.fill();
    } else {
      if (this.minimapMode === 'gray') ctx.filter = 'grayscale(1)';
      ctx.drawImage(this.base, m.ox, m.oy, this.base.width * (m.s / this.k), this.base.height * (m.s / this.k));
      ctx.filter = 'none';
    }
    const dot = (x, y, color, r) => {
      const [u, v] = this.uv(x, y);
      ctx.fillStyle = color;
      ctx.fillRect(m.ox + (u + this.size) * m.s - r, m.oy + (v + this.elevPad) * m.s - r, r * 2, r * 2);
    };
    const fog = this.#fogFor(state.t);
    for (const r of this.marked) {
      const at = r.moves ? relicAt(r, state.t) : r;
      if (at.hidden || r.depletedAt <= state.t) continue;
      if (!fog || this.#fogAt(fog, at.x, at.y)) dot(at.x, at.y, MINIMAP_RESOURCES[r.category], r.category === 'relic' ? 1.75 : 1.25);
    }
    // Buildings at their size (never smaller than a dot): town centers and castles stand out, walls are lines.
    for (const it of state.buildings) {
      const bd = it.building;
      const small = bd.size <= 1 || /^(Farm|Fish Trap)$/.test(this.replay.objectName(bd.typeId));
      const r = small ? 1 : Math.max(1.5, bd.size * m.s * 0.6);
      if (this.#fogShows(fog, bd.player, bd.x, bd.y, true)) dot(bd.x, bd.y, this.playerColor(bd.player), r);
    }
    for (const u of state.units) {
      if (u.unit.player > 0 && this.#fogShows(fog, u.unit.player, u.x, u.y)) dot(u.x, u.y, this.playerColor(u.unit.player), 1);
    }
    if (fog) this.#drawFog(ctx, m.s, m.ox + this.size * m.s, m.oy + this.elevPad * m.s);

    for (const f of this.replay.flaresAt(state.t, this.fogPlayer)) {
      const [u, v] = this.uv(f.x, f.y);
      this.#drawFlare(ctx, m.ox + (u + this.size) * m.s, m.oy + (v + this.elevPad) * m.s, 14, f);
    }

    // Current view rectangle.
    const { w: cw, h: ch } = this.view;
    const vw = (cw / this.cam.scale) * m.s;
    const vh = (ch / this.cam.scale) * m.s;
    const cx = m.ox + (this.cam.u + this.size) * m.s;
    const cy = m.oy + (this.cam.v + this.elevPad) * m.s;
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = 1;
    ctx.strokeRect(cx - vw / 2, cy - vh / 2, vw, vh);
  }

  #minimapScale(w, h) {
    const mapW = 2 * this.size;
    const mapH = this.size + this.elevPad + 1;
    const s = Math.min(w / mapW, h / mapH);
    return { s, ox: (w - mapW * s) / 2, oy: (h - mapH * s) / 2 };
  }

  /** Minimap point (CSS px) to tile coordinates. */
  minimapToWorld(canvas, mx, my) {
    const m = this.#minimapScale(canvas.clientWidth, canvas.clientHeight);
    const u = (mx - m.ox) / m.s - this.size;
    const v = (my - m.oy) / m.s - this.elevPad;
    return [v + u / 2, v - u / 2];
  }

  // ---------- picking ----------

  /** What is under the cursor: a unit first, then a building, then a gold or stone mine. */
  pick(state, sx, sy) {
    state = this.#apart(state);
    const s = this.cam.scale;
    const reach = Math.max(8, s * 0.5);
    let best = null;
    const fog = this.fog ? this.#fogFor(state.t) : null;
    for (const u of state.units) {
      if (u.fading != null || !this.#fogShows(fog, u.unit.player, u.x, u.y)) continue;
      const [x, y] = this.toScreen(u.x, u.y);
      const d = Math.hypot(x - sx, y - s * (u.flying ? BIRD_HEIGHT : 0.45) - sy);
      if (d < reach && (!best || d < best.d)) best = { d, u };
    }
    if (best) return { kind: 'unit', ...best.u };
    const [wx, wy] = this.toGround(sx, sy);
    const hit = state.buildings.find(({ building: b }) => this.#fogShows(fog, b.player, b.x, b.y, true)
      && Math.abs(b.x - wx) <= b.size / 2 + 0.5 && Math.abs(b.y - wy) <= b.size / 2 + 0.5);
    if (hit) return { kind: 'building', ...hit };
    const mine = this.mines.find((m) => Math.abs(m.x - wx) <= 0.6 && Math.abs(m.y - wy) <= 0.6 && m.depletedAt > state.t
      && (!fog || this.#fogAt(fog, m.x, m.y) === SEEN)); // how much is left would tell who mines there
    return mine ? { kind: 'mine', mine } : null;
  }
}
