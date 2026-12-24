"""Adds what flies, burns and waves to the atlases extract.py made: projectiles, the
game's particles (fire, smoke, impacts, muzzle flashes, wakes) and flags, with where
each building burns. A few minutes.

Usage:
  .venv/Scripts/python effects.py --game "C:/Program Files (x86)/Steam/steamapps/common/AoE2DE" \
      --out ../../apps/web/public/sprites

Everything else keeps its pages (see merge.py). In the manifest:
  shots: {graphic: {frames: [[key per tilt] per angle], shadow: the same, ms: of a spin or 0}}
  fx: {particle: {frames: [key] or [[key] per angle], ms, loop, alpha}}
and in each civs/<id>.json:
  fires: {building: {age: [spots at 75, 50 and 25 % of its hit points]}}, each spot
    [particle, x, y] in sprite pixels from the building's anchor
  flags: {building: {age: [{frames, ms, at: [x, y]}]}}, garrison: the same, while someone is inside
  snow: {building: {age: frame}}, lying around it on snow
  rally: the frames of its gather point flag
"""
import argparse
import json
from pathlib import Path

from PIL import Image

import extract
from merge import Merge, load, walk

SHOT_ANGLES = 32
SHOT_TILTS = 6  # frames kept of an arrow from going up to coming down
SPIN_FRAMES = 10
FX_FRAMES = 15
FX_FRAMES_TURNING = 6  # of those with a picture per direction (muzzle flashes, wakes)
FX_ANGLES = 16
FLAG_FRAMES = 8
DAMAGE = (25, 50, 75)  # share of the hit points lost at which a building burns more
PARTICLES = [
    'smoke_hit', 'impact_trebuchet_smoke_atlas', 'impact_mounted_trebuchet_smoke_atlas', 'impact_grenade',
    'fire_small_impact', 'impact_petard', 'impact_water_small', 'impact_water_medium', 'impact_water_large',
    'muzzle_handcannon', 'muzzle_conquistador', 'muzzle_organgun', 'muzzle_bombardcannon', 'muzzle_cannongalleon',
    *(f'smoke_{size}{where}' for size in ('tiny', 'small', 'medium', 'large') for where in ('', '_ground')),
    *(f'wake_{end}_{size}' for size in ('small', 'medium', 'large') for end in ('back', 'front')),
]


def from_sheet(sheet, at):
    """(image, anchor x, anchor y) of a frame of an atlas."""
    r, src = at['frame'], at['spriteSourceSize']
    # Turned frames are stored on their side, a quarter clockwise.
    w, h = (r['h'], r['w']) if at['rotated'] else (r['w'], r['h'])
    part = sheet.crop((r['x'], r['y'], r['x'] + w, r['y'] + h))
    if at['rotated']:
        part = part.transpose(Image.Transpose.ROTATE_90)
    pivot, full = at.get('pivot', {'x': 0.5, 'y': 0.5}), at['sourceSize']
    return part, full['w'] * pivot['x'] - src['x'], full['h'] * pivot['y'] - src['y']


def whole_image(path: Path):
    """The same for a frame in a file of its own, without its empty edges."""
    with Image.open(path) as img:
        img = img.convert('RGBA')
    x0, y0, x1, y1 = img.getchannel('A').getbbox() or (0, 0, 1, 1)
    return img.crop((x0, y0, x1, y1)), img.width / 2 - x0, img.height / 2 - y0


