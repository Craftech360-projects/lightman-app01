import type { Knex } from 'knex';

/**
 * HiLight remote-desktop session log.
 *
 * One row per attempt to remote-control a kiosk: who, which device, which mode
 * (desktop vs Chrome/CDP), how long, how much was streamed, and why it ended.
 * Blocked attempts are recorded too — they are the rows that explain a support
 * ticket ("why couldn't I connect at 11:04?").
 *
 * The single-session guarantee is enforced in memory by services/hilightSession;
 * `is_active_lock` and its partial unique index exist purely as a bug-catcher.
 * A 23505 here means the in-memory lock has a hole. It is deliberately NOT the
 * primary lock: the thing being guarded is a pair of live sockets that only
 * exist in process memory, so a container restart would otherwise leave an
 * un-endable row blocking the whole fleet.
 *
 * user_id is SET NULL rather than CASCADE — deleting a user must not erase the
 * record that they controlled a kiosk. user_name/user_email are denormalised
 * for the same reason.
 */
export async function up(knex: Knex): Promise<void> {
  await knex.schema.createTable('hilight_sessions', (table) => {
    table.uuid('id').primary().defaultTo(knex.raw('gen_random_uuid()'));
    table
      .uuid('device_id')
      .notNullable()
      .references('id')
      .inTable('devices')
      .onDelete('CASCADE');
    table
      .uuid('site_id')
      .notNullable()
      .references('id')
      .inTable('sites')
      .onDelete('CASCADE');
    table.uuid('user_id').nullable().references('id').inTable('users').onDelete('SET NULL');
    // Snapshotted so history survives user deletion.
    table.string('user_name', 255).nullable();
    table.string('user_email', 255).nullable();

    // 'cdp' | 'desktop'
    table.string('mode', 16).notNullable().defaultTo('cdp');
    table.integer('screen_index').notNullable().defaultTo(0);
    // 'pending' | 'active' | 'ended' | 'blocked'
    table.string('status', 16).notNullable().defaultTo('pending');
    // 'user_ended' | 'idle_timeout' | 'connect_timeout' | 'admin_disconnect' |
    // 'agent_disconnect' | 'agent_error' | 'slow_admin' | 'force_released' |
    // 'server_restart' | 'device_busy'
    table.string('end_reason', 32).nullable();

    table.timestamp('started_at').notNullable().defaultTo(knex.fn.now());
    table.timestamp('connected_at').nullable();
    table.timestamp('ended_at').nullable();
    table.bigInteger('duration_ms').nullable();

    // Counters — written once at session end, never incremented per frame.
    table.integer('frame_count').notNullable().defaultTo(0);
    table.integer('dropped_frame_count').notNullable().defaultTo(0);
    table.bigInteger('bytes_sent').notNullable().defaultTo(0);
    table.integer('input_event_count').notNullable().defaultTo(0);
    table.integer('clipboard_sync_count').notNullable().defaultTo(0);
    table.integer('file_transfer_count').notNullable().defaultTo(0);
    table.bigInteger('file_transfer_bytes').notNullable().defaultTo(0);
    table.integer('screen_switch_count').notNullable().defaultTo(0);
    table.integer('mode_switch_count').notNullable().defaultTo(0);

    table.specificType('ip_address', 'inet').nullable();
    table.text('user_agent').nullable();
    table.string('agent_version', 32).nullable();
    table.jsonb('details').nullable();

    // TRUE for exactly one row at a time; NULL otherwise (NULLs don't collide
    // in a unique index, so ended sessions never conflict).
    table.boolean('is_active_lock').nullable();

    table.index(['device_id', 'started_at']);
    table.index(['site_id', 'started_at']);
    table.index(['user_id', 'started_at']);
    table.index(['status']);
  });

  await knex.raw(`
    CREATE UNIQUE INDEX hilight_sessions_single_active
      ON hilight_sessions (is_active_lock) WHERE is_active_lock IS TRUE
  `);
}

export async function down(knex: Knex): Promise<void> {
  await knex.raw('DROP INDEX IF EXISTS hilight_sessions_single_active');
  await knex.schema.dropTableIfExists('hilight_sessions');
}
