"""Extracts game sprites into WebP atlases + manifest.json for the viewer.

Usage:
  .venv/Scripts/python extract.py --game "C:/Program Files (x86)/Steam/steamapps/common/AoE2DE" \
      --out ../../apps/web/public/sprites

What goes in comes from the game's own data file (empires2_x2_p1.dat):
buildings per civilization and age (following the age-up "upgrade unit"
effects), town center parts (annexes) with their offsets, unit idle/walk
graphics, and gaia objects. Art is Microsoft's, used under the Game Content
Usage Rules (see docs/LEGAL.md).
"""
import argparse
import hashlib
import json
import os
import pickle
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

import numpy as np
from PIL import Image

import gamedata
import sld

TILE_PX = 96  # width of one tile in the x1 graphics (tile_width in the data file)
AGE_TECHS = {2: 101, 3: 102, 4: 103}  # Feudal, Castle, Imperial
MAX_ATLAS = 4096
PAD = 2  # also keeps a 1 px gap between frames in the half-size pages
LOW_DIR = 'low'  # half-size copies of every page, for the lighter viewer qualities

# Buildings drawn by the viewer (dat unit ids, Dark Age versions).
BUILDINGS = [70, 109, 68, 562, 584, 12, 87, 101, 103, 84, 104, 209, 82, 45, 49, 79, 50, 72, 117]
# Units with idle/walk graphics. Villagers (male, female) and the scout first.
UNITS = [
    83, 293,  # villagers
    74, 75, 77, 473, 567,  # militia line
    93, 358, 359,  # spearman line
    4, 24, 492, 7, 6, 5,  # archers, skirmishers, hand cannoneer
    39, 474, 40,  # cavalry archers
    448, 546, 441, 38, 283, 569, 329, 330, 207,  # scouts, knights, camels
    751, 753, 752,  # eagles
    1258, 422, 548, 280, 550, 588, 279, 542, 36, 42, 331,  # siege
    125, 128,  # monk, trade cart
    13, 545, 17, 539, 21, 442, 529, 1103, 1104,  # ships
]
WALK_FRAMES = 6  # frames kept per direction of a walk cycle
ANGLES_KEPT = 16
TASK_FRAMES = 5  # frames kept per direction of a work animation
ATTACK_FRAMES = 5  # frames kept per direction of an attack animation
# What a unit does when it falls, and its body: half of the directions are enough.
FALL_ANGLES = 8
FALL_FRAMES = 5
FALL_FRAMES_EXTRA = 3
SINK_FRAMES = 10  # a ship going down: one graphic for all, every frame of it
BODY_AT = (0, 0.5, 0.72)  # moments kept of a body sinking into the ground (share of its cycle)
RELIC_MONK = 286  # a monk carrying a relic is another unit in the data
BIRD_CLASS_PREFIX = 'a_bird_'
BIRD_FRAMES = 10
SITE_STAGES = 3
WORKERS = max(1, min(3, (os.cpu_count() or 2) // 2))  # few: each holds a group's frames, and 8 GB must do
# Every other trainable unit (unique units, elephants, ships...) gets a lighter
# set: 8 directions, short walk and attack cycles. Hero/campaign units are left out.
EXTRA_ANGLE_STEP = 2
EXTRA_WALK_FRAMES = 3
EXTRA_ATTACK_FRAMES = 2
SHIP_CLASSES = {2, 20, 21, 22, 53}  # trade, transport, fishing, war ships
FISH_CLASSES = {5, 33}  # in deep water, by the shore
FISH_STEP = 3  # one of every three frames of a fish's leap is kept
HOUSE = 70
# Map objects drawn: trees and stumps, mines, bushes, plants, cliffs, rugs, animals, relics.
GAIA_GRAPHICS = ('n_tree', 'n_mine', 'n_forage', 'n_plant', 'n_cliff', 's_rugs', 'a_', 'u_misc_relic')
WALL_SHAPES = 5  # wall graphics: one "angle" per shape (two diagonals, pillar, horizontal, vertical)
# Animals that give food (herded and hunted) move: their walk and their idle
# (grazing) cycles, every direction, these many frames each.
ANIMAL_GRAPHICS = ('a_herd_', 'a_hunt_')
ANIMAL_WALK_FRAMES = 8
ANIMAL_IDLE_FRAMES = 10
# Villager jobs: role -> graphic name part. Stone miners reuse the gold miner's work animation.
VILLAGER_ROLES = {
    'lumberjack': 'lumberjack',
    'miner_gold': 'miner_gold',
    'miner_stone': 'miner_gold',
    'forager': 'forager',
    'farmer': 'farmer',
    'builder': 'builder',
    'hunter': 'hunter',
    'shepherd': 'shepherd',
}
# Jobs with an attack too: hunters shoot the animal (bow) before they eat it.
VILLAGER_ATTACKS = {'hunter'}


def load_dat(game: Path, cache: Path):
    dat_path = game / 'resources/_common/dat/empires2_x2_p1.dat'
    stamp = dat_path.stat().st_mtime
    if cache.exists():
        stored_stamp, dat = pickle.loads(cache.read_bytes())
        if stored_stamp == stamp:
            return dat
    from genieutils.datfile import DatFile

    dat = DatFile.parse(str(dat_path))
    cache.write_bytes(pickle.dumps((stamp, dat)))
    return dat


def graphic(dat, gid):
    if gid is None or gid < 0 or gid >= len(dat.graphics):
        return None
    return dat.graphics[gid]


def age_upgrades(dat):
    """age -> {unit id: upgraded unit id} from the age techs' 'upgrade unit' commands."""
    out = {}
    for age, tech_id in AGE_TECHS.items():
        effect = dat.effects[dat.techs[tech_id].effect_id]
        out[age] = {c.a: c.b for c in effect.effect_commands if c.type == 3}
    return out


def resolve_age(upgrades, unit_id, age):
    """Unit id after the age-up upgrades up to `age`. Later ages may upgrade
    either the previous id or the original one."""
    uid = unit_id
    for a in range(2, age + 1):
        uid = upgrades[a].get(uid) or upgrades[a].get(unit_id) or uid
    return uid


class Collector:
    """Collects frame requests, then decodes each file once and packs it with its group."""

    def __init__(self, graphics_dir: Path, scale: float):
        self.dir = graphics_dir
        self.scale = scale
        self.requests: dict[str, set[int]] = {}
        self.counts: dict[str, int] = {}
        self.ready: dict[str, dict] = {}  # group -> {key: trimmed frame}, not from .sld files (effects.py)

    def count(self, stem):
        """Frames in a file; 0 if it does not exist."""
        if stem not in self.counts:
            path = self.dir / f'{stem}.sld'
            self.counts[stem] = sld.frame_count(path.read_bytes()[:16]) if path.exists() else 0
        return self.counts[stem]

    def add(self, stem, index):
        """Registers a frame and returns its key, or None if the file or frame does not exist."""
        if index >= self.count(stem):
            return None
        self.requests.setdefault(stem, set()).add(index)
        return f'{stem}#{index}'

    def pack(self, out_dir: Path):
        """Decodes everything asked for into the atlas pages of its group; returns
        {key: entry} for the frames that decoded. One group at a time per process,
        and only the entries come back: all the frames at once don't fit in memory."""
        groups = {}
        for stem, wanted in sorted(self.requests.items()):
            groups.setdefault(group_of(stem), []).append((self.dir / f'{stem}.sld', stem, wanted, self.scale))
        print(f'{len(self.requests)} files in {len(groups)} groups', flush=True)
        entries = {}
        with ProcessPoolExecutor(WORKERS) as pool:
            jobs = [(files, out_dir, group) for group, files in sorted(groups.items())]
            for n, (group, packed, pages, low) in enumerate(pool.map(pack_group, jobs), 1):
                entries.update(packed)
                PAGE_FILES.update(pages)
                LOW_FILES.update(low)
                print(f'{n}/{len(jobs)} {group}: {len(packed)} frames', flush=True)
        for group, frames in sorted(self.ready.items()):
            entries.update(pack(frames, list(frames), out_dir, group))
        return entries

    @staticmethod
    def trim(f, scale):
        if f.main is None:
            return None
        base = np.zeros((f.height, f.width, 4), dtype=np.uint8)
        if f.shadow is not None:
            base[..., 3] = (f.shadow.astype(np.float32) * 0.45).astype(np.uint8)
        m = f.main
        solid = m[..., 3] > 0
        base[solid] = m[solid]
        mask = None
        if f.player is not None and (f.player > 0).any():
            mask = np.zeros_like(base)
            on = (f.player > 0) & solid
            mask[..., 0] = mask[..., 1] = mask[..., 2] = f.player
            mask[..., 3] = np.where(on, 255, 0)
        ys, xs = np.nonzero(base[..., 3])
        if len(xs) == 0:
            return None
        x0, x1, y0, y1 = xs.min(), xs.max() + 1, ys.min(), ys.max() + 1
        w = max(1, round((x1 - x0) * scale))
        h = max(1, round((y1 - y0) * scale))
        img = Image.fromarray(base[y0:y1, x0:x1]).resize((w, h), Image.LANCZOS)
        mimg = Image.fromarray(mask[y0:y1, x0:x1]).resize((w, h), Image.LANCZOS) if mask is not None else None
        return img, mimg, (f.hotspot_x - x0) * scale, (f.hotspot_y - y0) * scale


def decode_file(job):
    """{key: trimmed frame} of a file (path, stem, wanted frames, scale)."""
    path, stem, wanted, scale = job
    out = {}
    for index, f in sld.parse(path.read_bytes(), wanted).items():
        entry = Collector.trim(f, scale)
        if entry:
            out[f'{stem}#{index}'] = entry
    return out


def save_hashed(img, out_dir: Path, name: str, quality: int) -> str:
    """Saves a WebP named after its content, so browsers never mix old and new atlases."""
    tmp = out_dir / f'{name}.tmp.webp'
    img.save(tmp, 'WEBP', quality=quality, method=6)
    digest = hashlib.sha1(tmp.read_bytes()).hexdigest()[:10]
    final = f'{name}.{digest}.webp'
    tmp.replace(out_dir / final)
    return final


PAGE_FILES = {}  # page name -> [base file, mask file or None]
LOW_FILES = {}  # page name -> the same at half size (paths under low/)


def pack(frames, keys, out_dir: Path, group: str):
    """Shelf-packs frames into atlas pages; returns {key: entry}."""
    items = sorted(keys, key=lambda k: -frames[k][0].height)
    pages, entries = [], {}
    x = y = shelf = 0
    page = None
    for k in items:
        img = frames[k][0]
        w, h = img.width + PAD, img.height + PAD
        if page is None or x + w > MAX_ATLAS:
            x, y, shelf = 0, y + shelf, 0
        if page is None or y + h > MAX_ATLAS:
            page = {'items': [], 'w': 0, 'h': 0}
            pages.append(page)
            x = y = shelf = 0
        page['items'].append((k, x, y))
        page['w'] = max(page['w'], x + w)
        page['h'] = max(page['h'], y + h)
        shelf = max(shelf, h)
        x += w
    for pi, page in enumerate(pages):
        name = f'{group}-{pi}'
        base = Image.new('RGBA', (page['w'], page['h']))
        mask = Image.new('RGBA', (page['w'], page['h']))
        has_mask = False
        for k, px, py in page['items']:
            img, mimg, ax, ay = frames[k]
            base.paste(img, (px, py))
            if mimg is not None:
                mask.paste(mimg, (px, py))
                has_mask = True
            entries[k] = {'p': name, 'x': px, 'y': py, 'w': img.width, 'h': img.height,
                          'ax': round(ax, 1), 'ay': round(ay, 1), 'm': 1 if mimg is not None else 0}
        PAGE_FILES[name] = [
            save_hashed(base, out_dir, name, 82),
            save_hashed(mask, out_dir, f'{name}-mask', 85) if has_mask else None,
        ]
        # Same layout at half size: frame coordinates are simply halved by the viewer,
        # and a quarter of the memory once decoded.
        low_dir = out_dir / LOW_DIR
        half = ((page['w'] + 1) // 2, (page['h'] + 1) // 2)
        LOW_FILES[name] = [
            f'{LOW_DIR}/{save_hashed(base.resize(half, Image.LANCZOS), low_dir, name, 80)}',
            f'{LOW_DIR}/{save_hashed(mask.resize(half, Image.LANCZOS), low_dir, f"{name}-mask", 85)}' if has_mask else None,
        ]
    return entries


def pack_group(job):
    """A group's files decoded and packed, in a process of Collector.pack:
    (group, entries, its PAGE_FILES, its LOW_FILES)."""
    PAGE_FILES.clear()
    LOW_FILES.clear()
    files, out_dir, group = job
    frames = {}
    for file in files:
        frames.update(decode_file(file))
    entries = pack(frames, list(frames), out_dir, group)
    return group, entries, dict(PAGE_FILES), dict(LOW_FILES)


def group_of(stem):
    """Atlas page group: per architecture and age (or kind) for buildings, one per
    unit/animal/tree graphic.

    Small groups let the viewer download and decode only what is on screen: a
    player's buildings all show the same age, so one age page is enough at a time
    (a whole architecture in one page was ~50 MB once decoded)."""
    parts = stem.split('_')
    for end in ('_deathA', '_decayA', '_death', '_decay'):
        if stem.removesuffix('_x1').endswith(end) and parts[0] == 'u':
            return stem.removesuffix('_x1').removesuffix(end) + '_fall'  # drawn one after the other
    if parts[0] == 'p':
        return 'fx-shots'  # every projectile: small, and a fight shows several kinds
    if 'flag' in parts and parts[0] == 'b':
        return 'fx-flags'
    if parts[0] == 'b':
        if 'gate' in parts and 'open' in parts:
            return f'b-{parts[1]}-open'
        if 'constr' in parts or stem.startswith('b_misc_foundation'):
            return f'b-{parts[1]}-site'
        if 'house' in parts and 'rubble' not in parts:
            return f'b-{parts[1]}-house'  # three looks per age: a small page of their own
        if 'rubble' in parts:
            return f'b-{parts[1]}-rubble'
        age = next((p for p in parts if p.startswith('age') and p[3:].isdigit()), None)
        if age:
            return f'b-{parts[1]}-{age}'
        # The rest by kind (walls, gates, towers...): one page for all of them was
        # ~23 MB decoded. A wonder only shows for its civilization: one page each.
        if parts[2] == 'wonder' and len(parts) > 4:
            return f'b-{parts[1]}-wonder-{parts[3]}'
        return f'b-{parts[1]}-{parts[2]}'
    if stem.startswith('u_shp_sail_'):
        return '_'.join(parts[:4])  # every sail of an architecture: its ships share them
    if stem.startswith('a_fish_'):
        return 'a_fish'  # small, and a map has several kinds
    if parts[0] in ('u', 'a') or stem.startswith(('n_tree', 'n_plant', 'n_cliff')):
        return stem.removesuffix('_x1')
    return 'gaia'


def house_looks(col, stem):
    """Every look of a house, in the order the replay numbers them (`variant`)."""
    looks = [k for k in (col.add(stem, i) for i in range(3)) if k]
    return looks or None


def graphic_parts(dat, col, gid, ox=0, oy=0):
    """[(graphic, pixel dx, pixel dy)] with a file, following the sub-graphics (deltas)."""
    g = graphic(dat, gid)
    if not g:
        return []
    own = [(g, ox, oy)] if g.file_name and col.count(g.file_name) else []
    for d in g.deltas:
        if d.graphic_id >= 0 and d.graphic_id != gid:
            own += graphic_parts(dat, col, d.graphic_id, ox + d.offset_x, oy + d.offset_y)
    return own


def ship_entry(dat, col, unit):
    """Most ships are a hull plus the sails of their civilization's architecture,
    each with its pixel offset: {idle: [key per angle],
    sails: [[key or None per angle] per sail], sailAt: [[dx, dy] per sail]}. None for the
    ships that are a single graphic. Sails are kept still (one frame)."""
    if unit.class_ not in SHIP_CLASSES or not unit.dead_fish:
        return None
    standing = graphic(dat, unit.standing_graphic[0])
    if not standing or not standing.deltas:
        return None
    parts = graphic_parts(dat, col, unit.standing_graphic[0])
    hulls = [p for p in parts if '_sail_' not in p[0].file_name]
    if not hulls:
        return None

    def still(g):
        fc = max(1, g.frame_count)
        return [col.add(g.file_name, a * fc) for a in range(max(1, g.angle_count))]

    hull = hulls[0][0]
    entry = {'idle': still(hull)}
    if not all(entry['idle']):
        return None
    sails = [(still(g), ox, oy) for g, ox, oy in parts if '_sail_' in g.file_name]
    sails = [s for s in sails if all(s[0])]
    if sails:
        entry['sails'] = [s[0] for s in sails]
        entry['sailAt'] = [[round(ox * col.scale, 1), round(oy * col.scale, 1)] for _, ox, oy in sails]
    return entry


def ship_ok(entry, ok):
    """False when the hull didn't decode. Most sails are only drawn at half of the
    angles (they go behind another one at the rest): None there."""
    if not all(k in ok for k in entry['idle']):
        return False
    if 'sails' in entry:
        entry['sails'] = [[k if k in ok else None for k in sail] for sail in entry['sails']]
    return True


def gaia_keys(dat, col):
    """Map objects by unit id: every frame, in the order the replay numbers them
    (`variant` in initial_objects). Animals and relics: one per direction."""
    gaia = {}
    for uid, unit in enumerate(dat.civs[0].units):
        if unit is None:
            continue
        g = graphic(dat, unit.standing_graphic[0])
        if not g or not g.file_name or not g.file_name.startswith(GAIA_GRAPHICS):
            continue
        fc, ac = max(1, g.frame_count), max(1, g.angle_count)
        if g.file_name.startswith('a_'):
            keys = [col.add(g.file_name, a * fc) for a in range(ac)]
        else:
            keys = [col.add(g.file_name, i) for i in range(1 if g.file_name.startswith('u_') else fc * ac)]
        keys = [k for k in keys if k]
        if keys:
            gaia[uid] = keys
    return gaia


def animal_motions(dat, col):
    """Animals by unit id: {walk: {frames, ms}, idle: {frames, ms}}, frames by
    direction (the game's 16), ms for the whole cycle."""
    animals = {}
    for uid, unit in enumerate(dat.civs[0].units):
        if unit is None or unit.dead_fish is None:
            continue
        entry = {}
        for kind, gid, kept in (('idle', unit.standing_graphic[0], ANIMAL_IDLE_FRAMES),
                                ('walk', unit.dead_fish.walking_graphic, ANIMAL_WALK_FRAMES)):
            g = graphic(dat, gid) if gid >= 0 else None
            if not g or not g.file_name or not g.file_name.startswith(ANIMAL_GRAPHICS):
                continue
            fc, ac = max(1, g.frame_count), max(1, g.angle_count)
            step = max(1, fc // kept)
            frames = [[col.add(g.file_name, a * fc + f) for f in range(0, fc, step)][:kept] for a in range(ac)]
            if all(all(k) for k in frames):
                entry[kind] = {'frames': frames, 'ms': round(fc * g.frame_duration * 1000)}
        if entry:
            animals[uid] = entry
    return animals


def animals_ok(animals, ok):
    """Drops the cycles with a frame that didn't decode."""
    for uid, entry in list(animals.items()):
        for kind in list(entry):
            if not all(k in ok for frames in entry[kind]['frames'] for k in frames):
                del entry[kind]
        if not entry:
            del animals[uid]
    return animals


def fish_frames(dat, col):
    """Fish by unit id: {frames: [key or None], ms}. They leap out of the water and
    stay under it for the rest of the cycle (empty frames: None, see fish_ok)."""
    fish = {}
    for uid, unit in enumerate(dat.civs[0].units):
        if unit is None or unit.class_ not in FISH_CLASSES:
            continue
        g = graphic(dat, unit.standing_graphic[0])
        if not g or not g.file_name or not g.file_name.startswith('a_fish'):
            continue
        keys = [col.add(g.file_name, i) for i in range(0, max(1, g.frame_count), FISH_STEP)]
        if all(keys):
            fish[uid] = {'frames': keys, 'ms': round(g.frame_count * g.frame_duration * 1000)}
    return fish


def fish_ok(fish, ok):
    for entry in fish.values():
        entry['frames'] = [k if k in ok else None for k in entry['frames']]
    return {uid: entry for uid, entry in fish.items() if any(entry['frames'])}


def spread_frames(count, kept):
    """`kept` frames of `count`, evenly, the first and the last included."""
    if count <= kept:
        return list(range(count))
    return [round(i * (count - 1) / (kept - 1)) for i in range(kept)]


def by_angle(col, g, frames, angles=FALL_ANGLES):
    """[[key per frame] per direction], or None if anything is missing."""
    if not g or not g.file_name:
        return None
    fc, ac = max(1, g.frame_count), max(1, g.angle_count)
    keys = [[col.add(g.file_name, a * fc + f) for f in frames] for a in range(0, ac, max(1, ac // angles))]
    return keys if all(all(k) for k in keys) else None


def fall_entry(dat, col, civ, unit):
    """How a unit falls and the body it leaves: {fall: [[key per frame] per angle],
    fallMs, body: the same, sinking into the ground}. Ships only go down."""
    g = graphic(dat, unit.dying_graphic)
    if not g or not g.file_name:
        return {}
    fc = max(1, g.frame_count)
    ship = unit.class_ in SHIP_CLASSES
    frames = SINK_FRAMES if ship else FALL_FRAMES if unit.id in UNITS else FALL_FRAMES_EXTRA
    fall = by_angle(col, g, spread_frames(fc, frames))
    if not fall:
        return {}
    entry = {'fall': fall, 'fallMs': round(fc * g.frame_duration * 1000)}
    dead = civ.units[unit.dead_unit_id] if 0 <= unit.dead_unit_id < len(civ.units) else None
    corpse = graphic(dat, dead.standing_graphic[0]) if dead else None
    if corpse and '_decay' in (corpse.file_name or ''):
        body = by_angle(col, corpse, [int(corpse.frame_count * k) for k in BODY_AT])
        if body:
            entry['body'] = body
    return entry


def site_stages(dat, col, unit):
    """The game's stages of a building going up: [key per stage], for walls [[key per shape] per stage]."""
    g = graphic(dat, unit.building.construction_graphic_id) if unit.building else None
    if not g or not g.file_name:
        return None
    fc, ac = max(1, g.frame_count), max(1, g.angle_count)
    if ac == WALL_SHAPES:
        stages = [[col.add(g.file_name, a * fc + f) for a in range(ac)] for f in spread_frames(fc, SITE_STAGES)]
        return stages if all(all(s) for s in stages) else None
    stages = [col.add(g.file_name, i) for i in range(min(SITE_STAGES, fc * ac))]
    return stages if stages and all(stages) else None


def motions(dat, col, civs):
    """What moves besides walking and working, for the units and buildings `civs`
    ({civ id: {units, buildings}}) already has: (per civilization {units: {id: fall_entry},
    sites: {id: site_stages}, open: {gate id: the open door}}, birds {id: flapping})."""
    out = {}
    for cid, data in civs.items():
        civ = dat.civs[int(cid)]
        mine = out[cid] = {'units': {}, 'sites': {}, 'open': {}}
        for uid in data['units']:
            unit = civ.units[int(uid)]
            entry = fall_entry(dat, col, civ, unit) if unit else {}
            if entry:
                mine['units'][str(uid)] = entry
        monk = civ.units[RELIC_MONK]
        if monk:
            idle = by_angle(col, graphic(dat, monk.standing_graphic[0]), [0])
            g = graphic(dat, monk.dead_fish.walking_graphic) if monk.dead_fish else None
            step = max(1, (g.frame_count if g else 1) // WALK_FRAMES)
            walking = by_angle(col, g, [i * step for i in range(WALK_FRAMES)])
            if idle and walking:
                entry = {'idle': [k[0] for k in idle], 'walk': walking, **fall_entry(dat, col, civ, monk)}
                mine['units'][str(RELIC_MONK)] = entry
        for bid in data['buildings']:
            unit = civ.units[int(bid)]
            if unit is None:
                continue
            stages = site_stages(dat, col, unit)
            if stages:
                mine['sites'][str(bid)] = stages
            g = graphic(dat, unit.standing_graphic[0])
            names = [g.file_name] if g else []
            names += [d.file_name for d in (graphic(dat, x.graphic_id) for x in (g.deltas if g else [])) if d]
            closed = next((n for n in names if n and '_closed_' in n), None)
            door = col.add(closed.replace('_closed_', '_open_'), 0) if closed else None
            if door:
                mine['open'][str(bid)] = door
    birds = {}
    for uid, unit in enumerate(dat.civs[0].units):
        g = graphic(dat, unit.standing_graphic[0]) if unit else None
        if g and (g.file_name or '').startswith(BIRD_CLASS_PREFIX):
            step = max(1, g.frame_count // BIRD_FRAMES)
            keys = by_angle(col, g, list(range(0, g.frame_count, step))[:BIRD_FRAMES], g.angle_count)
            if keys:
                birds[str(uid)] = {'frames': keys, 'ms': round(g.frame_count * g.frame_duration * 1000)}
    return out, birds


def all_in(value, ok):
    """Whether every frame in nested lists decoded."""
    return all(all_in(v, ok) for v in value) if isinstance(value, list) else value in ok


def attach_motions(civs, found, ok, ref):
    """Puts what motions() found into the civilizations' data; `ref` turns the keys
    that decoded (`ok`) into what the data holds."""
    for cid, mine in found.items():
        civ = civs[cid]
        for uid, entry in mine['units'].items():
            kept = {k: v if k == 'fallMs' else ref(v) for k, v in entry.items() if k == 'fallMs' or all_in(v, ok)}
            if 'fall' not in kept:
                kept.pop('fallMs', None)
                kept.pop('body', None)
            if not kept:
                continue
            key = uid if uid in civ['units'] else int(uid) if int(uid) in civ['units'] else uid
            civ['units'][key] = {**civ['units'].get(key, {}), **kept}
        for kind in ('sites', 'open'):
            civ[kind] = {bid: ref(v) for bid, v in mine[kind].items() if all_in(v, ok)}


def write_manifest(out: Path, manifest: dict):
    """manifest.json without the civilizations, plus civs/<id>.json each: a match
    only downloads the civilizations it has (most of the data is per civilization).

    Frame indices only mean something with the manifest they came with, so all of
    them carry the same `generation` (a hash of their content): the viewer asks for
    that one and leaves out a civilization file of another (a deploy in the middle
    of a visit), and merge.load refuses a mix (an interrupted run). Each file is
    written whole and renamed into place, civilizations first."""
    civ_dir = out / 'civs'
    civ_dir.mkdir(exist_ok=True)
    core = {k: v for k, v in manifest.items() if k not in ('civs', 'generation')}
    core['version'] = 3
    core['civs'] = sorted((str(cid) for cid in manifest['civs']), key=int)  # ids as strings, like JSON keys
    civs = {str(cid): {k: v for k, v in civ.items() if k != 'generation'} for cid, civ in manifest['civs'].items()}
    # Keys as the JSON files have them (strings): some dicts mix int and str keys,
    # which sort_keys can't order.
    plain = json.loads(json.dumps([core, civs]))
    digest = hashlib.sha256(json.dumps(plain, sort_keys=True, separators=(',', ':')).encode())
    generation = digest.hexdigest()[:12]
    core['generation'] = generation

    def write(path: Path, data: dict):
        tmp = path.with_name(path.name + '.tmp')
        tmp.write_text(json.dumps(data, separators=(',', ':')), encoding='utf-8')
        os.replace(tmp, path)

    for cid, civ in civs.items():
        write(civ_dir / f'{cid}.json', {**civ, 'generation': generation})
    write(out / 'manifest.json', core)
    for old in civ_dir.glob('*.json'):
        if old.stem not in civs:
            old.unlink()


def villager_keys(by_name, col):
    """Villager jobs, by sex and role: work, walk with the tool and walk with a load
    (carry; the miners' load is gold or stone, builders carry nothing); hunters'
    attack too (shooting)."""
    def animation(stem, frames_kept):
        g = by_name.get(stem)
        if not g:
            return None
        fc, ac = max(1, g.frame_count), max(1, g.angle_count)
        step = max(1, fc // frames_kept)
        keys = [[col.add(stem, a * fc + f) for f in range(0, fc, step)][:frames_kept] for a in range(ac)]
        return keys if all(all(k) for k in keys) else None

    villagers = {}
    for sex in ('male', 'female'):
        for role, part in VILLAGER_ROLES.items():
            entry = {}
            kinds = [('task', f'{part}_taskA', TASK_FRAMES), ('walk', f'{part}_walkA', WALK_FRAMES),
                     ('carry', f'{role}_carrywalkA', WALK_FRAMES)]
            if role in VILLAGER_ATTACKS:
                kinds.append(('attack', f'{part}_attackA', ATTACK_FRAMES))
            for kind, stem, frames in kinds:
                keys = animation(f'u_vil_{sex}_{stem}_x1', frames)
                if keys:
                    entry[kind] = keys
            if entry:
                villagers.setdefault(sex, {})[role] = entry
    return villagers


def villagers_ok(villagers, ok):
    """Drops the animations with a frame that didn't decode (ok: the keys that did)."""
    for roles in villagers.values():
        for role, entry in list(roles.items()):
            for kind in list(entry):
                if not all(k in ok for frames in entry[kind] for k in frames):
                    del entry[kind]
            if not entry:
                del roles[role]
    return villagers


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--game', required=True, type=Path)
    ap.add_argument('--out', required=True, type=Path)
    ap.add_argument('--scale', type=float, default=0.75, help='72 px tiles at 0.75')
    args = ap.parse_args()
    args.out.mkdir(parents=True, exist_ok=True)
    (args.out / LOW_DIR).mkdir(exist_ok=True)
    for old in [*args.out.glob('*.webp'), *(args.out / LOW_DIR).glob('*.webp')]:  # previous atlases (hashed names change)
        old.unlink()
    dat = load_dat(args.game, Path(__file__).with_name('.dat-cache.pkl'))
    col = Collector(args.game / 'resources/_common/drs/graphics', args.scale)
    upgrades = age_upgrades(dat)

    def resolve(unit_id, age):
        return resolve_age(upgrades, unit_id, age)

    def layers_of(gid):
        """[(stem, pixel dx, pixel dy)] for a graphic. Some graphics are only a container
        of sub-graphics (deltas): walls and gates are a flag plus the actual wall."""
        g = graphic(dat, gid)
        if not g:
            return []
        if not g.deltas:
            return [(g.file_name, 0, 0)] if g.file_name else []
        # A delta of -1 means the graphic itself; the others are sub-graphics
        # (wall pieces, smoke...). Flags are left out.
        subs = [(g if d.graphic_id < 0 else graphic(dat, d.graphic_id), d.offset_x, d.offset_y) for d in g.deltas]
        return [(sg.file_name, ox, oy) for sg, ox, oy in subs if sg and sg.file_name and 'flag' not in sg.file_name]

    def stem_of(gid):
        g = graphic(dat, gid)
        return g.file_name if g and g.file_name else None

    buildable = {
        u.id for c in dat.civs[1:] for u in c.units
        if u is not None and u.type == 80 and u.creatable and any(t.unit_id >= 0 for t in u.creatable.train_locations)
    }
    building_ids = sorted(set(BUILDINGS) | buildable)
    print(f'{len(building_ids)} building types', flush=True)

    by_name = {g.file_name: g for g in dat.graphics if g and g.file_name}
    core_units = set(UNITS)
    extra_units = sorted({
        u.id for c in dat.civs[1:] for u in c.units
        if u is not None and u.type == 70 and u.creatable and not u.creatable.hero_mode
        and any(t.unit_id >= 0 for t in u.creatable.train_locations)
    } - core_units)
    print(f'{len(UNITS)} core units, {len(extra_units)} more trainable units', flush=True)
    civs = {}
    for civ_id, civ in enumerate(dat.civs):
        if civ_id == 0:
            continue
        buildings = {}
        rubble = {}
        for bid in building_ids:
            ages = {}
            base = civ.units[bid] if bid < len(civ.units) else None
            annexes = [(a.unit_id, a.misplacement_x, a.misplacement_y)
                       for a in (base.building.annexes if base and base.building else []) if a.unit_id >= 0]
            for age in (1, 2, 3, 4):
                uid = resolve(bid, age)
                unit = civ.units[uid] if uid < len(civ.units) else None
                if unit is None:
                    continue
                # Annexes (town center parts) are upgraded by the same age effects.
                parts = [(uid, 0.0, 0.0)] + [(resolve(aid, age), dx, dy) for aid, dx, dy in annexes]
                frames = []
                for pid, dx, dy in parts:
                    part = civ.units[pid] if pid < len(civ.units) else None
                    if part is None:
                        continue
                    for stem, ox, oy in layers_of(part.standing_graphic[0]):
                        g = by_name.get(stem)
                        if g and '_wall_' in stem and g.angle_count == WALL_SHAPES:
                            fc = max(1, g.frame_count)
                            shapes = [col.add(stem, a * fc) for a in range(WALL_SHAPES)]
                            key = shapes if all(shapes) else None
                        elif bid == HOUSE:
                            key = house_looks(col, stem)
                        else:
                            key = col.add(stem, 0)
                        if key:
                            # Tile offset of the part, then pixel offset of the sub-graphic (exported scale).
                            frames.append([key, dx, dy, round(ox * args.scale, 1), round(oy * args.scale, 1)])
                if frames:
                    ages[age] = frames
                # What it leaves when destroyed or deleted.
                dead = civ.units[unit.dead_unit_id] if 0 <= unit.dead_unit_id < len(civ.units) else None
                stem = stem_of(dead.standing_graphic[0]) if dead else None
                key = col.add(stem, 0) if stem else None
                if key:
                    rubble.setdefault(bid, {})[age] = key
            if ages:
                buildings[bid] = ages
        units = {}
        for uid in UNITS + extra_units:
            unit = civ.units[uid] if uid < len(civ.units) else None
            if unit is None:
                continue
            ship = ship_entry(dat, col, unit)
            if ship:
                units[uid] = ship
                continue
            full = uid in core_units
            angle_step = 1 if full else EXTRA_ANGLE_STEP

            def cycle(g, frames_kept):
                fc, ac = max(1, g.frame_count), max(1, g.angle_count)
                step = max(1, fc // frames_kept)
                angles = range(0, ac, angle_step if ac >= 8 else 1)
                keys = [[col.add(g.file_name, a * fc + f) for f in range(0, fc, step)][:frames_kept] for a in angles]
                return keys if all(all(k) for k in keys) else None

            entry = {}
            idle = graphic(dat, unit.standing_graphic[0])
            if idle and idle.file_name:
                fc, ac = max(1, idle.frame_count), max(1, idle.angle_count)
                keys = [col.add(idle.file_name, a * fc) for a in range(0, ac, angle_step if ac >= 8 else 1)]
                if all(keys):
                    entry['idle'] = keys
            walk = graphic(dat, unit.dead_fish.walking_graphic) if unit.dead_fish else None
            if walk and walk.file_name:
                keys = cycle(walk, WALK_FRAMES if full else EXTRA_WALK_FRAMES)
                if keys:
                    entry['walk'] = keys
            attack = graphic(dat, unit.type_50.attack_graphic) if unit.type_50 else None
            if attack and attack.file_name:
                keys = cycle(attack, ATTACK_FRAMES if full else EXTRA_ATTACK_FRAMES)
                if keys:
                    entry['attack'] = keys
            if entry:
                units[uid] = entry
        civs[civ_id] = {'name': civ.name, 'buildings': buildings, 'units': units, 'rubble': rubble}

    villagers = villager_keys(by_name, col)

    gaia = gaia_keys(dat, col)
    fish = fish_frames(dat, col)
    animals = animal_motions(dat, col)

    moving, birds = motions(dat, col, civs)

    entries = col.pack(args.out)
    ok = entries.keys()
    for civ in civs.values():
        for bid, ages in list(civ['buildings'].items()):
            for age, parts in list(ages.items()):
                parts[:] = [p for p in parts if all(k in ok for k in (p[0] if isinstance(p[0], list) else [p[0]]))]
                if not parts:
                    del ages[age]
            if not ages:
                del civ['buildings'][bid]
        for uid, entry in list(civ['units'].items()):
            if 'sails' in entry and not ship_ok(entry, ok):
                del civ['units'][uid]
                continue
            if 'idle' in entry and not all(k in ok for k in entry['idle']):
                del entry['idle']
            for kind in ('walk', 'attack'):
                if kind in entry and not all(k in ok for frames in entry[kind] for k in frames):
                    del entry[kind]
            if not entry:
                del civ['units'][uid]
        for bid, ages in list(civ['rubble'].items()):
            civ['rubble'][bid] = {age: k for age, k in ages.items() if k in ok}
            if not civ['rubble'][bid]:
                del civ['rubble'][bid]
    villagers_ok(villagers, ok)
    for uid in list(gaia):
        gaia[uid] = [k for k in gaia[uid] if k in ok]
        if not gaia[uid]:
            del gaia[uid]

    fish = fish_ok(fish, ok)
    animals = animals_ok(animals, ok)

    attach_motions(civs, moving, ok, lambda keys: keys)
    birds = {uid: b for uid, b in birds.items() if all_in(b['frames'], ok)}

    gamedata.write(dat, args.game, args.out)

    # Compact manifest: frames as arrays, referenced by index everywhere else.
    pages = sorted({e['p'] for e in entries.values()})
    page_index = {name: i for i, name in enumerate(pages)}
    keys = sorted(entries)
    index = {k: i for i, k in enumerate(keys)}
    frames = [[page_index[entries[k]['p']], entries[k]['x'], entries[k]['y'], entries[k]['w'], entries[k]['h'],
               entries[k]['ax'], entries[k]['ay'], entries[k]['m']] for k in keys]

    def ref(value):
        if isinstance(value, str):
            return index[value]
        if isinstance(value, list):
            return [ref(v) for v in value]
        if isinstance(value, dict):
            return {k: ref(v) for k, v in value.items()}
        return value

    manifest = {
        'version': 2,
        'scale': args.scale,
        'tilePx': TILE_PX * args.scale,
        # [base file, mask file or null] per page; names carry a content hash.
        'pages': [PAGE_FILES[name] for name in pages],
        # The same pages at half size (same frame coordinates, halved).
        'pagesLow': [LOW_FILES[name] for name in pages],
        # [page, x, y, w, h, anchor x, anchor y, has player mask]
        'frames': frames,
        'civs': {cid: {'name': c['name'], 'buildings': ref(c['buildings']), 'units': ref(c['units']),
                       'rubble': ref(c['rubble']), 'sites': ref(c['sites']), 'open': ref(c['open'])}
                 for cid, c in civs.items()},
        'gaia': ref(gaia),
        'fish': ref(fish),
        'villagers': ref(villagers),
        'birds': ref(birds),
        'animals': ref(animals),
    }
    write_manifest(args.out, manifest)
    total = sum(f.stat().st_size for f in args.out.rglob('*') if f.is_file())
    print(f'{len(entries)} frames, {total / 1024 / 1024:.1f} MB in {args.out}')


if __name__ == '__main__':
    main()
