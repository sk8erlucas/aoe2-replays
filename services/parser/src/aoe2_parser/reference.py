"""Names (from aocref) and render categories (ours) for the IDs used in a replay.

aocref has no published license, so its data is used only as an installed
dependency at parse time and never copied into this repo.
"""

import json
import pkgutil
from functools import cache

# IDs missing from aocref (save 68.9, builds 185872 and 188329; pineapple bushes
# and chickens seen in November 2026, spruce forests on Black Forest). Names read
# from the game's own data file and string table; used only when aocref has none.
# "Water, Yellow Shallow" is water and not shallows; a swamp is walked and sailed like them.
TERRAIN_OVERRIDES = {111: 'shallows', 113: 'forest', 114: 'water'}
OBJECT_OVERRIDES = {1984: 'tree', 2650: 'berries'}
NAME_OVERRIDES = {
    'terrain': {
        110: 'Forest, Birch',
        111: 'Swamp',
        112: 'Forest, Palm Grass',
        113: 'Forest, Lush Bamboo',
        114: 'Water, Yellow Shallow',
        115: 'Shallows, Yellow',
        116: 'Water, Yellow Deep',
        122: 'Grass Flowers 1',
        123: 'Grass Flowers 2',
        124: 'Snow Soft',
        125: 'Snow Soft Light',
        126: 'Snow Soft Deep',
        127: 'Ice Soft',
        128: 'Forest, Dry South American',
        130: 'Water, Weeds',
        131: 'Forest, Spruce',
        132: 'Forest, Spruce Snow',
        133: 'Forest, Oak Green',
    },
    'objects': {
        697: 'Flare',
        890: 'Empty TC annex',
        1538: 'Lush Bamboo Stump',
        1539: 'Felled Tree',
        1542: 'Felled Tree (Lush Bamboo)',
        1649: 'Trophy',
        1902: 'Placeholder',
        1909: 'Placeholder (amphibious)',
        1924: 'Walrus',
        1984: 'Tree (Lush Bamboo Forest)',
        2069: 'Cliff (Limestone)',
        2070: 'Cliff (Limestone)',
        2071: 'Cliff (Limestone)',
        2072: 'Cliff (Limestone)',
        2074: 'Cliff (Limestone)',
        2076: 'Cliff (Limestone)',
        2084: 'Wild Chicken A',
        2085: 'Chicken B',
        2086: 'Wild Chicken B',
        2087: 'Chicken C',
        2088: 'Wild Chicken C',
        2090: 'Polar Bear',
        2092: 'Wild Horse',
        2098: 'Hare',
        2099: 'Hare',
        2340: 'Mouflon',
        2556: 'Settlement',
        2578: 'Raven',
        2589: 'Tapir',
        2590: 'Capybara',
        2591: 'Guanaco',
        2592: 'Snake',
        2595: 'Black Panther',
        2596: 'Flamingo',
        2650: 'Pineapple Bush',
        2731: 'Tree (Spruce)',
        2732: 'Tree (Spruce Snow)',
        2737: 'Elk',
    },
    'technologies': {906: 'Fishing Lines', 1402: 'Champi Runner'},
}

# Ordered: first match wins.
TERRAIN_KEYWORDS = [
    # "Water, Shallow" (Highland's river) is water units can't cross, unlike "Shallows".
    ('water, shallow', 'water'),
    ('shallow', 'shallows'),
    ('deep water', 'deep_water'),
    ('water', 'water'),
    ('forest', 'forest'),
    ('jungle', 'forest'),
    ('bamboo', 'forest'),
    ('palm', 'forest'),
    ('ice', 'snow'),
    ('snow', 'snow'),
    ('road', 'road'),
    ('beach', 'sand'),
    ('desert', 'sand'),
    ('sand', 'sand'),
    ('farm', 'farm'),
    ('rock', 'rock'),
]

OBJECT_KEYWORDS = [
    ('gold mine', 'gold'),
    ('stone mine', 'stone'),
    ('forage', 'berries'),
    ('berry', 'berries'),
    ('fruit', 'berries'),
    ('relic', 'relic'),
    ('tree', 'tree'),
]

# class_id: 10 static, 20 flag/marker, 30 dead/fish, 70 combatant, 80 building.
CLASS_CATEGORY = {70: 'unit', 80: 'building'}


@cache
def _dataset():
    return json.loads(pkgutil.get_data('aocref', 'data/datasets/100.json'))


@cache
def constants():
    return json.loads(pkgutil.get_data('aocref', 'data/constants.json'))


def _lookup(table, key):
    value = _dataset()[table].get(str(key))
    if isinstance(value, dict):
        value = value.get('name')
    return value or NAME_OVERRIDES.get(table, {}).get(int(key))


def civilization_name(civ_id):
    return _lookup('civilizations', civ_id)


def map_name(map_id):
    return _lookup('maps', map_id)


def terrain_category(terrain_id, name):
    if terrain_id in TERRAIN_OVERRIDES:
        return TERRAIN_OVERRIDES[terrain_id]
    lowered = (name or '').lower()
    for keyword, category in TERRAIN_KEYWORDS:
        if keyword in lowered:
            return category
    return 'grass'


def object_category(type_id, class_id, player, name):
    if type_id in OBJECT_OVERRIDES:
        return OBJECT_OVERRIDES[type_id]
    lowered = (name or '').lower()
    for keyword, category in OBJECT_KEYWORDS:
        if keyword in lowered:
            return category
    if class_id == 70 and player == 0:
        return 'animal'
    return CLASS_CATEGORY.get(class_id, 'decoration')


def legend(terrain_ids, objects, technology_ids, unit_ids, building_ids):
    """Build the legend for the IDs present in one replay.

    `objects` is an iterable of (type_id, class_id, player).
    """
    terrain = {}
    for tid in sorted(set(terrain_ids)):
        name = _lookup('terrain', tid)
        terrain[str(tid)] = {'name': name, 'category': terrain_category(tid, name)}

    types = {}
    for type_id, class_id, player in objects:
        key = str(type_id)
        if key in types:
            continue
        name = _lookup('objects', type_id)
        types[key] = {'name': name, 'category': object_category(type_id, class_id, player, name)}
    for ids, category in ((unit_ids, 'unit'), (building_ids, 'building')):
        for type_id in ids:
            types.setdefault(str(type_id), {'name': _lookup('objects', type_id), 'category': category})

    return {
        'terrain': terrain,
        'objects': types,
        'technologies': {str(t): _lookup('technologies', t) for t in sorted(set(technology_ids))},
    }
