// Incremental catalog state: only the groups touched by a stored match change.
import { catalogFragment, type Catalog, type CatalogRow, type Count, type Group, type GroupFragment } from "./matchCatalog.ts";
import { resultQuality } from "./matchResults.ts";
import type { OpeningBuilding } from "./openings.ts";

export type IndexedRow = CatalogRow & { importedAt: Date; instanceId: string; parserRevision: number };
type Item = { row: Pick<IndexedRow, "id" | "importedAt" | "instanceId" | "parserRevision">; resultQuality: number; fragment: ReturnType<typeof catalogFragment> };
type Member = { item: Item; fragment: GroupFragment };
type OtherEntry = { member: Member; count: Count };
type OpeningEntry = { member: Member; order: number; buildings: OpeningBuilding[]; path: string; count: number };

const newest = (a: Item, b: Item) => b.row.importedAt.getTime() - a.row.importedAt.getTime() || (a.row.id < b.row.id ? 1 : a.row.id > b.row.id ? -1 : 0);
const byGames = (a: Count, b: Count) => b.games - a.games || a.name.localeCompare(b.name);

function insert<T>(values: T[], value: T, compare: (a: T, b: T) => number) {
  let lo = 0;
  let hi = values.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (compare(values[mid], value) <= 0) lo = mid + 1;
    else hi = mid;
  }
  values.splice(lo, 0, value);
}

class IndexedGroup {
  private slug: string;
  private members: Member[] = [];
  private durations: number[] = [];
  private others = new Map<string, { games: number; won: number; decided: number; entries: OtherEntry[] }>();
  private openings = new Map<string, { count: number; entries: OpeningEntry[] }>();
  private won = 0;
  private decided = 0;
  private sample = 0;
  private memo?: Group;

  constructor(slug: string) { this.slug = slug; }

  add(member: Member) {
    const f = member.fragment;
    insert(this.members, member, (a, b) => newest(a.item, b.item));
    for (const match of f.matches) insert(this.durations, match.durationMs, (a, b) => a - b);
    this.won += f.won;
    this.decided += f.decided;
    for (const count of f.played) {
      let value = this.others.get(count.slug);
      if (!value) this.others.set(count.slug, value = { games: 0, won: 0, decided: 0, entries: [] });
      value.games += count.games;
      value.won += count.won;
      value.decided += count.decided;
      insert(value.entries, { member, count }, (a, b) => newest(a.member.item, b.member.item));
    }
    const examples = new Map<string, OpeningEntry>();
    for (const [order, opening] of f.openings.entries()) {
      const key = opening.buildings.join(":");
      const found = examples.get(key);
      if (found) found.count++;
      else examples.set(key, { member, order, ...opening, count: 1 });
    }
    this.sample += f.openings.length;
    for (const [key, example] of examples) {
      let value = this.openings.get(key);
      if (!value) this.openings.set(key, value = { count: 0, entries: [] });
      value.count += example.count;
      insert(value.entries, example, (a, b) => newest(a.member.item, b.member.item));
    }
    this.memo = undefined;
  }

  remove(member: Member) {
    const f = member.fragment;
    this.members.splice(this.members.indexOf(member), 1);
    for (const match of f.matches) this.durations.splice(this.durations.indexOf(match.durationMs), 1);
    this.won -= f.won;
    this.decided -= f.decided;
    for (const count of f.played) {
      const value = this.others.get(count.slug)!;
      value.games -= count.games;
      value.won -= count.won;
      value.decided -= count.decided;
      value.entries.splice(value.entries.findIndex((x) => x.member === member), 1);
      if (!value.entries.length) this.others.delete(count.slug);
    }
    const keys = new Set(f.openings.map((o) => o.buildings.join(":")));
    this.sample -= f.openings.length;
    for (const key of keys) {
      const value = this.openings.get(key)!;
      const index = value.entries.findIndex((x) => x.member === member);
      value.count -= value.entries[index].count;
      value.entries.splice(index, 1);
      if (!value.entries.length) this.openings.delete(key);
    }
    this.memo = undefined;
  }

  get empty() { return this.members.length === 0; }

