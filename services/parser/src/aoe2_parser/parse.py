"""Parse a .aoe2record into the normalized JSON contract (schema_version 1)."""

import io
import json
import math
import struct

from mgz import fast

from aoe2_parser import reference
from aoe2_parser.vendor import mgz_actions, mgz_body, mgz_header, mgz_sync

mgz_actions.install()
mgz_body.install()
mgz_sync.install()

SCHEMA_VERSION = 1

# Lowest save version this parser has been tested against, and the highest.
# Anything above MAX_TESTED_SAVE is attempted but flagged as untested.
MIN_SAVE = 61.5
MAX_TESTED_SAVE = 68.9

# Far beyond any real match; a larger clock means a corrupt body. It also keeps
# the value inside the database's 32-bit column.
MAX_DURATION_MS = 7 * 24 * 3600 * 1000


class ReplayError(Exception):
    """Base error. `code` is stable and safe to show to users."""

    code = 'invalid_replay'

    def __init__(self, message):
        super().__init__(message)
        self.message = message


class UnsupportedVersion(ReplayError):
    code = 'unsupported_version'


class CorruptReplay(ReplayError):
    code = 'corrupt_replay'


def _text(value):
    if isinstance(value, bytes):
        value = value.decode('utf-8', errors='replace')
    # Postgres can store NUL neither in text nor in jsonb.
    return value.replace('\x00', '') if isinstance(value, str) else value


# The lobby's "reveal map" setting. Explored: the whole map starts explored (the
# terrain shows, the fog of war still hides the enemy); all visible: no fog at all.
REVEAL_MAP = {0: 'normal', 1: 'explored', 2: 'all_visible', 3: 'no_fog'}


def _parse_header(data):
    try:
        header = mgz_header.parse(io.BytesIO(data))
    except RuntimeError as e:
        raise CorruptReplay(f'could not parse header: {e}') from e
    if header['de'] is None:
        raise UnsupportedVersion(f'only Definitive Edition replays are supported (got {header["version"]})')
    if header['save_version'] < MIN_SAVE:
        raise UnsupportedVersion(f'save version {header["save_version"]} is older than {MIN_SAVE}')
    return header


def _players(header):
    # The DE section has the reliable civ/color/team; the player section has positions.
    positions = {p['number']: p for p in header['players']}
    players = []
    for p in header['de']['players']:
        if p['number'] < 1:
            continue
        start = positions.get(p['number'], {}).get('position')
        players.append(
            {
                'number': p['number'],
                'name': _text(p['name']),
                'profile_id': p['profile_id'] if p['profile_id'] not in (0, 0xFFFFFFFF) else None,
                'civilization_id': p['civilization_id'],
                'civilization': reference.civilization_name(p['civilization_id']),
                'color_id': p['color_id'],
                'team_id': p['team_id'],
                'is_ai': bool(p['ai_name']),
                'start': {'x': start['x'], 'y': start['y']} if start else None,
            }
        )
    return players


def _map(header):
    m = header['map']
    map_id = header['de'].get('rms_map_id')
    return {
        'id': map_id,
        'name': reference.map_name(map_id),
        'size': m['dimension'],
        # size * size entries; tile (x, y) is at index y * size + x.
        'terrain': [t[0] for t in m['tiles']],
        'elevation': [t[1] for t in m['tiles']],
    }


DEAD = 7  # object state
WOOD, STONE = 1, 2
RESOURCES = {0, WOOD, STONE, 3}  # food, wood, stone, gold
TREE_WOOD = 100


def _initial_objects(header):
    objects = []
    for p in header['players']:
        for o in p.get('objects', []):
            # Leftovers of the map's generation: trees already dead under the living ones.
            if o['state'] == DEAD:
                continue
            item = {
                'id': o['instance_id'],
                'player': p['number'],
                'type_id': o['object_id'],
                'class_id': o['class_id'],
                'x': o['position']['x'],
                'y': o['position']['y'],
                'variant': o['facet'],
            }
            amount = o['amount']
            # Nearly every tree has the same wood: left out, as there are thousands.
            usual = o['resource_id'] == WOOD and amount == TREE_WOOD
            if o['resource_id'] in RESOURCES and 0 < amount < 1e6 and not usual:
                item['amount'] = round(amount, 1)
            objects.append(item)
    return objects


# The recorder's camera: at most one point every CAMERA_STEP_MS, and only when it
# moved CAMERA_STEP tiles (the file has one per game step, about 100,000 a match).
CAMERA_STEP_MS = 250
CAMERA_STEP = 1


class _Camera:
    def __init__(self):
        self.points = []

    def add(self, t, x, y):
        if not (math.isfinite(x) and math.isfinite(y)):
            return
        if self.points:
            last = self.points[-1]
            if t - last['t'] < CAMERA_STEP_MS or math.hypot(x - last['x'], y - last['y']) < CAMERA_STEP:
                return
        self.points.append({'t': t, 'x': round(x, 1), 'y': round(y, 1)})


def _recorded_by(header, players):
    owner = header['metadata'].get('owner_id')
    return owner if any(p['number'] == owner for p in players) else None


def _ratings(postgame):
    """player number -> [{leaderboard_id, rating, rank}], from the end of the file."""
    out = {}
    for board in (postgame or {}).get('leaderboards', []):
        for p in board['players']:
            # Players count from 0 here. Rank -1: not ranked yet, or inactive.
            entry = {
                'leaderboard_id': board['id'],
                'rating': p['rating'],
                'rank': p['rank'] if p['rank'] > 0 else None,
            }
            out.setdefault(p['number'] + 1, []).append(entry)
    return out


