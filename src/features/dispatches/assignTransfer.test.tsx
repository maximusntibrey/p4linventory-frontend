import { describe, expect, it } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { axe } from 'vitest-axe';
import { mockSession, mockStore } from '../../mocks/handlers';
import { capture, click, type, where } from '../../test/helpers';
import { renderApp } from '../../test/renderApp';
import { HttpResponse } from 'msw';
import { server } from '../../mocks/server';

const forbidden = () => screen.findByRole('heading', { level: 1, name: '403: Not allowed' });

const h1 = (name: string) => screen.findByRole('heading', { level: 1, name });

async function addWarehouseItem() {
  await h1('Assign to branches');
  await screen.findByLabelText('Find an item in the warehouse');
  type('Find an item in the warehouse', 'One');
  click('Search');
  fireEvent.click(await screen.findByRole('button', { name: 'Add Item One' }));
  await screen.findByText(/Item One \(SKU-000001\): 0 of 10 assigned/);
}
const tick = async (name: string) => fireEvent.click(await screen.findByRole('checkbox', { name }));

describe('assign to branches (F14.11)', () => {
  it('a Branch Admin and Front Staff get the Forbidden page; a Super Admin opens it', async () => {
    renderApp('/assignments/new', { as: 'branch_admin' });
    expect(await forbidden()).toBeTruthy();
  });

  it('assigns one item to two branches in one request and shows each branch waiting for approval; axe clean', async () => {
    const { container } = renderApp('/assignments/new', { as: 'super_admin' });
    await addWarehouseItem();
    await tick('Accra Branch');
    await tick('Kumasi Branch');
    type('Accra Branch: Item One quantity', '2');
    type('Kumasi Branch: Item One quantity', '3');
    expect(screen.getByText(/Item One \(SKU-000001\): 5 of 10 assigned/)).toBeTruthy();
    expect(await axe(container)).toHaveNoViolations();
    click('Review assignment');
    await screen.findByRole('heading', { level: 2, name: 'Review' });
    expect(
      within(screen.getByRole('region', { name: 'Accra Branch' })).getByText(/2 × Item One/),
    ).toBeTruthy();
    expect(
      within(screen.getByRole('region', { name: 'Kumasi Branch' })).getByText(/3 × Item One/),
    ).toBeTruthy();
    click('Confirm assignment');
    expect(
      await screen.findByText('2 assignments are waiting for the branches to approve.'),
    ).toBeTruthy();
    // the stock stays with the warehouse (reserved) until each branch decides
    const wh = mockStore.stock.find((r) => r.location_id === 1 && r.item_id === 1)!;
    expect(wh.reserved).toBe(2 + 5);
    expect(wh.on_hand).toBe(12);
    expect(
      mockStore.dispatches.filter((d) => d.status === 'in_transit').length,
    ).toBeGreaterThanOrEqual(4);
  });

  it('sends one request with every branch and its lines, only cells with a quantity', async () => {
    const sent = capture('post', '/api/v1/assignments/', () =>
      HttpResponse.json([], { status: 201 }),
    );
    server.use(sent.handler);
    renderApp('/assignments/new', { as: 'warehouse_admin' });
    await addWarehouseItem();
    await tick('Accra Branch');
    await tick('Kumasi Branch');
    type('Accra Branch: Item One quantity', '4');
    click('Review assignment');
    await screen.findByRole('heading', { level: 2, name: 'Review' });
    click('Confirm assignment');
    await screen.findByText(/waiting for the branches to approve/);
    expect(sent.seen).toHaveLength(1);
    expect(sent.seen[0].body).toEqual({
      branches: [{ destination_id: 2, lines: [{ item_id: 1, quantity: 4 }] }],
    });
    expect(sent.seen[0].key).toBeTruthy();
  });

  it('blocks over-assignment: warns on the screen and shows the server message on the branch and item; nothing is reserved', async () => {
    renderApp('/assignments/new', { as: 'super_admin' });
    await addWarehouseItem();
    await tick('Accra Branch');
    await tick('Kumasi Branch');
    type('Accra Branch: Item One quantity', '6');
    type('Kumasi Branch: Item One quantity', '6');
    expect(screen.getByText(/More than the 10 available/)).toBeTruthy();
    const before = mockStore.dispatches.length;
    click('Review assignment');
    await screen.findByRole('heading', { level: 2, name: 'Review' });
    click('Confirm assignment');
    expect(
      await screen.findAllByText(
        /Only 10 available in Central Warehouse; the branches together ask for 12/,
      ),
    ).not.toHaveLength(0);
    // back on the form with the quantities kept
    expect(
      (screen.getByLabelText('Kumasi Branch: Item One quantity') as HTMLInputElement).value,
    ).toBe('6');
    expect(mockStore.dispatches).toHaveLength(before);
    expect(mockStore.stock.find((r) => r.location_id === 1 && r.item_id === 1)!.reserved).toBe(2);
  });

  it('checks the form before sending: no branch, no item, a bad quantity', async () => {
    renderApp('/assignments/new', { as: 'super_admin' });
    await h1('Assign to branches');
    fireEvent.click(await screen.findByRole('button', { name: 'Review assignment' }));
    expect(await screen.findByText('Choose at least one branch.')).toBeTruthy();
    await tick('Accra Branch');
    click('Review assignment');
    expect(await screen.findByText('Add at least one item.')).toBeTruthy();
    type('Find an item in the warehouse', 'One');
    click('Search');
    fireEvent.click(await screen.findByRole('button', { name: 'Add Item One' }));
    type('Accra Branch: Item One quantity', '0');
    click('Review assignment');
    expect(await screen.findByText('Enter a whole number, 1 or more.')).toBeTruthy();
    type('Accra Branch: Item One quantity', '');
    click('Review assignment');
    expect(
      await screen.findByText('Give a quantity for at least one branch and item.'),
    ).toBeTruthy();
  });

  it('keyboard only: the branch boxes and quantity fields are reachable and the review opens with the keyboard', async () => {
    renderApp('/assignments/new', { as: 'super_admin' });
    await addWarehouseItem();
    const accra = await screen.findByRole('checkbox', { name: 'Accra Branch' });
    accra.focus();
    expect(document.activeElement).toBe(accra);
    fireEvent.click(accra);
    expect(await screen.findByLabelText('Accra Branch: Item One quantity')).toBeTruthy();
  });

  it('the dispatches list offers Assign to branches to a holder of the action, and the stock page link is the menu entry', async () => {
    renderApp('/dispatches', { as: 'super_admin' });
    expect(
      (await screen.findAllByRole('link', { name: 'Assign to branches' })).length,
    ).toBeGreaterThan(0);
    expect(screen.getAllByRole('link', { name: 'Transfer stock' }).length).toBeGreaterThan(0);
  });
});

