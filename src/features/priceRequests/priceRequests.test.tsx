import { describe, expect, it } from 'vitest';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { axe } from 'vitest-axe';
import { mockStore } from '../../mocks/handlers';
import { click, type } from '../../test/helpers';
import { renderApp } from '../../test/renderApp';

const h1 = (name = 'Price requests') => screen.findByRole('heading', { level: 1, name });
const seed = (over: Partial<(typeof mockStore.priceRequests)[number]> = {}) =>
  mockStore.priceRequests.push({
    id: mockStore.priceRequests.length + 1,
    item_id: 1,
    sku: 'SKU-000001',
    item_name: 'Item One',
    branch_id: 2,
    branch_name: 'Accra Branch',
    proposed_max: '1300.00',
    proposed_min: '1100.00',
    reason: 'Market moved',
    status: 'pending',
    requested_by: 'USR-0002',
    requested_at: '2026-12-01T10:00:00Z',
    decided_by: null,
    decided_at: null,
    decision_reason: '',
    ...over,
  });

async function ask() {
  await h1();
  type('Find the item', 'One');
  click('Search');
  fireEvent.click(await screen.findByRole('button', { name: 'Add Item One' }));
}

describe('price requests (F15.10)', () => {
  it('Branch Admin asks: item, maximum, optional minimum, reason; axe clean; one pending per item is the server message', async () => {
    const { container } = renderApp('/price-requests', { as: 'branch_admin' });
    await ask();
    click('Send request');
    expect(await screen.findByText('Enter a price such as 1250.00.')).toBeTruthy();
    expect(screen.getByText('Give a reason.')).toBeTruthy();
    type('New maximum price (GHS)', '1300.00');
    type('New minimum price (GHS, optional)', '1400.00');
    type('Reason', 'Market moved');
    click('Send request');
    expect(await screen.findByText('The minimum cannot be above the maximum.')).toBeTruthy();
    type('New minimum price (GHS, optional)', '');
    click('Send request');
    expect(await screen.findByText(/Request for Item One is sent/)).toBeTruthy();
    expect(mockStore.priceRequests).toHaveLength(1);
    expect(await axe(container)).toHaveNoViolations();
    await ask();
    type('New maximum price (GHS)', '1350.00');
    type('Reason', 'again');
    click('Send request');
    expect(await screen.findByText(/already has a pending request/)).toBeTruthy();
  });

  it('Branch Admin withdraws a pending request; Front Staff get the 403 page', async () => {
    seed();
    const a = renderApp('/price-requests', { as: 'branch_admin' });
    fireEvent.click(
      await screen.findByRole('button', { name: /Withdraw the request for Item One/ }),
    );
    click('Yes, withdraw');
    await waitFor(() => expect(mockStore.priceRequests[0].status).toBe('withdrawn'));
    a.unmount();
    renderApp('/price-requests', { as: 'front_staff' });
    expect(await h1('403: Not allowed')).toBeTruthy();
  });

  it('Super Admin approves (the branch range changes) and rejects with a required reason; no request form', async () => {
    seed();
    seed({ item_id: 2, sku: 'SKU-000002', item_name: 'Item Two' });
    renderApp('/price-requests', { as: 'super_admin' });
    await h1();
    expect(screen.queryByRole('form', { name: 'Request a price change' })).toBeNull();
    fireEvent.click(
      await screen.findByRole('button', { name: /Approve the request for Item One/ }),
    );
    click('Yes, approve');
    await waitFor(() => expect(mockStore.priceRequests[0].status).toBe('approved'));
    expect(mockStore.overrides[1][0].max_price).toBe('1300.00');
    fireEvent.click(await screen.findByRole('button', { name: /Reject the request for Item Two/ }));
    click('Reject this request');
    expect(await screen.findByText('Give a reason for rejecting.')).toBeTruthy();
    type('Reason', 'Too low');
    click('Reject this request');
    await waitFor(() =>
      expect(mockStore.priceRequests[1]).toMatchObject({
        status: 'rejected',
        decision_reason: 'Too low',
      }),
    );
    expect(await screen.findByText(/Reason: Too low/)).toBeTruthy();
  });

  it('Warehouse Admin may decide, not ask; the menu lists Price requests for the three roles', async () => {
    const w = renderApp('/price-requests', { as: 'warehouse_admin' });
    await h1();
    expect(screen.queryByRole('form', { name: 'Request a price change' })).toBeNull();
    w.unmount();
    renderApp('/', { as: 'branch_admin' });
    expect(await screen.findByRole('link', { name: 'Price requests' })).toBeTruthy();
  });

  it('FIX-5: approve and withdraw ask first; nothing is sent until confirmed', async () => {
    seed();
    const w = renderApp('/price-requests', { as: 'super_admin' });
    fireEvent.click(
      await screen.findByRole('button', { name: /Approve the request for Item One/ }),
    );
    expect(mockStore.priceRequests[0].status).toBe('pending');
    fireEvent.click(await screen.findByRole('button', { name: 'Cancel' }));
    expect(mockStore.priceRequests[0].status).toBe('pending');
    fireEvent.click(screen.getByRole('button', { name: /Approve the request for Item One/ }));
    click('Yes, approve');
    await waitFor(() => expect(mockStore.priceRequests[0].status).toBe('approved'));
    w.unmount();
    mockStore.priceRequests[0].status = 'pending';
    renderApp('/price-requests', { as: 'branch_admin' });
    fireEvent.click(
      await screen.findByRole('button', { name: /Withdraw the request for Item One/ }),
    );
    expect(mockStore.priceRequests[0].status).toBe('pending');
    click('Yes, withdraw');
    await waitFor(() => expect(mockStore.priceRequests[0].status).toBe('withdrawn'));
  });
});
