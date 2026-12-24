// The API as a browser uses it: uploads, who can see and change what, expiry,
// accounts, favorites, followed players, the bell and match downloads. See server.mjs for what it runs against.
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { after, before, test } from "node:test";
import { gunzipSync, gzipSync } from "node:zlib";
import { HIDDEN, LIMITS, parsedReplay, startSite } from "./server.mjs";

const MATCH = "516586396";
const STALE_MATCH = "400000001";
const OLD_PARSER_MATCH = "516586397";
/** Stored with results and high ratings, for the home page. */
const RATED_MATCHES = ["516586401", "516586402", "516586403"];
const EXPIRED = "expired-replay-id-0000";
const PASSWORD = "correct horse battery";
const ANOTHER_SITE = "https://evil.example";

let site;

async function insertMatch(sql, id, viewed, revision = 9999) {
  const data = parsedReplay();
  const gz = gzipSync(JSON.stringify(data));
  await sql.query(
    `INSERT INTO matches (id, source_profile_id, last_viewed_at, schema_version, game_version, save_version,
       map_name, map_size, duration_ms, players, data, data_bytes, parser_revision)
     VALUES ($1, '1001', $2, 1, 'VER 9.4', 68.9, $3, 120, 1800000, $4, $5, $6, $7)`,
    [id, viewed, data.map.name, JSON.stringify(data.game.players), gz, gz.length, revision],
  );
}

before(async () => {
  site = await startSite(async (sql) => {
    await insertMatch(sql, MATCH, new Date());
    await insertMatch(sql, OLD_PARSER_MATCH, new Date(), 0);
    for (const [i, id] of RATED_MATCHES.entries()) {
      await insertMatch(sql, id, new Date());
      const results = [1001, 1002].map((profile_id, k) => ({ profile_id, won: k === 0, rating: 2000 + 100 * i }));
      await sql.query(
        "UPDATE matches SET results = $2, players = jsonb_set(players, '{0,opening}', $3) WHERE id = $1",
        [id, JSON.stringify(results), JSON.stringify(["lumberCamp", "mill", "miningCamp"])],
      );
    }
    await insertMatch(sql, STALE_MATCH, new Date(Date.now() - 91 * 86400_000));
    await sql.query(
      `INSERT INTO replays (id, manage_token_hash, is_public, expires_at, schema_version, game_version, save_version,
         map_size, duration_ms, players, data, data_bytes)
       VALUES ($1, 'x', true, now() - interval '1 minute', 1, 'VER 9.4', 68.9, 120, 1, '[]', '', 0)`,
      [EXPIRED],
    );
  });
});
after(() => site?.stop());

/** One browser: its own address (limits are per IP) and session cookie. */
function browser() {
  const ip = `10.${[...randomBytes(3)].join(".")}`;
  let cookie = null;
  async function call(method, path, { json, body, token, origin = site.origin, headers = {} } = {}) {
    const res = await fetch(site.origin + path, {
      method,
      redirect: "manual",
      headers: {
        "x-real-ip": ip,
        ...(method !== "GET" && origin ? { origin } : {}),
        ...(cookie ? { cookie } : {}),
        ...(token ? { "x-manage-token": token } : {}),
        ...(json !== undefined ? { "content-type": "application/json" } : {}),
        ...headers,
      },
      body: json !== undefined ? JSON.stringify(json) : body,
    });
    const set = res.headers.getSetCookie().find((c) => c.startsWith("session="));
    if (set) cookie = set.startsWith("session=;") ? null : set.split(";")[0];
    const bytes = Buffer.from(await res.arrayBuffer());
    const isJson = res.headers.get("content-type")?.includes("application/json");
    return { status: res.status, headers: res.headers, bytes, json: isJson ? JSON.parse(bytes.toString()) : null, setCookie: set };
  }
  return {
    call,
    get cookie() {
      return cookie;
    },
    set cookie(v) {
      cookie = v;
    },
    upload(options = {}) {
      const form = new FormData();
      form.append("file", new Blob([options.content ?? "replay"]), options.name ?? "game.aoe2record");
      return call("POST", "/api/replays", { body: form, ...options });
    },
  };
}

const newEmail = () => `${randomBytes(6).toString("hex")}@example.com`;

async function account() {
  const b = browser();
  b.email = newEmail();
  const res = await b.call("POST", "/api/auth/register", { json: { email: b.email, password: PASSWORD } });
  assert.equal(res.status, 201);
  assert.ok(b.cookie);
  return b;
}

const expect = (res, status, code) => {
  assert.equal(res.status, status, res.bytes.toString().slice(0, 300));
  if (code) assert.equal(res.json.error.code, code);
  return res;
};

test("an upload is private: only its token opens it, and a wrong one gets the same 404 as a missing replay", async () => {
  const owner = browser();
  const { id, token, inAccount } = expect(await owner.upload(), 201).json;
  assert.equal(inAccount, false);

  const other = browser();
  const missing = expect(await other.call("GET", `/api/replays/${"a".repeat(22)}`), 404, "not_found");
  for (const wrong of [undefined, "b".repeat(32), "short"]) {
    for (const path of [`/api/replays/${id}`, `/api/replays/${id}/data`]) {
      const res = expect(await other.call("GET", path, { token: wrong }), 404);
      assert.deepEqual(res.json, missing.json);
    }
    expect(await other.call("PATCH", `/api/replays/${id}`, { token: wrong, json: { isPublic: true } }), 404);
    expect(await other.call("DELETE", `/api/replays/${id}`, { token: wrong }), 404);
  }

  const meta = expect(await owner.call("GET", `/api/replays/${id}`, { token }), 200).json;
  assert.equal(meta.canManage, true);
  assert.equal(meta.fileName, "game.aoe2record");
  const data = expect(await owner.call("GET", `/api/replays/${id}/data`, { token }), 200);
  assert.deepEqual(JSON.parse(gunzipSync(data.bytes).toString()), parsedReplay());
  assert.match(data.headers.get("cache-control"), /no-store/);
});

test("a public replay shows the match but not the file name or title, and can go back to private", async () => {
  const owner = browser();
  const { id, token } = expect(await owner.upload(), 201).json;
  expect(await owner.call("PATCH", `/api/replays/${id}`, { token, json: { title: "Final" } }), 200);
  expect(await owner.call("PATCH", `/api/replays/${id}`, { token, json: { isPublic: true } }), 200);

  const other = browser();
  const seen = expect(await other.call("GET", `/api/replays/${id}`), 200).json;
  assert.deepEqual([seen.canManage, seen.fileName, seen.title], [false, null, null]);
  expect(await other.call("GET", `/api/replays/${id}/data`), 200);
  expect(await other.call("DELETE", `/api/replays/${id}`), 404);

  expect(await owner.call("PATCH", `/api/replays/${id}`, { token, json: { isPublic: false } }), 200);
  expect(await other.call("GET", `/api/replays/${id}`), 404);
  expect(await owner.call("DELETE", `/api/replays/${id}`, { token }), 204);
  expect(await owner.call("GET", `/api/replays/${id}`, { token }), 404);
});

test("secrets are stored only as hashes: no token, IP, password or session in the database", async () => {
  const b = await account();
  const { id, token } = expect(await b.upload(), 201).json;
  const { rows: [replay] } = await site.sql.query("SELECT manage_token_hash, uploader_ip_hash FROM replays WHERE id = $1", [id]);
  assert.match(replay.manage_token_hash, /^[0-9a-f]{64}$/);
  assert.notEqual(replay.manage_token_hash, token);
  assert.match(replay.uploader_ip_hash, /^[0-9a-f]{64}$/);
  const { rows: [user] } = await site.sql.query("SELECT id, password_hash FROM users WHERE email = $1", [b.email]);
  assert.ok(!user.password_hash.includes(PASSWORD));
  const { rows: sessions } = await site.sql.query("SELECT token_hash FROM sessions WHERE user_id = $1", [user.id]);
  assert.equal(sessions.length, 1);
  assert.ok(!b.cookie.includes(sessions[0].token_hash));
});

test("bad uploads are refused and store nothing", async () => {
  const b = browser();
  const count = async () => (await site.sql.query("SELECT count(*)::int AS n FROM replays")).rows[0].n;
  const beforeCount = await count();
  expect(await b.upload({ name: "game.zip" }), 400, "bad_extension");
  expect(await b.upload({ content: "BROKEN" }), 422, "corrupt_replay");
  expect(await b.call("POST", "/api/replays", { body: new FormData() }), 400, "bad_request");
  assert.equal(await count(), beforeCount);
});

