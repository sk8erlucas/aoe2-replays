"""Game data the viewer engine uses instead of guesses (game-data.json).

- units: speed, class, cost, line of sight (los, tiles), the room it takes (r,
  tiles from its centre: two units stand r + r apart), population it takes
  (pop, only if not 1) and where each unit is trained (building, seconds);
- buildings: footprint, build time, cost, line of sight and population room
  (pop: house 5);
- techs: research time, cost, where, and the units they upgrade ("upgrade unit"
  commands: Knight -> Cavalier). A replay's queue orders always name the base
  unit, so the engine applies these when the research is done;
- gaia: what each map object carries (trees, mines, bushes, animals): amount
  of its resource (food, wood, gold or stone), as the game has it;
- names: English names (the game's string table) of the units techs upgrade
  to, which a replay's legend doesn't have since no command names them;
- combat, for units and buildings that fight: hit points (hp), attacks and
  armours by class ([[class, amount]]), reload (s), range (tiles) and
  accuracy (%, ranged); and the effects that change them: each tech's (fx:
  [type, unit, class, attribute, amount], types 0 set, 4 add, 5 multiply) and
  each civilization's bonuses (civs). The engine uses them to estimate when
  units die. The same effects carry line of sight, speed and carry capacity
  upgrades (Town Watch, Wheelbarrow...), for the fog and the villagers' trips;
- healing: what a unit gets back on its own (regen, hit points a minute), what a
  building gives those inside (heal, a second) and what a monk gives (heals, a
  second), with the effects that change the first two (Herbal Medicine...);
- carry: what each villager task unit carries at once (hunters 35, the rest 10),
  and buildings' class, which some of those effects target (towers);
- work: how much each villager task unit gathers a second while at it, and what a
  trade cart or cog makes, with the effects that change them (Double-Bit Axe,
  Caravan, civilization bonuses); the same effects change costs;
- solid: the map's own objects nobody walks through (cliffs, trees, the bushes
  of some woods): the tiles they take along x and y;
- animals: its speed, what a hunted animal takes to bring down (hp, armours), its
  attack and reload if it fights back (boars), and what it
  leaves (dead: the carcass object, drawn while it is eaten); hunter: the
  attack, reload and range a villager hunts with.

Run on its own to refresh only this file (fast), or from extract.py.
"""

import argparse
import json
import re
from pathlib import Path

UNIT, BUILDING = 70, 80
# Effect commands the engine applies: 0 set, 4 add, 5 multiply; on hit points
# (0), line of sight (1), speed (5), armour (8), attack (9), reload (10),
# accuracy (11), range (12), work rate (13), carry capacity (14), costs (100 all, 103-106 food, wood,
# gold and stone), healing inside (108) and regeneration (109).
FX_TYPES = {0, 4, 5}
FX_ATTRIBUTES = {0, 1, 5, 8, 9, 10, 11, 12, 13, 14, 100, 103, 104, 105, 106, 108, 109}
VILLAGER_CLASS = 4
TRADE_CLASSES = {2, 19}  # cogs and carts
HUNTER = 122  # the male hunter: the female one (216) fights the same
UPGRADE_UNIT = 3
# Villagers build the foundation (621), which turns into this one when done: it
# has no builder of its own, but it is the one that fights and heals.
TOWN_CENTER, TC_FOUNDATION = 109, 621
HEAL_TASK = 105
CLIFF_CLASS, TREE_CLASS = 34, 15
SOLID = 2  # obstruction type of what can't be walked through
# Resource 4 is population headroom: a building gives it, a unit takes it (negative).
POP = 4
# The game's resource ids -> index in our costs: [food, wood, gold, stone].
COST_INDEX = {0: 0, 1: 1, 3: 2, 2: 3}


def _cost(costs):
    """[food, wood, gold, stone] the game takes (flag set), or None if free."""
    out = [0, 0, 0, 0]
    for c in costs:
        if c.flag and c.type in COST_INDEX:
            out[COST_INDEX[c.type]] += c.amount
    return out if any(out) else None


