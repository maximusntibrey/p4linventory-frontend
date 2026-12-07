import { api } from '../../api';

const HEAD = [
  'Reference',
  'Name',
  'Phone',
  'Email',
  'Consent recorded at',
  'Customer since',
  'Completed sales',
  'Lifetime spend (GHS)',
  'Average sale (GHS)',
  'First purchase',
  'Last purchase',
  'Branches used',
];

/** A spreadsheet cell: quoted, and text that could run as a formula is neutralised (OWASP CSV injection). */
export const csvCell = (v: unknown): string => {
  let s = v === null || v === undefined ? '' : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return `"${s.replace(/"/g, '""')}"`;
};

/**
 * The customer list with each customer's summary, built from the API only (the list, then each customer's history
 * summary): what the screen may see is what the file holds. `onProgress` reports done of total.
 */
export async function buildCustomerCsv(
  search: string,
  onProgress: (done: number, total: number) => void,
): Promise<string> {
  const customers = [];
  for (let offset = 0; ; offset += 100) {
    const page = await api('get', '/api/v1/customers/', {
      query: { search: search || undefined, limit: 100, offset },
    });
    customers.push(...page.results);
    if (!page.next || page.results.length === 0) break;
  }
  const rows: string[] = [];
  let done = 0;
  onProgress(0, customers.length);
  const queue = [...customers.entries()];
  await Promise.all(
    Array.from({ length: 4 }, async () => {
      for (let next = queue.shift(); next; next = queue.shift()) {
        const [i, c] = next;
        const h = await api('get', '/api/v1/customers/{id}/sales/', { path: { id: c.id } });
        const s = h.summary;
        rows[i] = [
          c.reference,
          c.name,
          c.phone,
          c.email,
          c.consent_at,
          c.created_at,
          s.sales_count,
          s.lifetime_spend,
          s.average_sale,
          s.first_purchase_at,
          s.last_purchase_at,
          s.branches_used.join('; '),
        ]
          .map(csvCell)
          .join(',');
        onProgress(++done, customers.length);
      }
    }),
  );
  return `${HEAD.map(csvCell).join(',')}\n${rows.join('\n')}\n`;
}
