"""Updates only the villager jobs (work, walk with the tool and with a load) in the
atlases extract.py made: a few minutes instead of over an hour.

Usage:
  .venv/Scripts/python villagers.py --game "C:/Program Files (x86)/Steam/steamapps/common/AoE2DE" \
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
    by_name = {g.file_name: g for g in dat.graphics if g and g.file_name}
    villagers = extract.villager_keys(by_name, col)

    merge = Merge(args.out, manifest, civs, col)
    merge.add_frames()
    manifest['villagers'] = walk(extract.villagers_ok(villagers, merge.at), merge.at.get)
    merge.write()


if __name__ == '__main__':
    main()
