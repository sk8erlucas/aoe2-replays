from pathlib import Path

import pytest

from aoe2_parser import CorruptReplay, parse_replay

FIXTURES = Path(__file__).resolve().parents[3] / 'fixtures'
SAMPLE = FIXTURES / 'AgeIIDE_Replay_516585531.aoe2record'


@pytest.fixture(scope='module')
def sample():
    if not SAMPLE.exists():
        pytest.skip(f'missing fixture {SAMPLE.name}')
    return parse_replay(SAMPLE.read_bytes())


def test_game(sample):
    game = sample['game']
    assert sample['schema_version'] == 1
    assert game['game_version'] == 'VER 9.4'
    assert game['save_version'] == 68.9
    assert game['duration_ms'] == 51091
    assert len(game['players']) == 8


@pytest.mark.parametrize(('save', 'duration'), [(66.3, 2_875_892), (66.6, 2_220_129)])
def test_older_de_saves(save, duration):
    path = FIXTURES / f'de-{save}.aoe2record'
    if not path.exists():
        pytest.skip(f'missing fixture {path.name}')
    data = parse_replay(path.read_bytes())
    assert data['schema_version'] == 1
    assert data['game']['save_version'] == save
    assert data['game']['duration_ms'] == duration
    assert data['game']['untested_version'] is False
    assert len(data['game']['players']) == 2
    assert len(data['map']['terrain']) == data['map']['size'] ** 2
    assert data['timeline']


def test_players_come_from_de_section(sample):
    first = sample['game']['players'][0]
    assert first['name'] and first['number'] == 1
    assert first['civilization_id'] == 28
    assert first['team_id'] == 2
    assert first['start'] == {'x': 121.0, 'y': 22.0}


def test_map(sample):
    m = sample['map']
    assert m['size'] == 220
    assert len(m['terrain']) == len(m['elevation']) == 220 * 220


def test_actions_reference_initial_objects(sample):
    ids = {o['id'] for o in sample['initial_objects']}
    research = next(e for e in sample['timeline'] if e['type'] == 'RESEARCH')
    assert research['object_ids'][0] in ids


def test_timeline_and_chat(sample):
    types = [e['type'] for e in sample['timeline']]
    assert len(types) == 200
    assert types.count('MOVE') == 91
    assert [c['message'] for c in sample['chat']] == ['report purple thx', 'gg']


def test_resource_totals(sample):
    totals = sample['resource_totals']
    assert totals and all(a['t'] < b['t'] for a, b in zip(totals, totals[1:], strict=False))
    assert set(totals[0]['players']) <= {str(n) for n in range(1, 9)}
    assert all(isinstance(v, int) and v >= 0 for v in totals[0]['players'].values())


def test_object_totals_match_the_header(sample):
    # Player 3 has not moved: their starting objects plus the three pigs that came in sight.
    first = sample['object_totals'][0]['players']['3']
    hidden = {1909, 332, 890}  # markers, and the one town center part the game leaves out
    mine = [o for o in sample['initial_objects'] if o['player'] == 3 and o['type_id'] not in hidden]
    mine += [o for o in sample['initial_objects'] if o['id'] in (31733, 31741, 31749)]
    assert first['count'] == len(mine)
    assert first['shown'] == 2 * len(mine)
    assert first['type_sum'] == sum(o['type_id'] for o in mine)
    assert first['id_sum'] == sum(o['id'] for o in mine)
    assert first['position_sum'] == 100 * sum(o['x'] + o['y'] for o in mine)


@pytest.mark.parametrize('data', [b'', b'\x00' * 4, b'\xff\xff\xff\x7f' + b'\x00' * 20])
def test_rejects_garbage(data):
    with pytest.raises(CorruptReplay):
        parse_replay(data)


def test_rejects_truncated():
    if not SAMPLE.exists():
        pytest.skip('missing fixture')
    with pytest.raises(CorruptReplay):
        parse_replay(SAMPLE.read_bytes()[:50_000])


def test_objects_carry_their_look_and_amount(sample):
    objects = sample['initial_objects']
    looks = {}
    for o in objects:
        looks.setdefault(o['type_id'], set()).add(o['variant'])
    # As many as frames their graphics have: lush bamboo 16, gold mine 7.
    assert looks[1984] == set(range(16))
    assert looks[66] == set(range(7))
    assert {o['amount'] for o in objects if o['type_id'] == 66} == {800}
    assert not any('amount' in o for o in objects if o['type_id'] == 1984)


def test_dead_trees_are_left_out(sample):
    trees = [(o['x'], o['y']) for o in sample['initial_objects'] if o['type_id'] == 1984]
    assert len(trees) == len(set(trees))


def test_recorder_camera_and_ratings(sample):
    game = sample['game']
    assert game['recorded_by'] == 8
    start = game['players'][7]['start']
    assert sample['camera'][0] == {'t': 104, **start}  # it opens on their town center
    assert all(a['t'] < b['t'] for a, b in zip(sample['camera'], sample['camera'][1:], strict=False))
    assert len(sample['camera']) < 100
    assert {'leaderboard_id': 3, 'rating': 995, 'rank': None} in game['players'][2]['ratings']


def test_names_and_legend(sample):
    assert sample['game']['players'][0]['civilization'] == 'Khmer'
    assert sample['map']['name'] == 'Black Forest'
    legend = sample['legend']
    assert legend['terrain']['113']['category'] == 'forest'
    assert legend['terrain']['1']['category'] == 'water'  # Water, Shallow: not walkable, unlike Shallows
    assert legend['objects']['1984']['category'] == 'tree'
    assert legend['objects']['66']['category'] == 'gold'
    assert legend['objects']['109']['category'] == 'building'
    assert legend['objects']['48']['category'] == 'animal'
    assert legend['objects']['70'] == {'name': 'House', 'category': 'building'}
    assert legend['technologies']['22'] == 'Loom'


