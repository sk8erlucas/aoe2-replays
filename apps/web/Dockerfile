# Build context: repository root (the web app uses workspace packages).
FROM node:22-alpine AS deps
WORKDIR /repo
COPY package.json package-lock.json ./
COPY apps/web/package.json apps/web/
# postinstall runs `prisma contract emit`, which needs the schema and config.
COPY apps/web/prisma apps/web/prisma
COPY apps/web/prisma.config.ts apps/web/
COPY packages/viewer/package.json packages/viewer/
COPY packages/shared/package.json packages/shared/
ENV DO_NOT_TRACK=1 PRISMA_DISABLE_TELEMETRY=1
RUN npm ci

FROM deps AS build
ENV NEXT_TELEMETRY_DISABLED=1
COPY packages packages
COPY apps/web apps/web
RUN npm run build -w apps/web

# One-off job: apply database migrations, then exit (scripts/migrate.mjs).
FROM deps AS migrate
WORKDIR /repo/apps/web
COPY apps/web/migrations migrations
COPY apps/web/scripts/migrate.mjs scripts/
CMD ["node", "scripts/migrate.mjs"]

FROM node:22-alpine AS runner
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 HOSTNAME=0.0.0.0 PORT=3000
WORKDIR /app
COPY --from=build /repo/apps/web/.next/standalone ./
COPY --from=build /repo/apps/web/.next/static ./apps/web/.next/static
# Standalone output leaves out public/ (images, fonts served as files).
COPY --from=build /repo/apps/web/public ./apps/web/public
USER node
EXPOSE 3000
CMD ["node", "apps/web/server.js"]
