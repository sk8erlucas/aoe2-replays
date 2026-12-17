"""Record the prepared browser, or turn anonymized captures into the site's image variants."""

import argparse
import json
import shutil
import subprocess
from pathlib import Path
from tempfile import TemporaryDirectory

ROOT = Path(__file__).resolve().parents[2]
PUBLIC = Path('apps/web/public/images')
DOCS = Path('docs/screenshots')
VISOR = PUBLIC / 'visor'
SPRITES = ROOT / 'apps/web/public/sprites'
RESOURCES = {'food': '59', 'wood': '349', 'gold': '66', 'stone': '102'}

# Inputs are manually framed so the recording and website use the same viewer.
OUTPUTS = {
    'viewer.png': [(DOCS / 'viewer.webp', 1600, 1000)],
    'analysis.png': [
        (DOCS / 'viewer-analysis.webp', 1600, 1000),
        (VISOR / 'analisis.webp', 960, 600),
        (VISOR / 'analisis-720.webp', 720, 450),
    ],
    'close-canvas.png': [
        (VISOR / 'cerca.webp', 960, 600),
        (VISOR / 'cerca-720.webp', 720, 450),
        (PUBLIC / 'og.jpg', 1200, 630),
    ],
    'map-canvas.png': [
        (DOCS / 'map.webp', 1240, 620),
        (VISOR / 'mapa.webp', 960, 480),
        (VISOR / 'mapa-720.webp', 720, 360),
    ],
    'farms-canvas.png': [(DOCS / 'farms.webp', 1080, 785)],
    'home.png': [(DOCS / 'home.webp', 1600, 1000)],
}


def ffmpeg(*args):
    subprocess.run(['ffmpeg', '-nostdin', '-hide_banner', '-loglevel', 'error', *args], check=True)


def pack_images(source):
    missing = [name for name in OUTPUTS if not (source / name).is_file()]
    if missing:
        raise SystemExit(f'Missing captures: {", ".join(missing)}')
    with TemporaryDirectory() as tmp:
        staged = []
        for name, variants in OUTPUTS.items():
            for path, width, height in variants:
                if name == 'map-canvas.png':
                    fit = (
                        f'scale={width}:{height}:force_original_aspect_ratio=decrease:flags=lanczos,'
                        f'pad={width}:{height}:(ow-iw)/2:(oh-ih)/2:color=0x0d0e0f'
                    )
                else:
                    fit = (
                        f'scale={width}:{height}:force_original_aspect_ratio=increase:flags=lanczos,'
                        f'crop={width}:{height}'
                    )
                output = Path(tmp) / f'{len(staged)}{path.suffix}'
                quality = ['-c:v', 'libwebp', '-quality', '82'] if path.suffix == '.webp' else ['-q:v', '3']
                ffmpeg('-i', str(source / name), '-vf', fit, '-frames:v', '1', *quality, str(output))
                staged.append((output, ROOT / path))
        for image, destination in staged:
            shutil.copyfile(image, destination)
            destination.chmod(0o644)


def resource_icons():
    manifest = json.loads((SPRITES / 'manifest.json').read_text(encoding='utf-8'))
    with TemporaryDirectory() as tmp:
        for job, object_id in RESOURCES.items():
            frame = manifest['gaia'][object_id][0]
            page, x, y, width, height, *_ = manifest['frames'][frame]
            atlas = manifest['pages'][page][0]
            fit = (
                f'format=rgba,crop={width}:{height}:{x}:{y},'
                'scale=24:24:force_original_aspect_ratio=decrease:flags=lanczos,'
                'pad=24:24:(ow-iw)/2:(oh-ih)/2:color=black@0'
            )
            icon = Path(tmp) / f'{job}.png'
            ffmpeg('-i', str(SPRITES / atlas), '-vf', fit, '-frames:v', '1', str(icon))
        for job in RESOURCES:
            destination = ROOT / VISOR / f'{job}.png'
            shutil.copyfile(Path(tmp) / f'{job}.png', destination)
            destination.chmod(0o644)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest='command', required=True)
    pack = commands.add_parser('pack-images')
    pack.add_argument('captures', type=Path)
    commands.add_parser('resource-icons')
    start = commands.add_parser('record-start')
    start.add_argument('output', type=Path)
    start.add_argument('--browser', default='coderabbit-agent-browser')
    stop = commands.add_parser('record-stop')
    stop.add_argument('--browser', default='coderabbit-agent-browser')
    compress = commands.add_parser('encode-video')
    compress.add_argument('capture', type=Path)
    compress.add_argument('output', type=Path)
    args = parser.parse_args()
    if args.command == 'pack-images':
        pack_images(args.captures)
    elif args.command == 'resource-icons':
        resource_icons()
    elif args.command == 'record-start':
        subprocess.run([args.browser, 'record', 'start', str(args.output.resolve())], check=True)
    elif args.command == 'record-stop':
        subprocess.run([args.browser, 'record', 'stop'], check=True)
    else:
        ffmpeg(
            '-n',
            '-i',
            str(args.capture),
            '-vf',
            'scale=1280:-2:force_original_aspect_ratio=decrease,setsar=1',
            '-c:v',
            'libx264',
            '-crf',
            '24',
            '-pix_fmt',
            'yuv420p',
            '-c:a',
            'aac',
            '-movflags',
            '+faststart',
            str(args.output),
        )


if __name__ == '__main__':
    main()