test("uploads are limited per address", async () => {
  const b = browser();
  for (let i = 0; i < LIMITS.uploads; i++) expect(await b.upload(), 201);
  expect(await b.upload(), 429, "rate_limited");
  expect(await browser().upload(), 201);
});

test("IPv6 visitors are limited by /64: more addresses of the same network don't help", async () => {
  const from = (ip) => browser().upload({ headers: { "x-real-ip": ip } });
  for (let i = 0; i < LIMITS.uploads; i++) expect(await from(`2001:db8:1:2::${i + 1}`), 201);
  expect(await from("2001:db8:1:2:aaaa::1"), 429, "rate_limited");
  expect(await from("2001:db8:1:3::1"), 201);
});

test("uploads that fail also have a limit", async () => {
  const b = browser();
  for (let i = 0; i < LIMITS.uploads * 3; i++) expect(await b.upload({ content: "BROKEN" }), 422, "corrupt_replay");
  expect(await b.upload({ content: "BROKEN" }), 429, "rate_limited");
});

test("visitors behind Cloudflare don't share a limit, and nobody else can pretend to be one", async () => {
  const from = (proxy, visitor) => browser().upload({ headers: { "x-real-ip": proxy, "cf-connecting-ip": visitor } });
  for (let i = 0; i <= LIMITS.uploads; i++) expect(await from("172.68.10.20", `203.0.113.${i + 1}`), 201);
  for (let i = 0; i < LIMITS.uploads; i++) expect(await from("198.51.100.9", `203.0.113.${i + 101}`), 201);
  expect(await from("198.51.100.9", "203.0.113.200"), 429, "rate_limited");
});

test("anonymous uploads expire in 30 days; expired ones are gone at once", async () => {
  const b = browser();
  const { id, token } = expect(await b.upload(), 201).json;
  const { expiresAt } = expect(await b.call("GET", `/api/replays/${id}`, { token }), 200).json;
  const days = (new Date(expiresAt) - Date.now()) / 86400_000;
  assert.ok(days > 29.9 && days <= 30, `${days} days`);
  await site.sql.query("UPDATE replays SET is_public = true, expires_at = now() - interval '1 second' WHERE id = $1", [id]);
  expect(await b.call("GET", `/api/replays/${id}`, { token }), 404);
  expect(await b.call("GET", `/api/replays/${id}/data`, { token }), 404);
  expect(await b.call("DELETE", `/api/replays/${id}`, { token }), 404);
});

test("starting the site deletes expired replays and matches nobody opened, and keeps the rest", async () => {
  const left = async () => (await site.sql.query("SELECT id FROM replays WHERE id = $1 UNION SELECT id FROM matches WHERE id = $2", [EXPIRED, STALE_MATCH])).rowCount;
  for (let i = 0; i < 50 && (await left()) > 0; i++) await new Promise((r) => setTimeout(r, 100));
  assert.equal(await left(), 0);
  assert.equal((await site.sql.query("SELECT 1 FROM matches WHERE id = $1", [MATCH])).rowCount, 1);
});

test("accounts: register, log out, log in; the cookie is httpOnly and the answer has no hash", async () => {
  const b = browser();
  const email = newEmail();
  expect(await b.call("POST", "/api/auth/register", { json: { email: "nope", password: PASSWORD } }), 400, "invalid_email");
  expect(await b.call("POST", "/api/auth/register", { json: { email, password: "short" } }), 400, "weak_password");
  const made = expect(await b.call("POST", "/api/auth/register", { json: { email: email.toUpperCase(), password: PASSWORD } }), 201);
  assert.match(made.setCookie, /HttpOnly/i);
  assert.match(made.setCookie, /SameSite=lax/i);
  assert.deepEqual(made.json, { email, profileId: null, profileName: null });
  expect(await browser().call("POST", "/api/auth/register", { json: { email, password: PASSWORD } }), 409, "email_taken");

  const old = b.cookie;
  expect(await b.call("POST", "/api/auth/logout"), 200);
  expect(await b.call("GET", "/api/account"), 401);
  b.cookie = old; // a copied cookie is no use after logging out
  expect(await b.call("GET", "/api/account"), 401);
  b.cookie = null;
  expect(await b.call("POST", "/api/auth/login", { json: { email, password: PASSWORD } }), 200);
  expect(await b.call("GET", "/api/account"), 200);
});

test("login: same answer for a wrong password and an unknown email, and limited per email from any address", async () => {
  const { email } = await account();
  const wrong = expect(await browser().call("POST", "/api/auth/login", { json: { email, password: "wrong password" } }), 401);
  const unknown = expect(await browser().call("POST", "/api/auth/login", { json: { email: newEmail(), password: "wrong password" } }), 401);
  assert.deepEqual(wrong.json, unknown.json);
  for (let i = 1; i < LIMITS.logins; i++) {
    expect(await browser().call("POST", "/api/auth/login", { json: { email, password: "wrong password" } }), 401);
  }
  expect(await browser().call("POST", "/api/auth/login", { json: { email, password: PASSWORD } }), 429, "rate_limited");
});

test("logging in again ends the session this browser had", async () => {
  const b = await account();
  const old = b.cookie;
  expect(await b.call("POST", "/api/auth/login", { json: { email: b.email, password: PASSWORD } }), 200);
  expect(await b.call("GET", "/api/account"), 200);
  b.cookie = old;
  expect(await b.call("GET", "/api/account"), 401);
});

test("an expired session is logged out", async () => {
  const b = await account();
  await site.sql.query("UPDATE sessions SET expires_at = now() - interval '1 second' WHERE user_id = (SELECT id FROM users WHERE email = $1)", [b.email]);
  expect(await b.call("GET", "/api/account"), 401);
});

test("changing the password closes the other sessions", async () => {
  const b = await account();
  const phone = browser();
  expect(await phone.call("POST", "/api/auth/login", { json: { email: b.email, password: PASSWORD } }), 200);
  expect(await b.call("POST", "/api/account/password", { json: { current: "wrong password", next: "another password" } }), 403, "wrong_password");
  expect(await phone.call("GET", "/api/account"), 200);
  expect(await b.call("POST", "/api/account/password", { json: { current: PASSWORD, next: "another password" } }), 200);
  expect(await phone.call("GET", "/api/account"), 401);
  expect(await b.call("GET", "/api/account"), 200);
  expect(await phone.call("POST", "/api/auth/login", { json: { email: b.email, password: PASSWORD } }), 401);
});

test("requests from another site change nothing, even with the session", async () => {
  const b = await account();
  for (const origin of [ANOTHER_SITE, null]) {
    for (const [method, path, json] of [
      ["POST", "/api/auth/login", { email: b.email, password: PASSWORD }],
      ["POST", "/api/auth/register", { email: newEmail(), password: PASSWORD }],
      ["POST", "/api/auth/logout", {}],
      ["PATCH", "/api/account", { profileId: null }],
      ["DELETE", "/api/account", { password: PASSWORD }],
      ["POST", "/api/account/password", { current: PASSWORD, next: "another password" }],
      ["POST", "/api/favorites", { kind: "match", targetId: MATCH }],
      ["DELETE", "/api/favorites/aaaaaaaaaaa", {}],
      ["POST", "/api/follows", { profileId: "1" }],
      ["DELETE", "/api/follows/1", {}],
      ["POST", "/api/notifications/read", {}],
    ]) {
      const res = await b.call(method, path, { json, origin });
      assert.equal(res.status, 403, `${method} ${path} from ${origin}`);
    }
  }
  expect(await b.call("GET", "/api/account"), 200);

  // An upload from another site works, but as anonymous; the owner's replays are out of its reach.
  assert.equal(expect(await b.upload({ origin: ANOTHER_SITE }), 201).json.inAccount, false);
  const { id } = expect(await b.upload(), 201).json;
  expect(await b.call("PATCH", `/api/replays/${id}`, { json: { isPublic: true }, origin: ANOTHER_SITE }), 404);
  expect(await b.call("DELETE", `/api/replays/${id}`, { origin: ANOTHER_SITE }), 404);
});