  snapshot(): Group {
    if (this.memo) return this.memo;
    const half = this.durations.length >> 1;
    const medianMs = this.durations.length % 2 ? this.durations[half] : (this.durations[half - 1] + this.durations[half]) / 2;
    const played = [...this.others].map(([slug, value]) => ({ slug, name: value.entries[0].count.name, games: value.games, won: value.won, decided: value.decided })).sort(byGames).slice(0, 10);
    const openings = [...this.openings.values()].sort((a, b) => b.count - a.count || newest(a.entries[0].member.item, b.entries[0].member.item) || a.entries[0].order - b.entries[0].order)
      .slice(0, 5).map(({ count, entries }) => ({ buildings: entries[0].buildings, path: entries[0].path, count }));
    const latest: Group["latest"] = [];
    for (const member of this.members) {
      latest.push(...member.fragment.matches);
      if (latest.length >= 20) break;
    }
    latest.length = Math.min(latest.length, 20);
    return this.memo = { slug: this.slug, name: this.members[0].fragment.name, games: this.durations.length, won: this.won, decided: this.decided, medianMs, played, latest, openings: { sample: this.sample, rows: openings } };
  }
}

export class CatalogIndex {
  private limit: number;
  private items: Item[] = [];
  private byId = new Map<string, Item>();
  private maps = new Map<string, IndexedGroup>();
  private civs = new Map<string, IndexedGroup>();
  private members = new Map<Item, Member[]>();

  constructor(rows: IndexedRow[], limit = 5000) {
    this.limit = limit;
    for (const row of rows) this.put(row);
  }

  /** False means an ID was deleted and reimported, so the database must be reread. */
  put(row: IndexedRow): boolean {
    const existing = this.byId.get(row.id);
    if (existing && existing.row.instanceId !== row.instanceId) return false;
    if (existing && existing.row.parserRevision > row.parserRevision) return true;
    const quality = resultQuality(row.results);
    if (existing && existing.row.parserRevision === row.parserRevision && existing.resultQuality > quality) return true;
    // Only retain the fields needed to order and identify a match, not player names.
    const { id, importedAt, instanceId, parserRevision } = row;
    const item = { row: { id, importedAt, instanceId, parserRevision }, resultQuality: quality, fragment: catalogFragment(row) };
    if (!existing && this.items.length >= this.limit && newest(item, this.items[this.items.length - 1]) >= 0) return true;
    if (existing) this.remove(existing);
    insert(this.items, item, newest);
    this.byId.set(row.id, item);
    const members: Member[] = [];
    for (const [groups, fragments] of [[this.maps, item.fragment.maps], [this.civs, item.fragment.civs]] as const) {
      for (const fragment of fragments) {
        let group = groups.get(fragment.slug);
        if (!group) groups.set(fragment.slug, group = new IndexedGroup(fragment.slug));
        const member = { item, fragment };
        members.push(member);
        group.add(member);
      }
    }
    this.members.set(item, members);
    if (this.items.length > this.limit) this.remove(this.items[this.items.length - 1]);
    return true;
  }

  replace(row: IndexedRow): boolean {
    const existing = this.byId.get(row.id);
    // Moving a member backwards can bring an uncached 5001st match into view.
    if (existing && this.items.length >= this.limit && newest({ row, resultQuality: 0, fragment: existing.fragment }, existing) > 0) return false;
    if (existing) this.remove(existing);
    this.put(row);
    return true;
  }

  delete(id: string): boolean {
    const existing = this.byId.get(id);
    if (existing && this.items.length >= this.limit) return false;
    if (existing) this.remove(existing);
    return true;
  }

  private remove(item: Item) {
    this.items.splice(this.items.indexOf(item), 1);
    this.byId.delete(item.row.id);
    const members = this.members.get(item)!;
    let i = 0;
    for (const [groups, fragments] of [[this.maps, item.fragment.maps], [this.civs, item.fragment.civs]] as const) {
      for (const fragment of fragments) {
        const group = groups.get(fragment.slug)!;
        group.remove(members[i++]);
        if (group.empty) groups.delete(fragment.slug);
      }
    }
    this.members.delete(item);
  }

  snapshot(): Catalog {
    const maps = [...this.maps.values()].map((group) => group.snapshot()).sort(byGames);
    const civs = [...this.civs.values()].map((group) => group.snapshot()).sort(byGames);
    const featured = this.items.slice(0, 500).flatMap((item) => item.fragment.featured ? [item.fragment.featured] : []).sort((a, b) => b.rating - a.rating).slice(0, 6);
    return { maps, civs, featured };
  }
}
