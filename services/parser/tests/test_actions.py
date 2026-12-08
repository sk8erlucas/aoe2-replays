"""Actions mgz skips or misreads, with bytes from real matches (save 68.9)."""

import struct

import pytest
from mgz.fast.enums import Action

from aoe2_parser.vendor.mgz_actions import parse_action_71094


def parse(action, raw):
    return parse_action_71094(action, 1, bytes.fromhex(raw) if isinstance(raw, str) else raw)


def test_gather_point_of_several_buildings():
    raw = '14860000 00004442 0000da42 03000001 01000000 66860000 6f940000 78940000'
    event = parse(Action.DE_MULTI_GATHERPOINT, raw)
    assert event['object_ids'] == [0x8666, 0x946F, 0x9478]
    assert (event['target_id'], event['x'], event['y']) == (0x8614, 49, 109)


def test_villagers_take_shelter():
    event = parse(Action.DE_107_A, '03000000 52220000 3e8c0000 8b8c0000')
    assert event['object_ids'] == [0x2252, 0x8C3E, 0x8C8B]


def test_transform_names_the_object():
    assert parse(Action.DE_TRANSFORM, '72060000 45790000')['object_ids'] == [0x7945]


@pytest.mark.parametrize(('mode', 'target', 'back'), [(0, -1, False), (3, 33717, False), (4, 33717, True)])
def test_ungarrison_one_unit(mode, target, back):
    raw = struct.pack('<IffiIBI', 1, -1, -1, target, mode, 1, 31034)
    event = parse(Action.UNGARRISON, raw)
    assert (event['target_id'], event['object_ids']) == (target, [31034])
    assert event.get('back_to_work', False) is back


def test_house_look():
    raw = struct.pack('<Iff I 8x h2B I', 1, 10, 20, 70, 2, 0, 1, 500)
    assert parse(Action.BUILD, raw)['variant'] == 2
    raw = struct.pack('<Iff I 8x h2B I', 1, 10, 20, 68, 2, 0, 1, 500)
    assert 'variant' not in parse(Action.BUILD, raw)


def test_queued_wall():
    wall = '01000000 9d00a200 9b00a800 48000000 ffffffff 0000{}01 978c0000'
    assert parse(Action.WALL, wall.format('01'))['queued'] is True
    assert 'queued' not in parse(Action.WALL, wall.format('00'))


@pytest.mark.parametrize('action', [Action.DE_MULTI_GATHERPOINT, Action.DE_107_A, Action.DE_107_B, Action.DE_TRANSFORM])
def test_cut_short(action):
    with pytest.raises(struct.error):
        parse(action, 'ff00')
