"""Game sounds for the viewer: apps/web/public/sounds/{ui,units,combat,voices,ambience}.m4a + sounds.json.

What each unit, building and animal plays comes from the game's data file (the
Wwise event ids of its train, attack, dying and selection sounds); the interface sounds
(age up, technology researched, under attack...) are found by name: a Wwise event
id is the FNV-1 hash of its name in lower case. bank.py follows each event to its
.wem files, vgmstream decodes them and ffmpeg packs each group into one AAC file
("audio sprite"): one request per group, and every clip at a known offset.

Needs the game installed, the sprites tool's environment (genieutils-py, to read
the data file), vgmstream-cli (on the PATH, or --vgmstream) and ffmpeg. Run from tools/music:
    ../sprites/.venv/Scripts/python sounds.py [--vgmstream <vgmstream-cli>] [--game <AoE2DE>]
"""

import argparse
import hashlib
import json
import shutil
import struct
import subprocess
import sys
import tempfile
from pathlib import Path

import bank as wwise

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent / 'sprites'))

RATE = 44100
GAP = 0.25  # seconds of silence around each clip: AAC adds a short delay at the start
# Per group: how many takes of each sound (a random container has up to a dozen) and
# how long a clip can be (a collapse or a fanfare goes on; the start is what tells).
LIMITS = {'ui': (1, 6.0), 'units': (2, 3.0), 'combat': (3, 2.5), 'voices': (3, 3.0), 'ambience': (6, 10.0)}
BITRATE = {'ambience': '32k'}  # birds and wind in the background: less is enough

PACKAGES = ['Base.pck', 'Base.1.pck', 'DLC1.pck', 'DLC2.pck', 'DLC3.pck', 'DLCPortland.pck']

# Interface sounds, by Wwise event name: the kinds of packages/viewer/src/sounds.js
# that are not a unit's or a building's. Who hears each one is decided there.
UI = {
    'age_up': 'Play_Age_Up',
    'tech': 'Play_Technology_Researched',
    'under_attack': 'Play_Under_Attack',
    'town_under_attack': 'Play_Town_Under_Attack',
    'wonder_started': 'Play_Wonder_Started',
    'wonder_completed': 'Play_Wonder_Completed',
    'wonder_destroyed': 'play_wonder_destroyed',
    'eliminated': 'play_player_eliminated',
    'flare': 'play_Flare',
    'relic': 'Play_Relic_Pickup',
    'tribute': 'Play_Tribute',
    'convert': 'Play_Monk_Convert_Complete',
    'herd': 'play_animal_discovered',
    'victory': 'play_victory',
    'defeat': 'play_defeat',
    'market_buy': 'Play_Market_Buy',
    'market_sell': 'play_market_sell',
}


# Background of each kind of ground (packages/viewer/src/sounds.js, ambienceOf): Wwise
# events with dozens of takes (birds, wind, waves). The game plays them by what is on
# screen; the viewer does the same.
AMBIENCE = {
    'plains': 'plains',
    'forest': 'forest',
    'jungle': 'jungle',
    'ocean': 'Ocean',
    'lake': 'lake',
    'desert': 'Desert',
    'snow': 'Snow',
}

# A villager's work, by what the engine says it is doing: the sound of that job's
# work graphic (the lumberjack's axe, the miner's pick...). Farmers and foragers
# have none in the game.
WORK = {'tree': 123, 'gold': 579, 'stone': 124, 'build': 118, 'animal': 122}

# The game's mining and building blows are recorded some 15 dB under the axe's: they
# are raised to its peak, or they would not be heard under the rest.
WORK_PEAK = 0.18  # of full scale (-15 dB)


def work_event(dat, type_id):
    """(Wwise event, ms per blow) of a villager job's work graphic: one sound per loop of it."""
    u = dat.civs[1].units[type_id]
    for task in (u.bird.tasks if u and u.bird else None) or []:
        event = graphic_sound(dat, task.working_graphic_id)
        if event:
            g = dat.graphics[task.working_graphic_id]
            return event, round(g.frame_count * g.frame_duration * 1000)
    return 0, 0


def fnv1(name):
    h = 2166136261
    for c in name.lower().encode():
        h = ((h * 16777619) & 0xFFFFFFFF) ^ c
    return h


def unsigned(event):
    return event & 0xFFFFFFFF


