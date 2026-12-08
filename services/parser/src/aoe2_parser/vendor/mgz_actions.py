"""Fixes to mgz's action parsing (mgz.fast.actions, MIT, see LICENSE.mgz).

aoe2-replays patch: in save 68.9 SPECIAL and UNGARRISON actions have one byte
more before their object IDs than mgz 1.8.51 reads (29 and 21), so every ID
came out shifted one byte (28824 read as 7378944). The IDs are the last
`selected` * 4 bytes, whatever the header size, so they are read from the end.

aoe2-replays patch: MOVE and ORDER carry, in the 6 bytes mgz skips after
`selected`, whether the order was queued with Shift (the second one: 1 when
queued). Seen in save 68.9: a villager told to build a house and 1 s later to
a tree, always with this flag, builds first. Added as `queued: True`. BUILD
has it too, in its first byte after the building id and a short (byte 26):
1 in 95% of the builds a group gets less than 3 s after another one. WALL ends
like BUILD (byte 22), and SPECIAL has it in byte 26 (only read for garrisoning:
in the others it is set by the game).

aoe2-replays patch: what mgz skips or misreads, checked in save 68.9 over 10
matches (tasks/done/32-datos-sin-leer.md):
- UNGARRISON with a target lets out only that unit; byte 16 is 3, or 4 when it
  goes back to its work (`back_to_work`).
- BUILD: the short at 24 says which of its 3 looks a house has (`variant`).
- DE_MULTI_GATHERPOINT: its buildings are the last IDs, as many as byte 12 says.
- DE_107_A (villagers told to take shelter in the nearest building) and
  DE_107_B (a building; what it does is unknown): mgz gives no IDs.
- DE_TRANSFORM: the object is the second number; the first is what it becomes.
"""

import struct

from mgz import fast
from mgz.fast.enums import Action

_original = fast.parse_action_71094

GARRISON = 5  # SPECIAL order_id
HOUSE = 70


def _special(raw):
    selected, target_id, x, y, slot_id, order_id = struct.unpack_from('<Iiff4xh2xh', raw)
    start = len(raw) - 4 * selected
    if selected > 255 or start < 26:
        raise struct.error('bad SPECIAL action')
    object_ids = list(struct.unpack_from(f'<{selected}I', raw, start))
    payload = dict(order_id=order_id, slot_id=slot_id, target_id=target_id, x=x, y=y, object_ids=object_ids)
    if order_id == GARRISON and start > 26 and raw[26] == 1:
        payload['queued'] = True
    return payload


def _ungarrison(raw):
    selected, x, y, target_id = struct.unpack_from('<Iffi', raw)
    start = len(raw) - 4 * selected
    if selected > 255 or start < 20:
        raise struct.error('bad UNGARRISON action')
    object_ids = list(struct.unpack_from(f'<{selected}I', raw, start))
    payload = dict(object_ids=object_ids, x=x, y=y, target_id=target_id)
    if target_id >= 0 and start > 16 and raw[16] == 4:
        payload['back_to_work'] = True
    return payload


def _multi_gather_point(raw):
    target_id, x, y, selected = struct.unpack_from('<iffB', raw)
    start = len(raw) - 4 * selected
    if start < 13:
        raise struct.error('bad DE_MULTI_GATHERPOINT action')
    object_ids = list(struct.unpack_from(f'<{selected}I', raw, start))
    return dict(target_id=target_id, x=x, y=y, object_ids=object_ids)


def _shelter(raw):
    (selected,) = struct.unpack_from('<I', raw)
    if selected > 255:
        raise struct.error('bad DE_107_A action')
    return dict(object_ids=list(struct.unpack_from(f'<{selected}I', raw, 4)))


_PARSERS = {
    Action.SPECIAL: _special,
    Action.UNGARRISON: _ungarrison,
    Action.DE_MULTI_GATHERPOINT: _multi_gather_point,
    Action.DE_107_A: _shelter,
    Action.DE_107_B: lambda raw: dict(object_ids=list(struct.unpack_from('<I', raw))),
    Action.DE_TRANSFORM: lambda raw: dict(object_ids=list(struct.unpack_from('<I', raw, 4))),
}

# MOVE and ORDER: x, y (or target_id, x, y) and `selected` take 14 bytes; the flag follows one after.
_QUEUED_AT = {Action.MOVE: 15, Action.ORDER: 15, Action.BUILD: 26, Action.WALL: 22}


def parse_action_71094(action_type, player_id, raw):
    if action_type in _PARSERS:
        return dict(player_id=player_id, **_PARSERS[action_type](raw))
    payload = _original(action_type, player_id, raw)
    at = _QUEUED_AT.get(action_type)
    if at is not None and len(raw) > at and raw[at] == 1:
        payload['queued'] = True
    if action_type is Action.BUILD and payload['building_id'] == HOUSE:
        (payload['variant'],) = struct.unpack_from('<h', raw, 24)
    return payload


def install():
    """mgz.fast.parse_action calls the module-level name: point it here."""
    fast.parse_action_71094 = parse_action_71094
