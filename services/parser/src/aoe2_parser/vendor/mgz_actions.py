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
1 in 95% of the builds a group gets less than 3 s after another one.
"""

import struct

from mgz import fast
from mgz.fast.enums import Action

_original = fast.parse_action_71094


def _special(raw):
    selected, target_id, x, y, slot_id, order_id = struct.unpack_from('<Iiff4xh2xh', raw)
    start = len(raw) - 4 * selected
    if selected > 255 or start < 26:
        raise struct.error('bad SPECIAL action')
    object_ids = list(struct.unpack_from(f'<{selected}I', raw, start))
    return dict(order_id=order_id, slot_id=slot_id, target_id=target_id, x=x, y=y, object_ids=object_ids)


def _ungarrison(raw):
    selected, x, y, target_id = struct.unpack_from('<Iffi', raw)
    start = len(raw) - 4 * selected
    if selected > 255 or start < 20:
        raise struct.error('bad UNGARRISON action')
    object_ids = list(struct.unpack_from(f'<{selected}I', raw, start))
    return dict(object_ids=object_ids, x=x, y=y, target_id=target_id)


# MOVE and ORDER: x, y (or target_id, x, y) and `selected` take 14 bytes; the flag follows one after.
_QUEUED_AT = {Action.MOVE: 15, Action.ORDER: 15, Action.BUILD: 26}


def parse_action_71094(action_type, player_id, raw):
    if action_type is Action.SPECIAL:
        return dict(player_id=player_id, **_special(raw))
    if action_type is Action.UNGARRISON:
        return dict(player_id=player_id, **_ungarrison(raw))
    payload = _original(action_type, player_id, raw)
    at = _QUEUED_AT.get(action_type)
    if at is not None and len(raw) > at and raw[at] == 1:
        payload['queued'] = True
    return payload


def install():
    """mgz.fast.parse_action calls the module-level name: point it here."""
    fast.parse_action_71094 = parse_action_71094
