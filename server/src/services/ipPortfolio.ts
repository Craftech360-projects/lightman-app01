import type { Knex } from 'knex';
import { parse } from 'csv-parse/sync';

// ---------------------------------------------------------------------------
// IP / Patent Portfolio import + aggregation.
//
// CSVs are uploaded in the admin panel (patents + ip assets). Rows are cleaned,
// deduped and stored (replace-all per site), then aggregated on read into the
// snapshot the display dashboard renders. Everything the dashboard shows is
// derived here from the imported columns — nothing is hard-coded.
// ---------------------------------------------------------------------------

interface ImportOptions {
  siteId?: string | null;
  userId?: string | null;
  patentsCsv?: Buffer;
  ipAssetsCsv?: Buffer;
}

export interface ImportResult {
  patents?: {
    parsed: number;
    imported: number;
    families: number;
    cleanedCells: number;
  };
  ipAssets?: {
    parsed: number;
    imported: number;
    duplicatesMerged: number;
    testRowsDropped: number;
    cleanedCells: number;
  };
}

interface LabelCount {
  label: string;
  count: number;
}

interface YearCount {
  year: number;
  count: number;
}

export interface PortfolioSnapshot {
  patents: {
    total: number;
    granted: number;
    pending: number;
    families: number;
    byTechnologyArea: LabelCount[];
    byCountry: LabelCount[];
    byFilingYear: YearCount[];
    cumulativeByGrantYear: YearCount[]; // running total → growth line
    latestYear: number | null;
    latestYearCount: number;
    prevYear: number | null;
    prevYearCount: number;
    growthMultiple: number | null; // e.g. ~12x (portfolio size latest vs earliest)
    growthFrom: { year: number; value: number } | null;
    growthTo: { year: number; value: number } | null;
  };
  ipAssets: {
    total: number;
    byGbl: LabelCount[];
    byMarketSegment: LabelCount[];
  };
  meta: {
    siteId: string | null;
    hasData: boolean;
  };
}

// --- Cleaning helpers -------------------------------------------------------

// Reverse classic UTF-8-read-as-Latin1 mojibake (â¢ ™, Â  nbsp, Ã© é, â ').
// Only touches strings that carry the telltale marker bytes, and backs out if
// the round-trip produces a replacement char (i.e. it wasn't really mojibake).
function fixMojibake(value: string): string {
  if (!/[ÂÃâ€]/.test(value)) return value;
  try {
    const decoded = Buffer.from(value, 'latin1').toString('utf8');
    if (decoded.includes('�')) return value;
    return decoded;
  } catch {
    return value;
  }
}

// Returns [cleanedValue, changed?] so callers can count how many cells were fixed.
function cleanCell(raw: unknown): { value: string; changed: boolean } {
  const original = raw == null ? '' : String(raw);
  let out = fixMojibake(original);
  out = out.replace(/ /g, ' '); // stray non-breaking spaces
  out = out.replace(/\s+/g, ' ').trim();
  return { value: out, changed: out !== original.trim() };
}

const MONTHS: Record<string, number> = {
  jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6,
  jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12,
};

// Source dates are inconsistent: "3-Jul-12", "27/Dec/22", "02/Dec/19", " - ", "".
// We only need the year for the growth charts.
function parseYear(value: string): number | null {
  const m = value.match(/(\d{1,2})[-/]([A-Za-z]{3})[-/](\d{2,4})/);
  if (m) {
    if (!(m[2].toLowerCase() in MONTHS)) return null;
    let year = parseInt(m[3], 10);
    if (year < 100) year += 2000;
    if (year >= 1990 && year <= 2100) return year;
    return null;
  }
  const y = value.match(/\b(19|20)\d{2}\b/); // fallback: a bare 4-digit year
  return y ? parseInt(y[0], 10) : null;
}

