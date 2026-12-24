import { config } from "dotenv";
import { definePrismaConfig } from "prisma/config";
import { defineConfig as definePostgresConfig, postgres16, postgresDriver, prisma7Schema } from "@prisma/orm-postgres/config";

// Same files Next.js reads; real environment variables take precedence.
config({ path: [".env.local", ".env"] });

export default definePrismaConfig({
  orm: definePostgresConfig({
    // The schema keeps Prisma 7's syntax; PostgreSQL 16 is the oldest we deploy on (docs/DEPLOY.md).
    contract: prisma7Schema("prisma/schema.prisma", { requiredCapabilities: [...postgres16, ...postgresDriver] }),
    output: "src/generated/prisma",
    // Not required for `prisma contract emit`, so the Docker build works without a database.
    db: { connection: process.env.DATABASE_URL ?? "" },
  }),
});
