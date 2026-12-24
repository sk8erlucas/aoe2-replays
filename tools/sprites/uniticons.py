"""Icons of the units and buildings the viewer knows, for its selection panel:
unit-icons.webp (48 px each) and unit-icons.json ({ size, cols, icons: { type id: cell } }).

The game keeps them in widgetui/textures/ingame/units and .../buildings as
NNN_name.dds, NNN being the type's icon_id in the data file. Which types: those
in game-data.json (trained units, buildings, Gaia resources and animals).

    .venv/Scripts/python uniticons.py --game "<game folder>" --out ../../apps/web/public/sprites
"""

import argparse
import json
import re
from pathlib import Path

from PIL import Image

SIZE = 48
COLS = 20
BUILDING = 80  # unit type of buildings in the data file
MINES = [66, 102]  # gold and stone: the replay's mines carry no type
FEMALE_VILLAGER = 293  # trained as 83, but drawn and named as either


def icon_files(folder: Path):
    files = {}
    for f in folder.iterdir():
        m = re.match(r'(\d+)_', f.name)
        if m:
            files.setdefault(int(m.group(1)), f)
    return files


def build(dat, game: Path, out: Path):
    data = json.loads((out / 'game-data.json').read_text(encoding='utf-8'))
    wanted = {int(k) for part in ('units', 'buildings', 'gaia', 'animals') for k in data.get(part, {})}
    wanted |= {*MINES, FEMALE_VILLAGER}
    folder = game / 'widgetui/textures/ingame'
    units, buildings = icon_files(folder / 'units'), icon_files(folder / 'buildings')
    cells, images, icons = {}, [], {}
    for type_id in sorted(wanted):
        unit = next((c.units[type_id] for c in dat.civs if type_id < len(c.units) and c.units[type_id]), None)
        if unit is None or unit.icon_id < 0:
            continue
        source = (buildings if unit.type == BUILDING else units).get(unit.icon_id)
        if source is None:
            continue
        if source not in cells:
            cells[source] = len(images)
            images.append(Image.open(source).convert('RGBA').resize((SIZE, SIZE), Image.LANCZOS))
        icons[type_id] = cells[source]
    rows = (len(images) + COLS - 1) // COLS
    atlas = Image.new('RGBA', (COLS * SIZE, rows * SIZE))
    for i, im in enumerate(images):
        atlas.paste(im, ((i % COLS) * SIZE, (i // COLS) * SIZE))
    atlas.save(out / 'unit-icons.webp', 'WEBP', quality=85, method=6)
    (out / 'unit-icons.json').write_text(
        json.dumps({'size': SIZE, 'cols': COLS, 'icons': icons}, separators=(',', ':')), encoding='utf-8'
    )
    print(f'unit icons: {len(images)} icons for {len(icons)} of {len(wanted)} types')


def main():
    from extract import load_dat

    ap = argparse.ArgumentParser()
    ap.add_argument('--game', required=True, type=Path)
    ap.add_argument('--out', required=True, type=Path)
    args = ap.parse_args()
    build(load_dat(args.game, Path(__file__).with_name('.dat-cache.pkl')), args.game, args.out)


if __name__ == '__main__':
    main()
