import { describe, expect, it } from 'vitest';
import { mockSession, mockStore } from './handlers';
import type { MockRole } from './data';

let seq = 0;
const send = (method: string, path: string, body?: unknown, key: string | null = 'new') =>
  fetch(new URL(path, globalThis.location.origin), {
    method,
    headers: {
      'Content-Type': 'application/json',
      'X-CSRFToken': 't',
      ...(key && { 'Idempotency-Key': key === 'new' ? `v-${++seq}` : key }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
const get = (path: string) => fetch(new URL(path, globalThis.location.origin));
const as = (role: MockRole) => {
  mockSession.loggedIn = true;
  mockSession.role = role;
};
const job = {
  customer_id: 1,
  service_type_id: 1,
  device_description: 'Acer Aspire',
  fault_reported: 'Cracked screen',
};

describe('services mock follows the contract (FSV1.1)', () => {
  it('answers the settings even while the flag is off; every other operation is 404', async () => {
    as('super_admin');
    mockStore.services.enabled = false;
    const s = await get('/api/v1/service-settings/');
    expect(s.status).toBe(200);
    expect((await s.json()).enabled).toBe(false);
    for (const path of [
      '/api/v1/service-customers/',
      '/api/v1/service-customers/1/',
      '/api/v1/service-types/',
      '/api/v1/service-types/1/',
      '/api/v1/service-jobs/',
      '/api/v1/service-jobs/1/',
    ]) {
      const r = await get(path);
      expect(r.status, path).toBe(404);
      expect((await r.json()).code).toBe('not_found');
    }
    expect((await send('POST', '/api/v1/service-jobs/', job)).status).toBe(404);
    expect((await send('PATCH', '/api/v1/service-settings/', { tax_enabled: true })).status).toBe(
      404,
    );
  });

  it('refuses a role without services.view and a signed-out caller', async () => {
    expect((await get('/api/v1/service-settings/')).status).toBe(401);
    as('central_warehouse');
    expect((await get('/api/v1/service-settings/')).status).toBe(403);
    expect((await get('/api/v1/service-jobs/')).status).toBe(403);
  });

  it('settings: only a holder of services.settings.manage may change them', async () => {
    as('branch_admin');
    expect((await send('PATCH', '/api/v1/service-settings/', { tax_enabled: true })).status).toBe(
      403,
    );
    as('super_admin');
    expect((await send('PATCH', '/api/v1/service-settings/', {})).status).toBe(400);
    const ok = await send('PATCH', '/api/v1/service-settings/', { tolerance_percent: '12.00' });
    expect(ok.status).toBe(200);
    expect((await ok.json()).tolerance_percent).toBe('12.00');
  });

  it('customers: scope, duplicate phone, use_existing and archive rules', async () => {
    as('front_staff');
    const list = await (await get('/api/v1/service-customers/')).json();
    expect(list.results.map((c: { name: string }) => c.name)).toEqual([
      'Akua Serwaa',
      'Kojo Annan',
    ]);
    expect((await get('/api/v1/service-customers/3/')).status).toBe(404);
    const dup = await send('POST', '/api/v1/service-customers/', {
      name: 'Akua',
      phone: '+233241234567',
    });
    expect(dup.status).toBe(409);
    const body = await dup.json();
    expect(body.code).toBe('duplicate_phone');
    expect(body.message).toContain('CUS-000001');
    const linked = await send('POST', '/api/v1/service-customers/', {
      name: 'Akua',
      phone: '+233241234567',
      use_existing: true,
    });
    expect(linked.status).toBe(200);
    expect((await linked.json()).reference).toBe('CUS-000001');
    expect(
      (await send('POST', '/api/v1/service-customers/', { name: '', phone: 'x' })).status,
    ).toBe(400);
    const fresh = await send('POST', '/api/v1/service-customers/', {
      name: 'Efua',
      phone: '024 400 0111',
    });
    expect(fresh.status).toBe(201);
    expect((await fresh.json()).reference).toBe('CUS-000004');
    mockStore.services.customers[1].archived = true;
    const arch = await send('POST', '/api/v1/service-customers/', {
      name: 'K',
      phone: '+233201112223',
    });
    expect(arch.status).toBe(409);
    expect((await arch.json()).code).toBe('customer_archived');
  });

  it('customers: name, email and archive need customers.edit; address and notes need only services.manage', async () => {
    as('front_staff');
    expect((await send('PATCH', '/api/v1/service-customers/1/', { name: 'New' })).status).toBe(403);
    expect((await send('PATCH', '/api/v1/service-customers/1/', { address: 'Osu' })).status).toBe(
      200,
    );
    expect((await send('PATCH', '/api/v1/service-customers/3/', { address: 'Osu' })).status).toBe(
      404,
    );
    as('warehouse_admin');
    const r = await send('PATCH', '/api/v1/service-customers/1/', {
      name: 'Akua S',
      archived: true,
    });
    expect(r.status).toBe(200);
    expect(await r.json()).toMatchObject({ name: 'Akua S', archived: true });
    expect((await send('PATCH', '/api/v1/service-customers/1/', { phone: '1' })).status).toBe(400);
  });

  it('service types: list active only, create, unique name in any case, edit, there is no delete operation', async () => {
    as('front_staff');
    const active = await (await get('/api/v1/service-types/?active=true')).json();
    expect(active.results.every((t: { is_active: boolean }) => t.is_active)).toBe(true);
    expect((await send('POST', '/api/v1/service-types/', { name: 'Upgrade' })).status).toBe(403);
    as('warehouse_admin');
    expect((await send('POST', '/api/v1/service-types/', { name: 'Upgrade' })).status).toBe(201);
    expect((await send('POST', '/api/v1/service-types/', { name: 'upgrade' })).status).toBe(409);
    const off = await send('PATCH', '/api/v1/service-types/2/', { is_active: false });
    expect(off.status).toBe(200);
    expect((await off.json()).is_active).toBe(false);
  });

  it('jobs: create numbers in order, status received, version 1, scoped to the branch', async () => {
    as('front_staff');
    const res = await send('POST', '/api/v1/service-jobs/', job);
    expect(res.status).toBe(201);
    expect(await res.json()).toMatchObject({
      reference: 'SJ-0004',
      status: 'received',
      version: 1,
      location_id: 2,
      balance: '0.00',
      customer: { id: 1, name: 'Akua Serwaa' },
    });
    expect((await send('POST', '/api/v1/service-jobs/', { ...job, location_id: 3 })).status).toBe(
      403,
    );
    expect((await send('POST', '/api/v1/service-jobs/', { ...job, customer_id: 3 })).status).toBe(
      400,
    );
    expect((await send('POST', '/api/v1/service-jobs/', { customer_id: 1 })).status).toBe(400);
    expect((await send('POST', '/api/v1/service-jobs/', { ...job, technician_id: 1 })).status).toBe(
      403,
    );
    as('super_admin');
    const noBranch = await send('POST', '/api/v1/service-jobs/', job);
    expect(noBranch.status).toBe(400);
    expect(JSON.stringify(await noBranch.json())).toContain('location_id');
    expect(
      (await send('POST', '/api/v1/service-jobs/', { ...job, location_id: 3, customer_id: 3 }))
        .status,
    ).toBe(201);
  });

  it('jobs: list filters and the job of another branch is 404', async () => {
    as('branch_admin');
    const all = await (await get('/api/v1/service-jobs/')).json();
    expect(all.count).toBe(2);
    expect((await get('/api/v1/service-jobs/3/')).status).toBe(404);
    expect((await get('/api/v1/service-jobs/1/')).status).toBe(200);
    const quoted = await (await get('/api/v1/service-jobs/?status=quoted')).json();
    expect(quoted.results.map((j: { reference: string }) => j.reference)).toEqual(['SJ-0002']);
    const found = await (await get('/api/v1/service-jobs/?search=kojo')).json();
    expect(found.count).toBe(1);
    const byCustomer = await (await get('/api/v1/service-jobs/?customer_id=1')).json();
    expect(byCustomer.count).toBe(1);
    expect((await get('/api/v1/service-jobs/?status=nonsense')).status).toBe(400);
  });

  it('jobs: patch needs the current version; a closed job is refused; provider needs services.assign', async () => {
    as('front_staff');
    expect((await send('PATCH', '/api/v1/service-jobs/1/', { diagnosis: 'x' })).status).toBe(400);
    const stale = await send('PATCH', '/api/v1/service-jobs/1/', { version: 9, diagnosis: 'x' });
    expect(stale.status).toBe(409);
    expect((await stale.json()).code).toBe('version_conflict');
    const ok = await send('PATCH', '/api/v1/service-jobs/1/', {
      version: 1,
      diagnosis: 'Dead board',
    });
    expect(ok.status).toBe(200);
    expect(await ok.json()).toMatchObject({ diagnosis: 'Dead board', version: 2 });
    expect(
      (await send('PATCH', '/api/v1/service-jobs/1/', { version: 2, vendor_id: 1 })).status,
    ).toBe(403);
    mockStore.services.jobs[1].status = 'collected';
    const closed = await send('PATCH', '/api/v1/service-jobs/2/', { version: 1, diagnosis: 'x' });
    expect(closed.status).toBe(409);
    expect((await closed.json()).code).toBe('job_closed');
  });

  it('transition: the only way a status moves, with the server order of answers', async () => {
    as('front_staff');
    const path = '/api/v1/service-jobs/1/transition/';
    expect(
      (await send('POST', '/api/v1/service-jobs/3/transition/', { target: 'quoted', version: 1 }))
        .status,
    ).toBe(404);
    const stale = await send('POST', path, { target: 'diagnosing', version: 5 });
    expect((await stale.json()).code).toBe('version_conflict');
    const bad = await send('POST', path, { target: 'collected', version: 1 });
    expect(bad.status).toBe(409);
    expect((await bad.json()).code).toBe('invalid_status_transition');
    const noReason = await send('POST', path, { target: 'cancelled', version: 1 });
    expect(noReason.status).toBe(400);
    const ok = await send('POST', path, { target: 'diagnosing', version: 1 });
    expect(ok.status).toBe(200);
    const moved = await ok.json();
    expect(moved).toMatchObject({ status: 'diagnosing', version: 2 });
    expect(moved.timeline.at(-1)).toMatchObject({
      kind: 'status',
      from_status: 'received',
      to_status: 'diagnosing',
    });
    expect(moved.allowed_transitions).toContain('quoted');
  });

  it('every write needs an Idempotency-Key and replays the same answer', async () => {
    as('front_staff');
    expect((await send('POST', '/api/v1/service-jobs/', job, null)).status).toBe(400);
    const first = await send('POST', '/api/v1/service-jobs/', job, 'same-key');
    const again = await send('POST', '/api/v1/service-jobs/', job, 'same-key');
    expect((await again.json()).id).toBe((await first.json()).id);
    expect(mockStore.services.jobs).toHaveLength(4);
  });
});
