#!/usr/bin/env -S node
import type { Contract as End } from '../../snapshots/af14e1bf8db2653a0da9b55f046bf1b3bba82a085c35459a1c3cd9cca0376de8/contract';
import endContract from '../../snapshots/af14e1bf8db2653a0da9b55f046bf1b3bba82a085c35459a1c3cd9cca0376de8/contract.json' with { type: 'json' };
import {
  Migration,
  MigrationCLI,
  col,
  fn,
  lit,
  primaryKey,
  rawSql,
  sql,
} from '@prisma/orm-postgres/migration';

export default class M extends Migration<never, End> {
  override readonly endContractJson = endContract;

  override get operations() {
    return [
      this.createSchema({ schema: 'public' }),
      this.createTable({
        schema: 'public',
        table: 'daily_stats',
        columns: [
          col('count', 'int4', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
          col('day', 'date', { notNull: true, codecRef: { codecId: 'pg/date-string@1' } }),
          col('key', 'text', {
            notNull: true,
            default: lit(''),
            codecRef: { codecId: 'pg/text@1' },
          }),
          col('metric', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
        ],
        constraints: [primaryKey(['metric', 'day', 'key'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'favorites',
        columns: [
          col('created_at', 'timestamp(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('kind', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('note', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('second', 'int4', {
            notNull: true,
            default: lit(0),
            codecRef: { codecId: 'pg/int4@1' },
          }),
          col('target_id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('title', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('user_id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'followed_players',
        columns: [
          col('created_at', 'timestamp(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('name', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('profile_id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('user_id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
        ],
        constraints: [primaryKey(['user_id', 'profile_id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'matches',
        columns: [
          col('data', 'bytea', { notNull: true, codecRef: { codecId: 'pg/bytea@1' } }),
          col('data_bytes', 'int4', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
          col('duration_ms', 'int4', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
          col('game_version', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('imported_at', 'timestamp(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('instance_id', 'uuid', {
            notNull: true,
            default: fn(sql`gen_random_uuid()`),
            codecRef: { codecId: 'pg/uuid@1' },
          }),
          col('last_viewed_at', 'timestamp(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('map_name', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('map_size', 'int4', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
          col('parser_revision', 'int4', {
            notNull: true,
            default: lit(0),
            codecRef: { codecId: 'pg/int4@1' },
          }),
          col('players', 'jsonb', { notNull: true, codecRef: { codecId: 'pg/jsonb@1' } }),
          col('refresh_failed_revision', 'int4', {
            notNull: true,
            default: lit(0),
            codecRef: { codecId: 'pg/int4@1' },
          }),
          col('results', 'jsonb', { codecRef: { codecId: 'pg/jsonb@1' } }),
          col('save_version', 'float8', { notNull: true, codecRef: { codecId: 'pg/float8@1' } }),
          col('schema_version', 'int4', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
          col('source_profile_id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'notifications',
        columns: [
          col('finished_at', 'timestamp(3)', {
            notNull: true,
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('leaderboard_name', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('map_name', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('match_id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('mine', 'bool', { notNull: true, codecRef: { codecId: 'pg/bool@1' } }),
          col('player_name', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('profile_id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('read_at', 'timestamp(3)', {
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('user_id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('won', 'bool', { codecRef: { codecId: 'pg/bool@1' } }),
        ],
        constraints: [primaryKey(['user_id', 'match_id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'replays',
        columns: [
          col('created_at', 'timestamp(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('data', 'bytea', { notNull: true, codecRef: { codecId: 'pg/bytea@1' } }),
          col('data_bytes', 'int4', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
          col('duration_ms', 'int4', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
          col('expires_at', 'timestamp(3)', {
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('file_name', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('game_version', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('is_public', 'bool', {
            notNull: true,
            default: lit(false),
            codecRef: { codecId: 'pg/bool@1' },
          }),
          col('manage_token_hash', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('map_name', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('map_size', 'int4', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
          col('players', 'jsonb', { notNull: true, codecRef: { codecId: 'pg/jsonb@1' } }),
          col('save_version', 'float8', { notNull: true, codecRef: { codecId: 'pg/float8@1' } }),
          col('schema_version', 'int4', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
          col('title', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('uploader_ip_hash', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('user_id', 'text', { codecRef: { codecId: 'pg/text@1' } }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'sessions',
        columns: [
          col('created_at', 'timestamp(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('expires_at', 'timestamp(3)', {
            notNull: true,
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('token_hash', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('user_id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
        ],
        constraints: [primaryKey(['token_hash'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'users',
        columns: [
          col('aoe_linked_at', 'timestamp(3)', {
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('aoe_profile_id', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('aoe_profile_name', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('created_at', 'timestamp(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('email', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('notifications_checked_at', 'timestamp(3)', {
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('password_hash', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'visit_marks',
        columns: [
          col('day', 'date', { notNull: true, codecRef: { codecId: 'pg/date-string@1' } }),
          col('mark', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
        ],
        constraints: [primaryKey(['day', 'mark'])],
      }),
      this.createIndex({
        schema: 'public',
        table: 'daily_stats',
        index: 'daily_stats_day_idx',
        columns: ['day'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'favorites',
        index: 'favorites_user_id_created_at_idx',
        columns: ['user_id', { name: 'created_at', direction: 'desc' }],
      }),
      this.createIndex({
        schema: 'public',
        table: 'favorites',
        index: 'favorites_user_id_kind_target_id_second_key',
        columns: ['user_id', 'kind', 'target_id', 'second'],
        extras: { unique: true },
      }),
      this.createIndex({
        schema: 'public',
        table: 'matches',
        index: 'matches_imported_at_idx',
        columns: ['imported_at'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'matches',
        index: 'matches_last_viewed_at_idx',
        columns: ['last_viewed_at'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'notifications',
        index: 'notifications_finished_at_idx',
        columns: ['finished_at'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'notifications',
        index: 'notifications_user_id_finished_at_idx',
        columns: ['user_id', { name: 'finished_at', direction: 'desc' }],
      }),
      this.createIndex({
        schema: 'public',
        table: 'replays',
        index: 'replays_expires_at_idx',
        columns: ['expires_at'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'replays',
        index: 'replays_uploader_ip_hash_created_at_idx',
        columns: ['uploader_ip_hash', 'created_at'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'replays',
        index: 'replays_user_id_created_at_idx',
        columns: ['user_id', 'created_at'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'sessions',
        index: 'sessions_expires_at_idx',
        columns: ['expires_at'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'sessions',
        index: 'sessions_user_id_idx',
        columns: ['user_id'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'users',
        index: 'users_email_key',
        columns: ['email'],
        extras: { unique: true },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'favorites',
        foreignKey: {
          name: 'favorites_user_id_fkey',
          columns: ['user_id'],
          references: { schema: 'public', table: 'users', columns: ['id'] },
          onDelete: 'cascade',
          onUpdate: 'cascade',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'followed_players',
        foreignKey: {
          name: 'followed_players_user_id_fkey',
          columns: ['user_id'],
          references: { schema: 'public', table: 'users', columns: ['id'] },
          onDelete: 'cascade',
          onUpdate: 'cascade',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'notifications',
        foreignKey: {
          name: 'notifications_user_id_fkey',
          columns: ['user_id'],
          references: { schema: 'public', table: 'users', columns: ['id'] },
          onDelete: 'cascade',
          onUpdate: 'cascade',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'replays',
        foreignKey: {
          name: 'replays_user_id_fkey',
          columns: ['user_id'],
          references: { schema: 'public', table: 'users', columns: ['id'] },
          onDelete: 'cascade',
          onUpdate: 'cascade',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'sessions',
        foreignKey: {
          name: 'sessions_user_id_fkey',
          columns: ['user_id'],
          references: { schema: 'public', table: 'users', columns: ['id'] },
          onDelete: 'cascade',
          onUpdate: 'cascade',
        },
      }),
      // Carried over from Prisma 7's match_refresh_identity: an older web process may
      // finish its refresh after a newer deployment; this keeps it from replacing
      // the newer replay and metadata with older data. Not part of the contract.
      rawSql({
        id: 'trigger.matches.matches_parser_revision_monotonic',
        label: 'Keep matches.parser_revision from going back',
        operationClass: 'additive',
        target: { id: 'postgres', details: { schema: 'public', objectType: 'table', name: 'matches', table: 'matches' } },
        precheck: [],
        execute: [
          {
            description: 'create function prevent_match_parser_revision_regression',
            sql: `CREATE OR REPLACE FUNCTION "public"."prevent_match_parser_revision_regression"() RETURNS trigger AS $$
BEGIN
  IF NEW."parser_revision" < OLD."parser_revision" THEN
    RETURN NULL;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql`,
          },
          {
            description: 'create trigger matches_parser_revision_monotonic',
            sql: `CREATE TRIGGER "matches_parser_revision_monotonic"
  BEFORE UPDATE OF "parser_revision" ON "public"."matches"
  FOR EACH ROW EXECUTE FUNCTION "public"."prevent_match_parser_revision_regression"()`,
          },
        ],
        postcheck: [],
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
