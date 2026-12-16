-- CreateTable
CREATE TABLE "daily_stats" (
    "day" DATE NOT NULL,
    "metric" TEXT NOT NULL,
    "key" TEXT NOT NULL DEFAULT '',
    "count" INTEGER NOT NULL,

    CONSTRAINT "daily_stats_pkey" PRIMARY KEY ("metric","day","key")
);

-- CreateTable
CREATE TABLE "visit_keys" (
    "day" DATE NOT NULL,
    "key" TEXT NOT NULL,

    CONSTRAINT "visit_keys_pkey" PRIMARY KEY ("day")
);

-- CreateTable
CREATE TABLE "visit_marks" (
    "day" DATE NOT NULL,
    "mark" TEXT NOT NULL,

    CONSTRAINT "visit_marks_pkey" PRIMARY KEY ("day","mark")
);

-- CreateIndex
CREATE INDEX "daily_stats_day_idx" ON "daily_stats"("day");

-- Uploads and downloads from before the counters, as far as they are still stored
-- (uploads without an account last 30 days, matches 90 since someone opened them).
INSERT INTO "daily_stats" ("day", "metric", "count")
SELECT "created_at"::date, 'uploads', count(*)::int FROM "replays" GROUP BY 1;
INSERT INTO "daily_stats" ("day", "metric", "count")
SELECT "imported_at"::date, 'downloads', count(*)::int FROM "matches" GROUP BY 1;