test("account replays: no expiry, managed without the token, out of reach for other accounts, with a maximum", async () => {
  const ana = await account();
  const bruno = await account();
  const { id, inAccount } = expect(await ana.upload(), 201).json;
  assert.equal(inAccount, true);
  const meta = expect(await ana.call("GET", `/api/replays/${id}`), 200).json;
  assert.deepEqual([meta.inAccount, meta.canManage, meta.expiresAt], [true, true, null]);
  expect(await ana.call("PATCH", `/api/replays/${id}`, { json: { title: "Final vs Bruno" } }), 200);

  expect(await bruno.call("GET", `/api/replays/${id}`), 404);
  expect(await bruno.call("PATCH", `/api/replays/${id}`, { json: { title: "Mine" } }), 404);
  expect(await bruno.call("PATCH", `/api/replays/${id}`, { json: { saveToAccount: true } }), 404);
  expect(await bruno.call("DELETE", `/api/replays/${id}`), 404);
  assert.deepEqual(expect(await bruno.call("GET", "/api/account/replays"), 200).json.replays, []);
  assert.deepEqual(expect(await ana.call("GET", "/api/account/replays"), 200).json.replays.map((r) => [r.id, r.title]), [[id, "Final vs Bruno"]]);

  for (let i = 1; i < LIMITS.accountReplays; i++) expect(await ana.upload(), 201);
  expect(await ana.upload(), 409, "account_full");
});

test("an anonymous replay can be claimed with its token, once", async () => {
  const anonymous = browser();
  const { id, token } = expect(await anonymous.upload(), 201).json;
  expect(await anonymous.call("PATCH", `/api/replays/${id}`, { token, json: { saveToAccount: true } }), 401);
  const ana = await account();
  expect(await ana.call("PATCH", `/api/replays/${id}`, { json: { saveToAccount: true } }), 404);
  expect(await ana.call("PATCH", `/api/replays/${id}`, { token, json: { saveToAccount: true } }), 200);
  assert.equal(expect(await ana.call("GET", `/api/replays/${id}`), 200).json.expiresAt, null);
  const bruno = await account();
  expect(await bruno.call("PATCH", `/api/replays/${id}`, { token, json: { saveToAccount: true } }), 404);
});

