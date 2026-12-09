"""Updates only the map objects (trees, mines, plants, cliffs...) and the houses of
the atlases extract.py made: a few minutes instead of over an hour.

Usage:
  .venv/Scripts/python gaia.py --game "C:/Program Files (x86)/Steam/steamapps/common/AoE2DE" \
      --out ../../apps/web/public/sprites

Everything else keeps its pages (see merge.py).
"""
import argparse
from pathlib import Path

import extract
from merge import Merge, load


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--game', required=True, type=Path)
    ap.add_argument('--out', required=True, type=Path)
    args = ap.parse_args()
    manifest, civs = load(args.out)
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

    merge = Merge(args.out, manifest, civs, col)
    merge.add_frames()
    at = merge.at
    for uid, keys in gaia.items():
        keys = [at[k] for k in keys if k in at]
        if keys:
            manifest['gaia'][str(uid)] = keys
    for (cid, age), looks in houses.items():
        parts = civs[cid]['buildings'].get(str(extract.HOUSE), {}).get(age)
        if parts and len(parts) == 1 and all(k in at for k in looks):
            parts[0][0] = [at[k] for k in looks]
    merge.write()


if __name__ == '__main__':
    main()
