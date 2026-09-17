import fs from 'fs/promises';
import { createWriteStream } from 'fs';
import { once } from 'events';
import path from 'path';
import type { Knex } from 'knex';
import { env } from '../lib/env.js';

const EXCLUDED_TABLES = new Set([
  'knex_migrations',
  'knex_migrations_lock',
]);

const DEFAULT_CHUNK_SIZE = 500;
const EXPORT_FETCH_SIZE = 1000;

export interface DbJsonExportPayload {
  format: 'lightman-db-json-v1';
  exportedAt: string;
  tables: Record<string, Record<string, unknown>[]>;
  tableOrder: string[];
  // Tables deliberately left out of this dump. Import leaves them untouched.
  excludedTables?: string[];
}

export interface DbJsonExportSummary {
  tableOrder: string[];
  excludedTables: string[];
  rowCounts: Record<string, number>;
}

/**
 * Stream a JSON dump to disk one table (and one cursor batch) at a time, so
 * memory stays flat no matter how large the database is. All tables are read
 * inside one REPEATABLE READ transaction, giving a consistent snapshot.
 */
export async function exportDbJsonToFile(
  db: Knex,
  filePath: string,
  excludeTables: string[] = env.DB_JSON_EXCLUDE_TABLES,
): Promise<DbJsonExportSummary> {
  const { tableOrder, excludedTables } = await getExportTables(db, excludeTables);
  const rowCounts: Record<string, number> = {};

  await fs.mkdir(path.dirname(filePath), { recursive: true });
  const out = createWriteStream(filePath, { encoding: 'utf8' });
  // Capture stream errors ourselves — an unhandled 'error' event would crash the server.
  let streamError: Error | null = null;
  out.on('error', (err) => {
    streamError = err;
  });
  const write = async (chunk: string): Promise<void> => {
    if (streamError) throw streamError;
    if (!out.write(chunk)) await once(out, 'drain');
  };

  try {
    await db.transaction(
      async (trx) => {
        await write('{\n');
        await write(`  "format": "lightman-db-json-v1",\n`);
        await write(`  "exportedAt": ${JSON.stringify(new Date().toISOString())},\n`);
        await write(`  "tableOrder": ${JSON.stringify(tableOrder)},\n`);
        await write(`  "excludedTables": ${JSON.stringify(excludedTables)},\n`);
        await write('  "tables": {');

        for (const [i, table] of tableOrder.entries()) {
          await write(`${i === 0 ? '' : ','}\n    ${JSON.stringify(table)}: [`);
          let count = 0;
          await trx.raw(`DECLARE export_cursor NO SCROLL CURSOR FOR ${rowJsonQuery(table)}`);
          for (;;) {
            const result = await trx.raw(`FETCH ${EXPORT_FETCH_SIZE} FROM export_cursor`);
            const rows = result.rows as { row: string }[];
            if (rows.length === 0) break;
            let chunk = '';
            for (const { row } of rows) {
              chunk += `${count === 0 ? '' : ','}\n      ${row}`;
              count++;
            }
            await write(chunk);
          }
          await trx.raw('CLOSE export_cursor');
          await write(count === 0 ? ']' : '\n    ]');
          rowCounts[table] = count;
        }

        await write('\n  }\n}\n');
      },
      { isolationLevel: 'repeatable read', readOnly: true },
    );
  } finally {
    out.end();
    if (!out.closed) await once(out, 'close').catch(() => undefined);
  }
  if (streamError) throw streamError;

  return { tableOrder, excludedTables, rowCounts };
}

