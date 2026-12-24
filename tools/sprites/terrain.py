"""Extracts the game's terrain textures for the viewer.

  .venv/Scripts/python terrain.py --game "C:/Program Files (x86)/Steam/steamapps/common/AoE2DE" \
      --out ../../apps/web/public/sprites

Writes terrain/<texture>.<hash>.webp and terrain.json:
  {"tilePx": 32, "textures": {"g_grs": ["terrain/g_grs.<hash>.webp", 16, "#5f8a33"]},
   "terrains": {"0": "g_grs", ...},
   "blend": {"0": [110, 0, "grass"], ...}, "blends": [...], "masks": {"grass": ...}}
Each texture is a top-down square that repeats every N tiles (second field);
the colour is its average, for the zoomed-out map before textures load.
Which texture each terrain id uses comes from the game data file, like how it meets
its neighbours (blend): the one with the higher priority spills over the others, with
the shape of its kind (blends[kind]: 8 x 8 tiles, see blend.js in the viewer) broken up
by its own mask, which repeats every MASK_TILES tiles.
"""

import argparse
import hashlib
import json
from pathlib import Path

from PIL import Image

from extract import load_dat, save_hashed

# Game textures (2x) have 128 texels per tile side; we keep 32, enough for the
# viewer's closest zoom.
GAME_TEXELS_PER_TILE = 128
TEXELS_PER_TILE = 32
# terrain/blends, by blend_type.
BLENDS = ['landland', 'farmland', 'watershore', 'waterwater', 'shallowswater', 'roadland', 'icewater', 'snowland']
BLEND_TILES = 8
MASK_TILES = 4


def save_mask(src: Path, out_dir: Path, name: str, side: int) -> str:
    """A grey mask, lossless: the viewer reads its levels."""
    img = Image.open(src).convert('L').resize((side, side), Image.LANCZOS).convert('RGB')
    tmp = out_dir / f'{name}.tmp.webp'
    img.save(tmp, 'WEBP', lossless=True, method=6)
    final = f'{name}.{hashlib.sha1(tmp.read_bytes()).hexdigest()[:10]}.webp'
    tmp.replace(out_dir / final)
    return f'terrain/{final}'


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--game', type=Path, required=True)
    ap.add_argument('--out', type=Path, required=True)
    ap.add_argument('--quality', type=int, default=82)
    args = ap.parse_args()

    tex_dir = args.game / 'resources/_common/terrain/textures/2x'
    out_dir = args.out / 'terrain'
    out_dir.mkdir(parents=True, exist_ok=True)
    for old in out_dir.glob('*.webp'):
        old.unlink()

    dat = load_dat(args.game, Path(__file__).with_name('.dat-cache.pkl'))
    terrains, textures, blend, masks = {}, {}, {}, {}
    folder = args.game / 'resources/_common/terrain'
    blends = [save_mask(folder / 'blends' / f'{b}.png', out_dir, f'blend_{b}', BLEND_TILES * TEXELS_PER_TILE) for b in BLENDS]
    for tid, t in enumerate(dat.terrain_block.terrains):
        name = (t.name_2 or '').strip()
        if not t.enabled or not name.startswith('g_'):
            continue
        src = tex_dir / f'{name}.dds'
        if not src.exists():
            continue
        if name not in textures:
            img = Image.open(src).convert('RGB')
            tiles = max(1, img.width // GAME_TEXELS_PER_TILE)
            img = img.resize((tiles * TEXELS_PER_TILE, tiles * TEXELS_PER_TILE), Image.LANCZOS)
            r, g, b = img.resize((1, 1), Image.BOX).getpixel((0, 0))
            file = save_hashed(img, out_dir, name, args.quality)
            textures[name] = [f'terrain/{file}', tiles, f'#{r:02x}{g:02x}{b:02x}']
        terrains[str(tid)] = name
        mask = Path((t.overlay_mask_name or '').strip()).stem
        if mask and mask not in masks and (folder / 'masks' / f'{mask}.png').exists():
            masks[mask] = save_mask(folder / 'masks' / f'{mask}.png', out_dir, f'mask_{mask}', MASK_TILES * TEXELS_PER_TILE)
        blend[str(tid)] = [t.blend_priority, t.blend_type if t.blend_type < len(BLENDS) else 0, mask if mask in masks else None]

    manifest = {'tilePx': TEXELS_PER_TILE, 'textures': textures, 'terrains': terrains, 'blend': blend, 'blends': blends, 'masks': masks}
    (args.out / 'terrain.json').write_text(json.dumps(manifest, separators=(',', ':')), encoding='utf-8')
    size = sum(f.stat().st_size for f in out_dir.glob('*.webp'))
    print(f'{len(terrains)} terrains, {len(textures)} textures, {size // 1024} KB')


if __name__ == '__main__':
    main()