// Family = the same invention filed across countries (identical title).
function familyKey(title: string): string {
  return title.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

// Split a possibly multi-value Technology Area cell into individual areas.
function splitAreas(value: string): string[] {
  return value
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

// Normalize keys so we can read columns regardless of header casing / spacing.
function normalizeRow(row: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(row)) {
    out[k.toLowerCase().replace(/\s+/g, ' ').trim()] = v;
  }
  return out;
}

function parseCsv(buffer: Buffer): Record<string, unknown>[] {
  const rows = parse(buffer, {
    columns: true,
    bom: true,
    skip_empty_lines: true,
    relax_column_count: true,
    trim: false, // we trim per-cell in cleanCell (after mojibake fix)
  }) as Record<string, unknown>[];
  return rows.map(normalizeRow);
}

// --- Patent ingest ----------------------------------------------------------

interface PatentRow {
  site_id: string | null;
  serial_no: number | null;
  reference_number: string;
  title: string;
  status: string;
  inventors: string;
  link: string;
  application_area: string;
  invention_area: string;
  technology_area: string;
  country: string;
  filing_date: string;
  grant_date: string;
  filing_year: number | null;
  grant_year: number | null;
  family_key: string;
  imported_by: string | null;
}

function mapPatentRows(
  rows: Record<string, unknown>[],
  siteId: string | null,
  userId: string | null,
): { records: PatentRow[]; cleanedCells: number } {
  const records: PatentRow[] = [];
  let cleanedCells = 0;

  const clean = (raw: unknown): string => {
    const { value, changed } = cleanCell(raw);
    if (changed) cleanedCells += 1;
    return value;
  };

  for (const row of rows) {
    const reference = clean(row['patent reference number']);
    const title = clean(row['title']);
    if (!reference && !title) continue; // skip blank lines

    const filingDate = clean(row['filing date']);
    const grantDate = clean(row['grant date']);
    const serialRaw = clean(row['s.no.'] ?? row['s.no'] ?? row['sno']);

    records.push({
      site_id: siteId,
      serial_no: serialRaw && /^\d+$/.test(serialRaw) ? parseInt(serialRaw, 10) : null,
      reference_number: reference,
      title,
      status: clean(row['status']),
      inventors: clean(row['inventors']),
      link: clean(row['link']),
      application_area: clean(row['application area']),
      invention_area: clean(row['invention area']),
      technology_area: clean(row['technology area']),
      country: clean(row['country']),
      filing_date: filingDate,
      grant_date: grantDate,
      filing_year: parseYear(filingDate),
      grant_year: parseYear(grantDate),
      family_key: familyKey(title),
      imported_by: userId,
    });
  }

  return { records, cleanedCells };
}

// --- IP asset ingest --------------------------------------------------------

interface IpAssetRow {
  site_id: string | null;
  asset_id: string;
  base_asset_id: string;
  name: string;
  purpose: string;
  market_segment: string;
  gbl: string;
  imported_by: string | null;
}

function baseAssetId(assetId: string): string {
  return assetId.replace(/_INC_\d+$/i, '').trim();
}

function isTestAsset(name: string, purpose: string): boolean {
  const hay = `${name} ${purpose}`.toLowerCase();
  return (
    /\btest ip\b/.test(hay) ||
    /\bdemo ip\b/.test(hay) ||
    /\btest sentence/.test(hay) ||
    /devaraj test/.test(hay)
  );
}

function mapIpAssetRows(
  rows: Record<string, unknown>[],
  siteId: string | null,
  userId: string | null,
): { records: IpAssetRow[]; duplicatesMerged: number; testRowsDropped: number; cleanedCells: number } {
  let cleanedCells = 0;
  let testRowsDropped = 0;
  const clean = (raw: unknown): string => {
    const { value, changed } = cleanCell(raw);
    if (changed) cleanedCells += 1;
    return value;
  };

  const seen = new Map<string, IpAssetRow>();
  let duplicatesMerged = 0;

  for (const row of rows) {
    const assetId = clean(row['asset id']);
    const name = clean(row['ip asset name']);
    const purpose = clean(row['briefly describe the purpose/objective of the ip asset']);
    if (!assetId && !name) continue;
    if (isTestAsset(name, purpose)) {
      testRowsDropped += 1;
      continue;
    }

    const key = baseAssetId(assetId) || name.toLowerCase();
    if (seen.has(key)) {
      duplicatesMerged += 1;
      continue; // keep first occurrence
    }

    seen.set(key, {
      site_id: siteId,
      asset_id: assetId,
      base_asset_id: baseAssetId(assetId),
      name,
      purpose,
      market_segment: clean(row['please identify market segment']),
      gbl: clean(row['gbl']),
      imported_by: userId,
    });
  }

  return {
    records: Array.from(seen.values()),
    duplicatesMerged,
    testRowsDropped,
    cleanedCells,
  };
}

// --- Persistence ------------------------------------------------------------

async function replaceRows<T extends object>(
  trx: Knex.Transaction,
  table: string,
  siteId: string | null,
  records: T[],
): Promise<void> {
  await trx(table)
    .where((b) => (siteId ? b.where('site_id', siteId) : b.whereNull('site_id')))
    .del();

  const CHUNK = 500;
  for (let i = 0; i < records.length; i += CHUNK) {
    await trx(table).insert(records.slice(i, i + CHUNK));
  }
}

export async function ingestCsvImport(db: Knex, opts: ImportOptions): Promise<ImportResult> {
  const siteId = opts.siteId ?? null;
  const userId = opts.userId ?? null;
  const result: ImportResult = {};

  if (!opts.patentsCsv && !opts.ipAssetsCsv) {
    throw new Error('At least one CSV file (patents or ip_assets) is required');
  }

  await db.transaction(async (trx) => {
    if (opts.patentsCsv) {
      const rows = parseCsv(opts.patentsCsv);
      const { records, cleanedCells } = mapPatentRows(rows, siteId, userId);
      await replaceRows(trx, 'patents', siteId, records);
      const families = new Set(records.map((r) => r.family_key).filter(Boolean)).size;
      result.patents = {
        parsed: rows.length,
        imported: records.length,
        families,
        cleanedCells,
      };
    }

    if (opts.ipAssetsCsv) {
      const rows = parseCsv(opts.ipAssetsCsv);
      const { records, duplicatesMerged, testRowsDropped, cleanedCells } = mapIpAssetRows(
        rows,
        siteId,
        userId,
      );
      await replaceRows(trx, 'ip_assets', siteId, records);
      result.ipAssets = {
        parsed: rows.length,
        imported: records.length,
        duplicatesMerged,
        testRowsDropped,
        cleanedCells,
      };
    }
  });

  return result;
}

// --- Aggregation (snapshot) -------------------------------------------------

function tally(values: string[]): LabelCount[] {
  const map = new Map<string, number>();
  for (const v of values) {
    const label = v.trim();
    if (!label) continue;
    map.set(label, (map.get(label) ?? 0) + 1);
  }
  return Array.from(map.entries())
    .map(([label, count]) => ({ label, count }))
    .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));
}

