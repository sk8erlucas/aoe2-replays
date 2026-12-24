// The built site (`npm run build`) against a real Postgres, with a fake parser
// and fake Microsoft and aoe2companion.
// The database is emptied first, so its name must end in _test.
import { execFileSync, spawn } from "node:child_process";
import { createServer } from "node:http";
import { fileURLToPath } from "node:url";
import { strToU8, zipSync } from "fflate";
import pg from "pg";

const WEB = fileURLToPath(new URL("..", import.meta.url));
const SERVER = fileURLToPath(new URL("../.next/standalone/apps/web/server.js", import.meta.url));
const NO_NETWORK = new URL("./no-network.mjs", import.meta.url).href;

/** Limits low enough to reach in a test. */
export const LIMITS = { uploads: 3, accountReplays: 2, favorites: 3, logins: 4, follows: 2, imports: 4 };
/** A profile hidden at the player's request (HIDDEN_PROFILES). */
export const HIDDEN = "666";

export function parsedReplay({ map = "Black Forest" } = {}) {
  const player = (number, team_id) => ({ number, name: `Player ${number}`, profile_id: 1000 + number, civilization: "Franks", civilization_id: 2, color_id: number - 1, team_id });
  return {
    schema_version: 1,
    game: { game_version: "VER 9.4", save_version: 68.9, duration_ms: 1_800_000, starting_age_id: 0, shared_exploration: true, players: [player(1, 1), player(2, 2)] },
    map: { id: 1, name: map, size: 120 },
    timeline: [],
    camera: [],
  };
}

const listen = (server) => new Promise((resolve) => server.listen(0, "127.0.0.1", () => resolve(server.address().port)));

async function freePort() {
  const probe = createServer();
  const port = await listen(probe);
  await new Promise((resolve) => probe.close(resolve));
  return port;
}

/** The upload marker selects a fixture: default, ACTIVITY, OPENINGS, BROKEN, MEMORY, DOWN or OUTDATED. */
function fakeParser() {
  const state = { gate: null };
  const server = createServer(async (req, res) => {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const file = Buffer.concat(chunks);
    const broken = file.includes("BROKEN");
    if (file.includes("WAIT")) await state.gate?.();
    if (file.includes("MEMORY")) {
      res.writeHead(422, { "content-type": "application/json" });
      res.end(JSON.stringify({ error: { code: "memory_limit", message: "Try again." } }));
      return;
    }
    if (file.includes("PARSER_SIZE")) {
      res.writeHead(413, { "content-type": "application/json" });
      res.end(JSON.stringify({ error: { code: "too_large", message: "Parser limit." } }));
      return;
    }
    if (file.includes("TIMEOUT") || file.includes("INTERNAL")) {
      res.writeHead(file.includes("TIMEOUT") ? 504 : 500, { "content-type": "application/json" });
      res.end(JSON.stringify({ error: { code: "parser_error", message: "Try again." } }));
      return;
    }
    if (file.includes("DOWN")) {
      res.writeHead(503, { "content-type": "application/json" });
      res.end(JSON.stringify({ error: { code: "parser_unavailable", message: "Try again." } }));
      return;
    }
    res.writeHead(broken ? 422 : 200, { "content-type": "application/json" });
    const parsed = parsedReplay({ map: file.includes("ISOLATED") ? "Nomad" : "Black Forest" });
    if (file.includes("ISOLATED")) {
      parsed.game.players[0].civilization = "Malians";
      parsed.game.players[1].civilization = "Turks";
    }
    if (file.includes("ACTIVITY")) {
      parsed.timeline = [
        ...Array.from({ length: 36 }, (_, i) => ({ t: i * 1000, type: "MOVE", player: 1 })),
        { t: 90_000, type: "RESIGN", player: 1 },
        { t: 100_000, type: "MOVE", player: 1 },
      ];
    }
    if (file.includes("OPENINGS")) {
      parsed.timeline.push(...[562, 68, 12].map((building_id, i) => ({ t: 120_000 + i * 60_000, player: 2, type: "BUILD", building_id })));
    }
    if (file.includes("OUTDATED")) delete parsed.game.shared_exploration;
    res.end(JSON.stringify(broken ? { error: { code: "corrupt_replay", message: "Damaged." } } : parsed));
  });
  return { server, state };
}

/**
 * Microsoft's replay service and aoe2companion, as a test sets them up:
 * `replays` ("match:profile" -> the file inside the ZIP, or raw bytes to send as
 * they are), `profiles` (id -> name) and `matches` (as aoe2companion lists
 * them). `down` makes both fail. `requests` has every path asked for.
 */