def graphic_sound(dat, graphic_id):
    """The Wwise event of a graphic (its own, or the first of its per-angle sounds)."""
    if graphic_id is None or not 0 <= graphic_id < len(dat.graphics) or dat.graphics[graphic_id] is None:
        return 0
    g = dat.graphics[graphic_id]
    if g.wwise_sound_id:
        return unsigned(g.wwise_sound_id)
    for a in g.angle_sounds or []:
        if a.wwise_sound_id:
            return unsigned(a.wwise_sound_id)
    return 0


def unit_events(dat, type_id):
    """[train, attack, dying, selection] Wwise events of a unit (0 when it has none)."""
    for civ in dat.civs[1:]:
        u = civ.units[type_id] if type_id < len(civ.units) else None
        if u is None:
            continue
        attack = graphic_sound(dat, u.type_50.attack_graphic) if u.type_50 else 0
        return [
            unsigned(u.wwise_train_sound_id),
            attack,
            graphic_sound(dat, u.dying_graphic),
            unsigned(u.wwise_selection_sound_id),
        ]
    return [0, 0, 0, 0]


def building_events(dat, type_id):
    """[built, destroyed, selection] Wwise events of a building."""
    for civ in dat.civs[1:]:
        u = civ.units[type_id] if type_id < len(civ.units) else None
        if u is None:
            continue
        built = unsigned(u.building.wwise_construction_sound_id) if u.building else 0
        return [built, graphic_sound(dat, u.dying_graphic), unsigned(u.wwise_selection_sound_id)]
    return [0, 0, 0]


def decode(wem, vgmstream, work, seconds):
    """PCM (mono, RATE, 16-bit) of a .wem, cut at `seconds` (faded out over the last 0.3)."""
    src = work / 'in.wem'
    wav = work / 'out.wav'
    src.write_bytes(wem)
    subprocess.run([vgmstream, '-o', str(wav), str(src)], check=True, capture_output=True)
    pcm = subprocess.run(
        [
            'ffmpeg',
            '-v',
            'error',
            '-i',
            str(wav),
            '-ac',
            '1',
            '-ar',
            str(RATE),
            '-af',
            f'afade=t=in:d=0.05,afade=t=out:st={seconds - 0.3}:d=0.3',
            '-t',
            str(seconds),
            '-f',
            's16le',
            '-',
        ],
        check=True,
        capture_output=True,
    ).stdout
    return pcm


def trim_silence(pcm, threshold=96):
    """Drops the silent tail (and head) of a clip, so the sprite holds only sound."""
    samples = struct.unpack(f'<{len(pcm) // 2}h', pcm)
    loud = [i for i, s in enumerate(samples) if abs(s) > threshold]
    if not loud:
        return b''
    return pcm[loud[0] * 2 : (loud[-1] + 1) * 2]


def raise_peak(pcm, peak):
    """A quiet clip made louder until its peak is `peak` of full scale; a louder one, as it is."""
    samples = struct.unpack(f'<{len(pcm) // 2}h', pcm)
    top = max(map(abs, samples), default=0)
    gain = peak * 32767 / top if top else 1
    return struct.pack(f'<{len(samples)}h', *(round(s * gain) for s in samples)) if gain > 1 else pcm


def write_sprite(clips, path, bitrate='48k'):
    """Packs PCM clips into one AAC file; returns [(start, duration)] in seconds."""
    gap = b'\0\0' * int(GAP * RATE)
    raw = bytearray(gap)
    spans = []
    for pcm in clips:
        spans.append((round(len(raw) / 2 / RATE, 4), round(len(pcm) / 2 / RATE, 4)))
        raw += pcm + gap
    subprocess.run(
        [
            'ffmpeg',
            '-v',
            'error',
            '-y',
            '-f',
            's16le',
            '-ar',
            str(RATE),
            '-ac',
            '1',
            '-i',
            '-',
            '-c:a',
            'aac',
            '-b:a',
            bitrate,
            '-movflags',
            '+faststart',
            '-map_metadata',
            '-1',
            str(path),
        ],
        input=bytes(raw),
        check=True,
    )
    return spans


