"""Reads Wwise sound banks (.bnk, version 172 in AoE2: DE): from an event id to the .wem files it plays.

Only what that needs is parsed:
- Event (HIRC type 4): its actions.
- Action (3): type and target. Play is 0x0403.
- Sound (2): the media id (DIDX in the bank or a streamed .wem in the package).
- Containers (5 random/sequence, 6 switch, 7 actor-mixer): their children.

A container's children list sits after a variable-length block of parameters that
changes between Wwise versions. Instead of parsing that block, the list is found
as "count, then that many ids" where every id is an object whose own parameters
name this container as its parent. With 32-bit ids, that does not match by chance.
"""

import struct
from dataclasses import dataclass, field

from pck import read as read_package

SOUND, ACTION, EVENT, RANDOM, SWITCH, MIXER = 2, 3, 4, 5, 6, 7
PLAY = 0x0403
CONTAINERS = (RANDOM, SWITCH, MIXER)


@dataclass
class Bank:
    objects: dict = field(default_factory=dict)  # id -> (type, payload)
    media: dict = field(default_factory=dict)  # wem id -> bytes, embedded in the bank
    children: dict = field(default_factory=dict)  # container id -> [child ids]

    def merge(self, other):
        self.objects.update(other.objects)
        self.media.update(other.media)
        self.children.update(other.children)


def chunks(data):
    p = 0
    while p + 8 <= len(data):
        cid = data[p : p + 4]
        size = struct.unpack_from('<I', data, p + 4)[0]
        yield cid, data[p + 8 : p + 8 + size]
        p += 8 + size


def parse(data):
    bank = Bank()
    index = []
    for cid, body in chunks(data):
        if cid == b'DIDX':
            index = [struct.unpack_from('<III', body, i) for i in range(0, len(body), 12)]
        elif cid == b'DATA':
            for wem, offset, size in index:
                bank.media[wem] = body[offset : offset + size]
        elif cid == b'HIRC':
            count = struct.unpack_from('<I', body)[0]
            p = 4
            for _ in range(count):
                kind = body[p]
                size = struct.unpack_from('<I', body, p + 1)[0]
                payload = body[p + 5 : p + 5 + size]
                bank.objects[struct.unpack_from('<I', payload)[0]] = (kind, payload)
                p += 5 + size
    link_children(bank)
    return bank


def parent_area(kind, payload):
    """The bytes where an object names its parent (start of its node parameters)."""
    start = 18 if kind == SOUND else 4
    return payload[start : start + 48]


def link_children(bank):
    containers = {i for i, (k, _) in bank.objects.items() if k in CONTAINERS}
    named = {}  # container -> objects that name it as parent
    for oid, (kind, payload) in bank.objects.items():
        if kind not in (SOUND, *CONTAINERS):
            continue
        area = parent_area(kind, payload)
        for p in range(0, len(area) - 3):
            ref = struct.unpack_from('<I', area, p)[0]
            if ref in containers and ref != oid:
                named.setdefault(ref, set()).add(oid)
    for cid, kids in named.items():
        payload = bank.objects[cid][1]
        # The last "count + ids" run made only of objects that named this container.
        best = None
        for p in range(4, len(payload) - 7):
            n = struct.unpack_from('<I', payload, p)[0]
            if not 0 < n <= len(kids) or p + 4 + 4 * n > len(payload):
                continue
            ids = struct.unpack_from(f'<{n}I', payload, p + 4)
            if all(i in kids for i in ids):
                best = list(ids)
        bank.children[cid] = best if best is not None else sorted(kids)


def load(packages):
    """Every bank in these .pck files, merged, plus {wem id: (package, offset, size)} for streamed files."""
    bank = Bank()
    streams = {}
    for package in packages:
        with open(package, 'rb') as f:
            for kind, file_id, offset, size in read_package(package):
                if kind == 'wem':
                    streams[file_id] = (package, offset, size)
                    continue
                f.seek(offset)
                bank.merge(parse(f.read(size)))
    return bank, streams


def sound_media(payload):
    """(wem id, stream type) of a Sound: 0 embedded, 1 prefetch, 2 streamed."""
    stream = payload[8]
    wem = struct.unpack_from('<I', payload, 9)[0]
    return wem, stream


def targets(bank, event_id):
    """The objects an event plays."""
    obj = bank.objects.get(event_id)
    if not obj or obj[0] != EVENT:
        return []
    # Version 172 puts a few bytes between the id and the list: the list (a one-byte
    # count, then the action ids) is read from the end.
    payload = obj[1]
    ids = []
    for n in range(1, (len(payload) - 4) // 4 + 1):
        p = len(payload) - 4 * n
        if payload[p - 1] == n:
            ids = struct.unpack_from(f'<{n}I', payload, p)
            if all(bank.objects.get(i, (0,))[0] == ACTION for i in ids):
                break
            ids = []
    out = []
    for action_id in ids:
        action = bank.objects.get(action_id)
        if action and action[0] == ACTION:
            kind, target = struct.unpack_from('<HI', action[1], 4)
            if kind == PLAY:
                out.append(target)
    return out


def leaves(bank, oid, seen=None):
    """Every wem id an object can play, depth first (a random container's variants, a switch's cases)."""
    seen = seen if seen is not None else set()
    if oid in seen or oid not in bank.objects:
        return []
    seen.add(oid)
    kind, payload = bank.objects[oid]
    if kind == SOUND:
        return [sound_media(payload)[0]]
    out = []
    for child in bank.children.get(oid, []):
        out += leaves(bank, child, seen)
    return out


def event_media(bank, event_id):
    out = []
    for target in targets(bank, event_id):
        for wem in leaves(bank, target):
            if wem not in out:
                out.append(wem)
    return out


def wem_bytes(bank, streams, wem):
    if wem in bank.media:
        return bank.media[wem]
    if wem in streams:
        package, offset, size = streams[wem]
        with open(package, 'rb') as f:
            f.seek(offset)
            return f.read(size)
    return None
