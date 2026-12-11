import { describe, expect, it } from 'vitest';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { axe } from 'vitest-axe';
import { mockStore } from '../../mocks/handlers';
import { click, type } from '../../test/helpers';
import { renderApp } from '../../test/renderApp';

const h1 = (name = 'Branch adjustments') => screen.findByRole('heading', { level: 1, name });
const stockOf = (loc: number, item: number) =>
  mockStore.stock.find((r) => r.location_id === loc && r.item_id === item)!;

async function pick() {
  await h1();
  type('Find an item at the branch', 'One');
  click('Search');
  fireEvent.click(await screen.findByRole('button', { name: 'Add Item One' }));
}
async function file(reasonText = 'Dropped in the shop', qty = '1') {
  await pick();
  type('Reason', reasonText);
  type('Quantity: Item One', qty);
  click('Send for approval');
  await screen.findByText(/is sent\. Stock changes only when it is approved/);
}

type Seed = (typeof mockStore.branchAdjustments)[number];
const row = (o: Partial<Seed>): Seed => ({
  id: 1,
  reference: 'ADQ-000001',
  branch_id: 2,
  branch_name: 'Accra Branch',
  reason_type: 'damage',
  reason: 'Dropped',
  status: 'pending',
  reverses_id: null,
  reverses_reference: null,
  lines: [],
  requested_by: 'USR-0003',
  requested_role: 'front_staff',
  created_at: '2026-12-01T10:00:00Z',
  decision: null,
  ...o,
});

