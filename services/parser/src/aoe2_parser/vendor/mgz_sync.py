"""Adds to mgz's sync parsing (mgz.fast.sync, MIT, see LICENSE.mgz).

aoe2-replays patch: every few seconds a DE sync carries 11 numbers per player,
and mgz names 4 of them. Checked in save 68.9 against players who had not moved
yet, whose objects are all in the header (tests/test_parse.py):
  1 stockpile, 2 sum of type IDs, 3 objects shown (2 each, not foundations),
  4 resources held by the objects (sheep, what villagers carry), 6 objects,
  7 sum of x + y, times 100, 8 player number, 10 sum of object IDs.
0 and 5 are always 0; 9 changes even when nothing moves: unknown.
"""

import struct

from mgz import fast

_original = fast.sync
_VALUES = struct.Struct(f'<{fast.MAX_PLAYERS * fast.SYNC_LEN_PER_PLAYER}I')


def sync(data):
    start = data.tell()
    increment, checksum, payload = _original(data)
    if not payload:
        return increment, checksum, payload
    end = data.tell()
    data.seek(start + 8)  # after the increment and the marker
    values = _VALUES.unpack(data.read(_VALUES.size))
    data.seek(end)
    for ptr in range(0, len(values), fast.SYNC_LEN_PER_PLAYER):
        number, count = values[ptr + 8], values[ptr + 6]
        # mgz skips a player with an empty stockpile, who still has objects.
        if number and (count or number in payload):
            payload.setdefault(number, {})['objects'] = {
                'count': count,
                'shown': values[ptr + 3],
                'held': values[ptr + 4],
                'type_sum': values[ptr + 2],
                'id_sum': values[ptr + 10],
                'position_sum': values[ptr + 7],
            }
    return increment, checksum, payload


def install():
    """mgz.fast.operation calls the module-level name: point it here."""
    fast.sync = sync