def particle_frames(folder: Path, name: str, scale: float):
    """(particle, [(key, trimmed frame)]) from its .json and the atlas it names."""
    path = folder / f'{name}.json'
    if not path.exists():
        return None, []
    # The game's files have trailing commas now and then.
    text = path.read_text(encoding='utf-8-sig')
    spec = json.loads(text)
    if 'AtlasImagesRaw' in spec:  # a file per frame
        raw = spec['AtlasImagesRaw']
        files = [folder / (raw['Format'].replace('\\', '/') % i) for i in range(raw['First'], raw['Last'] + 1)]
        layout, crop = files, whole_image
    else:
        atlas = folder / spec['AtlasFile'].replace('\\', '/')
        layout = json.loads(atlas.with_suffix('.json').read_text(encoding='utf-8-sig'))['frames']
        layout = list(layout.values()) if isinstance(layout, dict) else layout
        with Image.open(atlas) as img:
            sheet = img.convert('RGBA')

        def crop(at):
            return from_sheet(sheet, at)
    first, count = spec.get('ImageFirst', 0), spec.get('ImageCount', len(layout))
    angles = spec.get('ImageAngles', 1)
    per_angle = count // angles
    kept = extract.spread_frames(per_angle, FX_FRAMES if angles == 1 else FX_FRAMES_TURNING)
    size = scale * spec.get('Scale', 1)
    out = []
    for a in range(0, angles, max(1, angles // FX_ANGLES)):
        for i in kept:
            part, px, py = crop(layout[first + a * per_angle + i])
            part = part.resize((max(1, round(part.width * size)), max(1, round(part.height * size))), Image.LANCZOS)
            out.append((f'fx:{name}#{a}-{i}', (part, None, px * size, py * size)))
    seconds = spec.get('Duration') or (spec.get('Duration1', 2) + spec.get('Duration2', 2)) / 2
    keys = [k for k, _ in out]
    by_angle = [keys[i:i + len(kept)] for i in range(0, len(keys), len(kept))]
    entry = {'frames': by_angle if angles > 1 else keys, 'ms': round(seconds * 1000),
             'loop': 1 if spec.get('Type') == 'Loop' else 0, 'alpha': spec.get('Alpha', 1)}
    return entry, out


def shot_entry(dat, col, g):
    """How a projectile looks: arrows by angle and tilt, stones and balls spinning."""
    fc, ac = max(1, g.frame_count), max(1, g.angle_count)

    def keys(stem):
        frames = extract.spread_frames(fc, SHOT_TILTS if ac > 1 else SPIN_FRAMES + 1)
        if ac == 1 and fc > 1:
            frames = frames[:-1]  # the last one is the first of the next turn
        if col.count(stem) < fc * ac:
            frames = [0]
            if col.count(stem) < fc * ac and col.count(stem) != ac:
                return [[col.add(stem, 0)]]
            return [[col.add(stem, a)] for a in range(ac)]
        return [[col.add(stem, a * fc + f) for f in frames] for a in range(0, ac, max(1, ac // SHOT_ANGLES))]

    entry = {'frames': keys(g.file_name), 'ms': round(fc * g.frame_duration * 1000)}
    shadow = next((s for s in (extract.graphic(dat, d.graphic_id) for d in g.deltas) if s and '_shadow' in (s.file_name or '')), None)
    if shadow and col.count(shadow.file_name):
        entry['shadow'] = keys(shadow.file_name)
    return entry


def shots(dat, col):
    found = {}
    for civ in dat.civs[1:]:
        for unit in civ.units:
            if unit is None or not unit.type_50 or not unit.creatable:
                continue
            for pid in (unit.type_50.projectile_unit_id, unit.creatable.secondary_projectile_unit):
                shot = civ.units[pid] if 0 <= pid < len(civ.units) else None
                g = extract.graphic(dat, shot.standing_graphic[0]) if shot else None
                if g and (g.file_name or '').startswith('p_') and g.file_name not in found and col.count(g.file_name):
                    found[g.file_name] = shot_entry(dat, col, g)
    return found


def flag_parts(dat, col, gid, depth=0, ox=0, oy=0):
    """[{frames, ms, at}] for the flags among a graphic and its sub-graphics."""
    g = extract.graphic(dat, gid)
    if not g or depth > 3:
        return []
    out = []
    if '_flag' in (g.file_name or '') and col.count(g.file_name):
        fc = max(1, g.frame_count)
        frames = [col.add(g.file_name, i) for i in extract.spread_frames(fc, FLAG_FRAMES + 1)[:-1 if fc > 1 else None]]
        out.append({'frames': frames, 'ms': round(fc * g.frame_duration * 1000),
                    'at': [round(ox * col.scale, 1), round(oy * col.scale, 1)]})
    for d in g.deltas:
        if d.graphic_id >= 0 and d.graphic_id != gid:
            out += flag_parts(dat, col, d.graphic_id, depth + 1, ox + d.offset_x, oy + d.offset_y)
    return out


def fire_spots(dat, gid, scale, wanted):
    g = extract.graphic(dat, gid)
    spots = []
    for d in g.deltas if g else []:
        fire = extract.graphic(dat, d.graphic_id)
        name = fire.particle_effect_name if fire else ''
        if name:
            wanted.add(name)
            spots.append([name, round(d.offset_x * scale), round(d.offset_y * scale)])
    return spots


def per_civ(dat, col, civs, wanted, rally):
    """{civ id: {fires, flags, garrison, rally}} for the buildings it has."""
    upgrades = extract.age_upgrades(dat)
    out = {}
    for cid, data in civs.items():
        civ = dat.civs[int(cid)]
        mine = out[cid] = {'fires': {}, 'flags': {}, 'garrison': {}, 'snow': {}, 'rally': []}
        for bid in data['buildings']:
            last = {}
            for age in (1, 2, 3, 4):
                uid = extract.resolve_age(upgrades, int(bid), age)
                unit = civ.units[uid] if uid < len(civ.units) else None
                if unit is None:
                    continue
                burning = {d.damage_percent: d.graphic_id for d in unit.damage_graphics}
                looks = {
                    'fires': [fire_spots(dat, burning.get(p, -1), col.scale, wanted) for p in DAMAGE],
                    'flags': flag_parts(dat, col, unit.standing_graphic[0]),
                    'garrison': flag_parts(dat, col, unit.creatable.garrison_graphic) if unit.creatable else [],
                }
                snow = extract.graphic(dat, unit.building.snow_graphic_id) if unit.building else None
                if snow and col.count(snow.file_name or '') and not last:
                    mine['snow'][str(bid)] = {str(age): col.add(snow.file_name, 0)}
                for kind, value in looks.items():
                    # Only what changes from the age before (the viewer looks back).
                    if value != last.get(kind) and (any(value) or last.get(kind)):
                        mine[kind].setdefault(str(bid), {})[str(age)] = value
                    last[kind] = value
        g = extract.graphic(dat, civ.units[rally].standing_graphic[0]) if civ.units[rally] else None
        if g and col.count(g.file_name or ''):
            fc = max(1, g.frame_count)
            mine['rally'] = [col.add(g.file_name, i) for i in extract.spread_frames(fc, FLAG_FRAMES + 1)[:-1]]
    return out


def find_rally(dat):
    """The unit that draws the gather point flag, whose graphic depends on the civilization."""
    for unit in dat.civs[1].units:
        g = extract.graphic(dat, unit.standing_graphic[0]) if unit else None
        if g and '_waypoint_flag_' in (g.file_name or ''):
            return unit.id
    return 0


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--game', required=True, type=Path)
    ap.add_argument('--out', required=True, type=Path)
    args = ap.parse_args()
    manifest, civs = load(args.out)
    dat = extract.load_dat(args.game, Path(__file__).with_name('.dat-cache.pkl'))
    common = args.game / 'resources/_common'
    col = extract.Collector(common / 'drs/graphics', manifest['scale'])

    wanted = set(PARTICLES)
    flying = shots(dat, col)
    places = per_civ(dat, col, civs, wanted, find_rally(dat))
    fx = {}
    for name in sorted(wanted):
        entry, frames = particle_frames(common / 'particles', name, manifest['scale'])
        if not entry:
            print(f'no particle {name}')
            continue
        fx[name] = entry
        group = 'fx-fire' if name.startswith('fire') else f'fx-{name.split("_")[0]}'
        col.ready.setdefault(group, {}).update(frames)

    merge = Merge(args.out, manifest, civs, col)
    merge.add_frames()
    ref = merge.at.get
    manifest['tilePx'] = extract.TILE_PX * manifest['scale']
    manifest['shots'] = walk(flying, ref)
    manifest['fx'] = walk(fx, ref)
    for cid, mine in places.items():
        civs[cid].update({'fires': mine['fires'], 'flags': walk(mine['flags'], ref),
                          'garrison': walk(mine['garrison'], ref), 'snow': walk(mine['snow'], ref), 'rally': walk(mine['rally'], ref)})
    merge.write()


if __name__ == '__main__':
    main()