/** Claims the same replay from each browser at once: the row stays locked until all of them are about to write. */
async function claimAtOnce(browsers) {
  const { id, token } = expect(await browser().upload(), 201).json;
  const lock = await site.sql.connect();
  let claims;
  try {
    await lock.query("BEGIN");
    await lock.query("SELECT 1 FROM replays WHERE id = $1 FOR UPDATE", [id]);
    claims = browsers.map((b) => b.call("PATCH", `/api/replays/${id}`, { token, json: { saveToAccount: true } }));
    const deadline = Date.now() + 10_000;
    for (;;) {
      const { rows } = await site.sql.query(
        "SELECT count(*)::int AS n FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock'",
      );
      if (rows[0].n >= browsers.length) break;
      assert.ok(Date.now() < deadline, "the claims never waited for the row");
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
  } finally {
    await lock.query("COMMIT");
    lock.release();
  }
  const statuses = (await Promise.all(claims)).map((r) => r.status);
  const { rows } = await site.sql.query("SELECT u.email FROM replays r JOIN users u ON u.id = r.user_id WHERE r.id = $1", [id]);
  return { statuses, owner: rows[0]?.email };
}

test("two accounts claiming a replay at once: one keeps it; the same account twice is fine", async () => {
  const both = [await account(), await account()];
  const { statuses, owner } = await claimAtOnce(both);
  assert.deepEqual([...statuses].sort(), [200, 404]);
  assert.equal(owner, both[statuses.indexOf(200)].email);

  const ana = await account();
  assert.deepEqual(await claimAtOnce([ana, ana]), { statuses: [200, 200], owner: ana.email });
});

test("favorites: only what the account can see, its own list, and no leak when a replay goes private", async () => {
  const ana = await account();
  const bruno = await account();
  const { id } = expect(await ana.upload(), 201).json;
  const save = (b, json) => b.call("POST", "/api/favorites", { json });
  const list = async (b) => expect(await b.call("GET", "/api/favorites"), 200).json.favorites;

  expect(await save(browser(), { kind: "match", targetId: MATCH }), 401);
  expect(await save(bruno, { kind: "replay", targetId: id }), 404);
  expect(await save(bruno, { kind: "match", targetId: "999999999" }), 404);
  expect(await ana.call("PATCH", `/api/replays/${id}`, { json: { isPublic: true } }), 200);
  expect(await save(bruno, { kind: "replay", targetId: id }), 201);
  const { favorite } = expect(await save(bruno, { kind: "match", targetId: MATCH, second: 90, note: "big fight" }), 201).json;
  assert.ok(!("userId" in favorite));
  // The same moment again changes its note instead of adding another.
  assert.equal(expect(await save(bruno, { kind: "match", targetId: MATCH, second: 90, note: "the fight" }), 201).json.favorite.id, favorite.id);
  assert.equal((await list(bruno)).length, 2);
  assert.equal((await list(ana)).length, 0);

  expect(await ana.call("PATCH", `/api/replays/${id}`, { json: { isPublic: false } }), 200);
  assert.deepEqual((await list(bruno)).map((f) => [f.kind, f.note]), [["match", "the fight"]]);

  expect(await ana.call("DELETE", `/api/favorites/${favorite.id}`), 404);
  expect(await save(bruno, { kind: "match", targetId: MATCH }), 201);
  expect(await save(bruno, { kind: "match", targetId: MATCH, second: 5 }), 409, "favorites_full");
  expect(await bruno.call("DELETE", `/api/favorites/${favorite.id}`), 200);
  assert.equal((await list(bruno)).length, 1);
});

test("deleting an account needs its password and takes everything with it, and only that", async () => {
  const ana = await account();
  const bruno = await account();
  const { id, token } = expect(await ana.upload(), 201).json;
  const kept = expect(await bruno.upload(), 201).json.id;
  expect(await ana.call("POST", "/api/favorites", { json: { kind: "match", targetId: MATCH } }), 201);
  const { rows: [{ id: userId }] } = await site.sql.query("SELECT id FROM users WHERE email = $1", [ana.email]);

  expect(await ana.call("DELETE", "/api/account", { json: { password: "wrong password" } }), 403, "wrong_password");
  expect(await ana.call("DELETE", "/api/account", { json: { password: PASSWORD } }), 200);
  expect(await ana.call("GET", `/api/replays/${id}`, { token }), 404);
  for (const table of ["sessions", "replays", "favorites", "followed_players", "notifications"]) {
    assert.equal((await site.sql.query(`SELECT 1 FROM ${table} WHERE user_id = $1`, [userId])).rowCount, 0, table);
  }
  assert.equal((await site.sql.query("SELECT 1 FROM users WHERE id = $1", [userId])).rowCount, 0);
  expect(await bruno.call("GET", `/api/replays/${kept}`), 200);
  expect(await browser().call("GET", `/api/matches/${MATCH}`), 200);
});

test("match pages: one address, keeping the moment, and 404 for anything else", async () => {
  const b = browser();
  const path = `/m/${MATCH}-black-forest-1v1`;
  for (const other of [`/m/${MATCH}`, `/m/${MATCH}-old-name`]) {
    const res = await b.call("GET", `${other}?t=60&p=1001`);
    assert.equal(res.status, 308);
    assert.equal(new URL(res.headers.get("location"), site.origin).href, `${site.origin}${path}?t=60&p=1001`);
  }
  const html = expect(await b.call("GET", path), 200).bytes.toString();
  assert.ok(html.includes(`<link rel="canonical" href="${site.origin}${path}"`));
  assert.ok(html.includes("Player 1"));
  expect(await b.call("GET", "/m/nothing"), 404);
  const sitemap = expect(await b.call("GET", "/sitemap.xml"), 200).bytes.toString();
  assert.ok(sitemap.includes(`<loc>${site.origin}${path}</loc>`));
});

test("only the embedded viewer can be framed, and it comes without the site's header", async () => {
  const b = browser();
  const embed = expect(await b.call("GET", `/embed/m/${MATCH}`), 200);
  assert.match(embed.headers.get("content-security-policy"), /frame-ancestors \*/);
  assert.match(embed.headers.get("content-security-policy"), /default-src 'self'/);
  assert.equal(embed.headers.get("x-frame-options"), null);
  const html = embed.bytes.toString();
  assert.ok(!html.includes('class="topbar"'));
  const rulesLink = 'href="https://www.xbox.com/en-US/developers/rules"';
  assert.ok(html.includes(rulesLink));
  // An address without a route: for a bad match id Next renders the same page, but in the browser.
  const missing = expect(await b.call("GET", "/embed/nothing"), 404).bytes.toString();
  assert.ok(missing.includes(rulesLink));
  assert.ok(!missing.includes('class="topbar"'));
  assert.match(html, /<meta name="robots" content="noindex/);

  for (const path of ["/", "/account", "/login", `/m/${MATCH}-black-forest-1v1`, "/embed", "/embedded", "/api/account"]) {
    const res = await b.call("GET", path);
    assert.match(res.headers.get("content-security-policy") ?? "", /frame-ancestors 'none'/, path);
    assert.equal(res.headers.get("x-frame-options"), "DENY", path);
    assert.match(res.headers.get("strict-transport-security"), /^max-age=\d+$/, path);
    assert.equal(res.headers.get("x-powered-by"), null, path);
  }
});

test("the embedded viewer gets the stored match; only the match page tries to download it again", async () => {
  const b = browser();
  const tried = () => site.upstream.requests.some((r) => r.includes(`gameId=${OLD_PARSER_MATCH}`));
  site.upstream.replays.set(`${OLD_PARSER_MATCH}:1001`, "DOWN");
  const data = expect(await b.call("GET", `/api/matches/${OLD_PARSER_MATCH}/data?stored=1`), 200);
  assert.deepEqual(JSON.parse(gunzipSync(data.bytes).toString()), parsedReplay());
  assert.equal(data.headers.get("cache-control"), "no-store");
  assert.equal(tried(), false);
  const stale = expect(await b.call("GET", `/api/matches/${OLD_PARSER_MATCH}/data`), 200);
  assert.equal(tried(), true);
  assert.equal(stale.headers.get("cache-control"), "no-store", "the parser was down: tried again next time");
  site.upstream.replays.set(`${OLD_PARSER_MATCH}:1001`, "OUTDATED");
  const outdated = expect(await b.call("GET", `/api/matches/${OLD_PARSER_MATCH}/data`), 200);
  assert.equal(outdated.headers.get("cache-control"), "no-store", "the parser wasn't updated yet: tried again next time");
  site.upstream.replays.set(`${OLD_PARSER_MATCH}:1001`, "replay");
  const fresh = expect(await b.call("GET", `/api/matches/${OLD_PARSER_MATCH}/data`), 200);
  assert.match(fresh.headers.get("cache-control"), /max-age/);
  const asked = site.upstream.requests.length;
  expect(await b.call("GET", `/api/matches/${OLD_PARSER_MATCH}/data`), 200);
  assert.equal(site.upstream.requests.length, asked, "refreshed once");
});

test("temporary parser failures retry, including revision-7 copies that may have been marked prematurely", async () => {
  for (const [index, failure] of ["INTERNAL", "TIMEOUT", "MEMORY", "PARSER_SIZE"].entries()) {
    const id = String(510000100 + index);
    await insertMatch(site.sql, id, new Date(), 7);
    const request = () => browser().call("GET", `/api/matches/${id}/data`);
    site.upstream.replays.set(`${id}:1001`, failure);
    assert.equal(expect(await request(), 200).headers.get("cache-control"), "no-store");
    const { rows } = await site.sql.query("SELECT parser_revision, refresh_failed_revision FROM matches WHERE id = $1", [id]);
    assert.deepEqual(rows[0], { parser_revision: 7, refresh_failed_revision: 0 });
    site.upstream.replays.set(`${id}:1001`, failure === "PARSER_SIZE" ? "OPENINGS ISOLATED" : "OPENINGS");
    assert.match(expect(await request(), 200).headers.get("cache-control"), /max-age/);
    const refreshed = await site.sql.query("SELECT parser_revision, refresh_failed_revision, players FROM matches WHERE id = $1", [id]);
    assert.equal(refreshed.rows[0].parser_revision, 8);
    assert.equal(refreshed.rows[0].refresh_failed_revision, 0);
    assert.deepEqual(refreshed.rows[0].players[1].opening, ["lumberCamp", "mill", "barracks"]);
  }
});

test("a Microsoft outage stays retryable and is not reported as a missing replay", async () => {
  const id = "510000130";
  await insertMatch(site.sql, id, new Date(), 7);
  const b = browser();
  const path = `/api/matches/${id}/data`;
  try {
    for (const [index, status] of [500, 429, 408].entries()) {
      site.upstream.status = status;
      assert.equal(expect(await b.call("GET", path), 200).headers.get("cache-control"), "no-store");
      const { rows } = await site.sql.query("SELECT parser_revision, refresh_failed_revision FROM matches WHERE id = $1", [id]);
      assert.deepEqual(rows[0], { parser_revision: 7, refresh_failed_revision: 0 });
      expect(await b.call("POST", `/api/matches/${510000131 + index}`, { json: { profileId: "1001" } }), 502, "source_unavailable");
    }
  } finally {
    site.upstream.status = 0;
  }
  site.upstream.replays.set(`${id}:1001`, "replay");
  assert.match(expect(await b.call("GET", path), 200).headers.get("cache-control"), /max-age/);
});

test("a temporary failure of one copy tries the other players' copies", async () => {
  for (const [index, status] of [408, 429, 500].entries()) {
    const id = String(510000210 + index);
    site.upstream.matches.push({ matchId: Number(id), teams: [{ players: [{ profileId: 1001 }, { profileId: 1002 }] }] });
    site.upstream.replayStatus.set(`${id}:1001`, status);
    site.upstream.replays.set(`${id}:1002`, "ISOLATED");
    expect(await browser().call("POST", `/api/matches/${id}`, { json: { profileId: "1001" } }), 201);
    const { rows } = await site.sql.query("SELECT source_profile_id FROM matches WHERE id = $1", [id]);
    assert.equal(rows[0].source_profile_id, "1002");
    await site.sql.query("DELETE FROM matches WHERE id = $1", [id]);
  }
  const id = "510000219";
  site.upstream.matches.push({ matchId: Number(id), teams: [{ players: [{ profileId: 1001 }, { profileId: 1002 }] }] });
  site.upstream.replayStatus.set(`${id}:1001`, 500);
  const download = () => browser().call("POST", `/api/matches/${id}`, { json: { profileId: "1001" } });
  expect(await download(), 502, "source_unavailable");
  site.upstream.replays.set(`${id}:1002`, "ISOLATED");
  expect(await download(), 201);
  await site.sql.query("DELETE FROM matches WHERE id = $1", [id]);
});

test("temporary failures among missing copies remain retryable", async () => {
  const id = "510000220";
  await insertMatch(site.sql, id, new Date(), 7);
  site.upstream.matches.push({ matchId: Number(id), teams: [{ players: [{ profileId: 1001 }, { profileId: 1002 }, { profileId: 1003 }] }] });
  site.upstream.replayStatus.set(`${id}:1002`, 500);
  const request = () => browser().call("GET", `/api/matches/${id}/data`);
  assert.equal(expect(await request(), 200).headers.get("cache-control"), "no-store");
  const { rows } = await site.sql.query("SELECT parser_revision, refresh_failed_revision FROM matches WHERE id = $1", [id]);
  assert.deepEqual(rows[0], { parser_revision: 7, refresh_failed_revision: 0 });
  site.upstream.replays.set(`${id}:1003`, "OPENINGS ISOLATED");
  assert.match(expect(await request(), 200).headers.get("cache-control"), /max-age/);
  await site.sql.query("DELETE FROM matches WHERE id = $1", [id]);
});

test("a permanent failure keeps the stored data stale without retrying every view", async () => {
  for (const [index, failure] of ["BROKEN", null].entries()) {
    const id = String(510000110 + index);
    await insertMatch(site.sql, id, new Date(), 6);
    const path = `/api/matches/${id}/data`;
    if (failure) site.upstream.replays.set(`${id}:1001`, failure);
    const asked = () => site.upstream.requests.filter((r) => r.includes(`gameId=${id}`)).length;
    const first = expect(await browser().call("GET", path), 200);
    assert.equal(first.headers.get("cache-control"), "no-store");
    assert.deepEqual(JSON.parse(gunzipSync(first.bytes).toString()), parsedReplay());
    const count = asked();
    const second = expect(await browser().call("GET", path), 200);
    assert.equal(second.headers.get("cache-control"), "no-store");
    assert.equal(asked(), count);
    const { rows } = await site.sql.query("SELECT parser_revision, refresh_failed_revision FROM matches WHERE id = $1", [id]);
    assert.deepEqual(rows[0], { parser_revision: 6, refresh_failed_revision: 8 });
  }
});

test("a late refresh and an older writer cannot replace a newer stored revision", async () => {
  const id = "510000120";
  await insertMatch(site.sql, id, new Date(), 6);
  site.upstream.replays.set(`${id}:1001`, "WAIT");
  let release;
  let arrived;
  const waiting = new Promise((resolve) => { arrived = resolve; });
  site.parser.gate = () => {
    arrived();
    return new Promise((resolve) => { release = resolve; });
  };
  const pending = browser().call("GET", `/api/matches/${id}/data`);
  try {
    await waiting;
    const newer = { ...parsedReplay(), map: { ...parsedReplay().map, name: "Newer" } };
    const compressed = gzipSync(JSON.stringify(newer));
    await site.sql.query("UPDATE matches SET parser_revision = 9, data = $2, players = $3 WHERE id = $1", [id, compressed, JSON.stringify([{ number: 1, apm: 42 }])]);
    release();
    const result = expect(await pending, 200);
    assert.equal(JSON.parse(gunzipSync(result.bytes).toString()).map.name, "Newer");
    const oldWriter = await site.sql.query("UPDATE matches SET parser_revision = 6, data = $2, players = '[]' WHERE id = $1", [id, gzipSync("{}")]);
    assert.equal(oldWriter.rowCount, 0, "the database blocks an older process even if it uses unconditional UPDATE");
    const unrelated = await site.sql.query("UPDATE matches SET map_name = 'Still writable' WHERE id = $1", [id]);
    assert.equal(unrelated.rowCount, 1);
    const { rows } = await site.sql.query("SELECT parser_revision, players FROM matches WHERE id = $1", [id]);
    assert.equal(rows[0].parser_revision, 9);
    assert.equal(rows[0].players[0].apm, 42);
  } finally {
    if (release) release();
    site.parser.gate = null;
  }
});

test("a late failure cannot replace a newer revision's recorded failure", async () => {
  const id = "510000121";
  await insertMatch(site.sql, id, new Date(), 6);
  site.upstream.replays.set(`${id}:1001`, "WAIT BROKEN");
  let release;
  let arrived;
  const waiting = new Promise((resolve) => { arrived = resolve; });
  site.parser.gate = () => {
    arrived();
    return new Promise((resolve) => { release = resolve; });
  };
  const pending = browser().call("GET", `/api/matches/${id}/data`);
  try {
    await waiting;
    await site.sql.query("UPDATE matches SET refresh_failed_revision = 9 WHERE id = $1", [id]);
    release();
    const result = expect(await pending, 200);
    assert.equal(result.headers.get("cache-control"), "no-store");
    const { rows } = await site.sql.query("SELECT parser_revision, refresh_failed_revision FROM matches WHERE id = $1", [id]);
    assert.deepEqual(rows[0], { parser_revision: 6, refresh_failed_revision: 9 });
  } finally {
    if (release) release();
    site.parser.gate = null;
  }
});

test("a temporary failure discovering other copies stays retryable", async () => {
  const id = "510000140";
  await insertMatch(site.sql, id, new Date(), 6);
  site.upstream.matches.push({ matchId: Number(id), teams: [{ players: [{ profileId: 1001 }, { profileId: 1002 }] }] });
  site.upstream.replays.set(`${id}:1002`, "OPENINGS");
  site.upstream.companionStatus = 503;
  const path = `/api/matches/${id}/data`;
  try {
    assert.equal(expect(await browser().call("GET", path), 200).headers.get("cache-control"), "no-store");
    const { rows } = await site.sql.query("SELECT parser_revision, refresh_failed_revision FROM matches WHERE id = $1", [id]);
    assert.deepEqual(rows[0], { parser_revision: 6, refresh_failed_revision: 0 });
    expect(await browser().call("POST", "/api/matches/510000144", { json: { profileId: "1001" } }), 502, "source_unavailable");
  } finally {
    site.upstream.companionStatus = 0;
  }
  assert.match(expect(await browser().call("GET", path), 200).headers.get("cache-control"), /max-age/);
  const { rows } = await site.sql.query("SELECT parser_revision, players FROM matches WHERE id = $1", [id]);
  assert.equal(rows[0].parser_revision, 8);
  assert.deepEqual(rows[0].players[1].opening, ["lumberCamp", "mill", "barracks"]);
  await site.sql.query("DELETE FROM matches WHERE id = $1", [id]);
});

test("a late refresh cannot modify a replacement match", async () => {
  for (const [index, marker] of ["WAIT BROKEN", "WAIT"].entries()) {
    const id = String(510000141 + index);
    await insertMatch(site.sql, id, new Date(), 6);
    const importedAt = (await site.sql.query("SELECT imported_at FROM matches WHERE id = $1", [id])).rows[0].imported_at;
    site.upstream.replays.set(`${id}:1001`, marker);
    let release;
    let arrived;
    const waiting = new Promise((resolve) => { arrived = resolve; });
    site.parser.gate = () => {
      arrived();
      return new Promise((resolve) => { release = resolve; });
    };
    const pending = browser().call("GET", `/api/matches/${id}/data`);
    try {
      await waiting;
      await site.sql.query("DELETE FROM matches WHERE id = $1", [id]);
      await insertMatch(site.sql, id, new Date(), 6);
      await site.sql.query("UPDATE matches SET imported_at = $2, map_name = 'Replacement' WHERE id = $1", [id, importedAt]);
      release();
      expect(await pending, 200);
      const { rows } = await site.sql.query("SELECT parser_revision, refresh_failed_revision, map_name FROM matches WHERE id = $1", [id]);
      assert.deepEqual(rows[0], { parser_revision: 6, refresh_failed_revision: 0, map_name: "Replacement" });
    } finally {
      if (release) release();
      site.parser.gate = null;
      await site.sql.query("DELETE FROM matches WHERE id = $1", [id]);
    }
  }
});

test("a replacement can refresh while the deleted match is still being processed", async () => {
  const id = "510000143";
  await insertMatch(site.sql, id, new Date(), 6);
  const importedAt = (await site.sql.query("SELECT imported_at FROM matches WHERE id = $1", [id])).rows[0].imported_at;
  site.upstream.replays.set(`${id}:1001`, "WAIT BROKEN");
  let release;
  let arrived;
  const waiting = new Promise((resolve) => { arrived = resolve; });
  site.parser.gate = () => {
    arrived();
    return new Promise((resolve) => { release = resolve; });
  };
  const pending = browser().call("GET", `/api/matches/${id}/data`);
  try {
    await waiting;
    await site.sql.query("DELETE FROM matches WHERE id = $1", [id]);
    await insertMatch(site.sql, id, new Date(), 6);
    await site.sql.query("UPDATE matches SET imported_at = $2 WHERE id = $1", [id, importedAt]);
    site.upstream.replays.set(`${id}:1001`, "OPENINGS");
    const fresh = expect(await browser().call("GET", `/api/matches/${id}/data`), 200);
    assert.match(fresh.headers.get("cache-control"), /max-age/);
    release();
    expect(await pending, 200);
    const { rows } = await site.sql.query("SELECT parser_revision, refresh_failed_revision, players FROM matches WHERE id = $1", [id]);
    assert.equal(rows[0].parser_revision, 8);
    assert.equal(rows[0].refresh_failed_revision, 0);
    assert.deepEqual(rows[0].players[1].opening, ["lumberCamp", "mill", "barracks"]);
  } finally {
    if (release) release();
    site.parser.gate = null;
    await site.sql.query("DELETE FROM matches WHERE id = $1", [id]);
  }
});

const HOUR = 3600_000;
let nextId = 700_000_000;
/** A player aoe2companion knows. A new one per test: the site caches what it answers. */
function player(name) {
  const id = String(nextId++);
  site.upstream.profiles.set(id, name);
  return id;
}
/** A match between two players, the first one winning, that ended `ago` ms ago (null: still going). */
function played([winner, loser], ago = HOUR) {
  const matchId = nextId++;
  const side = (id, won) => ({ teamId: won ? 1 : 2, players: [{ profileId: Number(id), name: site.upstream.profiles.get(id) ?? "?", won }] });
  site.upstream.matches.push({
    matchId,
    started: new Date(Date.now() - (ago ?? 0) - HOUR).toISOString(),
    finished: ago == null ? null : new Date(Date.now() - ago).toISOString(),
    leaderboardName: "1v1 Random Map",
    mapName: "Arabia",
    teams: [side(winner, true), side(loser, false)],
  });
  return String(matchId);
}
const bell = async (b) => expect(await b.call("GET", "/api/notifications"), 200).json;

test("following players: their name comes from the source, up to a maximum, each account its own list", async () => {
  const [ana, bruno] = [await account(), await account()];
  const [hera, viper, third] = ["Hera", "TheViper", "Third"].map(player);
  const follow = (b, profileId) => b.call("POST", "/api/follows", { json: { profileId } });

  expect(await follow(browser(), hera), 401);
  for (const bad of ["", "abc", "1 OR 1=1", "../1", null]) expect(await follow(ana, bad), 400, "bad_request");
  expect(await follow(ana, HIDDEN), 404, "not_found");
  expect(await follow(ana, "699999999"), 502, "source_unavailable");

  assert.deepEqual(expect(await follow(ana, hera), 201).json, { follows: [{ profileId: hera, name: "Hera" }], max: LIMITS.follows });
  assert.equal(expect(await follow(ana, hera), 200).json.follows.length, 1, "twice is once");
  expect(await follow(ana, viper), 201);
  expect(await follow(ana, third), 409, "follow_limit");

  assert.deepEqual(expect(await bruno.call("GET", "/api/follows"), 200).json.follows, []);
  expect(await bruno.call("DELETE", `/api/follows/${hera}`), 200);
  assert.equal(expect(await ana.call("GET", "/api/follows"), 200).json.follows.length, 2, "only one's own are removed");
  expect(await ana.call("DELETE", `/api/follows/${hera}`), 200);
  assert.deepEqual(expect(await ana.call("GET", "/api/follows"), 200).json.follows.map((f) => f.name), ["TheViper"]);
});

test("linking a player: checked with the source, private to the account, and undone", async () => {
  const [ana, bruno] = [await account(), await account()];
  const me = player("Ana plays");
  const link = (b, profileId) => b.call("PATCH", "/api/account", { json: { profileId } });
  expect(await link(browser(), me), 401);
  expect(await link(ana, "nope"), 400, "bad_request");
  expect(await link(ana, "699999998"), 502, "source_unavailable");
  site.upstream.profiles.set(HIDDEN, "Hidden player");
  for (const id of [HIDDEN, `000${HIDDEN}`]) expect(await link(ana, id), 404, "not_found");
  expect(await link(ana, me), 200);
  // Not verified, so two accounts can say they are the same player.
  expect(await link(bruno, me), 200);
  const mine = JSON.stringify(expect(await ana.call("GET", "/api/account"), 200).json);
  assert.ok(mine.includes(me) && mine.includes("Ana plays"));
  const page = expect(await browser().call("GET", `/p/${me}`), 200).bytes.toString();
  assert.ok(page.includes("Ana plays") && !page.includes(ana.email));
  expect(await link(ana, null), 200);
  assert.ok(!JSON.stringify(expect(await ana.call("GET", "/api/account"), 200).json).includes(me));
});

test("the bell: finished matches of the linked and followed players, once, until unfollowed", async () => {
  const b = await account();
  const [me, friend, rival] = ["Me", "Friend", "Rival"].map(player);
  const lost = played([rival, me]);
  const together = played([me, friend], 2 * HOUR);
  const theirs = played([friend, rival], 3 * HOUR);
  played([friend, rival], null); // still going
  played([friend, rival], 48 * HOUR); // before the day that following brings

  assert.deepEqual(await bell(b), { unread: 0, items: [], watching: false });
  expect(await b.call("PATCH", "/api/account", { json: { profileId: me } }), 200);
  expect(await b.call("POST", "/api/follows", { json: { profileId: friend } }), 201);
  const first = await bell(b);
  assert.equal(first.watching, true);
  assert.deepEqual(
    first.items.map((n) => [n.matchId, n.playerName, n.mine, n.won, n.read]),
    [[lost, "Me", true, false, false], [together, "Me", true, true, false], [theirs, "Friend", false, true, false]],
  );

  const asked = site.upstream.requests.length;
  assert.equal((await bell(b)).unread, 3);
  assert.equal(site.upstream.requests.length, asked, "the source isn't asked again right away");

  // Another account can't mark them; its owner can, one or all.
  const other = await account();
  expect(await other.call("POST", "/api/notifications/read", { json: { all: true } }), 200);
  assert.equal((await bell(b)).unread, 3);
  expect(await b.call("POST", "/api/notifications/read", { json: {} }), 400, "bad_request");
  expect(await b.call("POST", "/api/notifications/read", { json: { matchId: lost } }), 200);
  assert.equal((await bell(b)).unread, 2);
  expect(await b.call("POST", "/api/notifications/read", { json: { all: true } }), 200);
  assert.equal((await bell(b)).unread, 0);

  expect(await b.call("DELETE", `/api/follows/${friend}`), 200);
  assert.deepEqual((await bell(b)).items.map((n) => n.matchId), [lost, together]);
  expect(await b.call("PATCH", "/api/account", { json: { profileId: null } }), 200);
  assert.deepEqual(await bell(b), { unread: 0, items: [], watching: false });
});

test("a player hidden after being followed or linked brings no more notifications", async () => {
  const b = await account();
  played([HIDDEN, player("Opponent")]);
  const id = "(SELECT id FROM users WHERE email = $1)";
  await site.sql.query(`INSERT INTO followed_players (user_id, profile_id, name) VALUES (${id}, $2, 'Hidden')`, [b.email, HIDDEN]);
  await site.sql.query(`UPDATE users SET aoe_profile_id = $2, aoe_linked_at = now() WHERE id = ${id}`, [b.email, HIDDEN]);
  assert.deepEqual((await bell(b)).items, []);
});

test("the bell still answers with the source down", async () => {
  const b = await account();
  const me = player("Offline");
  expect(await b.call("PATCH", "/api/account", { json: { profileId: me } }), 200);
  site.upstream.down = true;
  try {
    assert.deepEqual(await bell(b), { unread: 0, items: [], watching: true });
    expect(await b.call("GET", "/api/players/search?q=offline"), 502, "source_unavailable");
  } finally {
    site.upstream.down = false;
  }
});

test("player search leaves out hidden profiles", async () => {
  site.upstream.profiles.set(HIDDEN, "Search me not");
  const id = player("Search me");
  const { profiles } = expect(await browser().call("GET", "/api/players/search?q=search%20me"), 200).json;
  assert.deepEqual(profiles.map((p) => String(p.profileId)), [id]);
});

test("downloading a match: from any player's copy, stored once, and watched by anyone", async () => {
  const [a, b] = ["Copy missing", "Copy there"].map(player);
  const id = played([a, b]);
  const visitor = browser();
  const download = (who, matchId, profileId) => who.call("POST", `/api/matches/${matchId}`, { json: { profileId } });
  const asked = () => site.upstream.requests.filter((r) => r.includes(`gameId=${id}`)).length;

  expect(await visitor.call("GET", `/api/matches/${id}`), 404, "not_found");
  for (const [m, p] of [["abc", a], [id, "x"], [id, `${a}&gameId=1`]]) expect(await download(visitor, m, p), 400, "bad_request");
  assert.equal(asked(), 0);

  site.upstream.replays.set(`${id}:${b}`, "replay");
  const both = await Promise.all([download(visitor, id, a), download(browser(), id, a)]);
  for (const res of both) assert.ok(res.status === 201 || res.status === 200, String(res.status));
  assert.equal(asked(), 2, "one download for both: the missing copy, then the other player's");
  expect(await download(browser(), id, a), 200);
  assert.equal(asked(), 2);
  const data = expect(await browser().call("GET", `/api/matches/${id}/data`), 200);
  assert.deepEqual(JSON.parse(gunzipSync(data.bytes).toString()), parsedReplay());
  const { rows } = await site.sql.query("SELECT source_profile_id FROM matches WHERE id = $1", [id]);
  assert.deepEqual(rows, [{ source_profile_id: b }]);

  // Read by a parser not updated yet: shown, and read again on a later visit.
  const early = played([a, a]);
  site.upstream.replays.set(`${early}:${a}`, "OUTDATED");
  assert.ok((await download(visitor, early, a)).status < 300);
  site.upstream.replays.set(`${early}:${a}`, "replay");
  const again = expect(await browser().call("GET", `/api/matches/${early}/data`), 200);
  assert.deepEqual(JSON.parse(gunzipSync(again.bytes).toString()), parsedReplay());
});

test("the profile shows APM and openings only for its already processed public matches", async () => {
  site.upstream.profiles.set("1001", "Profile with replay");
  const id = played(["1001", "1002"]);
  played(["1001", "1002"]); // still unprocessed
  const visitor = browser();
  const profile = "/api/players/1001";
  const read = (url) => visitor.call("GET", url).then((res) => expect(res, 200).json);
  const catalog = async () => expect(await visitor.call("GET", "/maps/black-forest"), 200).bytes.toString();
  assert.ok(!(await catalog()).includes(`/m/${id}-black-forest-1v1?bo=2`));

  assert.deepEqual((await read(profile)).apm, {});
  assert.deepEqual((await read(profile)).openings, {});
  site.upstream.replays.set(`${id}:1001`, "ACTIVITY OPENINGS");
  expect(await visitor.call("POST", `/api/matches/${id}`, { json: { profileId: "1001" } }), 201);
  assert.deepEqual((await read(profile)).apm, { [id]: 24 });
  assert.deepEqual((await read(`${profile}?page=2`)).apm, { [id]: 24 });
  const other = await read("/api/players/1002?page=2");
  assert.deepEqual(other.apm, { [id]: 0 }, "returns the requested player's APM");
  assert.deepEqual(other.openings, { [id]: { player: 2, buildings: ["lumberCamp", "mill", "barracks"] } });
  assert.deepEqual((await read(profile)).openings, {}, "does not publish another player's opening on this profile");
  const openingLinks = [...(await catalog()).matchAll(/href="(\/m\/[^"]+\?bo=\d+)"/g)].map((m) => m[1]);
  assert.ok(openingLinks.includes(`/m/${id}-black-forest-1v1?bo=2`), `refreshes the catalog after import: ${openingLinks.join(", ")}`);
});

test("a match that can't be downloaded says why, stores nothing and counts for the limit", async () => {
  const a = player("Unlucky");
  const visitor = browser();
  const download = (who, matchId) => who.call("POST", `/api/matches/${matchId}`, { json: { profileId: a } });
  const ids = [];
  const attempt = async (replay, status, code) => {
    const id = played([a, a]);
    ids.push(id);
    if (replay != null) site.upstream.replays.set(`${id}:${a}`, replay);
    expect(await download(visitor, id), status, code);
  };
  await attempt(null, 404, "replay_unavailable");
  await attempt(Buffer.from("<html>not a zip</html>"), 404, "replay_unavailable");
  await attempt(Buffer.from("PK damaged"), 422, "corrupt_replay");
  await attempt("BROKEN", 422, "corrupt_replay");
  assert.equal(ids.length, LIMITS.imports);
  await attempt("replay", 429, "rate_limited");
  assert.equal((await site.sql.query("SELECT 1 FROM matches WHERE id = ANY($1)", [ids])).rowCount, 0);
  expect(await download(browser(), ids.at(-1)), 201);
  // A stored match costs nothing, even past the limit.
  expect(await download(visitor, ids.at(-1)), 200);
});

test("guides answer in the visitor's language", async () => {
  const b = browser();
  for (const [lang, text] of [["es", "Dónde están los replays"], ["en", "Where AoE2: DE replays are saved"]]) {
    const res = expect(await b.call("GET", "/guides/find-your-replays", { headers: { "accept-language": lang } }), 200);
    assert.ok(res.bytes.toString().includes(text), lang);
  }
  expect(await b.call("GET", "/guides/nothing"), 404);
});

test("matches by map and by civilization: lists, pages without player names, and 404 for the rest", async () => {
  const b = browser();
  const get = async (path) => expect(await b.call("GET", path, { headers: { "accept-language": "en" } }), 200).bytes.toString();
  assert.ok((await get("/maps")).includes('href="/maps/black-forest"'));
  assert.ok((await get("/civs")).includes('href="/civs/franks"'));
  for (const path of ["/maps/black-forest", "/civs/franks"]) {
    const html = await get(path);
    assert.ok(html.includes(`/m/${MATCH}-black-forest-1v1`), path);
    assert.ok(html.includes("Recorded openings") && html.includes("Lumber Camp") && html.includes("?bo=1"), path);
    assert.ok(!html.includes("Player 1"), path);
  }
  for (const path of ["/maps/nothing", "/civs/nothing", "/maps/__proto__"]) expect(await b.call("GET", path), 404);
  assert.ok((await get("/sitemap.xml")).includes("/maps</loc>"));
});

test("the home page features the best rated matches, without player names", async () => {
  const html = expect(await browser().call("GET", "/", { headers: { "accept-language": "en" } }), 200).bytes.toString();
  assert.ok(html.includes("Featured matches"));
  const at = [...RATED_MATCHES].reverse().map((id) => html.indexOf(`/m/${id}-black-forest-1v1`));
  assert.ok(at.every((i) => i > 0) && at[0] < at[1] && at[1] < at[2], "best rated first");
  assert.ok(html.includes("average ELO 2200"));
  assert.ok(!html.includes("Player 1"));
});

test("who won is stored when a match is opened, once it is decided", async () => {
  const stored = async () => (await site.sql.query("SELECT results FROM matches WHERE id = $1", [OLD_PARSER_MATCH])).rows[0].results;
  const open = () => browser().call("GET", `/m/${OLD_PARSER_MATCH}-black-forest-1v1`);
  assert.equal(await stored(), null);
  const team = (profileId, won) => ({ teamId: won ? 1 : 2, players: [{ profileId, name: "?", won, rating: 2800 }] });
  site.upstream.matches.push({ matchId: Number(OLD_PARSER_MATCH), teams: [team(1001, true), team(1002, false)] });
  expect(await open(), 200);
  // Stored after answering.
  for (let i = 0; i < 50 && !(await stored()); i++) await new Promise((resolve) => setTimeout(resolve, 50));
  assert.deepEqual(await stored(), [{ profile_id: 1001, won: true, rating: 2800 }, { profile_id: 1002, won: false, rating: 2800 }]);
  const featured = async () => expect(await browser().call("GET", "/"), 200).bytes.toString();
  let html = await featured();
  for (let i = 0; i < 50 && !html.includes(`/m/${OLD_PARSER_MATCH}-black-forest-1v1`); i++) {
    await new Promise((resolve) => setTimeout(resolve, 20));
    html = await featured();
  }
  assert.ok(html.includes(`/m/${OLD_PARSER_MATCH}-black-forest-1v1`), "new results update the already loaded catalog");
});

test("delayed results respect replacement matches and concurrent improvements", async () => {
  const team = (profileId, won) => ({ players: [{ profileId, won, rating: 2500 }] });
  const incoming = [1001, 1002].map((profile_id, i) => ({ profile_id, won: i === 0, rating: 2500 }));
  const richer = incoming.map((p) => ({ ...p, rating: 3000 }));
  const incomplete = incoming.map((p) => ({ ...p, rating: null }));
  for (const [id, replacement, concurrent, expected] of [
    ["510000230", true, richer, richer],
    ["510000231", false, richer, richer],
    ["510000232", false, incomplete, incoming],
  ]) {
    await insertMatch(site.sql, id, new Date());
    site.upstream.matches.push({ matchId: Number(id), teams: [team(1001, true), team(1002, false)] });
    let arrived;
    let release;
    const waiting = new Promise((resolve) => { arrived = resolve; });
    const gate = new Promise((resolve) => { release = resolve; });
    let calls = 0;
    site.upstream.matchGate = (matchId) => {
      if (matchId !== id) return;
      if (++calls === 2) arrived(); // The page has read the row before its request.
      return gate;
    };
    const pending = browser().call("GET", `/m/${id}-black-forest-1v1`);
    const locker = await site.sql.connect();
    try {
      await Promise.race([waiting, new Promise((_, reject) => setTimeout(() => reject(new Error("match requests did not arrive")), 8000))]);
      await locker.query("BEGIN");
      await locker.query("SELECT id FROM matches WHERE id = $1 FOR UPDATE", [id]);
      release();
      // Wait for the background update to reach the row lock, so the change
      // happens between its read and its write rather than relying on timing.
      let blocked = false;
      for (let i = 0; i < 100 && !blocked; i++) {
        const activity = await site.sql.query("SELECT 1 FROM pg_stat_activity WHERE wait_event_type = 'Lock' AND query ILIKE '%UPDATE%matches%' AND pid <> pg_backend_pid()");
        blocked = activity.rowCount > 0;
        if (!blocked) await new Promise((resolve) => setTimeout(resolve, 20));
      }
      assert.ok(blocked, "the result update reached the locked row");
      if (replacement) {
        await locker.query("DELETE FROM matches WHERE id = $1", [id]);
        await insertMatch(locker, id, new Date());
      }
      await locker.query("UPDATE matches SET results = $2 WHERE id = $1", [id, JSON.stringify(concurrent)]);
      await locker.query("COMMIT");
      expect(await pending, 200);
      let stored;
      for (let i = 0; i < 50; i++) {
        stored = (await site.sql.query("SELECT results FROM matches WHERE id = $1", [id])).rows[0].results;
        if (JSON.stringify(stored) === JSON.stringify(incoming) || (i >= 10 && JSON.stringify(stored) === JSON.stringify(expected))) break;
        await new Promise((resolve) => setTimeout(resolve, 20));
      }
      assert.deepEqual(stored, expected, id);
    } finally {
      release();
      await locker.query("ROLLBACK");
      locker.release();
      site.upstream.matchGate = null;
    }
  }
});

test("link previews are images, for a stored match and for an unknown one", async () => {
  for (const id of [MATCH, "1"]) {
    const html = expect(await browser().call("GET", `/m/${id === MATCH ? `${id}-black-forest-1v1` : id}`), 200).bytes.toString();
    const image = /<meta property="og:image" content="([^"]+)"/.exec(html)?.[1];
    const url = new URL(image.replaceAll("&amp;", "&"));
    const res = expect(await browser().call("GET", url.pathname + url.search), 200);
    assert.equal(res.headers.get("content-type"), "image/png");
    assert.equal(res.bytes.readUInt32BE(16), 1200);
  }
});

