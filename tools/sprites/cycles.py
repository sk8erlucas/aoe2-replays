"""Twice the frames of the walk, attack and work animations extract.py made: the ones in
between go into pages of their own, so the lighter viewer qualities, which draw one
frame of every two, download and decode only the first ones.

Usage:
  .venv/Scripts/python cycles.py --game "C:/Program Files (x86)/Steam/steamapps/common/AoE2DE" \
      --out ../../apps/web/public/sprites

Animations that already have them are left alone. Everything else keeps its pages (see merge.py).
"""
import argparse
from pathlib import Path

import extract
from merge import Merge, load


def between(col, g, angles, kept):
    """[[key]] by direction: the frame halfway to the next one, for each of the `kept`
    evenly spaced ones a cycle has. None if the graphic has too few."""
    fc, ac = max(1, g.frame_count), max(1, g.angle_count)
    step = fc // kept
    if step < 2 or ac % angles:
        return None
    keys = [[col.add(g.file_name, a * fc + i * step + step // 2) for i in range(kept)] for a in range(0, ac, ac // angles)]
    return keys if all(all(k) for k in keys) else None


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--game', required=True, type=Path)
    ap.add_argument('--out', required=True, type=Path)
    ap.add_argument('--dry-run', action='store_true', help='only count the frames it would add')
    args = ap.parse_args()
    manifest, civs = load(args.out)
    dat = extract.load_dat(args.game, Path(__file__).with_name('.dat-cache.pkl'))
    col = extract.Collector(args.game / 'resources/_common/drs/graphics', manifest['scale'])
    by_name = {g.file_name: g for g in dat.graphics if g and g.file_name}
    todo = []  # (entry, kind, [[key]] by direction)

    def ask(entry, kind, g, counts):
        have = entry.get(kind)
        if not have or not g or not g.file_name or len(have[0]) not in counts:
            return
        keys = between(col, g, len(have), len(have[0]))
        if keys:
            todo.append((entry, kind, keys))

    for cid, civ in civs.items():
        for uid, entry in civ['units'].items():
            unit = dat.civs[int(cid)].units[int(uid)]
            if 'sails' in entry or unit is None:
                continue
            if unit.dead_fish:
                ask(entry, 'walk', extract.graphic(dat, unit.dead_fish.walking_graphic),
                    (extract.WALK_FRAMES, extract.EXTRA_WALK_FRAMES) if int(uid) in (*extract.UNITS, extract.RELIC_MONK)
                    else (extract.EXTRA_WALK_FRAMES,))
            if unit.type_50:
                ask(entry, 'attack', extract.graphic(dat, unit.type_50.attack_graphic),
                    (extract.ATTACK_FRAMES,) if int(uid) in extract.UNITS else (extract.EXTRA_ATTACK_FRAMES,))
    for sex, roles in manifest['villagers'].items():
        for role, entry in roles.items():
            part = extract.VILLAGER_ROLES[role]
            for kind, stem, count in (('task', f'{part}_taskA', extract.TASK_FRAMES), ('walk', f'{part}_walkA', extract.WALK_FRAMES),
                                      ('carry', f'{role}_carrywalkA', extract.WALK_FRAMES),
                                      ('attack', f'{part}_attackA', extract.ATTACK_FRAMES)):
                ask(entry, kind, by_name.get(f'u_vil_{sex}_{stem}_x1'), (count,))
    print(f'{len(todo)} animations, {sum(map(len, col.requests.values()))} frames', flush=True)
    if args.dry_run or not todo:
        return

    merge = Merge(args.out, manifest, civs, col)
    merge.add_frames()
    for entry, kind, keys in todo:
        if all(k in merge.at for frames in keys for k in frames):
            entry[kind] = [[f for pair in zip(old, (merge.at[k] for k in new), strict=True) for f in pair]
                           for old, new in zip(entry[kind], keys, strict=True)]
    merge.write()


if __name__ == '__main__':
    main()