def _event(t, action_type, payload):
    event = {'t': t, 'type': action_type.name}
    for key, value in payload.items():
        if key == 'sequence':
            continue
        # mgz returns some ids as raw bytes (e.g. DE_TRIBUTE target_player_id).
        if isinstance(value, bytes):
            value = int.from_bytes(value, 'little')
        event['player' if key == 'player_id' else key] = value
    return event


def _resource_totals(values):
    """Each player's stockpile (food + wood + gold + stone) from a DE sync, as the
    game had it. Keys are player numbers as strings (JSON object keys)."""
    out = {}
    for key, value in (values or {}).items():
        if isinstance(key, int) and isinstance(value, dict) and isinstance(value.get('total_res'), int):
            out[str(key)] = value['total_res']
    return out


def _object_totals(values):
    """What the game counted of each player's objects in a DE sync (see vendor/mgz_sync.py)."""
    out = {}
    for key, value in (values or {}).items():
        if isinstance(key, int) and isinstance(value, dict) and value.get('objects'):
            out[str(key)] = value['objects']
    return out


def _parse_body(data, offset):
    body = io.BytesIO(data)
    body.seek(offset)
    try:
        fast.meta(body)
    except (struct.error, ValueError) as e:
        raise CorruptReplay(f'could not parse body start: {e}') from e
    t = 0
    timeline, chat, totals, objects = [], [], [], []
    camera = _Camera()
    postgame = None
    while True:
        try:
            op_type, payload = fast.operation(body)
        except EOFError:
            break
        except (struct.error, RuntimeError, ValueError) as e:
            raise CorruptReplay(f'could not parse body at byte {body.tell()}: {e}') from e
        if op_type is fast.Operation.SYNC:
            t += payload[0]
            stock = _resource_totals(payload[2])
            if stock:
                totals.append({'t': t, 'players': stock})
            counted = _object_totals(payload[2])
            if counted:
                objects.append({'t': t, 'players': counted})
        elif op_type is fast.Operation.ACTION:
            action_type, action = payload
            timeline.append(_event(t, action_type, action))
        elif op_type is fast.Operation.CHAT:
            try:
                msg = json.loads(payload)
            except (ValueError, RecursionError):
                continue
            # Chat is free-form JSON in the file: the contract promises more.
            if not isinstance(msg, dict) or not isinstance(msg.get('message', ''), str):
                continue
            player, channel = msg.get('player'), msg.get('channel')
            chat.append(
                {
                    't': t,
                    'player': player if isinstance(player, int) else None,
                    'channel': channel if isinstance(channel, int) else None,
                    'message': msg.get('message', ''),
                }
            )
        elif op_type is fast.Operation.VIEWLOCK:
            camera.add(t, *payload)
        elif op_type is fast.Operation.POSTGAME:
            postgame = payload
    return t, timeline, chat, totals, postgame, objects, camera.points


def _legend(map_, objects, timeline):
    techs = [e['technology_id'] for e in timeline if 'technology_id' in e]
    units = [e['unit_id'] for e in timeline if 'unit_id' in e]
    buildings = [e['building_id'] for e in timeline if 'building_id' in e]
    return reference.legend(
        map_['terrain'],
        ((o['type_id'], o['class_id'], o['player']) for o in objects),
        techs,
        units,
        buildings,
    )


def parse_replay(data: bytes) -> dict:
    """Parse raw replay bytes into the normalized contract."""
    if len(data) < 8:
        raise CorruptReplay('file is too small to be a replay')
    (header_len,) = struct.unpack_from('<I', data)
    if not 8 < header_len <= len(data):
        raise CorruptReplay('header length points outside the file')

    header = _parse_header(data)
    duration, timeline, chat, resource_totals, postgame, object_totals, camera = _parse_body(data, header_len)
    if not 0 <= duration <= MAX_DURATION_MS:
        raise CorruptReplay(f'match clock out of range: {duration}')
    de = header['de']
    save = header['save_version']
    map_ = _map(header)
    objects = _initial_objects(header)
    players = _players(header)
    ratings = _ratings(postgame)
    for p in players:
        p['ratings'] = ratings.get(p['number'], [])

    return {
        'schema_version': SCHEMA_VERSION,
        'game': {
            'game_version': _text(header['game_version']),
            'save_version': save,
            'build': de.get('build'),
            'untested_version': save > MAX_TESTED_SAVE,
            'duration_ms': duration,
            'speed': round(de['speed'], 2),
            'population_limit': de['population_limit'],
            'victory_type_id': de['victory_type_id'],
            'starting_age_id': de['starting_age_id'],
            'treaty_length': de['treaty_length'],
            'multiplayer': de['multiplayer'],
            'shared_exploration': de['shared_exploration'],
            'reveal_map': REVEAL_MAP.get(header['lobby'].get('reveal_map_id')),
            'world_time_ms': postgame.get('world_time') if postgame else None,
            'recorded_by': _recorded_by(header, players),
            'players': players,
        },
        'map': map_,
        'initial_objects': objects,
        'timeline': timeline,
        'chat': chat,
        'resource_totals': resource_totals,
        'object_totals': object_totals,
        'camera': camera,
        'legend': _legend(map_, objects, timeline),
    }


def parse_replay_json(data: bytes) -> str:
    """`parse_replay`, serialized. NaN and Infinity are not JSON: only a corrupt file has them."""
    result = parse_replay(data)
    try:
        return json.dumps(result, allow_nan=False, separators=(',', ':'))
    except ValueError as e:
        raise CorruptReplay(f'invalid number in the replay: {e}') from e