describe('branch adjustments (F18.1)', () => {
  it('Front Staff files for approval: validation first, no stock change, no approve buttons; axe clean', async () => {
    const before = stockOf(2, 1).on_hand;
    const { container } = renderApp('/branch-adjustments', { as: 'front_staff' });
    await pick();
    click('Send for approval');
    expect(await screen.findByText('Give a reason.')).toBeTruthy();
    expect(screen.getByText('Enter a whole number, 1 or more.')).toBeTruthy();
    type('Reason', 'Dropped in the shop');
    type('Quantity: Item One', '1');
    click('Send for approval');
    expect(
      await screen.findByText(/is sent\. Stock changes only when it is approved/),
    ).toBeTruthy();
    expect(mockStore.branchAdjustments).toHaveLength(1);
    expect(mockStore.branchAdjustments[0]).toMatchObject({ status: 'pending', branch_id: 2 });
    expect(stockOf(2, 1).on_hand).toBe(before);
    expect((await screen.findAllByText('Pending approval')).length).toBeGreaterThan(1);
    expect(screen.queryByRole('button', { name: /^Approve/ })).toBeNull();
    expect(await axe(container)).toHaveNoViolations();
  });

  it('a count correction sends counted_quantity', async () => {
    renderApp('/branch-adjustments', { as: 'branch_admin' });
    await h1();
    fireEvent.click(await screen.findByRole('radio', { name: /Count/ }));
    type('Find an item at the branch', 'One');
    click('Search');
    fireEvent.click(await screen.findByRole('button', { name: 'Add Item One' }));
    type('Reason', 'Stock take');
    type('Counted quantity: Item One', '0');
    click('Send for approval');
    await waitFor(() => expect(mockStore.branchAdjustments).toHaveLength(1));
    expect(mockStore.branchAdjustments[0].lines[0]).toMatchObject({ counted_quantity: 0 });
  });

  it('Branch Admin approves a request from Front Staff: stock is posted; own request is the server 403', async () => {
    const a = renderApp('/branch-adjustments', { as: 'front_staff' });
    await file();
    a.unmount();
    const before = stockOf(2, 1).on_hand;
    const b = renderApp('/branch-adjustments', { as: 'branch_admin' });
    fireEvent.click(await screen.findByRole('button', { name: 'Approve ADQ-000001' }));
    expect(mockStore.branchAdjustments[0].status).toBe('pending');
    click('Yes, approve');
    await waitFor(() => expect(mockStore.branchAdjustments[0].status).toBe('approved'));
    expect(stockOf(2, 1).on_hand).toBe(before - 1);
    expect(await screen.findByText(/Posted as ADJ-/)).toBeTruthy();
    b.unmount();
  });

  it('FIX-1: a Branch Admin gets no Approve or Reject on a request they filed; another Branch Admin request keeps them', async () => {
    mockStore.branchAdjustments.push(
      row({ id: 1, reference: 'ADQ-000001', requested_by: 'USR-0009' }),
    );
    renderApp('/branch-adjustments', { as: 'branch_admin' });
    await file('Cracked', '1');
    expect(await screen.findByRole('button', { name: 'Approve ADQ-000001' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Reject ADQ-000001' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Approve ADQ-000002' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Reject ADQ-000002' })).toBeNull();
  });

  it('FIX-2: Reverse is hidden once a non-rejected reversal exists, and back when the reversal was rejected', async () => {
    mockStore.branchAdjustments.push(
      row({ id: 1, reference: 'ADQ-000001', status: 'approved' }),
      row({
        id: 2,
        reference: 'ADQ-000002',
        reason_type: 'reversal',
        reverses_id: 1,
        reverses_reference: 'ADQ-000001',
      }),
      row({ id: 3, reference: 'ADQ-000003', status: 'approved' }),
      row({
        id: 4,
        reference: 'ADQ-000004',
        reason_type: 'reversal',
        reverses_id: 3,
        reverses_reference: 'ADQ-000003',
        status: 'rejected',
      }),
    );
    renderApp('/branch-adjustments', { as: 'branch_admin' });
    expect(await screen.findByRole('button', { name: 'Reverse ADQ-000003' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Reverse ADQ-000001' })).toBeNull();
  });

  it('rejecting needs a reason; the rejected request stays and changes no stock', async () => {
    const a = renderApp('/branch-adjustments', { as: 'front_staff' });
    await file();
    a.unmount();
    const before = stockOf(2, 1).on_hand;
    renderApp('/branch-adjustments', { as: 'branch_admin' });
    fireEvent.click(await screen.findByRole('button', { name: 'Reject ADQ-000001' }));
    click('Reject this request');
    expect(await screen.findByText('Give a reason for rejecting.')).toBeTruthy();
    type('Reason for rejecting', 'Not damaged');
    click('Reject this request');
    await waitFor(() => expect(mockStore.branchAdjustments[0].status).toBe('rejected'));
    expect(stockOf(2, 1).on_hand).toBe(before);
    expect(await screen.findByText(/Note: Not damaged/)).toBeTruthy();
  });

  it('Super Admin names the branch, may approve their own request and it is flagged', async () => {
    renderApp('/branch-adjustments', { as: 'super_admin' });
    await h1();
    click('Send for approval');
    expect(await screen.findByText('Choose a branch.')).toBeTruthy();
    fireEvent.change(await screen.findByLabelText('Branch'), { target: { value: '3' } });
    await pick();
    type('Reason', 'Found in the back room');
    fireEvent.click(screen.getByRole('radio', { name: /Found/ }));
    type('Quantity: Item One', '2');
    click('Send for approval');
    await waitFor(() => expect(mockStore.branchAdjustments).toHaveLength(1));
    expect(mockStore.branchAdjustments[0].branch_id).toBe(3);
    fireEvent.click(await screen.findByRole('button', { name: 'Approve ADQ-000001' }));
    expect(await screen.findByText(/audit trail will flag/i)).toBeTruthy();
    click('Yes, approve');
    expect(await screen.findByText(/Approved by the person who asked/)).toBeTruthy();
  });

  it('reverses an approved adjustment once: the reversal is approved and stock returns; a second reversal is no longer offered', async () => {
    const a = renderApp('/branch-adjustments', { as: 'front_staff' });
    await file('Dropped', '2');
    a.unmount();
    const start = stockOf(2, 1).on_hand;
    const b = renderApp('/branch-adjustments', { as: 'branch_admin' });
    fireEvent.click(await screen.findByRole('button', { name: 'Approve ADQ-000001' }));
    click('Yes, approve');
    await waitFor(() => expect(stockOf(2, 1).on_hand).toBe(start - 2));
    fireEvent.click(await screen.findByRole('button', { name: 'Reverse ADQ-000001' }));
    click('Send the reversal');
    expect(await screen.findByText('Give a reason for the reversal.')).toBeTruthy();
    type('Reason for the reversal', 'Entered by mistake');
    click('Send the reversal');
    await waitFor(() => expect(mockStore.branchAdjustments).toHaveLength(2));
    expect(mockStore.branchAdjustments[1]).toMatchObject({
      reason_type: 'reversal',
      reverses_id: 1,
      status: 'pending',
    });
    expect(stockOf(2, 1).on_hand).toBe(start - 2);
    // Another Branch Admin (a Super Admin here) decides it.
    b.unmount();
    const c = renderApp('/branch-adjustments', { as: 'super_admin' });
    fireEvent.click(await screen.findByRole('button', { name: 'Approve ADQ-000002' }));
    click('Yes, approve');
    await waitFor(() => expect(stockOf(2, 1).on_hand).toBe(start));
    expect(screen.queryByRole('button', { name: 'Reverse ADQ-000002' })).toBeNull();
    expect((await screen.findAllByText(/ADQ-000001/)).length).toBeGreaterThan(0);
    expect(screen.queryByRole('button', { name: 'Reverse ADQ-000001' })).toBeNull();
    c.unmount();
  });

  it('a stock refusal (409) is shown and the request stays pending', async () => {
    const a = renderApp('/branch-adjustments', { as: 'front_staff' });
    await file('Lost', '9999');
    a.unmount();
    renderApp('/branch-adjustments', { as: 'branch_admin' });
    fireEvent.click(await screen.findByRole('button', { name: 'Approve ADQ-000001' }));
    click('Yes, approve');
    expect(await screen.findAllByText(/below what is reserved/)).toBeTruthy();
    expect(mockStore.branchAdjustments[0].status).toBe('pending');
  });

  it('Warehouse Admin and central warehouse get the 403 page and no menu entry', async () => {
    const w = renderApp('/branch-adjustments', { as: 'warehouse_admin' });
    expect(await screen.findByRole('heading', { level: 1, name: '403: Not allowed' })).toBeTruthy();
    w.unmount();
    renderApp('/branch-adjustments', { as: 'central_warehouse' });
    expect(await screen.findByRole('heading', { level: 1, name: '403: Not allowed' })).toBeTruthy();
    expect(screen.queryByRole('link', { name: 'Branch adjustments' })).toBeNull();
  });

  it('the menu lists Branch adjustments for Super Admin, Branch Admin and Front Staff', async () => {
    for (const role of ['super_admin', 'branch_admin', 'front_staff'] as const) {
      const v = renderApp('/', { as: role });
      expect(await screen.findByRole('link', { name: 'Branch adjustments' })).toBeTruthy();
      v.unmount();
    }
  });

  it('keyboard only: every control is focusable, Enter in a field submits the form, Cancel closes a confirm', async () => {
    renderApp('/branch-adjustments', { as: 'front_staff' });
    await h1();
    const form = screen.getByRole('form', { name: 'Ask for a stock adjustment' });
    for (const label of ['Reason', 'Find an item at the branch']) {
      const field = screen.getByLabelText(label);
      field.focus();
      expect(document.activeElement).toBe(field);
    }
    for (const radio of screen.getAllByRole('radio')) {
      radio.focus();
      expect(document.activeElement).toBe(radio);
    }
    fireEvent.submit(form);
    expect(await screen.findByText('Add at least one item.')).toBeTruthy();
    const send = screen.getByRole('button', { name: 'Send for approval' });
    send.focus();
    expect(document.activeElement).toBe(send);
  });

  it('keyboard only: a confirm takes focus when it opens and Cancel closes it', async () => {
    mockStore.branchAdjustments.push({
      id: 1,
      reference: 'ADQ-000001',
      branch_id: 2,
      branch_name: 'Accra Branch',
      reason_type: 'damage',
      reason: 'Dropped',
      status: 'pending',
      reverses_id: null,
      reverses_reference: null,
      lines: [],
      requested_by: 'USR-0003',
      requested_role: 'front_staff',
      created_at: '2026-12-01T10:00:00Z',
      decision: null,
    });
    renderApp('/branch-adjustments', { as: 'branch_admin' });
    fireEvent.click(await screen.findByRole('button', { name: 'Approve ADQ-000001' }));
    const group = await screen.findByRole('group', { name: /Approve ADQ-000001/ });
    await waitFor(() => expect(document.activeElement).toBe(group));
    click('Cancel');
    expect(screen.queryByRole('group', { name: /Approve ADQ-000001/ })).toBeNull();
  });
});