def main():
    from extract import load_dat

    ap = argparse.ArgumentParser(description=__doc__.split('\n')[0])
    ap.add_argument('--game', type=Path, default=Path('C:/Program Files (x86)/Steam/steamapps/common/AoE2DE'))
    ap.add_argument(
        '--vgmstream', default=shutil.which('vgmstream-cli'), help='vgmstream-cli (default: the one on the PATH)'
    )
    ap.add_argument('--out', type=Path, default=HERE.parent.parent / 'apps/web/public/sounds')
    ap.add_argument('--game-data', type=Path, default=HERE.parent.parent / 'apps/web/public/sprites/game-data.json')
    args = ap.parse_args()
    if not args.vgmstream:
        ap.error('vgmstream-cli is not on the PATH: install it (see README.md) or pass --vgmstream')

    dat = load_dat(args.game, HERE.parent / 'sprites/.dat-cache.pkl')
    game_data = json.loads(args.game_data.read_text(encoding='utf-8'))
    bank, streams = wwise.load([args.game / 'wwise' / p for p in PACKAGES])

    units = {int(t): unit_events(dat, int(t)) for t in [*game_data['units'], *game_data['animals']]}
    buildings = {int(t): building_events(dat, int(t)) for t in game_data['buildings']}
    ui = {key: fnv1(name) for key, name in UI.items()}
    ambience = {key: fnv1(name) for key, name in AMBIENCE.items()}
    work = {kind: work_event(dat, type_id) for kind, type_id in WORK.items()}

    # Which group (file) each event goes to: the interface first (small, loads fast).
    groups = {'ui': list(ui.values()), 'units': [], 'combat': [], 'voices': []}
    for train, attack, dying, selection in units.values():
        groups['units'].append(train)
        groups['combat'] += [attack, dying]
        groups['voices'].append(selection)
    for built, destroyed, selection in buildings.values():
        groups['units'].append(built)
        groups['combat'].append(destroyed)
        groups['voices'].append(selection)
    work_events = {event for event, _ in work.values()}
    groups['combat'] += [event for event, _ in work.values()]
    groups['ambience'] = list(ambience.values())  # last: the least needed, and the biggest

    args.out.mkdir(parents=True, exist_ok=True)
    events = {}  # event id -> [clip index]
    clips = []  # [group, start, duration]
    files = {}
    missing = []
    with tempfile.TemporaryDirectory() as tmp:
        scratch = Path(tmp)
        for group, ids in groups.items():
            pcm_clips = []
            variants, seconds = LIMITS[group]
            for event in dict.fromkeys(i for i in ids if i and i not in events):
                wems = wwise.event_media(bank, event)[:variants]
                indexes = []
                for wem in wems:
                    data = wwise.wem_bytes(bank, streams, wem)
                    pcm = decode(data, args.vgmstream, scratch, seconds) if data else b''
                    if event in work_events:
                        pcm = raise_peak(pcm, WORK_PEAK)
                    pcm = trim_silence(pcm)
                    if pcm:
                        indexes.append(len(clips) + len(pcm_clips))
                        pcm_clips.append(pcm)
                if indexes:
                    events[event] = indexes
                else:
                    missing.append(event)
            path = args.out / f'{group}.m4a'
            for span in write_sprite(pcm_clips, path, BITRATE.get(group, '48k')):
                clips.append([group, *span])
            files[group] = f'{group}.m4a?v={hashlib.sha256(path.read_bytes()).hexdigest()[:10]}'
            print(group, len(pcm_clips), 'clips', path.stat().st_size // 1024, 'KB')

    keep = lambda ev: ev if ev in events else 0  # noqa: E731
    manifest = {
        'files': files,
        'clips': clips,
        'events': {str(k): v for k, v in events.items()},
        'ui': {k: keep(v) for k, v in ui.items()},
        'ambience': {k: keep(v) for k, v in ambience.items()},
        'work': {k: [keep(e), ms] for k, (e, ms) in work.items() if keep(e)},
        'units': {str(t): [keep(e) for e in ev] for t, ev in units.items() if any(keep(e) for e in ev)},
        'buildings': {str(t): [keep(e) for e in ev] for t, ev in buildings.items() if any(keep(e) for e in ev)},
    }
    (args.out / 'sounds.json').write_text(json.dumps(manifest, separators=(',', ':')) + '\n', encoding='utf-8')
    print(
        len(events),
        'events,',
        len(clips),
        'clips;',
        len(missing),
        'events without sound:',
        [hex(m) for m in missing[:10]],
    )


if __name__ == '__main__':
    main()
