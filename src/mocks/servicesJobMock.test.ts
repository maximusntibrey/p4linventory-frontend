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
      ...(key && { 'Idempotency-Key': key === 'new' ? `j-${++seq}` : key }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
const get = (path: string) => fetch(new URL(path, globalThis.location.origin));
const as = (role: MockRole) => {
  mockSession.loggedIn = true;
  mockSession.role = role;
};
const line = {
  line_type: 'labour',
  description: 'Replace screen',
  quantity: 1,
  unit_price: '300.00',
};
const J = '/api/v1/service-jobs';

/** SJ-0002 is quoted with an issued revision 1 of 400.00 (seed). Approve it so money can move. */
const approve = async () =>
  send('POST', `${J}/2/quotes/1/approve/`, { approved_by_name: 'Kojo Annan', method: 'in_person' });

describe('service job mock: quotes (contract 1.17.0)', () => {
  it('lists the seeded revision with its lines and totals', async () => {
    as('front_staff');
    const r = await get(`${J}/2/quotes/`);
    expect(r.status).toBe(200);
    const page = await r.json();
    expect(page.results[0]).toMatchObject({
      number: 'SQ-0002-1',
      state: 'issued',
      is_current: true,
      total: '400.00',
    });
    expect((await get(`${J}/3/quotes/`)).status).toBe(404); // another branch
    expect((await get(`${J}/2/quotes/9/`)).status).toBe(404);
  });

  it('creates a draft only while diagnosing or quoted, one draft at a time, a reason from revision 2', async () => {
    as('front_staff');
    const early = await send('POST', `${J}/1/quotes/`, {});
    expect(early.status).toBe(409);
    expect((await early.json()).code).toBe('quote_not_allowed');
    const noReason = await send('POST', `${J}/2/quotes/`, {});
    expect(noReason.status).toBe(400);
    const made = await send('POST', `${J}/2/quotes/`, { reason: 'Part price changed' });
    expect(made.status).toBe(201);
    const draft = await made.json();
    expect(draft).toMatchObject({ revision: 2, state: 'draft', number: 'SQ-0002-2' });
    expect(draft.lines).toHaveLength(2); // copied from revision 1
    const again = await send('POST', `${J}/2/quotes/`, { reason: 'x' });
    expect((await again.json()).code).toBe('draft_exists');
  });

  it('validates lines, recomputes totals (with tax when on) and freezes what is issued', async () => {
    as('front_staff');
    await send('POST', `${J}/2/quotes/`, { reason: 'More work' });
    const bad = await send('PATCH', `${J}/2/quotes/2/`, {
      lines: [
        { ...line, unit_price: '-5.00' },
        { ...line, description: '' },
      ],
    });
    expect(bad.status).toBe(400);
    const fields = (await bad.json()).errors.map((e: { field: string }) => e.field);
    expect(fields).toEqual(expect.arrayContaining(['lines[0].unit_price', 'lines[1].description']));
    mockStore.services.settings.tax_enabled = true;
    mockStore.services.settings.tax_rate = '10.00';
    const ok = await send('PATCH', `${J}/2/quotes/2/`, {
      lines: [
        { ...line, quantity: 2 },
        {
          ...line,
          line_type: 'other',
          description: 'Goodwill',
          unit_price: '-100.00',
          is_discount: true,
          discount_reason: 'Loyal customer',
          taxable: false,
        },
      ],
    });
    expect(ok.status).toBe(200);
    expect(await ok.json()).toMatchObject({ subtotal: '500.00', tax: '60.00', total: '560.00' });
    const issued = await send('POST', `${J}/2/quotes/2/issue/`);
    expect(issued.status).toBe(200);
    const frozen = await send('PATCH', `${J}/2/quotes/2/`, { lines: [line] });
    expect((await frozen.json()).code).toBe('quote_frozen');
    const old = await (await get(`${J}/2/quotes/1/`)).json();
    expect(old.state).toBe('superseded');
  });

  it('refuses to issue an empty quote or a zero total without no charge and a reason', async () => {
    as('front_staff');
    await send('POST', `${J}/2/quotes/`, { reason: 'Redo', lines: [] });
    expect((await send('POST', `${J}/2/quotes/2/issue/`)).status).toBe(400);
    await send('PATCH', `${J}/2/quotes/2/`, { lines: [{ ...line, unit_price: '0.00' }] });
    expect((await send('POST', `${J}/2/quotes/2/issue/`)).status).toBe(400);
    await send('PATCH', `${J}/2/quotes/2/`, { no_charge: true, reason: 'Warranty' });
    expect((await send('POST', `${J}/2/quotes/2/issue/`)).status).toBe(200);
  });

  it('approval: records who and how, sets the charge, refuses expired and bad verbal approvals', async () => {
    as('front_staff');
    const verbal = await send('POST', `${J}/2/quotes/1/approve/`, {
      approved_by_name: 'Kojo',
      method: 'walk_in_verbal',
      note: 'at the counter',
    });
    expect((await verbal.json()).code).toBe('verbal_not_allowed');
    const missing = await send('POST', `${J}/2/quotes/1/approve/`, { method: 'phone' });
    expect(missing.status).toBe(400);
    mockStore.services.quotes[0].valid_until = '2020-01-01';
    const expired = await approve();
    expect((await expired.json()).code).toBe('quote_expired');
    mockStore.services.quotes[0].valid_until = '2099-01-01';
    const ok = await approve();
    expect(ok.status).toBe(200);
    expect(await ok.json()).toMatchObject({
      state: 'approved',
      approved_by_name: 'Kojo Annan',
      approval_method: 'in_person',
      approval_recorded_by_name: expect.any(String),
    });
    const job = await (await get(`${J}/2/`)).json();
    expect(job).toMatchObject({ charge: '400.00', balance: '400.00' });
  });

  it('decline needs a reason', async () => {
    as('front_staff');
    expect((await send('POST', `${J}/2/quotes/1/decline/`, {})).status).toBe(400);
    const ok = await send('POST', `${J}/2/quotes/1/decline/`, { reason: 'Too dear' });
    expect(ok.status).toBe(200);
    expect(await ok.json()).toMatchObject({ state: 'declined', is_current: false });
  });

  it('transition guards read the quote: quoted needs an issued quote, approved an approved one', async () => {
    as('front_staff');
    const blocked = await send('POST', `${J}/2/transition/`, { target: 'approved', version: 1 });
    expect(blocked.status).toBe(409);
    expect((await blocked.json()).code).toBe('transition_blocked');
    await approve();
    const job = await (await get(`${J}/2/`)).json();
    const ok = await send('POST', `${J}/2/transition/`, {
      target: 'approved',
      version: job.version,
    });
    expect(ok.status).toBe(200);
  });
});

describe('service job mock: parts', () => {
  it('issues from the job branch stock, blocks short stock and writes nothing then', async () => {
    as('front_staff');
    const before = mockStore.stock.find((s) => s.location_id === 2 && s.item_id === 1)!.on_hand;
    const short = await send('POST', `${J}/2/parts/`, { item_id: 1, quantity: before + 1 });
    expect(short.status).toBe(409);
    expect((await short.json()).code).toBe('insufficient_stock');
    expect((await (await get(`${J}/2/parts/`)).json()).count).toBe(0);
    const ok = await send('POST', `${J}/2/parts/`, { item_id: 1, quantity: 2 });
    expect(ok.status).toBe(201);
    expect(mockStore.stock.find((s) => s.location_id === 2 && s.item_id === 1)!.on_hand).toBe(
      before - 2,
    );
  });

  it('only while the job is open for parts', async () => {
    as('front_staff');
    const r = await send('POST', `${J}/1/parts/`, { item_id: 1, quantity: 1 });
    expect((await r.json()).code).toBe('parts_not_allowed');
  });

  it('returns in steps, never above what is left, and a write-off is an admin move with a reason', async () => {
    as('branch_admin');
    await send('POST', `${J}/2/parts/`, { item_id: 1, quantity: 3 });
    const over = await send('POST', `${J}/2/parts/1/return/`, { quantity: 4 });
    expect((await over.json()).code).toBe('return_exceeds_issue');
    const one = await send('POST', `${J}/2/parts/1/return/`, { quantity: 1, reason: 'unused' });
    expect(await one.json()).toMatchObject({ returned_quantity: 1, outstanding_quantity: 2 });
    expect((await send('POST', `${J}/2/parts/1/write-off/`, {})).status).toBe(400);
    const off = await send('POST', `${J}/2/parts/1/write-off/`, { reason: 'Damaged' });
    expect(await off.json()).toMatchObject({ written_off: true, outstanding_quantity: 0 });
    const again = await send('POST', `${J}/2/parts/1/write-off/`, { reason: 'Again' });
    expect((await again.json()).code).toBe('nothing_to_write_off');
    const back = await send('POST', `${J}/2/parts/1/return/`, { quantity: 1 });
    expect((await back.json()).code).toBe('part_written_off');
    as('front_staff');
    await send('POST', `${J}/2/parts/`, { item_id: 1, quantity: 1 });
    expect((await send('POST', `${J}/2/parts/2/write-off/`, { reason: 'x' })).status).toBe(403);
  });

  it('cost keys: present for Super Admin, Warehouse Admin and Branch Admin, absent for Front Staff', async () => {
    as('branch_admin');
    await send('POST', `${J}/2/parts/`, { item_id: 1, quantity: 2 });
    const costed = (await (await get(`${J}/2/parts/`)).json()).results[0];
    expect(costed).toMatchObject({ unit_cost: '900.00', line_cost: '1800.00', cost_known: true });
    const detail = await (await get(`${J}/2/`)).json();
    expect(detail.cost).toMatchObject({ parts_cost: '1800.00', total_cost: '1800.00' });
    expect(detail.cost.other_costs).toBeUndefined(); // Super Admin and Warehouse Admin only
    as('front_staff');
    const plain = (await (await get(`${J}/2/parts/`)).json()).results[0];
    expect('unit_cost' in plain).toBe(false);
    expect('line_cost' in plain).toBe(false);
    expect('cost' in (await (await get(`${J}/2/`)).json())).toBe(false);
    expect('cost' in (await (await get(`${J}/`)).json()).results[0]).toBe(false);
  });

  it('cancelling is blocked while parts are still on the job', async () => {
    as('front_staff');
    await send('POST', `${J}/2/parts/`, { item_id: 1, quantity: 1 });
    const r = await send('POST', `${J}/2/transition/`, {
      target: 'cancelled',
      version: 1,
      reason: 'Customer left',
    });
    expect((await r.json()).code).toBe('transition_blocked');
  });
});

describe('service job mock: payments and receipts', () => {
  const pay = (body: Record<string, unknown>, key: string | null = 'new') =>
    send('POST', `${J}/2/payments/`, { payment_method: 'cash', ...body }, key);

  it('needs a quote, an approved one for a payment, and refuses overpayment', async () => {
    as('front_staff');
    const early = await pay({ kind: 'part_payment', amount: '50.00' });
    expect((await early.json()).code).toBe('quote_not_approved');
    const dep = await pay({ kind: 'deposit', amount: '100.00' });
    expect(dep.status).toBe(201);
    expect(await dep.json()).toMatchObject({
      receipt_number: 'SR-0001',
      signed_amount: '100.00',
      summary: { paid_total: '100.00' },
    });
    const over = await pay({ kind: 'deposit', amount: '400.00' });
    expect((await over.json()).code).toBe('overpayment');
    await approve();
    const nope = await pay({ kind: 'final_payment', amount: '100.00' });
    expect((await nope.json()).code).toBe('final_payment_not_balance');
    const fin = await pay({ kind: 'final_payment', amount: '300.00' });
    expect(fin.status).toBe(201);
    const job = await (await get(`${J}/2/`)).json();
    expect(job).toMatchObject({ charge: '400.00', paid_total: '400.00', balance: '0.00' });
  });

  it('validates the body and replays a retry with the same key without charging twice', async () => {
    as('front_staff');
    expect((await pay({ kind: 'deposit', amount: '0.00' })).status).toBe(400);
    expect((await pay({ kind: 'deposit', amount: '10' })).status).toBe(400);
    const a = await pay({ kind: 'deposit', amount: '50.00' }, 'same');
    const b = await pay({ kind: 'deposit', amount: '50.00' }, 'same');
    expect((await b.json()).receipt_number).toBe((await a.json()).receipt_number);
    expect(mockStore.services.payments).toHaveLength(1);
    expect((await pay({ kind: 'deposit', amount: '60.00' }, 'same')).status).toBe(409);
    expect((await pay({ kind: 'deposit', amount: '60.00' }, null)).status).toBe(400);
  });

  it('refunds: a reason, never more than paid, not Front Staff, Branch Admin only before work', async () => {
    as('front_staff');
    await pay({ kind: 'deposit', amount: '100.00' });
    expect((await pay({ kind: 'refund', amount: '10.00', reason: 'x' })).status).toBe(403);
    as('branch_admin');
    expect((await pay({ kind: 'refund', amount: '10.00' })).status).toBe(400);
    const big = await pay({ kind: 'refund', amount: '500.00', reason: 'x' });
    expect((await big.json()).code).toBe('refund_exceeds_paid');
    const ok = await pay({ kind: 'refund', amount: '40.00', reason: 'Overpaid' });
    expect(await ok.json()).toMatchObject({ entry: 'refund', signed_amount: '-40.00' });
    mockStore.services.jobs[1].status = 'in_progress';
    const late = await pay({ kind: 'refund', amount: '10.00', reason: 'x' });
    expect(late.status).toBe(403);
    expect((await late.json()).code).toBe('refund_needs_admin');
    as('warehouse_admin');
    expect((await pay({ kind: 'refund', amount: '10.00', reason: 'x' })).status).toBe(201);
  });

  it('a closed job takes no new money', async () => {
    as('front_staff');
    mockStore.services.jobs[1].status = 'collected';
    expect((await pay({ kind: 'deposit', amount: '10.00' })).status).toBe(409);
  });

  it('reverses once with a reason; a reversal cannot be reversed; the original shows reversed', async () => {
    as('branch_admin');
    await pay({ kind: 'deposit', amount: '100.00' });
    expect((await send('POST', `${J}/2/payments/1/reverse/`, {})).status).toBe(400);
    const ok = await send('POST', `${J}/2/payments/1/reverse/`, { reason: 'Typed wrong' });
    expect(ok.status).toBe(201);
    expect(await ok.json()).toMatchObject({
      entry: 'reversal',
      signed_amount: '-100.00',
      reverses_receipt_number: 'SR-0001',
      summary: { paid_total: '0.00' },
    });
    const again = await send('POST', `${J}/2/payments/1/reverse/`, { reason: 'Again' });
    expect((await again.json()).code).toBe('already_reversed');
    const rev = await send('POST', `${J}/2/payments/2/reverse/`, { reason: 'Again' });
    expect((await rev.json()).code).toBe('already_a_reversal');
    const list = await (await get(`${J}/2/payments/`)).json();
    expect(list.results[0].reversed).toBe(true);
    expect(list.summary.deposit_required).toBe('0.00');
  });

  it('serves the receipt and the intake receipt as PDF attachments', async () => {
    as('front_staff');
    await pay({ kind: 'deposit', amount: '100.00' });
    const r = await get(`${J}/2/payments/1/receipt/`);
    expect(r.headers.get('Content-Type')).toBe('application/pdf');
    expect(r.headers.get('Content-Disposition')).toContain('SR-0001.pdf');
    const i = await get(`${J}/2/intake-receipt/`);
    expect(i.headers.get('Content-Type')).toBe('application/pdf');
    expect((await get(`${J}/3/intake-receipt/`)).status).toBe(404);
    expect((await get(`${J}/2/payments/9/receipt/`)).status).toBe(404);
  });
});

describe('service job mock: events and the flag', () => {
  it('events need the audit right: Front Staff 403, Branch Admin sees the job trail', async () => {
    as('front_staff');
    expect((await get(`${J}/2/events/`)).status).toBe(403);
    as('branch_admin');
    const r = await get(`${J}/2/events/`);
    expect(r.status).toBe(200);
    expect((await r.json()).results[0]).toMatchObject({ target_ref: 'SJ-0002' });
  });

  it('every new operation is 404 with the flag off', async () => {
    as('super_admin');
    mockStore.services.enabled = false;
    for (const p of ['quotes/', 'parts/', 'events/', 'payments/', 'intake-receipt/'])
      expect((await get(`${J}/2/${p}`)).status, p).toBe(404);
  });
});
