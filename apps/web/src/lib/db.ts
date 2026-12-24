import postgres from "@prisma/orm-postgres/runtime";
import { contractFromJson } from "@prisma/orm-postgres/static";
import pg from "pg";
import type { Contract } from "@/generated/prisma/contract.d";
import contractJson from "@/generated/prisma/contract.json" with { type: "json" };

// Emitted by `prisma contract emit` (postinstall) from prisma/schema.prisma.
const contract = contractFromJson<Contract>(contractJson);

function createClient() {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) throw new Error("DATABASE_URL is not set");
  // One pool for the ORM and for the few statements written in SQL (sql()).
  const pool = new pg.Pool({ connectionString });
  return { orm: postgres({ contract, pg: pool }), pool };
}

export type Db = ReturnType<typeof createClient>["orm"];

// One client per process; reused across hot reloads in development.
const globalForPrisma = globalThis as unknown as { prisma?: ReturnType<typeof createClient> };

function client() {
  globalForPrisma.prisma ??= createClient();
  return globalForPrisma.prisma;
}

export function db(): Db {
  return client().orm;
}

/**
 * For the statements the ORM can't write (unnest, ON CONFLICT ... DO UPDATE with
 * an expression): plain SQL with $1, $2... parameters, never values in the text.
 */
export function sql(): pg.Pool {
  return client().pool;
}

/** A unique constraint refused the write (PostgreSQL's 23505). */
export function isUniqueViolation(err: unknown): boolean {
  return typeof err === "object" && err !== null && (err as { sqlState?: unknown }).sqlState === "23505";
}
