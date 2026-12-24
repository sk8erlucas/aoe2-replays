"""Exports the game's interface art for the viewer: resource icons, round menu buttons and panel frames.

  .venv/Scripts/python ui.py --game "C:/Program Files (x86)/Steam/steamapps/common/AoE2DE" \
      --out ../../apps/web/public/sprites

Writes to <out>/ui/:
- icons.webp: food, wood, gold, stone, population, idle villagers and the four
  age shields (Western), 48 px each, in that order.
- menu.webp: round buttons (panels, chat, score, settings, help and the minimap's
  colour, grey and no-terrain modes), one row each, with the normal, hover and
  pressed looks in three 64 px columns.
- bar.webp: the resource bar frame (Western architecture) without its age scroll,
  for a CSS border-image.
- deck.webp: the parchment panel under the map (selection panel, without the chains and the sword).
- map.webp: the minimap frame, with the diamond hollowed out so the map shows through.
- emblems/<civ>.webp and emblems.json: each civilization's faded emblem, the
  watermark of the game's selection panel, trimmed to 120 px tall.
- stats.webp: the selection panel's stat icons (hit points, melee and pierce
  attack, melee and pierce armour, range, speed, garrison, food, wood, gold,
  stone), 32 px each, in that order.
- cursor.png: the game's pointer (the gauntlet), 32 px, hotspot at its tip (0, 0).
"""

import argparse
import json
from pathlib import Path

from PIL import Image, ImageDraw

ICONS = ['resource_food', 'resource_wood', 'resource_gold', 'resource_stone', 'pop', 'idle-villager_normal']
AGES = ['dark', 'feudal', 'castle', 'imperial']
STATS = [
    'hp',
    'damage',
    'pierceAttack',
    'armor',
    'range-armor',
    'range',
    'movementSpeed',
    'garrison',
    'food',
    'wood',
    'gold',
    'stone',
]
MENU = [
    'menu_objectives',
    'menu_chat',
    'minimap_playerstats',
    'menu_settings',
    'minimap_help',
    'minimap_mode_color',
    'minimap_mode_grayscale',
    'minimap_mode_noterrain',
]
STATES = ['normal', 'hover', 'active']


def load(path):
    return Image.open(path).convert('RGBA')


def strip(images, size):
    """Images side by side in square cells, each fitted and centred (the shields are wider than tall)."""
    sheet = Image.new('RGBA', (size * len(images), size))
    for i, im in enumerate(images):
        k = size / max(im.size)
        im = im.resize((round(im.width * k), round(im.height * k)), Image.LANCZOS)
        sheet.alpha_composite(im, (size * i + (size - im.width) // 2, (size - im.height) // 2))
    return sheet


def save(im, path):
    im.save(path, 'WEBP', quality=88, method=6)
    print(f'{path.name}: {im.width}x{im.height}, {path.stat().st_size // 1024} KB')


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--game', required=True)
    ap.add_argument('--out', required=True)
    args = ap.parse_args()
    root = Path(args.game) / 'widgetui' / 'textures' / 'ingame'
    icons, panels = root / 'icons', root / 'panels' / 'WEST'
    out = Path(args.out) / 'ui'
    out.mkdir(parents=True, exist_ok=True)

    shields = [load(panels / f'shield_{a}_age_west_normal.png') for a in AGES]
    save(strip([load(icons / f'{n}.png') for n in ICONS] + shields, 48), out / 'icons.webp')

    save(strip([load(root / 'staticons' / f'{n}.png') for n in STATS], 32), out / 'stats.webp')

    rows = [strip([load(icons / f'{n}_{s}.png') for s in STATES], 64) for n in MENU]
    menu = Image.new('RGBA', (64 * len(STATES), 64 * len(rows)))
    for i, row in enumerate(rows):
        menu.alpha_composite(row, (0, 64 * i))
    save(menu, out / 'menu.webp')

    # The bar is 116 px tall before its hanging ornaments; the age scroll sits at x 1175-1250.
    bar = load(panels / 'resource-panel.png')
    left, right = bar.crop((0, 0, 500, 116)), bar.crop((1300, 0, 1670, 116))
    joined = Image.new('RGBA', (left.width + right.width, 116))
    joined.alpha_composite(left, (0, 0))
    joined.alpha_composite(right, (left.width, 0))
    save(joined.resize((joined.width // 2, 58), Image.LANCZOS), out / 'bar.webp')

    # The chains hanging over its top edge are covered with a clean piece of the same edge.
    deck = load(panels / 'single-selection-panel.png')
    clean = deck.crop((300, 50, 420, 100))
    for x in (520, 1020):
        deck.paste(clean, (x, 50))
    deck = deck.crop((0, 50, 1240, 413))
    save(deck.resize((deck.width // 2, deck.height // 2), Image.LANCZOS), out / 'deck.webp')

    frame = load(panels / 'map-panel.png').crop((33, 9, 860, 413))
    ImageDraw.floodfill(frame, (frame.width // 2, frame.height // 2), (0, 0, 0, 0), thresh=24)
    save(frame.resize((frame.width // 2, frame.height // 2), Image.LANCZOS), out / 'map.webp')

    (out / 'emblems').mkdir(exist_ok=True)
    names = []
    for f in sorted((root / 'emblems').glob('*.png')):
        im = load(f)
        im = im.crop(im.getbbox())
        im = im.resize((round(im.width * 120 / im.height), 120), Image.LANCZOS)
        im.save(out / 'emblems' / f'{f.stem}.webp', 'WEBP', quality=85, method=6)
        names.append(f.stem)
    (out / 'emblems.json').write_text(json.dumps(names) + '\n', encoding='utf-8', newline='\n')
    print(f'emblems: {len(names)}')

    cursor = Image.open(Path(args.game) / 'resources' / '_common' / 'cursors' / 'default32x32.cur').convert('RGBA')
    cursor.save(out / 'cursor.png')


if __name__ == '__main__':
    main()
