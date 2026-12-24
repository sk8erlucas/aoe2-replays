// Applies the database migrations (`prisma db migrate`). Run by the `migrate`
// service of the compose and by test-api.
//
// A database that Prisma 7 migrated has every table already but no Prisma 8
// signature: it is signed once (`prisma db sign`, which checks that its tables
// match the contract), and then the baseline migration is skipped. Only if all
// of Prisma 7's migrations were applied: otherwise deploy the version before
// Prisma 8 first.
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import pg from "pg";

// The last migration Prisma 7 had (apps/web/prisma/migrations, removed with Prisma 8).
const PRISMA7_MIGRATIONS = 11;
const PRISMA7_LAST = "20261217130635_match_refresh_identity";

const url = process.env.DATABASE_URL;
if (!url) throw new Error("DATABASE_URL is not set");
const cli = fileURLToPath(import.meta.resolve("prisma/package.json")).replace(/package\.json$/, "dist/prisma.js");
const prisma = (...args) =>
  execFileSync(process.execPath, [cli, ...args, "--db", url], {
    stdio: "inherit",
    env: { ...process.env, DO_NOT_TRACK: "1", PRISMA_DISABLE_TELEMETRY: "1", PRISMA_SKILLS_CHECK: "0" },
  });

const client = new pg.Client({ connectionString: url });
await client.connect();
let fromPrisma7 = false;
try {
  const { rows } = await client.query(
    "SELECT to_regclass('prisma.signatures') IS NOT NULL AS signed, to_regclass('public._prisma_migrations') IS NOT NULL AS old",
  );
  if (!rows[0].signed && rows[0].old) {
    const done = await client.query(
      "SELECT migration_name FROM _prisma_migrations WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL ORDER BY migration_name",
    );
    const names = done.rows.map((r) => r.migration_name);
    if (names.length !== PRISMA7_MIGRATIONS || names[names.length - 1] !== PRISMA7_LAST) {
      throw new Error(
        `This database has ${names.length} of Prisma 7's ${PRISMA7_MIGRATIONS} migrations: deploy the version before Prisma 8 first.`,
      );
    }
    fromPrisma7 = true;
  }
} finally {
  await client.end();
}

if (fromPrisma7) {
  console.log("Database migrated by Prisma 7: signing it with the contract (once).");
  prisma("db", "sign");
}
prisma("db", "migrate");
