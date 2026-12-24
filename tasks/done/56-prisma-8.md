# 56 · Prisma 8

Pedido del 24/12/2026: migrar a Prisma 8 (8.0.1, del 22/12/2026) en una rama aparte.

## Qué cambió
- **Paquetes**: ya no existen `@prisma/client` ni los adaptadores. La web usa `@prisma/orm-postgres` (más `orm-framework`, `orm-family-sql`, `orm-target-postgres` y `orm-toolchain`, todos 8.0.1) con `pg` 8.23.1, y `prisma` 8.0.1 en desarrollo. Pide Node 22.18 o más nuevo y PostgreSQL 15 o más nuevo.
- **Contrato en vez de cliente generado**: `npm install` corre `prisma contract emit`, que escribe `src/generated/prisma/contract.json` y `contract.d.ts` (fuera de git). El esquema sigue en `prisma/schema.prisma`, leído con `prisma7Schema()` en `prisma.config.ts`.
- **Consultas** (`src/lib/db.ts`): `db().orm.public.<Modelo>` con `.where()`, `.select()`, `.include()`, `.orderBy()`, `.first()`, `.all()`, `.create()`, `.createAll()`, `.updateAll()`, `.upsert()`, `.aggregate()` y `db().transaction()`. Las agrupaciones y el SQL a mano de `stats.ts` y `visits.ts` van por `sql()`, el pool de `pg`, con parámetros `$1`. Diferencias que importan:
  - `@db.Date` vuelve como texto ISO (`2026-12-24`), no como `Date`: las fechas de `daily_stats` se comparan como texto.
  - `Bytes` vuelve como `Uint8Array`.
  - No hay `upsert` sobre una restricción única cualquiera ni `skipDuplicates`: se usa `createAll(..., { onConflict: "skip" })`.
  - El error de clave repetida es `sqlState === "23505"` (`isUniqueViolation`).
  - `whereUnique` solo acepta la clave primaria; para el email, `.where({ email }).first()`.
- **Migraciones**: las 11 de `prisma/migrations` se reemplazaron por una base (`migrations/app/20261224T2018_baseline`), generada con `prisma migration plan`. Prisma 8 no sabe expresar el trigger que impide bajar `parser_revision` en `matches`: va como `rawSql` en su `migration.ts`. Comprobado en una base nueva: el trigger queda y la base queda firmada.
- **`scripts/migrate.mjs`** (servicio `migrate` y `npm run db:migrate`): si la base es de Prisma 7 (tiene `_prisma_migrations` y no el esquema `prisma`), exige las 11 migraciones viejas aplicadas, la firma (`prisma db sign`) y después corre `prisma db migrate`. Probado con copias de la base local: con 9 migraciones se detiene con un mensaje claro; con 11 firma y queda al día; la segunda corrida no hace nada. Pasos de despliegue en [DEPLOY](../../docs/DEPLOY.md#actualizar-a-prisma-8-una-sola-vez).
- **`test:api`**: vacía los esquemas `public` y `prisma` y corre `scripts/migrate.mjs`; crea la base `_test` si falta.
- **Telemetría**: la CLI de Prisma 8 manda datos anónimos; se apaga con `DO_NOT_TRACK=1` en el Dockerfile, el CI y `migrate.mjs`.

## También
- **Logs sin datos personales**: Prisma 7 registraba los errores sin los argumentos (`errorFormat: "minimal"`). Ahora los errores de Postgres traen los valores en `detail` (`Key (email)=(…) already exists`), también en su `cause`. `logError` (`src/lib/log.ts`) deja solo el mensaje, el `sqlState`, la restricción y la tabla, y lo usan todos los logs del servidor.
- **Overrides fuera**: los de `effect` y `mysql2` forzaban versiones que Prisma 8 ya no pide (pide `effect` 4.2; los dos quedan solo en partes de la CLI que no se instalan).
- El insert de prueba de `daily_stats` en `test-api` nombra las columnas: el orden de las columnas de la base nueva sigue el esquema, no el de las migraciones viejas.

## Pendiente
- `tar` 7.5.24 llega con la CLI de Prisma (ver [PENDIENTES](../PENDIENTES.md)).
