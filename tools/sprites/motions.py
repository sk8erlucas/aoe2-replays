"""Updates only how units fall and the bodies they leave, monks with a relic, the
stages of a building going up, open gates and birds flapping, in the atlases
extract.py made: a few minutes instead of over an hour.

Usage:
  .venv/Scripts/python motions.py --game "C:/Program Files (x86)/Steam/steamapps/common/AoE2DE" \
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
    moving, birds = extract.motions(dat, col, civs)

    merge = Merge(args.out, manifest, civs, col)
    merge.add_frames()
    extract.attach_motions(civs, moving, merge.at, lambda keys: walk(keys, merge.at.get))
    manifest['birds'] = {uid: walk(b, merge.at.get) for uid, b in birds.items() if extract.all_in(b['frames'], merge.at)}
    merge.write()


if __name__ == '__main__':
    main()