const PC = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/143.0 Safari/537.36";
/** A browser that comes through Cloudflare from a country. */
function visitor(country, userAgent = PC, address = `10.${[...randomBytes(3)].join(".")}`) {
  const b = browser();
  const headers = {
    "x-real-ip": "172.68.10.20",
    "cf-connecting-ip": address,
    "cf-ipcountry": country,
    "user-agent": userAgent,
    "accept-language": "es",
  };
  return (json, options = {}) => b.call("POST", "/api/visits", { json, headers, ...options });
}
const counted = async (metric, key = "") =>
  (await site.sql.query("SELECT COALESCE(sum(count), 0)::int AS n FROM daily_stats WHERE metric = $1 AND key = $2", [metric, key])).rows[0].n;

test("a visit adds to the totals, and the visitor counts once a day", async () => {
  const visit = visitor("AR");
  const before = { views: await counted("views"), visitors: await counted("visitors") };
  expect(await visit({ section: "home" }), 204);
  expect(await visit({ section: "maps" }), 204);
  assert.equal(await counted("views"), before.views + 2);
  assert.equal(await counted("visitors"), before.visitors + 1);
  assert.deepEqual([await counted("country", "AR"), await counted("section", "maps"), await counted("device", "desktop"), await counted("language", "es")], [1, 1, 1, 1]);

  // Visits at the same time neither fail nor get lost.
  const many = Array.from({ length: 20 }, () => visitor("ES"));
  for (const res of await Promise.all(many.map((v) => v({ section: "home" })))) expect(res, 204);
  assert.equal(await counted("country", "ES"), 20);
  const runs = (await site.sql.query("SELECT key, count FROM daily_stats WHERE metric = 'country_run' AND key LIKE 'ES %'")).rows;
  assert.deepEqual(runs.map((r) => r.count), [20]);
});