function fakeUpstream() {
  const state = { replays: new Map(), replayStatus: new Map(), profiles: new Map(), matches: [], down: false, status: 0, companionStatus: 0, requests: [], matchGate: null };
  const server = createServer(async (req, res) => {
    const url = new URL(req.url, "http://fake");
    state.requests.push(req.url);
    const json = (status, body) => {
      res.writeHead(status, { "content-type": "application/json" });
      res.end(JSON.stringify(body));
    };
    if (state.down || state.status) return json(state.status || 500, {});
    if (url.pathname.startsWith("/api.ageofempires.com/")) {
      const key = `${url.searchParams.get("gameId")}:${url.searchParams.get("profileId")}`;
      if (state.replayStatus.has(key)) return json(state.replayStatus.get(key), {});
      const replay = state.replays.get(key);
      if (replay == null) return json(404, {});
      res.writeHead(200, { "content-type": "application/zip" });
      return res.end(typeof replay === "string" ? zipSync({ "AgeIIDE_Replay.aoe2record": strToU8(replay) }) : replay);
    }
    if (state.companionStatus) return json(state.companionStatus, {});
    const [, kind, id] = url.pathname.match(/^\/data\.aoe2companion\.com\/api\/(profiles|matches)(?:\/(\d+))?$/) ?? [];
    if (kind === "profiles" && id) return state.profiles.has(id) ? json(200, { profileId: Number(id), name: state.profiles.get(id) }) : json(404, {});
    if (kind === "profiles") {
      const q = url.searchParams.get("search").toLowerCase();
      const found = [...state.profiles].filter(([, name]) => name.toLowerCase().includes(q));
      return json(200, { profiles: found.map(([profileId, name]) => ({ profileId: Number(profileId), name })) });
    }
    if (kind === "matches" && id) {
      await state.matchGate?.(id);
      const match = state.matches.find((m) => m.matchId === Number(id));
      return match ? json(200, match) : json(404, {});
    }
    if (kind === "matches") {
      const ids = url.searchParams.get("profile_ids").split(",").map(Number);
      return json(200, { matches: state.matches.filter((m) => m.teams.some((t) => t.players.some((p) => ids.includes(p.profileId)))) });
    }
    json(404, {});
  });
  return { state, server };
}

/** `seed(sql)` runs after the migrations and before the site starts. */
export async function startSite(seed) {
  const url = process.env.TEST_DATABASE_URL;
  if (!url) throw new Error("Set TEST_DATABASE_URL (locally: postgresql://aoe2:aoe2@localhost:5433/aoe2replays_test)");
  if (!new URL(url).pathname.endsWith("_test")) throw new Error("TEST_DATABASE_URL is emptied by these tests: its name must end in _test");

  // A new database each run, from the migrations (created if it doesn't exist).
  const admin = new pg.Client({ connectionString: url.replace(/\/[^/?]+(\?|$)/, "/postgres$1") });
  await admin.connect();
  const name = new URL(url).pathname.slice(1);
  const exists = await admin.query("SELECT 1 FROM pg_database WHERE datname = $1", [name]);
  if (!exists.rowCount) await admin.query(`CREATE DATABASE "${name.replace(/"/g, '""')}"`);
  await admin.end();
  const sql = new pg.Pool({ connectionString: url });
  await sql.query("DROP SCHEMA IF EXISTS prisma CASCADE; DROP SCHEMA public CASCADE; CREATE SCHEMA public");
  execFileSync(process.execPath, ["scripts/migrate.mjs"], {
    cwd: WEB,
    env: { ...process.env, DATABASE_URL: url },
    stdio: ["ignore", "ignore", "inherit"],
  });
  await seed(sql);

  const parser = fakeParser();
  const parserPort = await listen(parser.server);
  const upstream = fakeUpstream();
  const upstreamPort = await listen(upstream.server);
  const port = await freePort();
  const origin = `http://127.0.0.1:${port}`;
  let log = "";
  const site = spawn(process.execPath, ["--import", NO_NETWORK, SERVER], {
    env: {
      ...process.env,
      NODE_ENV: "production",
      DATABASE_URL: url,
      PARSER_URL: `http://127.0.0.1:${parserPort}`,
      FAKE_UPSTREAM: `http://127.0.0.1:${upstreamPort}`,
      SITE_URL: origin,
      HOSTNAME: "127.0.0.1",
      PORT: String(port),
      IP_HASH_SECRET: "test",
      HIDDEN_PROFILES: HIDDEN,
      REPLAY_TTL_DAYS: "30",
      MATCH_TTL_DAYS: "90",
      UPLOADS_PER_HOUR: String(LIMITS.uploads),
      MAX_ACCOUNT_REPLAYS: String(LIMITS.accountReplays),
      MAX_FAVORITES: String(LIMITS.favorites),
      MAX_FOLLOWS: String(LIMITS.follows),
      MATCH_IMPORTS_PER_HOUR: String(LIMITS.imports),
      MATCH_IMPORTS_PER_HOUR_GLOBAL: "0",
      SEARCHES_PER_MINUTE: "0",
      NOTIFICATION_CHECKS_PER_MINUTE: "0",
      LOGINS_PER_15_MINUTES: String(LIMITS.logins),
      REGISTRATIONS_PER_HOUR: "0",
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  site.stdout.on("data", (d) => (log += d));
  site.stderr.on("data", (d) => (log += d));

  // A process ended by a signal has no exit code.
  const ended = () => site.exitCode !== null || site.signalCode !== null;
  async function stop() {
    if (!ended()) {
      const closed = new Promise((resolve) => site.once("exit", resolve));
      site.kill();
      await closed;
    }
    parser.server.closeAllConnections();
    parser.server.close();
    upstream.server.closeAllConnections();
    upstream.server.close();
    await sql.end();
  }

  const deadline = Date.now() + 30_000;
  for (;;) {
    // 401 from /api/account: the server is up and reads sessions.
    const up = await fetch(`${origin}/api/account`).then((r) => r.status === 401, () => false);
    if (up) break;
    if (ended() || Date.now() > deadline) {
      await stop();
      throw new Error(`The site did not start (run \`npm run build\` first?)\n${log}`);
    }
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  return { origin, sql, stop, log: () => log, upstream: upstream.state, parser: parser.state };
}
