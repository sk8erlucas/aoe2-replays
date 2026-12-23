"""Updates only the ships made of a hull and sails, and the fish, in the atlases
extract.py made: about five minutes instead of over an hour.

Usage:
  .venv/Scripts/python ships.py --game "C:/Program Files (x86)/Steam/steamapps/common/AoE2DE" \
      --out ../../apps/web/public/sprites

Everything else keeps its pages (see merge.py).
"""
import argparse
from pathlib import Path

import extract
from merge import Merge, load, walk


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--game', required=True, type=Path)
    ap.add_argument('--out', required=True, type=Path)
    args = ap.parse_args()
    manifest, civs = load(args.out)
    dat = extract.load_dat(args.game, Path(__file__).with_name('.dat-cache.pkl'))
    col = extract.Collector(args.game / 'resources/_common/drs/graphics', manifest['scale'])

    ships = {}  # (civ, unit) -> entry
    for cid in civs:
        for unit in dat.civs[int(cid)].units:
            if unit is None or not unit.creatable or unit.creatable.hero_mode:
                continue
            if unit.id not in extract.UNITS and not any(t.unit_id >= 0 for t in unit.creatable.train_locations):
                continue
            entry = extract.ship_entry(dat, col, unit)
            if entry:
                ships[cid, str(unit.id)] = entry

    fish = extract.fish_frames(dat, col)

    merge = Merge(args.out, manifest, civs, col)
    merge.add_frames()
    for (cid, uid), entry in ships.items():
        if extract.ship_ok(entry, merge.at):
            # How it sinks is motions.py's.
            kept = {k: v for k, v in civs[cid]['units'].get(uid, {}).items() if k in ('fall', 'fallMs')}
            civs[cid]['units'][uid] = {**walk(entry, merge.at.get), **kept}
    manifest['fish'] = {str(uid): walk(e, merge.at.get) for uid, e in extract.fish_ok(fish, merge.at).items()}
    merge.write()


if __name__ == '__main__':
    main()