test("changing browsers doesn't add to a country or to a match's ranking", async () => {
  const before = [await counted("visitors"), await counted("country", "CL"), await counted("match", OLD_PARSER_MATCH)];
  for (let i = 0; i < 4; i++) {
    const visit = visitor("CL", `${PC} Edg/${i}`, "10.9.8.7");
    expect(await visit({ section: "home" }), 204);
    expect(await visit({ play: "match", id: OLD_PARSER_MATCH }), 204);
  }
  const after = [await counted("visitors"), await counted("country", "CL"), await counted("match", OLD_PARSER_MATCH)];
  assert.deepEqual(after.map((n, i) => n - before[i]), [4, 1, 1]);
});

test("a visit whose totals can't be stored leaves no mark, so the next one counts", async () => {
  const visit = visitor("PE");
  const marks = async () => (await site.sql.query("SELECT count(*)::int AS n FROM visit_marks")).rows[0].n;
  const before = await marks();
  await site.sql.query("ALTER TABLE daily_stats ADD CONSTRAINT broken CHECK (key <> 'PE')");
  try {
    expect(await visit({ section: "home" }), 503);
  } finally {
    await site.sql.query("ALTER TABLE daily_stats DROP CONSTRAINT broken");
  }
  assert.equal(await marks(), before);
  expect(await visit({ section: "home" }), 204);
  assert.equal(await counted("country", "PE"), 1);
});

