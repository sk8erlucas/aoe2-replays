import io
import struct

from aoe2_parser.vendor.mgz_sync import sync


def _sync(players):
    """A DE sync: increment, marker, 11 numbers for each of the 8 players, time."""
    values = [0] * 88
    for slot, numbers in players.items():
        for field, value in numbers.items():
            values[slot * 11 + field] = value
    return struct.pack('<2I88I1I', 100, 0, *values, 5000)


def test_a_player_without_resources_still_has_objects():
    # Fields: 1 stockpile, 3 shown, 6 objects, 8 player number.
    data = io.BytesIO(_sync({0: {1: 200, 3: 8, 6: 4, 8: 1}, 1: {3: 6, 6: 3, 8: 2}, 2: {8: 3}}))
    _, _, payload = sync(data)
    assert payload[1]['total_res'] == 200
    assert payload[1]['objects']['count'] == 4
    assert payload[2]['objects']['count'] == 3
    assert 'total_res' not in payload[2]
    assert 3 not in payload
    assert data.read() == b''