def test_reveal_map(sample):
    # This 4v4 Black Forest was played with the map explored.
    assert sample['game']['reveal_map'] == 'explored'
    assert sample['game']['shared_exploration'] is True


def test_new_objects_aocref_lacks():
    from aoe2_parser import reference

    # Pineapple bushes are forage (food), wild chickens are hunted.
    lg = reference.legend([], [(2650, 10, 0), (2084, 70, 0)], [], [], [])
    assert lg['objects']['2650'] == {'name': 'Pineapple Bush', 'category': 'berries'}
    assert lg['objects']['2084'] == {'name': 'Wild Chicken A', 'category': 'animal'}


def test_spruce_forest():
    from aoe2_parser import reference

    # Spruce forests (Black Forest, November 2026): terrain 131 and its trees.
    lg = reference.legend([131], [(2731, 10, 0)], [], [], [])
    assert lg['terrain']['131'] == {'name': 'Forest, Spruce', 'category': 'forest'}
    assert lg['objects']['2731'] == {'name': 'Tree (Spruce)', 'category': 'tree'}


def test_terrains_aocref_does_not_name():
    from aoe2_parser import reference

    # Seen on Graupel (December 2026).
    terrain = reference.legend([111, 114, 124, 132], [], [], [], [])['terrain']
    assert [terrain[str(i)]['category'] for i in (111, 114, 124, 132)] == ['shallows', 'water', 'snow', 'forest']


def test_terrain_ids_are_unsigned(sample):
    assert min(sample['map']['terrain']) >= 0


def test_event_converts_raw_bytes():
    from mgz.fast import Action

    from aoe2_parser.parse import _event

    event = _event(1000, Action.DE_TRIBUTE, {'player_id': 2, 'target_player_id': b'\x01', 'gold': 100.0})
    assert event == {'t': 1000, 'type': 'DE_TRIBUTE', 'player': 2, 'target_player_id': 1, 'gold': 100.0}


LONG = FIXTURES / 'AgeIIDE_Replay_516586396.aoe2record'


def test_full_length_match_is_json_serializable():
    import json

    if not LONG.exists():
        pytest.skip(f'missing fixture {LONG.name}')
    result = parse_replay(LONG.read_bytes())
    assert result['game']['duration_ms'] > 45 * 60_000
    assert any(e['type'] == 'DE_TRIBUTE' for e in result['timeline'])
    json.dumps(result)


def test_special_actions_carry_real_object_ids():
    # SPECIAL and UNGARRISON: mgz read them one byte off in save 68.9 (28824 came out as 7378944).
    if not LONG.exists():
        pytest.skip(f'missing fixture {LONG.name}')
    result = parse_replay(LONG.read_bytes())
    fixed = ('SPECIAL', 'UNGARRISON')
    used = {i for e in result['timeline'] if e['type'] not in fixed for i in e.get('object_ids', [])}
    used |= {o['id'] for o in result['initial_objects']}
    special = [i for e in result['timeline'] if e['type'] in fixed for i in e['object_ids']]
    assert special
    assert max(special) < 1 << 20
    assert sum(i in used for i in special) > len(special) * 0.8


def test_shift_queued_orders():
    # Villagers told to build and then, with Shift, to gather: the order says it is queued.
    if not LONG.exists():
        pytest.skip(f'missing fixture {LONG.name}')
    timeline = parse_replay(LONG.read_bytes())['timeline']
    orders = [e for e in timeline if e['type'] in ('MOVE', 'ORDER', 'BUILD')]
    queued = [e for e in orders if e.get('queued')]
    assert 0 < len(queued) < len(orders) * 0.3
    assert all(e['queued'] is True for e in queued)
    other = [e for e in timeline if 'queued' in e and e['type'] not in ('MOVE', 'ORDER', 'BUILD', 'WALL')]
    assert all(e['type'] == 'SPECIAL' and e['order_id'] == 5 for e in other)
    last_build = {}
    after_build = 0
    for e in timeline:
        ids = frozenset(e.get('object_ids') or [])
        if e['type'] == 'BUILD':
            if e.get('queued') and e['t'] - last_build.get(ids, -(10**9)) < 3000:
                after_build += 1
            last_build[ids] = e['t']
        elif e.get('queued') and e['t'] - last_build.get(ids, -(10**9)) < 15_000:
            after_build += 1
    assert after_build > 5


ONE_V_ONE = FIXTURES / 'AgeIIDE_Replay_519012025.aoe2record'


def test_one_v_one_on_newer_build():
    if not ONE_V_ONE.exists():
        pytest.skip(f'missing fixture {ONE_V_ONE.name}')
    result = parse_replay(ONE_V_ONE.read_bytes())
    game = result['game']
    assert (game['save_version'], game['build']) == (68.9, 188329)
    assert not game['untested_version']
    assert game['duration_ms'] == 1368499
    assert [p['civilization'] for p in game['players']] == ['Franks', 'Muisca']
    assert result['map']['name'] == 'Arabian Desert'
    assert result['map']['size'] == 120
    legend = result['legend']
    assert all(v['name'] for table in ('terrain', 'objects') for v in legend[table].values())
    assert all(legend['technologies'].values())