def _pop(unit):
    """Population headroom of a unit's storages: positive for buildings that give it."""
    return sum(s.amount for s in unit.resource_storages if s.type == POP)


def _strings(game: Path):
    path = game / 'resources/en/strings/key-value/key-value-strings-utf8.txt'
    out = {}
    for line in path.read_text(encoding='utf-8').splitlines():
        m = re.match(r'(\d+)\s+"(.*)"', line)
        if m:
            out[int(m.group(1))] = m.group(2)
    return out


def _healing(unit):
    out = {}
    # genieutils calls it rear_attack_modifier, but it holds the regeneration (the
    # Berserk's 40 a minute). Negative ones (scenario heroes) are left out.
    if unit.creatable and unit.creatable.rear_attack_modifier > 0:
        out['regen'] = round(unit.creatable.rear_attack_modifier, 2)
    if unit.type == BUILDING and unit.building and unit.garrison_capacity > 0 and unit.building.garrison_heal_rate > 0:
        out['heal'] = round(unit.building.garrison_heal_rate, 3)
    task = next((t for t in unit.bird.tasks if t.action_type == HEAL_TASK), None) if unit.bird else None
    if task:
        out['heals'] = round(task.work_value_1 * unit.bird.work_rate, 3)
    return out


def _combat(unit):
    """Hit points and healing, and attacks, armours, reload, range and accuracy if it fights."""
    out = {'hp': unit.hit_points, **_healing(unit)} if unit.hit_points > 0 else {}
    t50 = getattr(unit, 'type_50', None)
    if not t50:
        return out
    arm = [[a.class_, a.amount] for a in t50.armours]
    if arm:
        out['arm'] = arm
    atk = [[a.class_, a.amount] for a in t50.attacks if a.amount > 0]
    if atk:
        out['atk'] = atk
        out['reload'] = round(t50.reload_time, 3)
        out['range'] = round(t50.max_range, 2)
        if t50.min_range > 0:
            out['min'] = round(t50.min_range, 2)
        if t50.accuracy_percent < 100:
            out['acc'] = t50.accuracy_percent
        # Splash: radius (tiles) and level (1 also fells trees: onagers).
        if t50.blast_width > 0:
            out['blast'] = [round(t50.blast_width, 2), t50.blast_attack_level]
    return out


def _fx(dat, effect_id):
    """An effect's commands the engine applies: [type, unit, class, attribute, amount]."""
    if not 0 <= effect_id < len(dat.effects):
        return []
    return [[c.type, c.a, c.b, c.c, round(c.d, 3)] for c in dat.effects[effect_id].effect_commands
            if c.type in FX_TYPES and c.c in FX_ATTRIBUTES]


def _graphic(dat, gid):
    return dat.graphics[gid] if 0 <= gid < len(dat.graphics) else None


def _length(g):
    """How long a graphic takes, in ms (0: still)."""
    return round(g.frame_count * g.frame_duration * 1000) if g else 0


def _motion(dat, civ, unit):
    """How long its steps and its blow take (ms), and what it shoots: {g: graphic, v: tiles
    per second, arc: height over the distance, z: height it leaves from (elevation levels),
    lead: ms into the blow it leaves at, hit and muzzle: particles where it lands and leaves}."""
    out = {}
    walk = _length(_graphic(dat, unit.dead_fish.walking_graphic)) if unit.dead_fish else 0
    if walk:
        out['walk'] = walk
    t50 = unit.type_50
    if not t50:
        return out
    g = _graphic(dat, t50.attack_graphic)
    blow = _length(g)
    if blow:
        out['blow'] = blow
    # Town centers and docks only have the arrows of those inside.
    arrow = t50.projectile_unit_id if t50.projectile_unit_id >= 0 else unit.creatable.secondary_projectile_unit
    shot = civ.units[arrow] if 0 <= arrow < len(civ.units) else None
    look = _graphic(dat, shot.standing_graphic[0]) if shot else None
    if not look or not (look.file_name or '').startswith('p_'):
        return out
    out['shot'] = {'g': look.file_name, 'v': round(shot.speed, 2), 'arc': round(abs(shot.projectile.projectile_arc), 3),
                   'z': round(t50.graphic_displacement[2], 2)}
    if g and t50.frame_delay > 0:
        out['shot']['lead'] = round(t50.frame_delay * g.frame_duration * 1000)
    if unit.creatable.total_projectiles > 1:
        out['shot']['n'] = int(unit.creatable.total_projectiles)  # its own; those of garrisoned units apart
    hit = _graphic(dat, shot.dying_graphic)
    if hit and hit.particle_effect_name:
        out['shot']['hit'] = hit.particle_effect_name
    for d in g.deltas if g else []:
        flash = _graphic(dat, d.graphic_id)
        if flash and flash.particle_effect_name.startswith('muzzle_'):
            out['shot']['muzzle'] = flash.particle_effect_name
    return out


