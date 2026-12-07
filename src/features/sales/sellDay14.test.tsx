import { describe, expect, it } from 'vitest';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { axe } from 'vitest-axe';
import { branchA } from '../../mocks/data';
import { mockSession, mockStore } from '../../mocks/handlers';
import { server } from '../../mocks/server';
import { apiError, capture, click, type } from '../../test/helpers';
import { renderApp } from '../../test/renderApp';
import { CONSENT_TEXT } from './labels';
import { http, HttpResponse } from 'msw';

const sellH1 = () => screen.findByRole('heading', { level: 1, name: 'Sell' });

/** Search "One", add it; returns once the line (with its price box) is on the list. */
async function addItem() {
  await sellH1();
  type('Find an item to sell', 'One');
  click('Search');
  fireEvent.click(await screen.findByRole('button', { name: 'Add Item One' }));
  await screen.findByLabelText('Quantity: Item One');
  await screen.findByLabelText('Price each (GHS): Item One');
}
const price = () => screen.getByLabelText('Price each (GHS): Item One') as HTMLInputElement;
const fillCustomer = async (phone = '024 123 4567', name = 'Esi Test') => {
  await screen.findByRole('heading', { level: 2, name: 'Customer' });
  type('Customer phone', phone);
  type('Customer name', name);
};

describe('sell screen, Day 14: price per line (F14.10)', () => {
  it('prefills each line with the maximum and shows no minimum to Front Staff', async () => {
    renderApp('/sell', { as: 'front_staff' });
    await addItem();
    expect(price().value).toBe('1250.00');
    expect(screen.getByText('3 available · List price GHS 1250.00 each')).toBeTruthy();
    expect(screen.queryByText(/minimum/i)).toBeNull();
    expect(screen.queryByText(/1000\.00/)).toBeNull();
  });

  it('flags a price outside the range at once and names no bound (Branch Admin sees the own-branch range)', async () => {
    renderApp('/sell', { as: 'branch_admin' });
    await addItem();
    type('Price each (GHS): Item One', '900.00');
    expect(screen.getByText('This price is outside the allowed range.')).toBeTruthy();
    expect(screen.queryByText(/1000/)).toBeNull();
    type('Price each (GHS): Item One', '1300.00');
    expect(screen.getByText('This price is outside the allowed range.')).toBeTruthy();
    click('Next: customer');
    expect(await screen.findByText('Fix the prices marked below.')).toBeTruthy();
    expect(screen.queryByRole('heading', { level: 2, name: 'Customer' })).toBeNull();
    // the edges are inside the range
    type('Price each (GHS): Item One', '1000.00');
    expect(screen.queryByText('This price is outside the allowed range.')).toBeNull();
    type('Price each (GHS): Item One', 'abc');
    expect(screen.getByText('Enter a price such as 1250.00.')).toBeTruthy();
  });

  it('a branch override changes the range the Branch Admin is checked against', async () => {
    mockStore.overrides[1] = [
      {
        branch_id: branchA.id,
        branch_name: branchA.name,
        min_price: '1100.00',
        max_price: '1200.00',
        reason: 'Local offer',
        updated_at: '2026-11-23T14:05:00Z',
      },
    ];
    renderApp('/sell', { as: 'branch_admin' });
    await addItem();
    expect(price().value).toBe('1200.00');
    type('Price each (GHS): Item One', '1050.00');
    expect(screen.getByText('This price is outside the allowed range.')).toBeTruthy();
  });

  it('Front Staff: a price above the maximum is flagged at once; one below the minimum is refused by the server without a bound', async () => {
    renderApp('/sell', { as: 'front_staff' });
    await addItem();
    type('Price each (GHS): Item One', '1300.00');
    expect(screen.getByText('This price is outside the allowed range.')).toBeTruthy();
    // the minimum is not shown to Front Staff, so a low price passes the screen and the server decides
    type('Price each (GHS): Item One', '500.00');
    expect(screen.queryByText('This price is outside the allowed range.')).toBeNull();
    click('Next: customer');
    await fillCustomer();
    click('Next: payment');
    await screen.findByRole('heading', { level: 2, name: 'Payment' });
    type('Payment method', 'cash');
    click('Next: confirm');
    await screen.findByRole('heading', { level: 2, name: 'Confirm sale' });
    click('Confirm sale');
    expect(
      (await screen.findAllByText('This price is outside the allowed range.')).length,
    ).toBeGreaterThan(0);
    expect(screen.queryByText(/1000/)).toBeNull();
    expect(mockStore.sales).toHaveLength(2);
  });

  it('sends the customer and only a changed price; an untouched price is left to the server', async () => {
    const sent = capture('post', '/api/v1/sales/', () =>
      HttpResponse.json(mockStore.sales[0], { status: 201 }),
    );
    server.use(sent.handler);
    renderApp('/sell', { as: 'branch_admin' });
    await addItem();
    type('Quantity: Item One', '2');
    type('Price each (GHS): Item One', '1100.5');
    click('Next: customer');
    await fillCustomer();
    type('Customer email (optional)', 'esi@example.com');
    click('Next: payment');
    await screen.findByRole('heading', { level: 2, name: 'Payment' });
    type('Payment method', 'cash');
    click('Next: confirm');
    await screen.findByRole('heading', { level: 2, name: 'Confirm sale' });
    expect(screen.getByText(/2 × Item One \(SKU-000001\) at GHS 1100.50 each/)).toBeTruthy();
    click('Confirm sale');
    await screen.findByText(/is recorded/);
    expect(sent.seen[0].body).toEqual({
      payment_method: 'cash',
      customer: {
        name: 'Esi Test',
        phone: '024 123 4567',
        email: 'esi@example.com',
        consent_text: CONSENT_TEXT,
      },
      lines: [{ item_id: 1, quantity: 2, unit_price: '1100.50' }],
    });
  });

  it('an untouched price sends no unit_price and the sale uses the list price', async () => {
    const sent = capture('post', '/api/v1/sales/', () =>
      HttpResponse.json(mockStore.sales[0], { status: 201 }),
    );
    server.use(sent.handler);
    renderApp('/sell', { as: 'front_staff' });
    await addItem();
    click('Next: customer');
    await fillCustomer();
    click('Next: payment');
    await screen.findByRole('heading', { level: 2, name: 'Payment' });
    type('Payment method', 'card');
    click('Next: confirm');
    await screen.findByRole('heading', { level: 2, name: 'Confirm sale' });
    click('Confirm sale');
    await screen.findByText(/is recorded/);
    expect(sent.seen[0].body).toEqual({
      payment_method: 'card',
      customer: { name: 'Esi Test', phone: '024 123 4567', consent_text: CONSENT_TEXT },
      lines: [{ item_id: 1, quantity: 1 }],
    });
  });
});

