"""Updates only the map objects (trees, mines, plants, cliffs...) and the houses of
the atlases extract.py made: a few minutes instead of over an hour.

Usage:
  .venv/Scripts/python gaia.py --game "C:/Program Files (x86)/Steam/steamapps/common/AoE2DE" \
      --out ../../apps/web/public/sprites

Everything else keeps its pages. Frames and pages nothing refers to any more are
left out of the manifest, and their files deleted.
"""
import argparse
import json
from pathlib import Path

import extract


def walk(value, change):
    """The same nested lists and dicts with every frame reference changed."""
    if isinstance(value, dict):
        return {k: walk(v, change) for k, v in value.items()}
    if isinstance(value, list):
        return [walk(v, change) for v in value]
    return change(value)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--game', required=True, type=Path)
    ap.add_argument('--out', required=True, type=Path)
    args = ap.parse_args()
    manifest = json.loads((args.out / 'manifest.json').read_text(encoding='utf-8'))
    civs = {c: json.loads((args.out / 'civs' / f'{c}.json').read_text(encoding='utf-8')) for c in manifest['civs']}
    dat = extract.load_dat(args.game, Path(__file__).with_name('.dat-cache.pkl'))
    col = extract.Collector(args.game / 'resources/_common/drs/graphics', manifest['scale'])
    upgrades = extract.age_upgrades(dat)

    # Animals stay as they are: their frames don't change here.
    gaia = {uid: keys for uid, keys in extract.gaia_keys(dat, col).items() if not keys[0].startswith('a_')}
    for stem in [s for s in col.requests if s.startswith('a_')]:
        del col.requests[stem]
    houses = {}  # (civ, age) -> [key per look]
    for cid in civs:
        units = dat.civs[int(cid)].units
        uid = extract.HOUSE
        for age in (1, 2, 3, 4):
            uid = upgrades.get(age, {}).get(uid) or upgrades.get(age, {}).get(extract.HOUSE) or uid
            g = extract.graphic(dat, units[uid].standing_graphic[0]) if units[uid] else None
            looks = extract.house_looks(col, g.file_name) if g and g.file_name and not g.deltas else None
            if looks:
                houses[cid, str(age)] = looks

    print(f'decoding {len(col.requests)} files', flush=True)
    col.materialize()
    groups = {}
    for key in col.frames:
        groups.setdefault(extract.group_of(key.split('#')[0]), []).append(key)
    entries = {}
    for group, keys in sorted(groups.items()):
        entries.update(extract.pack(col.frames, keys, args.out, group))
        print(f'{group}: {len(keys)} frames', flush=True)

    # New frames go after the old ones; then whatever nothing uses is dropped.
    frames = list(manifest['frames'])
    pages = [tuple(p) for p in zip(manifest['pages'], manifest['pagesLow'])]
    page_at, at = {}, {}
    for key, e in entries.items():
        if e['p'] not in page_at:
            page_at[e['p']] = len(pages)
            pages.append((extract.PAGE_FILES[e['p']], extract.LOW_FILES[e['p']]))
        at[key] = len(frames)
        frames.append([page_at[e['p']], e['x'], e['y'], e['w'], e['h'], e['ax'], e['ay'], e['m']])
    for uid, keys in gaia.items():
        keys = [at[k] for k in keys if k in at]
        if keys:
            manifest['gaia'][str(uid)] = keys
    for (cid, age), looks in houses.items():
        parts = civs[cid]['buildings'].get(str(extract.HOUSE), {}).get(age)
        if parts and len(parts) == 1 and all(k in at for k in looks):
            parts[0][0] = [at[k] for k in looks]

    used = set()
    walk([manifest['gaia'], manifest['villagers']], used.add)
    for civ in civs.values():
        walk([civ['units'], civ['rubble']], used.add)
        for ages in civ['buildings'].values():
            for parts in ages.values():
                walk([p[0] for p in parts], used.add)
    kept = sorted(used)
    frame_index = {old: new for new, old in enumerate(kept)}
    kept_pages = sorted({frames[i][0] for i in kept})
    page_index = {old: new for new, old in enumerate(kept_pages)}
    manifest['frames'] = [[page_index[frames[i][0]], *frames[i][1:]] for i in kept]
    manifest['pages'] = [pages[p][0] for p in kept_pages]
    manifest['pagesLow'] = [pages[p][1] for p in kept_pages]
    manifest['gaia'] = walk(manifest['gaia'], frame_index.get)
    manifest['villagers'] = walk(manifest['villagers'], frame_index.get)
    for civ in civs.values():
        civ['units'] = walk(civ['units'], frame_index.get)
        civ['rubble'] = walk(civ['rubble'], frame_index.get)
        for ages in civ['buildings'].values():
            for parts in ages.values():
                for p in parts:
                    p[0] = walk(p[0], frame_index.get)
    extract.write_manifest(args.out, {**manifest, 'civs': civs})

    files = {f for p in kept_pages for side in pages[p] for f in side if f}
    gone = [f for p in pages for side in p for f in side if f and f not in files]
    for f in gone:
        (args.out / f).unlink(missing_ok=True)
    print(f'{len(kept)} frames in {len(kept_pages)} pages, {len(set(gone))} old files deleted')


if __name__ == '__main__':
    main()