def game_data(dat, game: Path):
    units, buildings = {}, {}
    for civ in dat.civs[1:]:
        for unit in civ.units:
            if unit is None or not unit.creatable:
                continue
            trains = [[t.unit_id, t.train_time] for t in unit.creatable.train_locations if t.unit_id >= 0]
            if not trains:
                continue
            # Trebuchets are type 80 too, but trained in a building (the castle),
            # not built by villagers.
            at = civ.units[trains[0][0]] if trains[0][0] < len(civ.units) else None
            trained = unit.type == UNIT or (at is not None and at.type == BUILDING)
            cost = _cost(unit.creatable.resource_costs)
            if trained and unit.id not in units:
                units[unit.id] = {'speed': round(unit.speed, 3), 'class': unit.class_, 'los': round(unit.line_of_sight, 1),
                                  'r': round(unit.collision_size_x, 3), 'train': trains, **_combat(unit), **_motion(dat, civ, unit)}
                if cost:
                    units[unit.id]['cost'] = cost
                if _pop(unit) != -1:
                    units[unit.id]['pop'] = -_pop(unit)
            elif unit.type == BUILDING and not trained and unit.id not in buildings:
                buildings[unit.id] = {'size': round(unit.collision_size_x * 2), 'buildTime': trains[0][1],
                                      'class': unit.class_, 'los': round(unit.line_of_sight, 1), **_combat(unit), **_motion(dat, civ, unit)}
                if cost:
                    buildings[unit.id]['cost'] = cost
                if _pop(unit) > 0:
                    buildings[unit.id]['pop'] = _pop(unit)

    tc = dat.civs[1].units[TOWN_CENTER]
    buildings[TOWN_CENTER] = {'size': buildings[TC_FOUNDATION]['size'], 'buildTime': buildings[TC_FOUNDATION]['buildTime'],
                              'class': tc.class_, 'los': round(tc.line_of_sight, 1), **_combat(tc), **_motion(dat, dat.civs[1], tc), 'pop': _pop(tc)}

    techs = {}
    for tech_id, tech in enumerate(dat.techs):
        places = [[r.location_id, r.research_time] for r in tech.research_locations if r.location_id >= 0]
        if not places:
            continue
        entry = {'at': places}
        cost = _cost(tech.resource_costs)
        if cost:
            entry['cost'] = cost
        if 0 <= tech.effect_id < len(dat.effects):
            ups = [[c.a, c.b] for c in dat.effects[tech.effect_id].effect_commands
                   if c.type == UPGRADE_UNIT and c.a in units and c.b >= 0]
            if ups:
                entry['up'] = ups
        fx = _fx(dat, tech.effect_id)
        if fx:
            entry['fx'] = fx
        techs[tech_id] = entry

    strings = _strings(game)
    gaia = dat.civs[0].units
    carries = {}
    for unit in gaia:
        if unit is None or unit.type == BUILDING:
            continue
        amount = max((s.amount for s in unit.resource_storages if s.type in COST_INDEX), default=0)
        if amount > 0:
            carries[unit.id] = round(amount)
    carry = {unit.id: round(unit.resource_capacity) for unit in gaia
             if unit is not None and unit.class_ == VILLAGER_CLASS and unit.resource_capacity > 0}
    work = {unit.id: round(unit.bird.work_rate, 3) for unit in gaia
            if unit is not None and unit.class_ in {VILLAGER_CLASS, *TRADE_CLASSES} and unit.bird and unit.bird.work_rate > 0}
    solid = {unit.id: [round(unit.collision_size_x * 2), round(unit.collision_size_y * 2)] for unit in gaia
             if unit is not None and unit.class_ in (CLIFF_CLASS, TREE_CLASS) and unit.obstruction_type == SOLID}
    animals = {}
    for unit in gaia:
        if unit is None or unit.id not in carries or unit.hit_points <= 0 or unit.type != UNIT:
            continue
        t50 = getattr(unit, 'type_50', None)
        entry = {'speed': round(unit.speed, 3), 'hp': unit.hit_points, 'arm': [[a.class_, a.amount] for a in t50.armours] if t50 else []}
        if unit.dead_unit_id >= 0:
            entry['dead'] = unit.dead_unit_id
        # Those that fight back (boars, elephants...): what they bite the hunter with.
        atk = [[a.class_, a.amount] for a in t50.attacks if a.amount > 0] if t50 else []
        if atk:
            entry['atk'] = atk
            entry['reload'] = round(t50.reload_time, 3)
        animals[unit.id] = entry
    hunter = _combat(dat.civs[1].units[HUNTER])
    hunter = {'atk': hunter['atk'], 'reload': hunter['reload'], 'range': hunter['range']}
    names = {}
    for entry in techs.values():
        for _, to in entry.get('up', []):
            unit = gaia[to] if to < len(gaia) else None
            name = unit and strings.get(unit.language_dll_name)
            if name:
                names[to] = name
            # What a unit is upgraded to fights too: its own combat numbers.
            if unit and to not in units:
                combat = _combat(unit)
                if combat:
                    units[to] = {'speed': round(unit.speed, 3), 'class': unit.class_,
                                 'los': round(unit.line_of_sight, 1), 'r': round(unit.collision_size_x, 3),
                                 'train': [], **combat, **_motion(dat, dat.civs[0], unit)}
    # Civilization bonuses: the civ's tech tree effect, and its hidden techs
    # (researched on their own, often with an age: req lists the techs they
    # wait for, ages 101-103 included). By civilization id.
    civs = {}
    for civ_id, civ in enumerate(dat.civs):
        if not civ_id:
            continue
        bonuses = []
        fx = _fx(dat, civ.tech_tree_id)
        if fx:
            bonuses.append({'fx': fx})
        for tech_id, tech in enumerate(dat.techs):
            if tech.civ != civ_id or any(r.location_id >= 0 for r in tech.research_locations):
                continue
            fx = _fx(dat, tech.effect_id)
            if not fx:
                continue
            req = [r for r in tech.required_techs if r >= 0][: max(0, tech.required_tech_count)]
            bonuses.append({'tech': tech_id, 'req': req, 'fx': fx} if req else {'tech': tech_id, 'fx': fx})
        if bonuses:
            civs[civ_id] = bonuses
    return {'units': units, 'buildings': buildings, 'techs': techs, 'gaia': carries, 'names': names, 'civs': civs,
            'carry': carry, 'work': work, 'solid': solid, 'animals': animals, 'hunter': hunter}


def write(dat, game: Path, out: Path):
    data = game_data(dat, game)
    (out / 'game-data.json').write_text(json.dumps(data, separators=(',', ':')), encoding='utf-8')
    print(f"game data: {len(data['units'])} units, {len(data['buildings'])} buildings, "
          f"{len(data['techs'])} techs, {len(data['gaia'])} gaia objects, {len(data['names'])} names")


def main():
    from extract import load_dat

    ap = argparse.ArgumentParser()
    ap.add_argument('--game', required=True, type=Path)
    ap.add_argument('--out', required=True, type=Path)
    args = ap.parse_args()
    write(load_dat(args.game, Path(__file__).with_name('.dat-cache.pkl')), args.game, args.out)


if __name__ == '__main__':
    main()