test("bots, other sites and anything malformed don't count", async () => {
  const views = await counted("views");
  expect(await visitor("US", "Mozilla/5.0 (compatible; Googlebot/2.1)")({ section: "home" }), 204);
  expect(await visitor("US")({ section: "home" }, { origin: ANOTHER_SITE }), 403, "forbidden");
  for (const bad of [{}, { section: "/r/secret" }, { play: "match", id: "x" }, { play: "nothing", id: MATCH }]) {
    expect(await visitor("US")(bad), 400, "bad_request");
  }
  assert.equal(await counted("views"), views);
  assert.equal(await counted("country", "US"), 0);
});

test("a replay watched counts once per visitor, and an uploaded one never says which", async () => {
  const watch = visitor("AR");
  const owner = browser();
  const { id: upload, token } = expect(await owner.upload(), 201).json;
  const read = (b, options) => b.call("GET", `/api/replays/${upload}/data`, { ...options, headers: { "user-agent": PC } });
  const totals = async () => [await counted("plays", "match"), await counted("plays", "upload"), await counted("match", MATCH)];
  const before = await totals();
  for (let i = 0; i < 2; i++) {
    expect(await watch({ play: "match", id: MATCH }), 204);
    expect(await read(owner, { token }), 200);
  }
  // Not stored: nothing was watched.
  expect(await watch({ play: "match", id: "999999999" }), 204);
  // A private replay doesn't show in the total to whoever can't see it, however they ask.
  expect(await read(browser()), 404);
  expect(await watch({ play: "upload", id: upload }), 400, "bad_request");
  // Counted after answering.
  for (let i = 0; i < 50 && (await counted("plays", "upload")) === before[1]; i++) await new Promise((resolve) => setTimeout(resolve, 20));
  assert.deepEqual(await totals(), before.map((n) => n + 1));
  assert.equal(await counted("match", "999999999"), 0);
  const stored = JSON.stringify((await site.sql.query("SELECT * FROM daily_stats")).rows) + JSON.stringify((await site.sql.query("SELECT * FROM visit_marks")).rows);
  assert.ok(!stored.includes(upload));
});

