"""Adds how the animals that give food move (walk and graze, every direction) to
the atlases extract.py made: a few minutes instead of over an hour.

Usage:
  .venv/Scripts/python animals.py --game "C:/Program Files (x86)/Steam/steamapps/common/AoE2DE" \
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
    animals = extract.animal_motions(dat, col)

    merge = Merge(args.out, manifest, civs, col)
    merge.add_frames()
    manifest['animals'] = walk(extract.animals_ok(animals, merge.at), merge.at.get)
    merge.write()


if __name__ == '__main__':
    main()