describe('sell screen, Day 14: customer step (F14.10, F14.14)', () => {
  it('finds an existing customer by phone in any format and uses the stored name; axe clean', async () => {
    const { container } = renderApp('/sell', { as: 'front_staff' });
    await addItem();
    click('Next: customer');
    await screen.findByRole('heading', { level: 2, name: 'Customer' });
    type('Customer phone', '+233 24 123 4567');
    click('Find customer');
    expect(await screen.findByText(/Existing customer CUS-000001: Akua Serwaa/)).toBeTruthy();
    expect(screen.getByText(/The name on record is used/)).toBeTruthy();
    const name = screen.getByLabelText('Customer name') as HTMLInputElement;
    expect(name.value).toBe('Akua Serwaa');
    expect(name.readOnly).toBe(true);
    expect((screen.getByLabelText('Customer email (optional)') as HTMLInputElement).value).toBe(
      'akua@example.com',
    );
    expect(await axe(container)).toHaveNoViolations();
  });

  it('a user who may edit customers can correct the name of an existing customer', async () => {
    mockSession.workingBranch = branchA;
    renderApp('/sell', { as: 'super_admin' });
    await addItem();
    click('Next: customer');
    await screen.findByRole('heading', { level: 2, name: 'Customer' });
    type('Customer phone', '0241234567');
    click('Find customer');
    await screen.findByText(/You can correct the name below/);
    expect((screen.getByLabelText('Customer name') as HTMLInputElement).readOnly).toBe(false);
  });

  it('says a new number creates a customer, and checks the phone format and the name', async () => {
    renderApp('/sell', { as: 'front_staff' });
    await addItem();
    click('Next: customer');
    await screen.findByRole('heading', { level: 2, name: 'Customer' });
    type('Customer phone', '12');
    click('Find customer');
    expect(await screen.findByText('Enter a phone number such as 024 123 4567.')).toBeTruthy();
    type('Customer phone', '055 999 8888');
    click('Find customer');
    expect(await screen.findByText(/No customer with this number yet/)).toBeTruthy();
    click('Next: payment');
    expect(await screen.findByText('Enter the customer name.')).toBeTruthy();
    expect(screen.getByRole('heading', { level: 2, name: 'Customer' })).toBeTruthy();
    type('Customer email (optional)', 'not-an-email');
    type('Customer name', 'New Buyer');
    click('Next: payment');
    expect(await screen.findByText(/Enter a valid email address/)).toBeTruthy();
  });

  it('shows the server message for a phone it refuses and returns to the customer step', async () => {
    renderApp('/sell', { as: 'front_staff' });
    await addItem();
    click('Next: customer');
    await fillCustomer('024 123 4567', 'Esi Test');
    click('Next: payment');
    await screen.findByRole('heading', { level: 2, name: 'Payment' });
    type('Payment method', 'cash');
    server.use(
      http.post('/api/v1/sales/', () =>
        apiError(400, 'validation_error', 'Check the highlighted fields.', [
          { field: 'customer.phone', message: 'This is not a Ghana phone number.' },
        ]),
      ),
    );
    click('Next: confirm');
    await screen.findByRole('heading', { level: 2, name: 'Confirm sale' });
    click('Confirm sale');
    expect(await screen.findAllByText('This is not a Ghana phone number.')).not.toHaveLength(0);
    expect(screen.getByRole('heading', { level: 2, name: 'Customer' })).toBeTruthy();
  });

  it('a recorded sale reuses the customer on record and creates none twice', async () => {
    renderApp('/sell', { as: 'front_staff' });
    await addItem();
    click('Next: customer');
    await fillCustomer('024 123 4567', 'Someone Else');
    click('Next: payment');
    await screen.findByRole('heading', { level: 2, name: 'Payment' });
    type('Payment method', 'cash');
    click('Next: confirm');
    await screen.findByRole('heading', { level: 2, name: 'Confirm sale' });
    click('Confirm sale');
    // the phone is the identity: the stored name is shown, and no second customer is made
    expect(await screen.findByText('Customer: Akua Serwaa')).toBeTruthy();
    await waitFor(() => expect(mockStore.customers).toHaveLength(3));
  });
});

