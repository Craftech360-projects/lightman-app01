import type { Knex } from 'knex';

/**
 * Staggered execution support for schedules.
 *
 * stagger_seconds: the gap (in seconds) inserted between each device when a
 * power action runs across multiple targets, so a morning wake doesn't fire
 * every screen in the building on the same tick. Null/0 keeps the previous
 * behaviour — all targets at once.
 */
export async function up(knex: Knex): Promise<void> {
  await knex.schema.alterTable('schedules', (table) => {
    table.integer('stagger_seconds').nullable();
  });
}

export async function down(knex: Knex): Promise<void> {
  await knex.schema.alterTable('schedules', (table) => {
    table.dropColumn('stagger_seconds');
  });
}