test("uploads and downloads are counted even if they are deleted later", async () => {
  const uploads = await counted("uploads");
  const owner = browser();
  const { id, token } = expect(await owner.upload(), 201).json;
  expect(await owner.call("DELETE", `/api/replays/${id}`, { token }), 204);
  for (let i = 0; i < 50 && (await counted("uploads")) === uploads; i++) await new Promise((resolve) => setTimeout(resolve, 20));
  assert.equal(await counted("uploads"), uploads + 1);
});

test("the statistics page is public and shows no small country and no match with a hidden player", async () => {
  const add = (metric, key, count) =>
    site.sql.query("INSERT INTO daily_stats (day, metric, key, count) VALUES (now() AT TIME ZONE 'UTC', $1, $2, $3) ON CONFLICT (metric, day, key) DO UPDATE SET count = $3", [metric, key, count]);
  await add("country", "IS", 4);
  await add("country", "JP", 1234);
  await add("country_run", "JP first", 3);
  // One person who came back after each of five restarts.
  await add("country", "NZ", 5);
  for (let i = 0; i < 5; i++) await add("country_run", `NZ ${i}`, 1);
  await add("match", RATED_MATCHES[0], 50);
  await add("match", RATED_MATCHES[1], 60);
  await add("match", RATED_MATCHES[2], 2);
  // More matches than one batch that are no longer stored, all above the one that is.
  for (let i = 0; i < 45; i++) await add("match", String(700000000 + i), 100);
  await site.sql.query("UPDATE matches SET players = jsonb_set(players, '{0,profile_id}', $2) WHERE id = $1", [RATED_MATCHES[1], HIDDEN]);
  const html = expect(await browser().call("GET", "/stats", { headers: { "accept-language": "en" } }), 200).bytes.toString();
  assert.ok(html.includes("Japan") && html.includes("1,234"));
  assert.ok(!html.includes("Iceland") && !html.includes("country-IS") && !html.includes("New Zealand"));
  assert.ok(html.includes(`/m/${RATED_MATCHES[0]}-`) && html.includes("50 views"));
  assert.ok(!html.includes(RATED_MATCHES[1]) && !html.includes(RATED_MATCHES[2]));
  assert.ok(!html.includes("@example.com"));
  expect(await browser().call("GET", "/stats?days=nothing"), 200);
});

test("a refreshed match appears in the already loaded catalog immediately", async () => {
  const id = "510000190";
  await insertMatch(site.sql, id, new Date(), 6);
  const visitor = browser();
  const catalog = async () => expect(await visitor.call("GET", "/maps/black-forest"), 200).bytes.toString();
  const link = `/m/${id}-black-forest-1v1?bo=2`;
  assert.ok(!(await catalog()).includes(link));
  site.upstream.replays.set(`${id}:1001`, "OPENINGS");
  assert.match(expect(await visitor.call("GET", `/api/matches/${id}/data`), 200).headers.get("cache-control"), /max-age/);
  assert.ok((await catalog()).includes(link));
});