describe('sell screen, Day 14: item without a minimum (F14.15)', () => {
  it('warns on the line and shows the server refusal; the sale is not recorded', async () => {
    const row = mockStore.items.find((i) => i.id === 1)!;
    row.min_price = null;
    row.needs_minimum = true;
    renderApp('/sell', { as: 'front_staff' });
    await addItem();
    expect(screen.getByText(/has no minimum price yet, so the sale will be refused/)).toBeTruthy();
    click('Next: customer');
    await fillCustomer();
    click('Next: payment');
    await screen.findByRole('heading', { level: 2, name: 'Payment' });
    type('Payment method', 'cash');
    click('Next: confirm');
    await screen.findByRole('heading', { level: 2, name: 'Confirm sale' });
    click('Confirm sale');
    expect(
      (await screen.findAllByText('This item has no minimum price yet, so it cannot be sold.'))
        .length,
    ).toBeGreaterThan(0);
    expect(mockStore.sales).toHaveLength(2);
  });

  it('shows the consent wording where the details are collected and sends it only for a new customer (F15.12)', async () => {
    const sent = capture('post', '/api/v1/sales/', () =>
      HttpResponse.json(mockStore.sales[0], { status: 201 }),
    );
    server.use(sent.handler);
    renderApp('/sell', { as: 'front_staff' });
    await addItem();
    click('Next: customer');
    await screen.findByRole('heading', { level: 2, name: 'Customer' });
    expect(screen.getByText(CONSENT_TEXT, { exact: false })).toBeTruthy();
    type('Customer phone', '+233 24 123 4567');
    click('Find customer');
    await screen.findByText(/Existing customer CUS-000001/);
    click('Next: payment');
    await screen.findByRole('heading', { level: 2, name: 'Payment' });
    type('Payment method', 'cash');
    click('Next: confirm');
    await screen.findByRole('heading', { level: 2, name: 'Confirm sale' });
    click('Confirm sale');
    await screen.findByText(/is recorded/);
    expect(
      (sent.seen[0].body as { customer: Record<string, unknown> }).customer,
    ).not.toHaveProperty('consent_text');
  });
});
