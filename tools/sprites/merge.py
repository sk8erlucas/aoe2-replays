"""Partial updates of the atlases extract.py made (gaia.py, ships.py, villagers.py, motions.py,
animals.py): new frames go in, everything else keeps its pages, and the frames and pages nothing refers to any
more are left out of the manifest, and their files deleted."""
import json
from pathlib import Path

import extract


FLYING = ('flags', 'garrison', 'snow', 'rally')  # what effects.py adds to a civilization
# What sits next to frame references without being one: pixels, times, names, places.
PLAIN = ('sailAt', 'ms', 'fallMs', 'loop', 'alpha', 'at')


def walk(value, change):
    """The same nested lists and dicts with every frame reference changed."""
    if isinstance(value, dict):
        # Sail offsets are pixels and the length of a cycle is a time, not frames.
        return {k: v if k in PLAIN else walk(v, change) for k, v in value.items()}
    if isinstance(value, list):
        return [walk(v, change) for v in value]
    return None if value is None else change(value)


def load(out: Path):
    """(manifest, {civ id: its data}) as published."""
    manifest = json.loads((out / 'manifest.json').read_text(encoding='utf-8'))
    civs = {c: json.loads((out / 'civs' / f'{c}.json').read_text(encoding='utf-8')) for c in manifest['civs']}
    # Their frame indices are the manifest's: a mix (an interrupted run) can't be merged.
    mixed = [c for c, civ in civs.items() if civ.get('generation') != manifest.get('generation')]
    if mixed:
        raise SystemExit(f'civs/{mixed[0]}.json is not from the same run as manifest.json: run extract.py again')
    return manifest, civs


class Merge:
    def __init__(self, out: Path, manifest: dict, civs: dict, col: extract.Collector):
        self.out, self.manifest, self.civs, self.col = out, manifest, civs, col
        self.frames = list(manifest['frames'])
        self.pages = [tuple(p) for p in zip(manifest['pages'], manifest['pagesLow'])]
        self.at = {}  # key -> frame index, for the new frames

    def add_frames(self):
        """Decodes and packs what the collector asked for; new frames go after the old ones."""
        entries = self.col.pack(self.out)
        page_at = {}
        for key, e in entries.items():
            if e['p'] not in page_at:
                page_at[e['p']] = len(self.pages)
                self.pages.append((extract.PAGE_FILES[e['p']], extract.LOW_FILES[e['p']]))
            self.at[key] = len(self.frames)
            self.frames.append([page_at[e['p']], e['x'], e['y'], e['w'], e['h'], e['ax'], e['ay'], e['m']])

    def write(self):
        manifest, civs, frames, pages = self.manifest, self.civs, self.frames, self.pages
        used = set()
        walk([manifest['gaia'], manifest['villagers'], manifest.get('fish', {}), manifest.get('birds', {}),
              manifest.get('shots', {}), manifest.get('fx', {}), manifest.get('animals', {})], used.add)
        for civ in civs.values():
            walk([civ['units'], civ['rubble'], civ.get('sites', {}), civ.get('open', {}), *(civ.get(k, {}) for k in FLYING)], used.add)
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
        manifest['fish'] = walk(manifest.get('fish', {}), frame_index.get)
        for kind in ('birds', 'shots', 'fx', 'animals'):
            manifest[kind] = walk(manifest.get(kind, {}), frame_index.get)
        for civ in civs.values():
            civ['sites'] = walk(civ.get('sites', {}), frame_index.get)
            civ['open'] = walk(civ.get('open', {}), frame_index.get)
            for kind in FLYING:
                civ[kind] = walk(civ.get(kind, {}), frame_index.get)
            civ['units'] = walk(civ['units'], frame_index.get)
            civ['rubble'] = walk(civ['rubble'], frame_index.get)
            for ages in civ['buildings'].values():
                for parts in ages.values():
                    for p in parts:
                        p[0] = walk(p[0], frame_index.get)
        extract.write_manifest(self.out, {**manifest, 'civs': civs})

        files = {f for p in kept_pages for side in pages[p] for f in side if f}
        gone = [f for p in pages for side in p for f in side if f and f not in files]
        for f in gone:
            (self.out / f).unlink(missing_ok=True)
        print(f'{len(kept)} frames in {len(kept_pages)} pages, {len(set(gone))} old files deleted')