/** In-memory dump for the admin download route. Excluded tables are skipped. */
export async function buildDbJsonExportPayload(
  db: Knex,
  excludeTables: string[] = env.DB_JSON_EXCLUDE_TABLES,
): Promise<DbJsonExportPayload> {
  const { tableOrder, excludedTables } = await getExportTables(db, excludeTables);
  const payload: DbJsonExportPayload = {
    format: 'lightman-db-json-v1',
    exportedAt: new Date().toISOString(),
    tables: {},
    tableOrder,
    excludedTables,
  };

  for (const table of tableOrder) {
    const result = await db.raw(rowJsonQuery(table));
    payload.tables[table] = (result.rows as { row: string }[]).map(({ row }) => JSON.parse(row));
  }

  return payload;
}

/**
 * Postgres renders each row as JSON itself, so values survive exactly:
 * timestamps keep their microseconds (a JS Date would cut them to ms) and
 * dates are not shifted by the server's timezone.
 */
function rowJsonQuery(table: string): string {
  return `SELECT row_to_json(t)::text AS row FROM ${quoteIdent(table)} t`;
}

async function getExportTables(
  db: Knex,
  excludeTables: string[],
): Promise<{ tableOrder: string[]; excludedTables: string[] }> {
  const tables = await getAppTables(db);
  const exclude = new Set(excludeTables);
  const included = tables.filter((table) => !exclude.has(table));
  return {
    tableOrder: await getInsertOrder(db, included),
    excludedTables: tables.filter((table) => exclude.has(table)),
  };
}

export async function importDbJsonFromFile(db: Knex, filePath: string): Promise<void> {
  const raw = await fs.readFile(filePath, 'utf8');
  const parsed = JSON.parse(raw) as Partial<DbJsonExportPayload>;
  const payload = normalizePayload(parsed);
  await importDbJsonPayload(db, payload);
}

export async function importDbJsonPayload(db: Knex, payloadInput: Partial<DbJsonExportPayload>): Promise<void> {
  const payload = normalizePayload(payloadInput);
  // Tables the dump deliberately omitted are left exactly as they are.
  const skipped = new Set(payload.excludedTables ?? []);
  const tables = (await getAppTables(db)).filter((table) => !skipped.has(table));
  const importOrder = payload.tableOrder.filter((table) => tables.includes(table));
  // Real columns per table in the TARGET schema. A dump exported from an older
  // schema may carry columns since removed by migration (e.g. devices.floor_id);
  // we drop those so an older dump still restores into a newer schema.
  const columnsByTable = await getColumnsByTable(db);

  await db.transaction(async (trx) => {
    const quotedTables = tables.map(quoteIdent).join(', ');
    // Disable FK/trigger enforcement for this full reload so it can't be broken
    // by table ordering or self-referential FKs (e.g. devices.parent_id). Scoped
    // to this transaction via SET LOCAL, so it auto-resets on commit/rollback.
    // Requires a superuser DB role (the app connects as postgres).
    await trx.raw(`SET LOCAL session_replication_role = 'replica'`);
    if (skipped.size === 0) {
      await trx.raw(`TRUNCATE TABLE ${quotedTables} RESTART IDENTITY CASCADE`);
    } else {
      // TRUNCATE ... CASCADE would also empty the skipped tables through their
      // FKs (e.g. device_logs -> devices). DELETE under the replica role above
      // fires no FK triggers, so the skipped tables keep their rows.
      for (const table of tables) {
        await trx.raw(`DELETE FROM ${quoteIdent(table)}`);
      }
    }

    for (const table of importOrder) {
      const rows = payload.tables[table] ?? [];
      if (rows.length === 0) continue;

      const cols = columnsByTable.get(table);
      let toInsert = rows;
      if (cols) {
        const dropped = new Set<string>();
        toInsert = rows.map((row) => {
          const cleaned: Record<string, unknown> = {};
          for (const key of Object.keys(row)) {
            if (cols.has(key)) cleaned[key] = row[key];
            else dropped.add(key);
          }
          return cleaned;
        });
        if (dropped.size > 0) {
          console.warn(
            `[DbImport] ${table}: dropped column(s) not in current schema: ${[...dropped].sort().join(', ')}`
          );
        }
      }

      await db.batchInsert(table, toInsert, DEFAULT_CHUNK_SIZE).transacting(trx);
    }
  });
}

