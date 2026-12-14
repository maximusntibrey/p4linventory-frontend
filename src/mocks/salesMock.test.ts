import { describe, expect, it } from 'vitest';
import { mockSession, mockStore } from './handlers';
import type { MockRole } from './data';
import { checkCsv, csvReviewRows, reviewRows } from './csvReport';

let seq = 0;
const send = (method: string, path: string, body?: unknown, key: string | null = 'new') =>
  fetch(new URL(path, globalThis.location.origin), {
    method,
    headers: {
      'Content-Type': 'application/json',
      'X-CSRFToken': 't',
      ...(key && { 'Idempotency-Key': key === 'new' ? `s-${++seq}` : key }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
const as = (role: MockRole) => {
  mockSession.loggedIn = true;
  mockSession.role = role;
};
const sale = (quantity = 1) => ({
  payment_method: 'cash',
  customer: { name: 'Esi Test', phone: '024 123 4567' },
  lines: [{ item_id: 1, quantity }],
});
const availableAtAccra = () =>
  mockStore.stock.find((r) => r.location_id === 2 && r.item_id === 1)!.available;

describe('sales mock enforces the contract', () => {
  it('records a sale: price from the price list, stock down, no cost in the answer', async () => {
    as('front_staff');
    const res = await send('POST', '/api/v1/sales/', sale(2));
    expect(res.status).toBe(201);
    const body = await res.json();
    expect(body).toMatchObject({ status: 'completed', total: '2500.00', cancellation: null });
    expect(JSON.stringify(body)).not.toMatch(/cost/i);
    expect(availableAtAccra()).toBe(1);
  });

  it('replays the same key and body (one sale), 409 for the same key with another body', async () => {
    as('front_staff');
    const first = await send('POST', '/api/v1/sales/', sale(1), 'same');
    const again = await send('POST', '/api/v1/sales/', sale(1), 'same');
    expect(again.status).toBe(201);
    expect((await again.json()).id).toBe((await first.json()).id);
    expect(mockStore.sales).toHaveLength(3);
    const other = await send('POST', '/api/v1/sales/', sale(2), 'same');
    expect(other.status).toBe(409);
    expect((await other.json()).code).toBe('idempotency_conflict');
  });

  it('a sale needs the Idempotency-Key header (400)', async () => {
    as('front_staff');
    expect((await send('POST', '/api/v1/sales/', sale(), null)).status).toBe(400);
  });

  it('409 insufficient_stock names the line and writes nothing', async () => {
    as('front_staff');
    const res = await send('POST', '/api/v1/sales/', sale(99));
    expect(res.status).toBe(409);
    const body = await res.json();
    expect(body.code).toBe('insufficient_stock');
    expect(body.errors[0]).toMatchObject({ field: 'lines.0.quantity' });
    expect(mockStore.sales).toHaveLength(2);
    expect(availableAtAccra()).toBe(3);
  });

  it('400 for a bad payment method, a duplicate item, an empty list and an item without a price', async () => {
    as('front_staff');
    expect(
      (await send('POST', '/api/v1/sales/', { ...sale(), payment_method: 'gold' })).status,
    ).toBe(400);
    expect(
      (await send('POST', '/api/v1/sales/', { payment_method: 'cash', lines: [] })).status,
    ).toBe(400);
    const dup = {
      payment_method: 'cash',
      lines: [
        { item_id: 1, quantity: 1 },
        { item_id: 1, quantity: 1 },
      ],
    };
    expect((await send('POST', '/api/v1/sales/', dup)).status).toBe(400);
    const noPrice = { payment_method: 'cash', lines: [{ item_id: 2, quantity: 1 }] };
    expect((await send('POST', '/api/v1/sales/', noPrice)).status).toBe(400);
  });

  it('403 for Warehouse Admin; 403 wrong_branch for a Super Admin with no working branch', async () => {
    as('warehouse_admin');
    expect((await send('POST', '/api/v1/sales/', sale())).status).toBe(403);
    expect((await send('GET', '/api/v1/sales/')).status).toBe(403);
    as('super_admin');
    const res = await send('POST', '/api/v1/sales/', sale());
    expect(res.status).toBe(403);
    expect((await res.json()).code).toBe('wrong_branch');
  });

  it('lists newest first, filters by status, and refuses another branch (403 wrong_branch)', async () => {
    as('branch_admin');
    const all = await (await send('GET', '/api/v1/sales/')).json();
    expect(all.results.map((s: { reference: string }) => s.reference)).toEqual([
      'SAL-000002',
      'SAL-000001',
    ]);
    const done = await (await send('GET', '/api/v1/sales/?status=completed')).json();
    expect(done.count).toBe(1);
    const other = await send('GET', '/api/v1/sales/?branch=3');
    expect(other.status).toBe(403);
    expect((await other.json()).code).toBe('wrong_branch');
  });

  it('cancel: reason required, stock returns, then a second cancel is 409; replay of the first returns it', async () => {
    as('branch_admin');
    expect((await send('POST', '/api/v1/sales/1/cancel/', { reason: ' ' })).status).toBe(400);
    const res = await send('POST', '/api/v1/sales/1/cancel/', { reason: 'Wrong item' }, 'c1');
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({
      status: 'cancelled',
      cancellation: { reason: 'Wrong item', cancelled_role: 'branch_admin' },
    });
    expect(availableAtAccra()).toBe(4);
    expect(
      (await send('POST', '/api/v1/sales/1/cancel/', { reason: 'Wrong item' }, 'c1')).status,
    ).toBe(200);
    expect(availableAtAccra()).toBe(4);
    const twice = await send('POST', '/api/v1/sales/1/cancel/', { reason: 'Again' });
    expect(twice.status).toBe(409);
    expect((await twice.json()).code).toBe('conflict');
  });

  it('cancel is 403 for Front Staff and Warehouse Admin, 404 for another branch and a missing id', async () => {
    as('front_staff');
    expect((await send('POST', '/api/v1/sales/1/cancel/', { reason: 'x' })).status).toBe(403);
    as('warehouse_admin');
    expect((await send('POST', '/api/v1/sales/1/cancel/', { reason: 'x' })).status).toBe(403);
    as('branch_admin');
    mockStore.sales[0].location = { ...mockStore.sales[0].location, id: 3 };
    expect((await send('POST', '/api/v1/sales/1/cancel/', { reason: 'x' })).status).toBe(404);
    expect((await send('GET', '/api/v1/sales/1/')).status).toBe(404);
    expect((await send('POST', '/api/v1/sales/99/cancel/', { reason: 'x' })).status).toBe(404);
  });
});

describe('checkCsv (the mock of the server dry run)', () => {
  const cats = [{ name: 'Category One', keys: ['name', 'brand', 'size', 'finish'] }];
  const head = 'sku,category,name,brand,size,opening_quantity,unit_cost';
  it('counts new and existing items and the opening quantity, any attribute key of the category is a column', () => {
    const r = checkCsv(
      `${head}
SKU-000001,,,,,5,900.00
,Category One,Kettle,Acme,15,3,700`,
      ['SKU-000001'],
      cats,
    );
    expect(r).toMatchObject({
      rows: 2,
      items_existing: 1,
      items_created: 1,
      opening_quantity_total: 8,
      errors: [],
    });
  });
  it('reports errors with the CSV row number (header is row 1)', () => {
    const r = checkCsv(
      `${head}
SKU-000001,,,,,x,900.00
,Category One,Kettle,Acme,15,3,abc
,,,,,1,1
,Nope,,,,1,1`,
      ['SKU-000001'],
      cats,
    );
    expect(r.errors.map((e) => [e.row, e.field])).toEqual([
      [2, 'opening_quantity'],
      [3, 'unit_cost'],
      [4, 'category'],
      [5, 'category'],
    ]);
  });
  it('refuses the legacy condition and selling_price columns as unknown; name and brand are attributes', () => {
    const r = checkCsv(
      'sku,name,brand,condition,selling_price,opening_quantity,unit_cost\nA,B,C,used,9,1,1',
      [],
      cats,
    );
    expect(r.errors.filter((e) => e.row === 1).map((e) => e.field)).toEqual([
      'condition',
      'selling_price',
    ]);
  });
  it('a new item needs Name and Brand (an error on that column)', () => {
    const r = checkCsv(`${head}\n,Category One,,,15,3,700`, [], cats);
    expect(r.errors.map((e) => [e.row, e.field])).toEqual([
      [2, 'name'],
      [2, 'brand'],
    ]);
  });
  it('flags a missing required column on row 1', () => {
    expect(checkCsv('sku\nA', []).errors[0]).toMatchObject({
      row: 1,
      field: 'opening_quantity',
    });
  });
});

describe('costed sales mock (contract 0.4.1)', () => {
  it('Super Admin gets the sales with unit_cost on each line; one sale by id; missing id is 404', async () => {
    as('super_admin');
    const list = await (await send('GET', '/api/v1/costed-sales/')).json();
    expect(list.count).toBe(2);
    expect(list.results[0].lines[0].unit_cost).toBe('900.00');
    const one = await (await send('GET', '/api/v1/costed-sales/1/')).json();
    expect(one).toMatchObject({ reference: 'SAL-000001' });
    expect((await send('GET', '/api/v1/costed-sales/99/')).status).toBe(404);
    const plain = await (await send('GET', '/api/v1/sales/')).json();
    expect(JSON.stringify(plain)).not.toContain('unit_cost');
  });

  it.each(['warehouse_admin', 'branch_admin', 'front_staff'] as const)(
    '%s gets 403',
    async (role) => {
      as(role);
      expect((await send('GET', '/api/v1/costed-sales/')).status).toBe(403);
      expect((await send('GET', '/api/v1/costed-sales/1/')).status).toBe(403);
    },
  );
});

describe('sales mock: customer and price range (contract 0.10.0)', () => {
  const withLine = (line: object, extra: object = {}) => ({
    ...sale(1),
    ...extra,
    lines: [{ item_id: 1, quantity: 1, ...line }],
  });
  it('a customer with a name and a Ghana phone is required (400 on customer.*)', async () => {
    as('front_staff');
    const res = await send('POST', '/api/v1/sales/', {
      ...sale(1),
      customer: { name: '', phone: '12' },
    });
    expect(res.status).toBe(400);
    const fields = (await res.json()).errors.map((e: { field: string }) => e.field);
    expect(fields).toEqual(['customer.name', 'customer.phone']);
  });
  it('the phone is the identity: every Ghana format reuses the customer, a new number creates one', async () => {
    as('front_staff');
    const before = mockStore.customers.length;
    for (const phone of ['024 123 4567', '+233 24 123 4567', '233241234567']) {
      const res = await send('POST', '/api/v1/sales/', {
        ...sale(1),
        customer: { name: 'Different', phone },
      });
      expect(res.status).toBe(201);
      expect((await res.json()).customer).toMatchObject({ id: 1, name: 'Akua Serwaa' });
    }
    expect(mockStore.customers).toHaveLength(before);
    // the three sales above used the Accra stock; top it up so the new-number sale is not refused
    const row = mockStore.stock.find((r) => r.location_id === 2 && r.item_id === 1)!;
    row.on_hand += 10;
    row.available += 10;
    const fresh = await send('POST', '/api/v1/sales/', {
      ...sale(1),
      customer: { name: 'New', phone: '055 999 8888' },
    });
    expect((await fresh.json()).customer).toMatchObject({ id: before + 1, phone: '+233559998888' });
  });
  it('unit_price defaults to the maximum; inside the range it is kept and the discount is shown', async () => {
    as('front_staff');
    const def = await (await send('POST', '/api/v1/sales/', sale(1))).json();
    expect(def.lines[0]).toMatchObject({
      unit_price: '1250.00',
      max_price: '1250.00',
      discount: '0.00',
    });
    const cut = await (
      await send('POST', '/api/v1/sales/', withLine({ unit_price: '1000.00' }))
    ).json();
    expect(cut.lines[0]).toMatchObject({
      unit_price: '1000.00',
      discount: '250.00',
      line_total: '1000.00',
    });
  });
  it('a price outside the branch range is 400 for every role and the message names no bound', async () => {
    for (const role of ['front_staff', 'branch_admin', 'super_admin'] as const) {
      as(role);
      mockSession.workingBranch = mockStore.branches[1];
      for (const unit_price of ['999.99', '1250.01']) {
        const res = await send('POST', '/api/v1/sales/', withLine({ unit_price }));
        expect(res.status).toBe(400);
        const text = JSON.stringify(await res.json());
        expect(text).toContain('lines.0.unit_price');
        expect(text).not.toMatch(/1000|1250|minimum|maximum/i);
      }
    }
  });
  it('a branch override replaces the base range at that branch', async () => {
    as('front_staff');
    mockStore.overrides[1] = [
      {
        branch_id: 2,
        branch_name: 'Accra Branch',
        min_price: '1100.00',
        max_price: '1200.00',
        reason: 'r',
        updated_at: 'x',
      },
    ];
    const def = await (await send('POST', '/api/v1/sales/', sale(1))).json();
    expect(def.lines[0].unit_price).toBe('1200.00');
    expect((await send('POST', '/api/v1/sales/', withLine({ unit_price: '1050.00' }))).status).toBe(
      400,
    );
  });
  it('an item with a price but no minimum cannot be sold (400 on that line)', async () => {
    as('front_staff');
    Object.assign(mockStore.items[0], { min_price: null, needs_minimum: true });
    const res = await send('POST', '/api/v1/sales/', sale(1));
    expect(res.status).toBe(400);
    expect(JSON.stringify(await res.json())).toContain('lines.0.unit_price');
  });
  it('items show each role its own range: SA and WA base, BA own branch, FS maximum only, CW no minimum', async () => {
    const read = async (role: MockRole) => {
      as(role);
      return (await (await send('GET', '/api/v1/items/1/', undefined, null)).json()) as {
        min_price?: string;
        max_price?: string;
      };
    };
    expect(await read('super_admin')).toMatchObject({ min_price: '1000.00', max_price: '1250.00' });
    expect(await read('warehouse_admin')).toMatchObject({
      min_price: '1000.00',
      max_price: '1250.00',
    });
    expect(await read('branch_admin')).toMatchObject({
      min_price: '1000.00',
      max_price: '1250.00',
    });
    const fs = await read('front_staff');
    expect(fs.max_price).toBe('1250.00');
    expect(fs).not.toHaveProperty('min_price');
    expect(await read('central_warehouse')).not.toHaveProperty('min_price');
  });
});

describe('customers mock scope (contract 0.10.0)', () => {
  const get = async (path: string) => (await send('GET', path, undefined, null)).json();
  it('SA and WA see every customer; BA and FS only those with a sale at their branch; CW is 403', async () => {
    as('super_admin');
    expect((await get('/api/v1/customers/')).count).toBe(3);
    as('warehouse_admin');
    expect((await get('/api/v1/customers/')).count).toBe(3);
    as('front_staff');
    expect((await get('/api/v1/customers/')).count).toBe(2);
    as('branch_admin');
    expect((await send('GET', '/api/v1/customers/3/', undefined, null)).status).toBe(404);
    as('central_warehouse');
    expect((await send('GET', '/api/v1/customers/', undefined, null)).status).toBe(403);
  });
  it('edits are for SA and WA only, and the phone cannot change', async () => {
    as('branch_admin');
    expect((await send('PATCH', '/api/v1/customers/1/', { name: 'X' })).status).toBe(403);
    as('warehouse_admin');
    const ok = await send('PATCH', '/api/v1/customers/1/', { name: 'Akua S.', phone: '000' });
    expect(await ok.json()).toMatchObject({ name: 'Akua S.', phone: '+233241234567' });
  });
  it('history summarises completed sales only and scopes to the own branch', async () => {
    as('super_admin');
    const h = await get('/api/v1/customers/2/sales/');
    expect(h.summary.sales_count).toBe(0);
    expect(h.sales[0].status).toBe('cancelled');
    const k = await get('/api/v1/customers/1/sales/');
    expect(k.summary).toMatchObject({ sales_count: 1, lifetime_spend: '1250.00' });
  });
});

describe('assignments, transfers and rejection mock (contract 0.10.0)', () => {
  it('an assignment over what is available is 409 naming the branch and line; nothing is reserved', async () => {
    as('super_admin');
    const res = await send('POST', '/api/v1/assignments/', {
      branches: [
        { destination_id: 2, lines: [{ item_id: 1, quantity: 6 }] },
        { destination_id: 3, lines: [{ item_id: 1, quantity: 6 }] },
      ],
    });
    expect(res.status).toBe(409);
    expect((await res.json()).errors[0].field).toBe('branches.1.lines.0.quantity');
    expect(mockStore.stock.find((r) => r.location_id === 1)!.reserved).toBe(2);
  });
  it('a transfer from a warehouse to a branch is 400 (an assignment); a Branch Admin only moves own stock', async () => {
    as('super_admin');
    const bad = await send('POST', '/api/v1/transfers/', {
      origin_id: 1,
      destination_id: 2,
      lines: [{ item_id: 1, quantity: 1 }],
    });
    expect(bad.status).toBe(400);
    as('branch_admin');
    const foreign = await send('POST', '/api/v1/transfers/', {
      origin_id: 3,
      destination_id: 2,
      lines: [{ item_id: 1, quantity: 1 }],
    });
    expect(foreign.status).toBe(403);
    as('front_staff');
    expect(
      (
        await send('POST', '/api/v1/transfers/', {
          origin_id: 2,
          destination_id: 3,
          lines: [{ item_id: 1, quantity: 1 }],
        })
      ).status,
    ).toBe(403);
  });
  it('rejecting a delivery returns the reserved stock to the sender and opens no shortfall', async () => {
    as('branch_admin');
    const res = await send('POST', '/api/v1/dispatches/1/receive/', {
      decision: 'reject',
      reason: 'Wrong goods',
    });
    expect(res.status).toBe(200);
    const row = await res.json();
    expect(row).toMatchObject({ status: 'rejected', has_open_discrepancy: false });
    expect(row.lines.every((l: { shortfall: number }) => l.shortfall === 0)).toBe(true);
    expect(mockStore.stock.find((r) => r.location_id === 1 && r.item_id === 1)!.reserved).toBe(0);
  });
});

describe('reviewRows (the mock of the server import review, CR10)', () => {
  const cats = [{ name: 'Category One', keys: ['name', 'brand', 'size'] }];
  const row = (n: number, cells: Record<string, string>) => ({
    row: n,
    cells: { name: 'Kettle', brand: 'Acme', opening_quantity: '1', unit_cost: '10.00', ...cells },
  });
  it('sorts rows into ready, to fix (with a message per field) and duplicates (with the earlier row)', () => {
    const r = reviewRows(
      [
        row(2, { category: 'Category One', size: 'M' }),
        row(3, { category: 'category one', size: 'm' }),
        row(4, { category: 'Category One', opening_quantity: '' }),
        row(5, { category: 'Nope' }),
        row(6, { sku: 'SKU-000001' }),
        row(7, { sku: 'SKU-000001' }),
      ],
      ['SKU-000001'],
      cats,
    );
    expect(r.ready.map((x) => x.row)).toEqual([2, 6]);
    expect(r.duplicates).toMatchObject([
      { row: 3, of_row: 2 },
      { row: 7, of_row: 6 },
    ]);
    expect(r.to_fix.map((x) => [x.row, x.errors.map((e) => e.field)])).toEqual([
      [4, ['opening_quantity']],
      [5, ['category']],
    ]);
  });
});

describe('csvReviewRows (the mock of the review reading the header, contract 1.4.0)', () => {
  const cats = [{ name: 'Category One', keys: ['name', 'brand', 'size'] }];
  it('drops unknown columns and lists them, and gives rows an empty cell for each missing required column', () => {
    const r = csvReviewRows('category,size,colour\nCategory One,M,red\n', cats);
    expect(r.ignored).toEqual(['colour']);
    expect(r.rows[0].cells).toEqual({
      category: 'Category One',
      size: 'M',
      name: '',
      brand: '',
      opening_quantity: '',
      unit_cost: '',
    });
    const piles = reviewRows(r.rows, [], cats);
    expect(piles.ready).toEqual([]);
    expect(piles.to_fix[0].errors.map((e) => e.field)).toEqual([
      'opening_quantity',
      'unit_cost',
      'name',
      'brand',
    ]);
  });
});
