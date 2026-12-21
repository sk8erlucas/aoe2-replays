"""Body records mgz stops at, with bytes from real matches (saves 67.2 to 68.9)."""

import io
import struct

import pytest
from mgz import fast

from aoe2_parser import parse  # noqa: F401 (installs the patches)
from aoe2_parser.vendor import mgz_header

ACTION_42 = bytes.fromhex('01000000 08000000 2a080400 00070000 e2d70000')
SYNC = bytes.fromhex('02000000 22000000 03000000')


def test_an_action_mgz_does_not_know_keeps_its_player_and_the_place():
    body = io.BytesIO(ACTION_42 + SYNC)
    op, (kind, payload) = fast.operation(body)
    assert op is fast.Operation.ACTION
    assert (kind.name, payload) == ('DE_UNKNOWN_42', {'player_id': 8})
    assert body.tell() == len(ACTION_42)
    assert fast.operation(body)[0] is fast.Operation.SYNC


def test_an_unknown_action_whose_lengths_disagree_is_refused():
    broken = bytearray(ACTION_42)
    broken[10] = 9
    with pytest.raises(ValueError, match='not a valid Action'):
        fast.operation(io.BytesIO(broken))


def test_an_unknown_action_cut_short_ends_the_body():
    with pytest.raises(EOFError):
        fast.operation(io.BytesIO(ACTION_42[:-2]))


def test_campaign_triggers_are_skipped():
    body = io.BytesIO(bytes.fromhex('05000000 ffffffff 41000000') + SYNC)
    assert fast.operation(body) == (None, None)
    assert fast.operation(body)[0] is fast.Operation.SYNC


def metadata(speed, owner, players):
    return struct.pack('<24xf17xhbxb', speed, owner, players, 0)


def test_campaign_metadata_is_found_without_the_run_of_zeros():
    # AI data, a run of zeros that isn't its end, and more of it before the metadata.
    ai = struct.pack('<I', 1) + b'\7' * 50 + b'\0' * 4096 + b'\7' * 200
    header = io.BytesIO(ai + metadata(1.69, 1, 8) + b'\0' * 100)
    found, players = mgz_header.parse_metadata(header, 68.9)
    assert (round(found['speed'], 2), found['owner_id'], players) == (1.69, 1, 8)