export function normalizePayload(parsed: Partial<DbJsonExportPayload>): DbJsonExportPayload {
  if (parsed.format !== 'lightman-db-json-v1' || !parsed.tables || !parsed.tableOrder) {
    throw new Error('Unsupported JSON dump format');
  }

  return {
    format: parsed.format,
    exportedAt: parsed.exportedAt ?? new Date().toISOString(),
    tables: parsed.tables,
    tableOrder: parsed.tableOrder,
    excludedTables: parsed.excludedTables ?? [],
  };
}

/** Map of table name -> set of its column names in the public schema. */
async function getColumnsByTable(db: Knex): Promise<Map<string, Set<string>>> {
  const rows = await db
    .select<{ table_name: string; column_name: string }[]>('table_name', 'column_name')
    .from('information_schema.columns')
    .where('table_schema', 'public');

  const map = new Map<string, Set<string>>();
  for (const row of rows) {
    let cols = map.get(row.table_name);
    if (!cols) {
      cols = new Set<string>();
      map.set(row.table_name, cols);
    }
    cols.add(row.column_name);
  }
  return map;
}

async function getAppTables(db: Knex): Promise<string[]> {
  const rows = await db('pg_tables')
    .withSchema('pg_catalog')
    .select<{ tablename: string }[]>('tablename')
    .where({ schemaname: 'public' })
    .orderBy('tablename');

  return rows
    .map((row) => row.tablename)
    .filter((name) => !EXCLUDED_TABLES.has(name));
}

async function getInsertOrder(db: Knex, tables: string[]): Promise<string[]> {
  const edges = await db
    .select<{
      child_table: string;
      parent_table: string;
    }[]>({
      child_table: 'tc.table_name',
      parent_table: 'ccu.table_name',
    })
    .from({ tc: 'information_schema.table_constraints' })
    .join({ ccu: 'information_schema.constraint_column_usage' }, function () {
      this.on('ccu.constraint_name', '=', 'tc.constraint_name')
        .andOn('ccu.table_schema', '=', 'tc.table_schema');
    })
    .where('tc.table_schema', 'public')
    .andWhere('tc.constraint_type', 'FOREIGN KEY');

  const tableSet = new Set(tables);
  const inDegree = new Map<string, number>();
  const adjacency = new Map<string, Set<string>>();

  for (const table of tables) {
    inDegree.set(table, 0);
    adjacency.set(table, new Set());
  }

  for (const edge of edges) {
    if (!tableSet.has(edge.child_table) || !tableSet.has(edge.parent_table)) continue;
    // Self-referential FKs (e.g. devices.parent_id -> devices.id) are not a
    // table-ordering constraint; counting them leaves the table permanently
    // blocked in the topological sort.
    if (edge.child_table === edge.parent_table) continue;

    const children = adjacency.get(edge.parent_table)!;
    if (children.has(edge.child_table)) continue;

    children.add(edge.child_table);
    inDegree.set(edge.child_table, (inDegree.get(edge.child_table) ?? 0) + 1);
  }

  const queue = [...tables].filter((table) => inDegree.get(table) === 0).sort();
  const ordered: string[] = [];

  while (queue.length > 0) {
    const table = queue.shift()!;
    ordered.push(table);

    for (const child of adjacency.get(table) ?? []) {
      const nextDegree = (inDegree.get(child) ?? 0) - 1;
      inDegree.set(child, nextDegree);
      if (nextDegree === 0) {
        queue.push(child);
        queue.sort();
      }
    }
  }

  if (ordered.length !== tables.length) {
    const remaining = tables.filter((table) => !ordered.includes(table)).sort();
    ordered.push(...remaining);
  }

  return ordered;
}

function quoteIdent(value: string): string {
  return `"${value.replace(/"/g, '""')}"`;
}
