"""Adds to mgz's body parsing (mgz.fast.operation, MIT, see LICENSE.mgz).

aoe2-replays patch: what mgz stops at, in recordings of saves 67.2 to 68.9
(tasks/done/46-devolucion-del-coach.md):
- Operation 5, only in campaign missions: 12 bytes, probably a trigger that
  fired. Skipped.
- Actions mgz has no name for (42). They carry their length twice, before the
  action and after the player: only when both agree is it an action and not a
  corrupt file. Named DE_UNKNOWN_<id>, with no more than its player.
"""

import struct
from types import SimpleNamespace

from mgz import fast
from mgz.fast.enums import Action, Operation

TRIGGER = 5
_KNOWN = {a.value for a in Action}
_original = fast.operation


def operation(data):
    start = data.tell()
    head = data.read(12)
    data.seek(start)
    if len(head) == 12:
        op, length, action_id, player, inner = struct.unpack('<IIBbh', head)
        if op == TRIGGER:
            data.seek(start + 12)
            return None, None
        if op == Operation.ACTION.value and action_id not in _KNOWN and length >= 4 and inner == length - 4:
            data.seek(start + 8 + length)
            if len(data.read(4)) < 4:  # sequence
                raise EOFError
            return Operation.ACTION, (SimpleNamespace(name=f'DE_UNKNOWN_{action_id}'), {'player_id': player})
    return _original(data)


def install():
    """parse.py calls the module-level name: point it here."""
    fast.operation = operation
