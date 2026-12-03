import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { handlers, mockSession } from './handlers';

// Reads the contract copy by regex: paths sit at 2 spaces, methods at 4 (shape of the published file).
function contractOperations(): string[] {
  const ops: string[] = [];
  let path = '';
  for (const line of readFileSync('contract/openapi.yaml', 'utf8').split(/\r?\n/)) {
    const p = /^ {2}(\/\S*):\s*$/.exec(line);
    if (p) path = p[1];
    const m = /^ {4}(get|post|put|patch|delete):\s*$/.exec(line);
    if (m && path) ops.push(`${m[1].toUpperCase()} ${path.replace(/\{(\w+)\}/g, ':$1')}`);
  }
  return ops;
}

describe('MSW handlers cover the contract', () => {
  const have = handlers.map((h) => {
    const { method, path } = (h as unknown as { info: { method: string; path: string } }).info;
    return `${method} ${path}`;
  });

  it('finds the operations in the contract', () => {
    expect(contractOperations().length).toBeGreaterThan(40);
  });

  it.each(contractOperations())('has a handler for %s', (op) => {
    expect(have).toContain(op);
  });

  it('has no handler outside the contract', () => {
    expect(have.filter((h) => !contractOperations().includes(h))).toEqual([]);
  });
});

describe('mock server behaviour', () => {
  // One test makes many requests with the shared key K; each is a new action, so each gets its own key.
  let seq = 0;
  const send = (
    method: string,
    path: string,
    headers: Record<string, string> = {},
    body?: unknown,
  ) =>
    fetch(new URL(path, globalThis.location.origin), {
      method,
      headers: {
        'Content-Type': 'application/json',
        ...headers,
        ...(headers['Idempotency-Key'] === 'k-1' && { 'Idempotency-Key': 'k-' + ++seq }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  const K = { 'X-CSRFToken': 't', 'Idempotency-Key': 'k-1' };
  const validItem = {
    name: 'N',
    category_id: 1,
    brand_id: 1,
    dynamic_attributes: { model_name: 'M', variant: 'alpha' },
  };

  it.each([
    ['POST', '/api/v1/auth/logout/'],
    ['PUT', '/api/v1/working-branch/'],
    ['PATCH', '/api/v1/branches/2/'],
    ['POST', '/api/v1/auth/login/'],
  ])('rejects %s %s without X-CSRFToken with 403 csrf_failed', async (method, path) => {
    mockSession.loggedIn = true;
    const res = await send(method, path, {}, {});
    expect(res.status).toBe(403);
    expect(await res.json()).toMatchObject({ code: 'csrf_failed' });
  });

  it('accepts an unsafe request that carries the token, and never needs it on GET', async () => {
    mockSession.loggedIn = true;
    expect((await send('POST', '/api/v1/auth/logout/', { 'X-CSRFToken': 't' })).status).toBe(204);
    mockSession.loggedIn = true;
    expect((await send('GET', '/api/v1/auth/me/')).status).toBe(200);
  });

  it('v0.1.2: /me carries home_links, can_assign_multiple_roles and must_pick_branch per role', async () => {
    mockSession.loggedIn = true;
    mockSession.role = 'super_admin';
    const sa = await (await send('GET', '/api/v1/auth/me/')).json();
    expect(sa.home_links.map((l: { label: string }) => l.label)).toEqual([
      'Activity',
      'Shortfalls',
      'Sell',
      'Find',
      'Receive',
      'Sales',
    ]);
    expect(sa).toMatchObject({ can_assign_multiple_roles: true, must_pick_branch: false });
    mockSession.role = 'branch_admin';
    const ba = await (await send('GET', '/api/v1/auth/me/')).json();
    expect(ba.home_links.map((l: { label: string }) => l.label)).toEqual([
      'Activity',
      'Shortfalls',
      'Sales',
    ]);
    expect(ba.can_assign_multiple_roles).toBe(false);
    mockSession.role = 'front_staff';
    mockSession.workingBranch = null;
    expect((await (await send('GET', '/api/v1/auth/me/')).json()).must_pick_branch).toBe(true);
  });

  it('v0.1.2: ?branch= filters branches, users and the dashboard; Front Staff gets 403 on the dashboard', async () => {
    mockSession.loggedIn = true;
    mockSession.role = 'super_admin';
    expect((await (await send('GET', '/api/v1/branches/?branch=3')).json()).results).toHaveLength(
      1,
    );
    const users = (await (await send('GET', '/api/v1/users/?branch=2')).json()).results;
    expect(users.map((u: { id: number }) => u.id)).toEqual([2]);
    expect((await (await send('GET', '/api/v1/dashboard/?branch=3')).json()).location.id).toBe(3);
    expect((await (await send('GET', '/api/v1/dashboard/')).json()).location).toBeNull();
    mockSession.role = 'front_staff';
    expect((await send('GET', '/api/v1/dashboard/')).status).toBe(403);
  });

  it('v0.1.2: a wrong-too-often current password answers 429 with Retry-After', async () => {
    mockSession.loggedIn = true;
    const res = await send(
      'POST',
      '/api/v1/auth/password/',
      { 'X-CSRFToken': 't' },
      { current_password: 'locked', new_password: 'a-long-new-password' },
    );
    expect(res.status).toBe(429);
    expect(res.headers.get('Retry-After')).toBe('900');
  });

  it('does not copy unknown request fields into responses', async () => {
    mockSession.loggedIn = true;
    const res = await send('PATCH', '/api/v1/items/1/', K, {
      name: 'Renamed',
      average_cost: '1.00',
      is_superuser: true,
      id: 99,
    });
    const row = await res.json();
    expect(row).toMatchObject({ id: 1, name: 'Renamed', average_cost: '900.00' });
    expect(row).not.toHaveProperty('is_superuser');
  });

  // Every state-changing operation of the contract except login, logout and password change.
  const keyed: [string, string, unknown?][] = [
    ['PUT', '/api/v1/working-branch/', { branch_id: 2 }],
    ['POST', '/api/v1/branches/', { code: 'X', name: 'X', branch_type: 'branch' }],
    ['PATCH', '/api/v1/branches/2/', {}],
    ['POST', '/api/v1/branches/3/deactivate/'],
    ['POST', '/api/v1/branches/3/activate/'],
    ['POST', '/api/v1/users/', { full_name: 'N', roles: ['branch_admin'] }],
    ['PATCH', '/api/v1/users/2/', {}],
    ['POST', '/api/v1/users/2/reset-password/'],
    ['POST', '/api/v1/users/2/status/', { status: 'suspended' }],
    ['PUT', '/api/v1/users/2/permissions/', { permissions: [] }],
    ['POST', '/api/v1/categories/', { internal_key: 'zz', name: 'ZZ' }],
    ['PATCH', '/api/v1/categories/1/', { name: 'Category Ones' }],
    ['POST', '/api/v1/categories/reorder/', { ids: [1, 2, 3] }],
    [
      'POST',
      '/api/v1/categories/1/attributes/',
      { internal_key: 'zz', name: 'ZZ', data_type: 'text' },
    ],
    ['PATCH', '/api/v1/categories/1/attributes/1/', { name: 'Kind' }],
    ['POST', '/api/v1/categories/3/attributes/reorder/', { ids: [14, 15, 16, 17, 18] }],
    ['POST', '/api/v1/brands/', { name: 'Z' }],
    ['PATCH', '/api/v1/brands/1/', {}],
    ['POST', '/api/v1/items/', validItem],
    ['PATCH', '/api/v1/items/1/', {}],
    ['POST', '/api/v1/items/2/status/', { status: 'active' }],
    ['PUT', '/api/v1/items/1/image/'],
    [
      'POST',
      '/api/v1/goods-receipts/',
      { supplier_name: 'S', lines: [{ item_id: 1, quantity: 1, unit_cost: '1.00' }] },
    ],
    ['POST', '/api/v1/dispatches/', { destination_id: 2, lines: [{ item_id: 1, quantity: 1 }] }],
    ['POST', '/api/v1/dispatches/1/receive/', { decision: 'reject', reason: 'Wrong goods' }],
  ];
  it.each(keyed)(
    '%s %s needs an Idempotency-Key (400 without, not 400 with)',
    async (m, path, body) => {
      mockSession.loggedIn = true;
      const without = await send(m, path, { 'X-CSRFToken': 't' }, body);
      expect(without.status).toBe(400);
      expect((await without.json()).errors[0].message).toMatch(/Idempotency-Key/);
      const withKey = await send(m, path, K, body);
      expect(withKey.status).toBeLessThan(400);
    },
  );

  it.each([
    ['POST', '/api/v1/auth/logout/'],
    ['POST', '/api/v1/auth/password/'],
    ['POST', '/api/v1/auth/login/'],
  ])('%s %s works without an Idempotency-Key', async (m, path) => {
    mockSession.loggedIn = true;
    const res = await send(
      m,
      path,
      { 'X-CSRFToken': 't' },
      { login_id: 'SA-0001', password: 'x', new_password: 'long-enough-1' },
    );
    expect(res.status).toBeLessThan(400);
  });

  it('base items and stock carry no cost for any role', async () => {
    mockSession.loggedIn = true;
    for (const role of ['super_admin', 'branch_admin', 'front_staff'] as const) {
      mockSession.role = role;
      const items = await (await send('GET', '/api/v1/items/')).json();
      const stock = await (await send('GET', '/api/v1/stock/')).json();
      const one = await (await send('GET', '/api/v1/items/1/')).json();
      expect(items.results.length).toBeGreaterThan(0);
      expect(stock.results.length).toBeGreaterThan(0);
      for (const row of [...items.results, ...stock.results, one]) {
        expect(row).not.toHaveProperty('average_cost');
      }
      const me = await (await send('GET', '/api/v1/auth/me/')).json();
      expect(me.active_role).toBe(role);
    }
  });

  it.each(['branch_admin', 'front_staff'] as const)(
    '%s gets 403 on every costed endpoint',
    async (role) => {
      mockSession.loggedIn = true;
      mockSession.role = role;
      for (const path of [
        '/api/v1/costed-items/',
        '/api/v1/costed-items/1/',
        '/api/v1/costed-stock/',
      ]) {
        const res = await send('GET', path);
        expect(res.status).toBe(403);
        expect(await res.json()).toMatchObject({ code: 'forbidden' });
      }
    },
  );

  it('super admin gets cost from the costed endpoints (null before the first receipt)', async () => {
    mockSession.loggedIn = true;
    const items = await (await send('GET', '/api/v1/costed-items/')).json();
    expect(items.results.map((r: { average_cost: unknown }) => r.average_cost)).toEqual([
      '900.00',
      null,
    ]);
    const one = await (await send('GET', '/api/v1/costed-items/1/')).json();
    expect(one.average_cost).toBe('900.00');
    expect((await send('GET', '/api/v1/costed-items/99/')).status).toBe(404);
    const stock = await (await send('GET', '/api/v1/costed-stock/')).json();
    expect(stock.results[0].average_cost).toBe('900.00');
  });

  it('costed endpoints are 401 when logged out', async () => {
    expect((await send('GET', '/api/v1/costed-stock/')).status).toBe(401);
  });

  it.each([
    ['branch_admin', 403],
    ['warehouse_admin', 403],
    ['super_admin', 200],
    ['front_staff', 200],
  ] as const)('GET working-branch for %s is %i', async (role, status) => {
    mockSession.loggedIn = true;
    mockSession.role = role;
    expect((await send('GET', '/api/v1/working-branch/')).status).toBe(status);
  });

  it('PUT working-branch is 403 for a fixed location and is remembered for front staff', async () => {
    mockSession.loggedIn = true;
    mockSession.role = 'warehouse_admin';
    expect((await send('PUT', '/api/v1/working-branch/', K, { branch_id: 2 })).status).toBe(403);
    mockSession.role = 'front_staff';
    const res = await send('PUT', '/api/v1/working-branch/', K, { branch_id: 3 });
    expect((await res.json()).working_branch.id).toBe(3);
    const got = await (await send('GET', '/api/v1/working-branch/')).json();
    expect(got.working_branch.id).toBe(3);
  });

  it('GET users filters on q and status', async () => {
    mockSession.loggedIn = true;
    const q = await (await send('GET', '/api/v1/users/?q=kofi')).json();
    expect(q.results.map((u: { login_id: string }) => u.login_id)).toEqual(['USR-0002']);
    const s = await (await send('GET', '/api/v1/users/?status=pending_activation')).json();
    expect(s.results.map((u: { login_id: string }) => u.login_id)).toEqual(['USR-0004']);
  });

  it('item and dispatch status codes are snake_case', async () => {
    mockSession.loggedIn = true;
    const items = await (await send('GET', '/api/v1/items/')).json();
    expect(items.results.map((r: { status: string }) => r.status)).toEqual(['active', 'draft']);
    const d = await (await send('GET', '/api/v1/dispatches/1/')).json();
    expect(d.status).toBe('in_transit');
    const received = await (
      await send('POST', '/api/v1/dispatches/1/receive/', K, {
        decision: 'approve_partial',
        note: 'Short',
        lines: [
          { line_id: 1, qty_received: 1, qty_accepted: 1 },
          { line_id: 2, qty_received: 5, qty_accepted: 5 },
        ],
      })
    ).json();
    expect(received.status).toBe('partially_received');
  });

  describe('items and stock (F4)', () => {
    it('create answers 400 per missing field, 201 Draft with a new SKU, and warns on a near-duplicate', async () => {
      mockSession.loggedIn = true;
      const bad = await send('POST', '/api/v1/items/', K, { name: 'X' });
      expect(bad.status).toBe(400);
      expect((await bad.json()).errors.map((e: { field: string }) => e.field)).toEqual([
        'category_id',
        'brand_id',
      ]);
      const made = await send('POST', '/api/v1/items/', K, validItem);
      const row = await made.json();
      expect(made.status).toBe(201);
      expect(row).toMatchObject({ id: 3, sku: 'SKU-000003', status: 'draft', warnings: [] });
      const twin = await (
        await send('POST', '/api/v1/items/', K, {
          ...validItem,
          name: 'item one',
          dynamic_attributes: { model_name: 'M-100' },
        })
      ).json();
      expect(twin.warnings[0]).toMatchObject({ code: 'duplicate_name_model', item_id: 1 });
      const list = await (await send('GET', '/api/v1/items/')).json();
      expect(list.count).toBe(4);
    });

    it('status moves: draft to active, active to discontinued, anything else 409', async () => {
      mockSession.loggedIn = true;
      expect((await send('POST', '/api/v1/items/1/status/', K, { status: 'active' })).status).toBe(
        409,
      );
      expect(
        (await send('POST', '/api/v1/items/2/status/', K, { status: 'discontinued' })).status,
      ).toBe(409);
      expect((await send('POST', '/api/v1/items/2/status/', K, { status: 'draft' })).status).toBe(
        400,
      );
      const on = await (
        await send('POST', '/api/v1/items/2/status/', K, { status: 'active' })
      ).json();
      expect(on.status).toBe('active');
      const off = await (
        await send('POST', '/api/v1/items/2/status/', K, { status: 'discontinued' })
      ).json();
      expect(off.status).toBe('discontinued');
    });

    it('list filters on q, status, category and brand and pages with the envelope', async () => {
      mockSession.loggedIn = true;
      const ids = async (qs: string) =>
        (await (await send('GET', `/api/v1/items/${qs}`)).json()).results.map(
          (r: { id: number }) => r.id,
        );
      expect(await ids('?q=item two')).toEqual([2]);
      expect(await ids('?status=active')).toEqual([1]);
      expect(await ids('?category_id=3')).toEqual([2]);
      expect(await ids('?brand_id=1')).toEqual([1]);
      const p2 = await (await send('GET', '/api/v1/items/?page_size=1&page=2')).json();
      expect(p2).toMatchObject({ count: 2, page: 2, next: null, previous: '?page=1' });
      expect(p2.results.map((r: { id: number }) => r.id)).toEqual([2]);
    });

    it('the legacy field definitions answer an empty list (the attributes replace them)', async () => {
      mockSession.loggedIn = true;
      expect(
        await (await send('GET', '/api/v1/item-field-definitions/?category_id=1')).json(),
      ).toEqual([]);
      expect((await send('GET', '/api/v1/item-field-definitions/')).status).toBe(400);
    });

    it('stock: Branch Admin and Front Staff see only their branch; another location is 403', async () => {
      mockSession.loggedIn = true;
      mockSession.role = 'branch_admin';
      const own = await (await send('GET', '/api/v1/stock/')).json();
      expect(new Set(own.results.map((r: { location_id: number }) => r.location_id))).toEqual(
        new Set([2]),
      );
      expect((await send('GET', '/api/v1/stock/?location_id=3')).status).toBe(403);
      expect((await send('GET', '/api/v1/stock/?location_id=2')).status).toBe(200);
      mockSession.role = 'super_admin';
      const all = await (await send('GET', '/api/v1/stock/')).json();
      expect(all.count).toBe(3);
      expect((await (await send('GET', '/api/v1/stock/?q=nothing')).json()).count).toBe(0);
    });
  });

  describe('brands', () => {
    it('lists active and deactivated brands', async () => {
      mockSession.loggedIn = true;
      const brands = await (await send('GET', '/api/v1/brands/')).json();
      expect(brands.map((b: { is_active: boolean }) => b.is_active)).toEqual([true, true, false]);
    });

    it('creates an active brand, and rejects blank or duplicate names with 400', async () => {
      mockSession.loggedIn = true;
      const ok = await send('POST', '/api/v1/brands/', K, { name: 'Brand D' });
      expect(ok.status).toBe(201);
      expect(await ok.json()).toMatchObject({ name: 'Brand D', is_active: true });
      for (const name of ['', 'brand a']) {
        const bad = await send('POST', '/api/v1/brands/', K, { name });
        expect(bad.status).toBe(400);
        expect((await bad.json()).errors[0].field).toBe('name');
      }
    });

    it('renames, deactivates and reactivates; 404 for an unknown brand', async () => {
      mockSession.loggedIn = true;
      const off = await (await send('PATCH', '/api/v1/brands/1/', K, { is_active: false })).json();
      expect(off).toEqual({ id: 1, name: 'Brand A', is_active: false });
      const on = await (await send('PATCH', '/api/v1/brands/3/', K, { is_active: true })).json();
      expect(on).toEqual({ id: 3, name: 'Brand C', is_active: true });
      const renamed = await (
        await send('PATCH', '/api/v1/brands/1/', K, { name: 'Brand A Inc' })
      ).json();
      expect(renamed.name).toBe('Brand A Inc');
      expect((await send('PATCH', '/api/v1/brands/1/', K, { name: 'Brand B' })).status).toBe(400);
      expect((await send('PATCH', '/api/v1/brands/99/', K, {})).status).toBe(404);
    });

    it.each(['branch_admin', 'front_staff'] as const)(
      '%s cannot write brands (403)',
      async (role) => {
        mockSession.loggedIn = true;
        mockSession.role = role;
        expect((await send('POST', '/api/v1/brands/', K, { name: 'Q' })).status).toBe(403);
        expect((await send('PATCH', '/api/v1/brands/1/', K, {})).status).toBe(403);
      },
    );

    it('a deactivated brand cannot be chosen for a new item or an edit (400), an active one can', async () => {
      mockSession.loggedIn = true;
      for (const [m, path] of [
        ['POST', '/api/v1/items/'],
        ['PATCH', '/api/v1/items/1/'],
      ]) {
        const bad = await send(m, path, K, { ...validItem, brand_id: 3 });
        expect(bad.status).toBe(400);
        expect((await bad.json()).errors[0].field).toBe('brand_id');
        expect((await send(m, path, K, { ...validItem, brand_id: 2 })).status).toBeLessThan(400);
      }
    });
  });

  describe('user status', () => {
    it('a user created by a Super Admin starts as pending_activation', async () => {
      mockSession.loggedIn = true;
      const u = await (
        await send('POST', '/api/v1/users/', K, { full_name: 'New Person', roles: ['front_staff'] })
      ).json();
      expect(u.status).toBe('pending_activation');
      expect(u.one_time_password).toBeTruthy();
    });

    it('the status endpoint never sets pending_activation (400) and accepts the three real targets', async () => {
      mockSession.loggedIn = true;
      for (const status of ['pending_activation', 'bogus']) {
        const res = await send('POST', '/api/v1/users/2/status/', K, { status });
        expect(res.status).toBe(400);
        expect((await res.json()).errors[0].field).toBe('status');
      }
      for (const status of ['active', 'suspended', 'deactivated']) {
        const res = await send('POST', '/api/v1/users/2/status/', K, { status });
        expect((await res.json()).status).toBe(status);
      }
    });
  });

  it('login picks the session role from the login ID', async () => {
    const res = await send(
      'POST',
      '/api/v1/auth/login/',
      { 'X-CSRFToken': 't' },
      {
        login_id: 'USR-0003',
        password: 'x',
      },
    );
    expect((await res.json()).active_role).toBe('front_staff');
    expect((await send('GET', '/api/v1/costed-items/')).status).toBe(403);
  });
});

describe('categories and attributes (contract 0.9.0)', () => {
  let n = 0;
  const call = (m: string, path: string, body?: unknown, key = 'cat-' + ++n) =>
    fetch(new URL(path, globalThis.location.origin), {
      method: m,
      headers: { 'X-CSRFToken': 't', 'Idempotency-Key': key, 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  const login = (role: typeof mockSession.role = 'super_admin') => {
    mockSession.loggedIn = true;
    mockSession.role = role;
  };
  const errorFields = async (res: Response) =>
    ((await res.json()).errors as { field: string | null }[]).map((e) => e.field);

  it('GET /categories/ and /item-categories/ give the Category shape with attributes', async () => {
    login('branch_admin');
    for (const path of ['/api/v1/categories/', '/api/v1/item-categories/']) {
      const list = await (await call('GET', path)).json();
      expect(list.map((c: { internal_key: string }) => c.internal_key)).toEqual([
        'category-one',
        'category-two',
        'category-three',
      ]);
      expect(list[0]).toMatchObject({ is_active: true, display_order: 1 });
      expect(list[0]).not.toHaveProperty('subtypes');
      expect(list[0].attributes[0]).toHaveProperty('data_type');
    }
    expect((await call('GET', '/api/v1/categories/1/')).status).toBe(200);
    expect((await call('GET', '/api/v1/categories/99/')).status).toBe(404);
    expect((await (await call('GET', '/api/v1/categories/3/attributes/')).json()).length).toBe(5);
  });

  it('writes are 403 without items.manage', async () => {
    login('front_staff');
    expect(
      (await call('POST', '/api/v1/categories/', { internal_key: 'zz', name: 'ZZ' })).status,
    ).toBe(403);
    expect((await call('PATCH', '/api/v1/categories/1/', { name: 'ZZ' })).status).toBe(403);
    expect((await call('POST', '/api/v1/categories/reorder/', { ids: [1, 2, 3] })).status).toBe(
      403,
    );
    expect(
      (
        await call('POST', '/api/v1/categories/1/attributes/', {
          internal_key: 'zz',
          name: 'Z',
          data_type: 'text',
        })
      ).status,
    ).toBe(403);
  });

  it('create: 400 per bad field, 409 for a duplicate name or key (with the field named), 201 and it persists', async () => {
    login();
    const bad = await call('POST', '/api/v1/categories/', { internal_key: 'Bad Key', name: '' });
    expect(bad.status).toBe(400);
    expect(await errorFields(bad)).toEqual(['internal_key', 'name']);
    const dupName = await call('POST', '/api/v1/categories/', {
      internal_key: 'new-one',
      name: 'category one',
    });
    expect(dupName.status).toBe(409);
    expect(await dupName.json()).toMatchObject({ code: 'conflict', errors: [{ field: 'name' }] });
    const dupKey = await call('POST', '/api/v1/categories/', {
      internal_key: 'category-one',
      name: 'Other',
    });
    expect(dupKey.status).toBe(409);
    expect((await dupKey.json()).errors[0].field).toBe('internal_key');
    const made = await call('POST', '/api/v1/categories/', {
      internal_key: 'tablet',
      name: 'Tablet',
    });
    expect(made.status).toBe(201);
    expect(await made.json()).toMatchObject({
      internal_key: 'tablet',
      is_active: true,
      display_order: 4,
      attributes: [],
    });
    expect((await (await call('GET', '/api/v1/categories/')).json()).length).toBe(4);
  });

  it('patch: renames and deactivates; 400 for an empty body or internal_key; 409 for a duplicate name; 404', async () => {
    login();
    expect((await call('PATCH', '/api/v1/categories/3/', {})).status).toBe(400);
    expect((await call('PATCH', '/api/v1/categories/3/', { internal_key: 'x' })).status).toBe(400);
    const clash = await call('PATCH', '/api/v1/categories/3/', { name: 'CATEGORY TWO' });
    expect(clash.status).toBe(409);
    expect((await clash.json()).errors[0].field).toBe('name');
    expect((await call('PATCH', '/api/v1/categories/99/', { name: 'X' })).status).toBe(404);
    const off = await (await call('PATCH', '/api/v1/categories/3/', { is_active: false })).json();
    expect(off).toMatchObject({ name: 'Category Three', is_active: false });
    const renamed = await (
      await call('PATCH', '/api/v1/categories/3/', { name: 'Peripheral' })
    ).json();
    expect(renamed).toMatchObject({
      name: 'Peripheral',
      is_active: false,
      internal_key: 'category-three',
    });
  });

  it('reorder: needs every id exactly once (400), then sets display_order', async () => {
    login();
    expect((await call('POST', '/api/v1/categories/reorder/', { ids: [1, 2] })).status).toBe(400);
    expect((await call('POST', '/api/v1/categories/reorder/', { ids: [1, 1, 2] })).status).toBe(
      400,
    );
    const list = await (
      await call('POST', '/api/v1/categories/reorder/', { ids: [3, 1, 2] })
    ).json();
    expect(list.map((c: { id: number; display_order: number }) => [c.id, c.display_order])).toEqual(
      [
        [3, 1],
        [1, 2],
        [2, 3],
      ],
    );
    expect(
      (await (await call('GET', '/api/v1/categories/')).json()).map((c: { id: number }) => c.id),
    ).toEqual([3, 1, 2]);
  });

  it('a repeated Idempotency-Key with the same body replays the first answer; another body is 409', async () => {
    login();
    const first = await call(
      'POST',
      '/api/v1/categories/',
      { internal_key: 'tablet', name: 'Tablet' },
      'same',
    );
    const again = await call(
      'POST',
      '/api/v1/categories/',
      { internal_key: 'tablet', name: 'Tablet' },
      'same',
    );
    expect(first.status).toBe(201);
    expect(again.status).toBe(201);
    expect((await (await call('GET', '/api/v1/categories/')).json()).length).toBe(4);
    const other = await call(
      'POST',
      '/api/v1/categories/',
      { internal_key: 'other', name: 'Other' },
      'same',
    );
    expect(other.status).toBe(409);
    expect(await other.json()).toMatchObject({ code: 'idempotency_conflict' });
  });

  it('attribute create: validates key, name, type and options; 409 for a duplicate key in the category; persists', async () => {
    login();
    const bad = await call('POST', '/api/v1/categories/1/attributes/', {
      internal_key: '1x',
      name: '',
      data_type: 'blob',
    });
    expect(bad.status).toBe(400);
    expect(await errorFields(bad)).toEqual(['internal_key', 'name', 'data_type']);
    const noOptions = await call('POST', '/api/v1/categories/1/attributes/', {
      internal_key: 'colour',
      name: 'Colour',
      data_type: 'select',
    });
    expect(await errorFields(noOptions)).toEqual(['options']);
    const dup = await call('POST', '/api/v1/categories/1/attributes/', {
      internal_key: 'size_cm',
      name: 'RAM',
      data_type: 'number',
    });
    expect(dup.status).toBe(409);
    expect((await dup.json()).errors[0].field).toBe('internal_key');
    const made = await call('POST', '/api/v1/categories/1/attributes/', {
      internal_key: 'colour',
      name: 'Colour',
      data_type: 'select',
      options: ['Black', 'Silver'],
      required: true,
    });
    expect(made.status).toBe(201);
    expect(await made.json()).toMatchObject({
      options: ['Black', 'Silver'],
      required: true,
      is_active: true,
      display_order: 11,
    });
    // the same key is fine in another category
    expect(
      (
        await call('POST', '/api/v1/categories/2/attributes/', {
          internal_key: 'colour',
          name: 'Colour',
          data_type: 'text',
        })
      ).status,
    ).toBe(201);
    expect(
      (await (await call('GET', '/api/v1/categories/1/attributes/')).json()).at(-1).internal_key,
    ).toBe('colour');
  });

  it('attribute patch: name, options, required, is_active; 400 for key, data_type or an empty body; 404', async () => {
    login();
    const path = '/api/v1/categories/3/attributes/16/'; // Type (select)
    expect((await call('PATCH', path, {})).status).toBe(400);
    expect(
      await errorFields(await call('PATCH', path, { internal_key: 'x', data_type: 'text' })),
    ).toEqual(['internal_key', 'data_type']);
    expect((await call('PATCH', '/api/v1/categories/3/attributes/1/', { name: 'X' })).status).toBe(
      404,
    );
    const ok = await (
      await call('PATCH', path, { name: 'Kind', options: ['A', 'B'], required: true })
    ).json();
    expect(ok).toMatchObject({
      name: 'Kind',
      options: ['A', 'B'],
      required: true,
      internal_key: 'subtype',
      data_type: 'select',
    });
    expect((await (await call('PATCH', path, { is_active: false })).json()).is_active).toBe(false);
  });

  it('attribute reorder: every id once, scoped to the category', async () => {
    login();
    expect(
      (await call('POST', '/api/v1/categories/3/attributes/reorder/', { ids: [14, 15] })).status,
    ).toBe(400);
    expect(
      (await call('POST', '/api/v1/categories/3/attributes/reorder/', { ids: [1, 2, 3, 4, 5] }))
        .status,
    ).toBe(400);
    const list = await (
      await call('POST', '/api/v1/categories/3/attributes/reorder/', { ids: [18, 17, 16, 15, 14] })
    ).json();
    expect(
      list.map((a: { id: number; display_order: number }) => [a.id, a.display_order])[0],
    ).toEqual([18, 1]);
  });

  describe('items follow the category attributes', () => {
    const item = (over: object) => ({ name: 'N', category_id: 1, brand_id: 1, ...over });
    it('create: unknown, deactivated or mistyped attribute values are 400 on dynamic_attributes.<key>; inactive category is 400', async () => {
      login();
      const bad = await call(
        'POST',
        '/api/v1/items/',
        item({
          dynamic_attributes: {
            nope: 1,
            size_cm: 'lots',
            grade: 'Z',
            fragile: 'yes',
            tags: ['Red', 'Red'],
            weight_kg: 15.6,
          },
        }),
      );
      expect(bad.status).toBe(400);
      expect(await errorFields(bad)).toEqual([
        'dynamic_attributes.nope',
        'dynamic_attributes.size_cm',
        'dynamic_attributes.grade',
        'dynamic_attributes.fragile',
        'dynamic_attributes.tags',
        'dynamic_attributes.weight_kg',
      ]);
      await call('PATCH', '/api/v1/categories/1/attributes/5/', { is_active: false }); // grade
      const off = await call(
        'POST',
        '/api/v1/items/',
        item({ dynamic_attributes: { grade: 'A' } }),
      );
      expect(await errorFields(off)).toEqual(['dynamic_attributes.grade']);
      await call('PATCH', '/api/v1/categories/3/', { is_active: false });
      const inactive = await call('POST', '/api/v1/items/', item({ category_id: 3 }));
      expect(await errorFields(inactive)).toEqual(['category_id']);
    });

    it('create drops empty values and keeps typed ones; the answer carries dynamic_attributes', async () => {
      login();
      const made = await call(
        'POST',
        '/api/v1/items/',
        item({
          dynamic_attributes: {
            model_name: 'X1',
            mpn: '',
            tags: [],
            size_cm: 8,
            weight_kg: '15.6',
            fragile: true,
            ports2: undefined,
          },
        }),
      );
      // ports2 is not an attribute, but undefined is dropped by JSON; the rest is stored
      expect(made.status).toBe(201);
      expect((await made.json()).dynamic_attributes).toEqual({
        model_name: 'X1',
        size_cm: 8,
        weight_kg: '15.6',
        fragile: true,
      });
    });

    it('PATCH replaces dynamic_attributes; a category change clears them; values of a deactivated attribute are kept', async () => {
      login();
      await call('PATCH', '/api/v1/categories/1/attributes/5/', { is_active: false }); // grade, stored 'A'
      const replaced = await (
        await call('PATCH', '/api/v1/items/1/', {
          dynamic_attributes: { model_name: 'New', size_cm: 16 },
        })
      ).json();
      expect(replaced.dynamic_attributes).toEqual({ grade: 'A', model_name: 'New', size_cm: 16 });
      const row = await (await call('PATCH', '/api/v1/items/1/', { name: 'Same' })).json();
      expect(row.dynamic_attributes).toEqual({ grade: 'A', model_name: 'New', size_cm: 16 });
      const moved = await (await call('PATCH', '/api/v1/items/1/', { category_id: 2 })).json();
      expect(moved.dynamic_attributes).toEqual({});
    });

    it('activating a Draft is 400 on each missing required attribute, 200 once they are set', async () => {
      login();
      const made = await (await call('POST', '/api/v1/items/', item({}))).json();
      const refused = await call('POST', `/api/v1/items/${made.id}/status/`, { status: 'active' });
      expect(refused.status).toBe(400);
      expect(await errorFields(refused)).toEqual([
        'dynamic_attributes.model_name',
        'dynamic_attributes.variant',
        'dynamic_attributes.size_cm',
      ]);
      await call('PATCH', `/api/v1/items/${made.id}/`, {
        dynamic_attributes: { model_name: 'M', variant: 'alpha', size_cm: 8 },
      });
      const ok = await call('POST', `/api/v1/items/${made.id}/status/`, { status: 'active' });
      expect(ok.status).toBe(200);
    });

    it('list search is name, SKU or brand; there is no condition filter', async () => {
      login();
      const ids = async (qs: string) =>
        (await (await call('GET', `/api/v1/items/${qs}`)).json()).results.map(
          (r: { id: number }) => r.id,
        );
      expect(await ids('?q=brand b')).toEqual([2]);
      expect(await ids('?q=item one')).toEqual([1]);
      expect(await ids('?condition=new')).toEqual([1, 2]);
    });
  });
});

describe('FIX-30 selling_price needs prices.manage (403 permission_denied)', () => {
  const body = {
    name: 'N',
    category_id: 1,
    brand_id: 1,
    selling_price: '10.00',
  };
  let calls = 0;
  const call = (m: string, path: string, b: object) =>
    fetch(new URL(path, globalThis.location.origin), {
      method: m,
      headers: {
        'X-CSRFToken': 't',
        'Idempotency-Key': 'p-' + ++calls,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(b),
    });
  it('POST and PATCH with a price are 403 without the permission, fine with it or without a price', async () => {
    mockSession.loggedIn = true;
    mockSession.role = 'branch_admin';
    const noPrice = { ...body, selling_price: undefined };
    for (const [m, p] of [
      ['POST', '/api/v1/items/'],
      ['PATCH', '/api/v1/items/1/'],
    ]) {
      const res = await call(m, p, body);
      expect(res.status).toBe(403);
      expect((await res.json()).code).toBe('permission_denied');
      expect((await call(m, p, noPrice)).status).toBeLessThan(400);
    }
    mockSession.role = 'super_admin';
    expect((await call('POST', '/api/v1/items/', body)).status).toBe(201);
  });
});

describe('branch type and audit log mocks (contract 0.6.0)', () => {
  let n = 0;
  const api = (method: string, path: string, body?: object) =>
    fetch(new URL(path, globalThis.location.origin), {
      method,
      headers: {
        'X-CSRFToken': 't',
        'Idempotency-Key': 'bt-' + ++n,
        'Content-Type': 'application/json',
      },
      body: body ? JSON.stringify(body) : undefined,
    });
  const signIn = (role: typeof mockSession.role = 'super_admin') => {
    mockSession.loggedIn = true;
    mockSession.role = role;
  };

  it('lists branch_type and filters on it', async () => {
    signIn();
    const all = await (await api('GET', '/api/v1/branches/')).json();
    expect(
      all.results.every((b: { branch_type: string; kind: string }) => b.branch_type === b.kind),
    ).toBe(true);
    const wh = await (await api('GET', '/api/v1/branches/?branch_type=warehouse')).json();
    expect(wh.results.map((b: { code: string }) => b.code)).toEqual(['WH']);
  });

  it('creates a branch of either type; branch_type is required (400 when missing or unknown)', async () => {
    signIn();
    const made = await api('POST', '/api/v1/branches/', {
      code: 'TMA',
      name: 'Tema',
      branch_type: 'branch',
    });
    expect(made.status).toBe(201);
    expect((await made.json()).branch_type).toBe('branch');
    const second = await api('POST', '/api/v1/branches/', {
      code: 'W2',
      name: 'Second',
      branch_type: 'warehouse',
    });
    expect(second.status).toBe(201);
    expect((await second.json()).kind).toBe('warehouse');
    for (const body of [
      { code: 'X', name: 'X' },
      { code: 'X', name: 'X', branch_type: 'shop' },
    ]) {
      const bad = await api('POST', '/api/v1/branches/', body);
      expect(bad.status).toBe(400);
      expect((await bad.json()).errors[0].field).toBe('branch_type');
    }
  });

  it('edit: a branch may become a warehouse; a used warehouse cannot become a branch', async () => {
    signIn();
    expect((await api('PATCH', '/api/v1/branches/2/', { branch_type: 'warehouse' })).status).toBe(
      200,
    );
    // Branch 2 holds stock now, so it is "in use" like warehouse 1.
    expect((await api('PATCH', '/api/v1/branches/2/', { branch_type: 'branch' })).status).toBe(400);
    expect((await api('PATCH', '/api/v1/branches/1/', { branch_type: 'branch' })).status).toBe(400);
    expect((await api('PATCH', '/api/v1/branches/1/', { branch_type: 'warehouse' })).status).toBe(
      200,
    );
    expect((await api('PATCH', '/api/v1/branches/1/', { branch_type: 'x' })).status).toBe(400);
  });

  it('activity log: search, target_type, ordering and paging', async () => {
    signIn();
    const get = async (q: string) => (await api('GET', `/api/v1/activity-log/${q}`)).json();
    const first = await get('?page_size=2');
    expect(first.count).toBe(6);
    expect(first.results).toHaveLength(2);
    expect(first.next).not.toBeNull();
    expect((await get('?search=trf-000001')).count).toBe(1);
    expect((await get('?target_type=sale')).count).toBe(1);
    const asc = await get('?ordering=action');
    expect(asc.results[0].action).toBe('dispatch_created');
    expect((await api('GET', '/api/v1/activity-log/?ordering=bogus')).status).toBe(400);
  });

  it('activity export is CSV, honours filters, is scoped, and is 403 for Front Staff', async () => {
    signIn();
    const res = await api('GET', '/api/v1/activity-log/export/?target_type=dispatch');
    expect(res.headers.get('Content-Type')).toContain('text/csv');
    expect(res.headers.get('X-Export-Truncated')).toBe('false');
    const lines = (await res.text()).split('\n');
    expect(lines[0]).toMatch(/^occurred_at,user_login_id/);
    expect(lines).toHaveLength(4);
    signIn('front_staff');
    expect((await api('GET', '/api/v1/activity-log/export/')).status).toBe(403);
  });
});
