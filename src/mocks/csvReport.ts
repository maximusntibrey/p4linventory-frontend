import type { components } from '../api/schema';

type Report = components['schemas']['ItemImportReport'];
type Err = Report['errors'][number];

/** Minimal CSV split (no quoted commas); enough for the mock's sample files. */
const cells = (line: string) => line.split(',').map((c) => c.trim());
const dataLines = (text: string) => text.split(/\r?\n/).filter((l) => l.trim() !== '');

/** The data rows of a CSV as header-keyed objects (row 1 is the header). */
export function parseCsv(text: string): Record<string, string>[] {
  const lines = dataLines(text);
  const header = cells(lines[0] ?? '');
  return lines.slice(1).map((l) => Object.fromEntries(cells(l).map((c, k) => [header[k], c])));
}

export type CsvCategory = { name: string; keys: string[] };

const FIXED = [
  'opening_quantity',
  'unit_cost',
  'sku',
  'category',
  'min_price',
  'max_price',
  'reorder_level',
  'bin_label',
];

/**
 * The mock's version of the server's dry-run check, following the contract text of /item-imports/ (B14.10):
 * `opening_quantity` and `unit_cost` required; an existing SKU is reused; a new SKU needs a `category` that
 * exists and is created as Draft; any attribute key of that category is a column. `name` and `brand`
 * (B18.1) are attributes of every category and needed for a new item; `selling_price` is refused as unknown.
 * Row 1 is the header. Pure, so it is unit tested.
 */
export function checkCsv(
  text: string,
  knownSkus: string[],
  categories: CsvCategory[] = [],
): Pick<Report, 'rows' | 'items_created' | 'items_existing' | 'opening_quantity_total' | 'errors'> {
  const lines = dataLines(text);
  const header = cells(lines[0] ?? '');
  const errors: Err[] = [];
  for (const col of ['opening_quantity', 'unit_cost']) {
    if (!header.includes(col)) errors.push({ row: 1, field: col, message: 'Column is missing.' });
  }
  const attributeKeys = new Set(categories.flatMap((c) => c.keys));
  for (const col of header)
    if (col && !FIXED.includes(col) && !attributeKeys.has(col))
      errors.push({ row: 1, field: col, message: 'Unknown column.' });
  let created = 0;
  let existing = 0;
  let total = 0;
  const seen = new Set<string>();
  lines.slice(1).forEach((line, i) => {
    const row = i + 2;
    const v = Object.fromEntries(cells(line).map((c, k) => [header[k], c]));
    const qty = v.opening_quantity ?? '';
    if (!/^\d+$/.test(qty))
      errors.push({ row, field: 'opening_quantity', message: 'Enter a whole number, 0 or more.' });
    else total += Number(qty);
    if (!/^\d+(\.\d{1,2})?$/.test(v.unit_cost ?? ''))
      errors.push({ row, field: 'unit_cost', message: 'Enter a cost such as 900.00.' });
    const sku = v.sku ?? '';
    if (sku) {
      if (seen.has(sku))
        errors.push({ row, field: 'sku', message: 'This SKU is in the file twice.' });
      seen.add(sku);
    }
    if (sku && knownSkus.includes(sku)) {
      existing += 1;
      return;
    }
    const category = categories.find((c) => c.name === v.category);
    if (!v.category)
      errors.push({ row, field: 'category', message: 'A new item needs a category.' });
    else if (!category) errors.push({ row, field: 'category', message: 'Unknown category.' });
    else {
      const stray = Object.keys(v).find(
        (k) => v[k] && !FIXED.includes(k) && !category.keys.includes(k),
      );
      if (stray)
        errors.push({ row, field: stray, message: `${category.name} has no attribute ${stray}.` });
      else {
        for (const k of ['name', 'brand'])
          if (!(v[k] ?? '').trim())
            errors.push({
              row,
              field: k,
              message: `${k === 'name' ? 'Name' : 'Brand'} is required.`,
            });
        created += 1;
      }
    }
  });
  return {
    rows: Math.max(lines.length - 1, 0),
    items_created: created,
    items_existing: existing,
    opening_quantity_total: total,
    errors,
  };
}

type S = components['schemas'];
export type ReviewRow = { row: number; cells: Record<string, string> };

const LEGACY: Record<string, string> = {
  selling_price: 'selling_price (use min_price and max_price)',
};
const REQUIRED = ['category', 'name', 'brand', 'opening_quantity', 'unit_cost'];

