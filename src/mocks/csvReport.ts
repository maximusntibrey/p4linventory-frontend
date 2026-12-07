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
 * exists and is created as Draft; any attribute key of that category is a column. The legacy columns `name`,
 * `brand`, `condition` and `selling_price` are refused as unknown unless a category defines that key.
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
      else created += 1;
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