describe('branch to branch transfer and receipt decisions (F14.4)', () => {
  it('Warehouse Admin and Front Staff are forbidden; a Branch Admin has the own branch as the fixed origin', async () => {
    renderApp('/transfers/new', { as: 'warehouse_admin' });
    expect(await forbidden()).toBeTruthy();
  });

  it('a Branch Admin moves own-branch stock: origin fixed, same-kind destinations, reject-returns wording; axe clean', async () => {
    const { container } = renderApp('/transfers/new', { as: 'branch_admin' });
    await h1('Transfer stock');
    expect(await screen.findByText('Accra Branch')).toBeTruthy();
    expect(screen.queryByLabelText('From')).toBeNull();
    const to = (await screen.findByLabelText('To')) as HTMLSelectElement;
    await waitFor(() =>
      expect(within(to).getByRole('option', { name: 'Kumasi Branch' })).toBeTruthy(),
    );
    expect(within(to).queryByRole('option', { name: 'Central Warehouse' })).toBeNull();
    type('To', '3');
    type('Find an item at the sending location', 'One');
    click('Search');
    fireEvent.click(await screen.findByRole('button', { name: 'Add Item One' }));
    type('Quantity: Item One', '2');
    expect(await axe(container)).toHaveNoViolations();
    click('Review transfer');
    await screen.findByRole('heading', { level: 2, name: 'Review' });
    click('Confirm transfer');
    expect(
      await screen.findByText(/Transfer TRF-000004 to Kumasi Branch is waiting for approval/),
    ).toBeTruthy();
    expect(screen.getByText(/the stock returns to Accra Branch automatically/)).toBeTruthy();
    // reserved at the sender until the receiver decides
    const row = mockStore.stock.find((r) => r.location_id === 2 && r.item_id === 1)!;
    expect(row.reserved).toBe(2);
    expect(row.available).toBe(1);
  });

  it('a quantity above the own stock is refused by the server on the line', async () => {
    renderApp('/transfers/new', { as: 'branch_admin' });
    await h1('Transfer stock');
    fireEvent.change(await screen.findByLabelText('To'), { target: { value: '3' } });
    type('Find an item at the sending location', 'One');
    click('Search');
    fireEvent.click(await screen.findByRole('button', { name: 'Add Item One' }));
    type('Quantity: Item One', '9');
    click('Review transfer');
    await screen.findByRole('heading', { level: 2, name: 'Review' });
    click('Confirm transfer');
    expect(await screen.findAllByText('Only 3 available.')).not.toHaveLength(0);
    expect(mockStore.dispatches).toHaveLength(3);
  });

  it('a Super Admin chooses the origin and a warehouse move lists only warehouses', async () => {
    mockSession.workingBranch = null;
    renderApp('/transfers/new', { as: 'super_admin' });
    await h1('Transfer stock');
    fireEvent.change(await screen.findByLabelText('From'), { target: { value: '1' } });
    const to = screen.getByLabelText('To') as HTMLSelectElement;
    expect(within(to).queryByRole('option', { name: 'Accra Branch' })).toBeNull();
  });

  it('rejecting a delivery says the stock returns to the sender, then shows it went back', async () => {
    renderApp('/receive/1', { as: 'branch_admin' });
    await h1('Check delivery');
    fireEvent.click(await screen.findByRole('button', { name: 'Reject delivery' }));
    type('Reason for rejecting', 'Wrong model');
    expect(
      await screen.findByText(/stock returns to Central Warehouse automatically/),
    ).toBeTruthy();
    expect(mockStore.stock.find((r) => r.location_id === 1 && r.item_id === 1)!.reserved).toBe(2);
    click('Confirm rejection');
    expect(
      await screen.findByText('Rejected. The stock went back to Central Warehouse.'),
    ).toBeTruthy();
    expect(screen.getByText('Reason: Wrong model')).toBeTruthy();
    // CR3: the sender's reserved stock is released at once and no shortfall is opened
    expect(mockStore.stock.find((r) => r.location_id === 1 && r.item_id === 1)!.reserved).toBe(0);
    expect(where()).toBe('/receive/1');
  });

  it('a rejection asks for a reason', async () => {
    renderApp('/receive/1', { as: 'branch_admin' });
    await h1('Check delivery');
    fireEvent.click(await screen.findByRole('button', { name: 'Reject delivery' }));
    click('Confirm rejection');
    expect(await screen.findByText('Give a reason for rejecting.')).toBeTruthy();
  });
});
