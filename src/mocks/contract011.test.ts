import { describe, expect, it } from 'vitest';
import { mockSession } from './handlers';

let seq = 0;
const call = (method: string, path: string, body?: unknown) =>
  fetch(new URL(path, globalThis.location.origin), {
    method,
    headers: {
      'Content-Type': 'application/json',
      'X-CSRFToken': 't',
      'Idempotency-Key': `k011-${++seq}`,
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
const login = (role: typeof mockSession.role = 'super_admin') => {
  mockSession.loggedIn = true;
  mockSession.role = role;
};

describe('mock answers added at contract 0.11.0', () => {
  it('assignments list: SA sees every assignment in the words pending/approved/rejected; FS 403', async () => {
    login();
    const page = await (await call('GET', '/api/v1/assignments/')).json();
    expect(page.count).toBeGreaterThan(0);
    expect(['pending', 'approved', 'rejected']).toContain(page.results[0].status);
    const pending = await (await call('GET', '/api/v1/assignments/?status=pending')).json();
    expect(pending.results.every((a: { status: string }) => a.status === 'pending')).toBe(true);
    login('front_staff');
    expect((await call('GET', '/api/v1/assignments/')).status).toBe(403);
  });

  it('missing-minimum and bulk-minimum: only prices.manage; one bad line changes nothing', async () => {
    login();
    const miss = await (await call('GET', '/api/v1/items/missing-minimum/')).json();
    expect(miss.results.map((r: { id: number }) => r.id)).toEqual([2]);
    const bad = await call('POST', '/api/v1/items/bulk-minimum/', {
      lines: [
        { item_id: 1, min_price: '1100.00' },
        { item_id: 1, min_price: '9999.00' },
      ],
    });
    expect(bad.status).toBe(400);
    const ok = await call('POST', '/api/v1/items/bulk-minimum/', {
      lines: [{ item_id: 1, min_price: '1100.00' }],
    });
    expect(await ok.json()).toMatchObject({ requested: 1, changed: 1 });
    login('front_staff');
    expect((await call('GET', '/api/v1/items/missing-minimum/')).status).toBe(403);
    expect((await call('POST', '/api/v1/items/bulk-minimum/', { lines: [] })).status).toBe(403);
  });

  it('public catalogue needs no login and never shows a minimum or cost', async () => {
    mockSession.loggedIn = false;
    const res = await call('GET', '/api/v1/public/items/');
    expect(res.status).toBe(200);
    const text = JSON.stringify(await res.json());
    expect(text).toContain('max_price');
    expect(text).not.toMatch(/min_price|cost/);
  });

  it('receipts: the frozen receipt and credit note, the PDF, and 403 for WA', async () => {
    login();
    const list = await (await call('GET', '/api/v1/sales/2/receipts/')).json();
    expect(list.map((r: { kind: string }) => r.kind)).toEqual(['receipt', 'credit_note']);
    expect(JSON.stringify(list)).not.toMatch(/min_price|cost|discount/);
    const pdf = await call('GET', '/api/v1/receipts/RCP-000001/pdf/');
    expect(pdf.headers.get('Content-Type')).toBe('application/pdf');
    expect((await call('GET', '/api/v1/receipts/NOPE/pdf/')).status).toBe(404);
    login('warehouse_admin');
    expect((await call('GET', '/api/v1/sales/1/receipts/')).status).toBe(403);
  });

  it('reports: JSON, file export, missing dates 400, WA 403', async () => {
    login();
    const sales = await (
      await call('GET', '/api/v1/reports/sales/?date_from=2026-11-01&date_to=2026-11-30')
    ).json();
    expect(sales).toMatchObject({
      report: 'sales',
      summary: { sales_count: 1, net_total: '1250.00' },
    });
    const csv = await call(
      'GET',
      '/api/v1/reports/stock/?date_from=2026-11-01&date_to=2026-11-30&export=csv',
    );
    expect(csv.headers.get('Content-Type')).toBe('text/csv');
    expect((await call('GET', '/api/v1/reports/sales/')).status).toBe(400);
    login('warehouse_admin');
    expect(
      (await call('GET', '/api/v1/reports/sales/?date_from=2026-11-01&date_to=2026-11-30')).status,
    ).toBe(403);
  });

  it('branch reconciliation: rows for branches only; FS 403; BA another branch 403', async () => {
    login();
    const page = await (await call('GET', '/api/v1/stock/branch-reconciliation/')).json();
    expect(page.results.length).toBeGreaterThan(0);
    login('branch_admin');
    expect((await call('GET', '/api/v1/stock/branch-reconciliation/?branch_id=999')).status).toBe(
      403,
    );
    login('front_staff');
    expect((await call('GET', '/api/v1/stock/branch-reconciliation/')).status).toBe(403);
  });

  it('warehouse summary: flags and filters; BA gets null totals; FS 403', async () => {
    login();
    const all = await (await call('GET', '/api/v1/warehouse/summary/')).json();
    expect(all.results[0]).toMatchObject({ item_id: 1, total: expect.any(Number) });
    expect(
      (await (await call('GET', '/api/v1/warehouse/summary/?flag=zero')).json()).results.every(
        (r: { zero_stock: boolean }) => r.zero_stock,
      ),
    ).toBe(true);
    login('branch_admin');
    const ba = await (await call('GET', '/api/v1/warehouse/summary/')).json();
    expect(ba.results[0].total).toBeNull();
    login('front_staff');
    expect((await call('GET', '/api/v1/warehouse/summary/')).status).toBe(403);
  });
});
