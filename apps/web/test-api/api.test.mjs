// The API as a browser uses it: uploads, who can see and change what, expiry,
// accounts and favorites. See server.mjs for what it runs against.
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { after, before, test } from "node:test";
import { gunzipSync, gzipSync } from "node:zlib";
import { LIMITS, parsedReplay, startSite } from "./server.mjs";

const MATCH = "516586396";
const STALE_MATCH = "400000001";
const OLD_PARSER_MATCH = "516586397";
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
  }
});

test("the embedded viewer gets the stored match; only the match page tries to download it again", async () => {
  const b = browser();
  // The network is blocked, so trying leaves this in the log.
  const tried = () => site.log().includes(`could not refresh match ${OLD_PARSER_MATCH}`);
  const data = expect(await b.call("GET", `/api/matches/${OLD_PARSER_MATCH}/data?stored=1`), 200);
  assert.deepEqual(JSON.parse(gunzipSync(data.bytes).toString()), parsedReplay());
  assert.equal(data.headers.get("cache-control"), "no-store");
  assert.equal(tried(), false);
  expect(await b.call("GET", `/api/matches/${OLD_PARSER_MATCH}/data`), 200);
  for (let i = 0; i < 20 && !tried(); i++) await new Promise((r) => setTimeout(r, 50));
  assert.equal(tried(), true);
});

test("guides answer in the visitor's language", async () => {
  const b = browser();
  for (const [lang, text] of [["es", "Dónde están los replays"], ["en", "Where AoE2: DE replays are saved"]]) {
    const res = expect(await b.call("GET", "/guides/find-your-replays", { headers: { "accept-language": lang } }), 200);
    assert.ok(res.bytes.toString().includes(text), lang);
  }
  expect(await b.call("GET", "/guides/nothing"), 404);
});