/**
 * The CSV as review rows (contract 1.4.0): row 1 is the header, so the first data row is row 2. Unknown columns
 * are dropped and listed in `ignored`; a missing category, opening_quantity or unit_cost column becomes an
 * empty cell on every row, so the review flags it as to fix instead of refusing the file.
 */
export function csvReviewRows(
  text: string,
  categories: CsvCategory[] = [],
): { header: string[]; ignored: string[]; rows: ReviewRow[] } {
  const lines = dataLines(text);
  const header = cells(lines[0] ?? '');
  const attributeKeys = new Set(categories.flatMap((c) => c.keys));
  const known = header.filter((h) => FIXED.includes(h) || attributeKeys.has(h));
  const ignored = header.filter((h) => !known.includes(h)).map((h) => LEGACY[h] ?? h);
  const columns = [...known, ...REQUIRED.filter((c) => !known.includes(c))];
  return {
    header,
    ignored,
    rows: lines.slice(1).map((l, i) => {
      const values = cells(l);
      return {
        row: i + 2,
        cells: Object.fromEntries(columns.map((c) => [c, values[header.indexOf(c)] ?? ''])),
      };
    }),
  };
}

/**
 * The mock of the server's review (CR10, contract 1.2.0): every row lands in one pile. A repeat of an existing
 * item's SKU with nothing else is a stock row (ready); a SKU repeated in the file, or without a SKU the same
 * category and attribute values, is a duplicate (dropped and listed); missing or wrong data is to_fix. Pure.
 */
export function reviewRows(
  rows: ReviewRow[],
  knownSkus: string[],
  categories: CsvCategory[] = [],
): Pick<S['ItemImportReview'], 'ready' | 'to_fix' | 'duplicates'> {
  const ready: S['ImportReviewRow'][] = [];
  const to_fix: S['ImportFixRow'][] = [];
  const duplicates: S['ImportDuplicateRow'][] = [];
  const seenSku = new Map<string, number>();
  const seenIdentity = new Map<string, number>();
  for (const r of rows) {
    const v = r.cells;
    const errors: S['ImportFixRow']['errors'] = [];
    const qty = (v.opening_quantity ?? '').trim();
    if (!/^\d+$/.test(qty))
      errors.push({ field: 'opening_quantity', message: 'Enter a whole number, 0 or more.' });
    if (!/^\d+(\.\d{1,2})?$/.test((v.unit_cost ?? '').trim()))
      errors.push({ field: 'unit_cost', message: 'Enter a cost such as 900.00.' });
    const sku = (v.sku ?? '').trim();
    const category = categories.find(
      (c) => c.name.toLowerCase() === (v.category ?? '').trim().toLowerCase(),
    );
    const existing = sku !== '' && knownSkus.includes(sku);
    if (!existing) {
      if (!(v.category ?? '').trim())
        errors.push({ field: 'category', message: 'A new item needs a category.' });
      else if (!category) errors.push({ field: 'category', message: 'Unknown category.' });
      else {
        const stray = Object.keys(v).find(
          (k) => v[k] && !FIXED.includes(k) && !category.keys.includes(k),
        );
        if (stray)
          errors.push({ field: stray, message: `${category.name} has no attribute ${stray}.` });
        // B18.1: Name and Brand are needed for a new item.
        for (const k of ['name', 'brand'] as const)
          if (!(v[k] ?? '').trim())
            errors.push({ field: k, message: `${k === 'name' ? 'Name' : 'Brand'} is required.` });
      }
    }
    if (errors.length) {
      to_fix.push({ ...r, errors });
      continue;
    }
    const identity = existing
      ? ''
      : [
          (v.category ?? '').trim().toLowerCase(),
          ...Object.keys(v)
            .filter((k) => !FIXED.includes(k) && v[k])
            .sort()
            .map((k) => `${k}=${v[k].trim().toLowerCase()}`),
        ].join('|');
    const earlierBySku = sku ? seenSku.get(sku.toLowerCase()) : undefined;
    const earlierByIdentity = !sku && identity ? seenIdentity.get(identity) : undefined;
    if (earlierBySku !== undefined || earlierByIdentity !== undefined) {
      duplicates.push({
        ...r,
        reason: 'Same as an earlier row of this file.',
        of_row: earlierBySku ?? earlierByIdentity ?? null,
        of_sku: null,
      });
      continue;
    }
    if (sku) seenSku.set(sku.toLowerCase(), r.row);
    else if (identity) seenIdentity.set(identity, r.row);
    ready.push(r);
  }
  return { ready, to_fix, duplicates };
}