export async function buildSnapshot(db: Knex, siteId?: string | null): Promise<PortfolioSnapshot> {
  const patentQuery = db('patents').select(
    'status',
    'technology_area',
    'country',
    'filing_year',
    'grant_year',
    'family_key',
  );
  const assetQuery = db('ip_assets').select('gbl', 'market_segment');
  if (siteId) {
    patentQuery.where('site_id', siteId);
    assetQuery.where('site_id', siteId);
  }

  const [patents, assets] = await Promise.all([patentQuery, assetQuery]);

  // Patent status
  const granted = patents.filter((p) => /^granted$/i.test((p.status ?? '').trim())).length;
  const pending = patents.filter((p) => /^pending$/i.test((p.status ?? '').trim())).length;

  // Families
  const families = new Set(patents.map((p) => p.family_key).filter(Boolean)).size;

  // Technology areas (multi-value split)
  const techValues: string[] = [];
  for (const p of patents) techValues.push(...splitAreas(p.technology_area ?? ''));
  const byTechnologyArea = tally(techValues);

  // Country
  const byCountry = tally(patents.map((p) => (p.country ?? '').trim()));

  // Filing year distribution
  const filingYearMap = new Map<number, number>();
  for (const p of patents) {
    if (typeof p.filing_year === 'number') {
      filingYearMap.set(p.filing_year, (filingYearMap.get(p.filing_year) ?? 0) + 1);
    }
  }
  const byFilingYear: YearCount[] = Array.from(filingYearMap.entries())
    .map(([year, count]) => ({ year, count }))
    .sort((a, b) => a.year - b.year);

  const latest = byFilingYear[byFilingYear.length - 1] ?? null;
  const prev = byFilingYear.length >= 2 ? byFilingYear[byFilingYear.length - 2] : null;

  // Cumulative portfolio size by grant year → growth line + multiple
  const grantYearMap = new Map<number, number>();
  for (const p of patents) {
    if (typeof p.grant_year === 'number') {
      grantYearMap.set(p.grant_year, (grantYearMap.get(p.grant_year) ?? 0) + 1);
    }
  }
  const grantYears = Array.from(grantYearMap.keys()).sort((a, b) => a - b);
  let running = 0;
  const cumulativeByGrantYear: YearCount[] = grantYears.map((year) => {
    running += grantYearMap.get(year) ?? 0;
    return { year, count: running };
  });

  const growthFrom = cumulativeByGrantYear[0] ?? null;
  const growthTo = cumulativeByGrantYear[cumulativeByGrantYear.length - 1] ?? null;
  const growthMultiple =
    growthFrom && growthTo && growthFrom.count > 0
      ? Math.round(growthTo.count / growthFrom.count)
      : null;

  return {
    patents: {
      total: patents.length,
      granted,
      pending,
      families,
      byTechnologyArea,
      byCountry,
      byFilingYear,
      cumulativeByGrantYear,
      latestYear: latest?.year ?? null,
      latestYearCount: latest?.count ?? 0,
      prevYear: prev?.year ?? null,
      prevYearCount: prev?.count ?? 0,
      growthMultiple,
      growthFrom: growthFrom ? { year: growthFrom.year, value: growthFrom.count } : null,
      growthTo: growthTo ? { year: growthTo.year, value: growthTo.count } : null,
    },
    ipAssets: {
      total: assets.length,
      byGbl: tally(assets.map((a) => (a.gbl ?? '').trim())),
      byMarketSegment: tally(assets.map((a) => (a.market_segment ?? '').trim())),
    },
    meta: {
      siteId: siteId ?? null,
      hasData: patents.length > 0 || assets.length > 0,
    },
  };
}
