import type { Knex } from 'knex';

// IP / Patent Portfolio dashboard source tables.
// Rows are imported from CSV in the admin panel (replace-all per site) and
// aggregated on read into the snapshot the display dashboard renders.

export async function up(knex: Knex): Promise<void> {
  await knex.schema.createTable('patents', (table) => {
    table.uuid('id').primary().defaultTo(knex.raw('gen_random_uuid()'));
    table.uuid('site_id').references('id').inTable('sites').onDelete('CASCADE');
    table.integer('serial_no');
    table.text('reference_number');
    table.text('title');
    table.text('status'); // Granted | Pending
    table.text('inventors');
    table.text('link');
    table.text('application_area');
    table.text('invention_area');
    table.text('technology_area'); // raw, may be comma-separated (multi-value)
    table.text('country');
    table.text('filing_date'); // kept as-is (source formats are inconsistent)
    table.text('grant_date');
    table.integer('filing_year'); // parsed from filing_date at import
    table.integer('grant_year'); // parsed from grant_date at import
    table.text('family_key'); // normalized title, groups filings into one family
    table.uuid('imported_by').references('id').inTable('users').onDelete('SET NULL');
    table.timestamp('created_at').defaultTo(knex.fn.now());
  });

  await knex.schema.createTable('ip_assets', (table) => {
    table.uuid('id').primary().defaultTo(knex.raw('gen_random_uuid()'));
    table.uuid('site_id').references('id').inTable('sites').onDelete('CASCADE');
    table.text('asset_id'); // raw, e.g. 18Q34426_INC_00
    table.text('base_asset_id'); // normalized, _INC_xx suffix stripped (dedupe key)
    table.text('name');
    table.text('purpose');
    table.text('market_segment');
    table.text('gbl'); // Global Business Line
    table.uuid('imported_by').references('id').inTable('users').onDelete('SET NULL');
    table.timestamp('created_at').defaultTo(knex.fn.now());
  });

  await knex.raw('CREATE INDEX patents_site_id_idx ON patents (site_id)');
  await knex.raw('CREATE INDEX patents_technology_area_idx ON patents (technology_area)');
  await knex.raw('CREATE INDEX ip_assets_site_id_idx ON ip_assets (site_id)');
}

export async function down(knex: Knex): Promise<void> {
  await knex.schema.dropTableIfExists('ip_assets');
  await knex.schema.dropTableIfExists('patents');
}
