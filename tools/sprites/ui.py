"""Exports the game's interface art for the viewer: resource icons, round menu buttons and panel frames.

  .venv/Scripts/python ui.py --game "C:/Program Files (x86)/Steam/steamapps/common/AoE2DE" \
      --out ../../apps/web/public/sprites

Writes to <out>/ui/:
- icons.webp: food, wood, gold, stone and population, 48 px each, in that order.
- menu.webp: round buttons (panels, chat, score, settings, help), one row each,
  with the normal, hover and pressed looks in three 64 px columns.
- bar.webp: the resource bar frame (Western architecture) without its age scroll,
  for a CSS border-image.
- deck.webp: the parchment panel under the map (selection panel, without the chains and the sword).
- map.webp: the minimap frame, with the diamond hollowed out so the map shows through.
"""

import argparse
from pathlib import Path

from PIL import Image, ImageDraw

ICONS = ['resource_food', 'resource_wood', 'resource_gold', 'resource_stone', 'pop']
MENU = ['menu_objectives', 'menu_chat', 'minimap_playerstats', 'menu_settings', 'minimap_help']
STATES = ['normal', 'hover', 'active']


def load(path):
    return Image.open(path).convert('RGBA')


def strip(images, size):
    sheet = Image.new('RGBA', (size * len(images), size))
    for i, im in enumerate(images):
        sheet.alpha_composite(im.resize((size, size), Image.LANCZOS), (size * i, 0))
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

    save(strip([load(icons / f'{n}.png') for n in ICONS], 48), out / 'icons.webp')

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


if __name__ == '__main__':
    main()
