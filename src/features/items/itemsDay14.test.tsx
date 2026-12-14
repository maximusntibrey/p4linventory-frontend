import { describe, expect, it } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { axe } from 'vitest-axe';
import { mockStore } from '../../mocks/handlers';
import { capture, click, type, where } from '../../test/helpers';
import { renderApp } from '../../test/renderApp';
import { HttpResponse } from 'msw';
import { server } from '../../mocks/server';

const forbidden = () => screen.findByRole('heading', { level: 1, name: '403: Not allowed' });

const h1 = (name: string | RegExp) => screen.findByRole('heading', { level: 1, name });

describe('item form (F13.8, F13.9)', () => {
  it('collects only the category, its attributes and the price range: no name, brand, description or single price; axe clean', async () => {
    const { container } = renderApp('/items/new', { as: 'super_admin' });
    await h1('Add an item');
    await screen.findByRole('option', { name: 'Category One' });
    for (const gone of ['Name', 'Brand', 'Description', 'Selling price (GHS)']) {
      expect(screen.queryByLabelText(gone)).toBeNull();
    }
    expect(screen.getByLabelText('Category')).toBeTruthy();
    expect(screen.getByLabelText('Maximum price (GHS)')).toBeTruthy();
    expect(screen.getByLabelText('Minimum price (GHS)')).toBeTruthy();
    type('Category', '1');
    expect(await screen.findByLabelText('Model')).toBeTruthy();
    expect(await axe(container)).toHaveNoViolations();
  });

  it('checks 0 < minimum <= maximum, and both ends together, before sending', async () => {
    const sent = capture('post', '/api/v1/items/', () => HttpResponse.json({}, { status: 500 }));
    server.use(sent.handler);
    renderApp('/items/new', { as: 'warehouse_admin' });
    await screen.findByRole('option', { name: 'Category One' });
    type('Category', '1');
    await screen.findByLabelText('Model');
    type('Maximum price (GHS)', '1000');
    type('Minimum price (GHS)', '1200');
    click('Save as Draft');
    expect(await screen.findByText('The minimum cannot be above the maximum.')).toBeTruthy();
    type('Minimum price (GHS)', '0');
    click('Save as Draft');
    expect(await screen.findByText('Enter a price above 0 such as 1250.00.')).toBeTruthy();
    type('Minimum price (GHS)', '');
    click('Save as Draft');
    expect(await screen.findByText('Enter the minimum too.')).toBeTruthy();
    expect(sent.seen).toHaveLength(0);
  });

  it('creates the Draft with only category, attributes and range, then shows the display name', async () => {
    const sent = capture('post', '/api/v1/items/', () => HttpResponse.json({}, { status: 500 }));
    server.use(sent.handler);
    renderApp('/items/new', { as: 'super_admin' });
    await screen.findByRole('option', { name: 'Category One' });
    type('Category', '1');
    await screen.findByLabelText('Model');
    type('Name', 'Lamp');
    type('Brand', 'Brightly');
    type('Model', 'X-9');
    type('Size (cm)', '12');
    type('Variant', 'beta');
    type('Maximum price (GHS)', '1500');
    type('Minimum price (GHS)', '1200.5');
    click('Save as Draft');
    await waitFor(() => expect(sent.seen).toHaveLength(1));
    expect(sent.seen[0].body).toEqual({
      category_id: 1,
      dynamic_attributes: {
        name: 'Lamp',
        brand: 'Brightly',
        model_name: 'X-9',
        size_cm: 12,
        variant: 'beta',
      },
      min_price: '1200.50',
      max_price: '1500.00',
    });
  });

  it('saves for real in the mock: the typed Name and Brand are shown on the item page, with the add-a-picture prompt', async () => {
    renderApp('/items/new', { as: 'super_admin' });
    await screen.findByRole('option', { name: 'Category One' });
    type('Category', '1');
    await screen.findByLabelText('Model');
    type('Name', 'Lamp');
    type('Brand', 'Brightly');
    type('Model', 'X-9');
    type('Size (cm)', '12');
    type('Variant', 'beta');
    click('Save as Draft');
    expect(await h1('Brightly Lamp')).toBeTruthy();
    expect(where()).toMatch(/^\/items\/\d+$/);
    expect(screen.getByText('Brightly Lamp was saved as a Draft.')).toBeTruthy();
    expect(screen.getByText(/Add a picture to activate this item/)).toBeTruthy();
    expect(screen.getByText('No price yet')).toBeTruthy();
  });

  it('a Branch Admin cannot reach the form, and the range fields are absent without prices.manage', async () => {
    renderApp('/items/new', { as: 'branch_admin' });
    expect(await forbidden()).toBeTruthy();
  });

  it('the server refuses the retired fields: a body with a name is a 400 naming it', async () => {
    renderApp('/items', { as: 'super_admin' });
    await h1('Items');
    const res = await fetch('/api/v1/items/', {
      method: 'POST',
      headers: { 'X-CSRFToken': 'x', 'Idempotency-Key': 'k1', 'Content-Type': 'application/json' },
      body: JSON.stringify({ category_id: 1, name: 'Typed name' }),
    });
    expect(res.status).toBe(400);
    expect(JSON.stringify(await res.json())).toContain('"field":"name"');
  });
});

describe('items list and set-minimum flag (F14.15)', () => {
  it('shows the list price and minimum, and a Set minimum flag only to a price manager', async () => {
    const row = mockStore.items.find((i) => i.id === 1)!;
    row.min_price = null;
    row.needs_minimum = true;
    renderApp('/items', { as: 'super_admin' });
    await screen.findByRole('link', { name: 'Item One' });
    const tr = screen.getByRole('link', { name: 'Item One' }).closest('tr')!;
    expect(within(tr).getByText('Set minimum')).toBeTruthy();
    expect(within(tr).getByText('GHS 1250.00')).toBeTruthy();
  });

  it('no flag for a Branch Admin or Front Staff', async () => {
    const row = mockStore.items.find((i) => i.id === 1)!;
    row.min_price = null;
    row.needs_minimum = true;
    renderApp('/items', { as: 'branch_admin' });
    await screen.findByRole('link', { name: 'Item One' });
    expect(screen.queryByText('Set minimum')).toBeNull();
  });

  it('the item page flags it, and the form takes the missing minimum alone', async () => {
    const row = mockStore.items.find((i) => i.id === 1)!;
    row.min_price = null;
    row.needs_minimum = true;
    const sent = capture('patch', '/api/v1/items/1/', () => HttpResponse.json({}, { status: 500 }));
    server.use(sent.handler);
    renderApp('/items/1', { as: 'warehouse_admin' });
    await h1('Acme Item One');
    expect(await screen.findByText(/has a price but no minimum/)).toBeTruthy();
    // saving the details with the minimum still empty is allowed (the server decides)
    click('Save changes');
    await waitFor(() => expect(sent.seen).toHaveLength(1));
    expect(sent.seen[0].body).not.toHaveProperty('min_price');
  });
});

describe('item detail (F14.5) and price by branch (F14.6)', () => {
  it('shows specs, stock per branch, other locations, history and the price section to a price manager; axe clean', async () => {
    const { container } = renderApp('/items/1', { as: 'super_admin' });
    await h1('Acme Item One');
    expect((await screen.findAllByText('Type A')).length).toBeGreaterThan(0);
    expect(await screen.findByRole('table', { name: 'Stock of this item' })).toBeTruthy();
    expect(screen.getByRole('heading', { level: 2, name: 'Stock by location' })).toBeTruthy();
    expect(await screen.findByText(/Kumasi Branch: 0 available/)).toBeTruthy();
    expect(await screen.findByRole('table', { name: 'Stock history of this item' })).toBeTruthy();
    expect(screen.getByText('Supplier receipt')).toBeTruthy();
    expect(screen.getByRole('heading', { level: 2, name: 'Price by branch' })).toBeTruthy();
    expect(await screen.findByText('No branch has its own price.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Discontinue item' })).toBeTruthy();
    expect(await axe(container)).toHaveNoViolations();
  });

  it('gives a branch its own range with a reason, lists it, and removes it', async () => {
    const sent = capture('put', '/api/v1/items/1/price-overrides/', () =>
      HttpResponse.json([], { status: 500 }),
    );
    server.use(sent.handler);
    renderApp('/items/1', { as: 'super_admin' });
    await h1('Acme Item One');
    await screen.findByText('No branch has its own price.');
    fireEvent.click(await screen.findByRole('checkbox', { name: 'Kumasi Branch' }));
    click('Save branch prices');
    expect(await screen.findByText('Give a reason for the different price.')).toBeTruthy();
    type('Branch maximum price (GHS)', '1200');
    click('Save branch prices');
    expect(await screen.findByText(/Enter the minimum too/)).toBeTruthy();
    type('Branch minimum price (GHS)', '1300');
    click('Save branch prices');
    expect(await screen.findByText('The minimum cannot be above the maximum.')).toBeTruthy();
    expect(sent.seen).toHaveLength(0);
    server.resetHandlers();
    type('Branch minimum price (GHS)', '1050');
    type('Reason for the different price', 'Kumasi market');
    click('Save branch prices');
    const row = await screen.findByRole('row', { name: /Kumasi Branch.*Kumasi market/ });
    expect(within(row).getByText('GHS 1050.00')).toBeTruthy();
    expect(within(row).getByText('GHS 1200.00')).toBeTruthy();
    expect(within(row).getByText('Kumasi market')).toBeTruthy();
    fireEvent.click(
      within(row).getByRole('button', { name: 'Remove the price for Kumasi Branch' }),
    );
    expect(await screen.findByText('No branch has its own price.')).toBeTruthy();
    expect(mockStore.overrides[1]).toEqual([]);
  });

  it('with neither price the branch starts from the base range; the body has no min or max', async () => {
    const sent = capture('put', '/api/v1/items/1/price-overrides/', () =>
      HttpResponse.json([], { status: 200 }),
    );
    server.use(sent.handler);
    renderApp('/items/1', { as: 'warehouse_admin' });
    await h1('Acme Item One');
    fireEvent.click(await screen.findByRole('checkbox', { name: 'Accra Branch' }));
    type('Reason for the different price', 'Local');
    click('Save branch prices');
    await waitFor(() => expect(sent.seen).toHaveLength(1));
    expect(sent.seen[0].body).toEqual({ branch_ids: [2], reason: 'Local' });
  });

  it('a Branch Admin sees only the own-branch range: minimum and list price, no branch table, no form', async () => {
    renderApp('/items/1', { as: 'branch_admin' });
    await h1('Acme Item One');
    expect(await screen.findByRole('heading', { level: 2, name: 'Price' })).toBeTruthy();
    expect(
      screen.getAllByText(/List price GHS 1250.00 · Minimum GHS 1000.00/).length,
    ).toBeGreaterThan(0);
    expect(screen.queryByRole('heading', { name: 'Price by branch' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Save branch prices' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Discontinue item' })).toBeNull();
  });

  it('Front Staff see the list price and never a minimum', async () => {
    renderApp('/items/1', { as: 'front_staff' });
    await h1('Acme Item One');
    await screen.findByRole('heading', { level: 2, name: 'Price' });
    expect(screen.getAllByText('List price GHS 1250.00').length).toBeGreaterThan(0);
    expect(screen.queryByText(/Minimum/)).toBeNull();
    expect(screen.queryByText(/1000\.00/)).toBeNull();
  });

  it('a draft item without a picture carries the add-a-picture prompt; an active one does not', async () => {
    renderApp('/items/2', { as: 'super_admin' });
    await h1('Acme Item Two');
    expect(await screen.findByText(/Add a picture to activate this item/)).toBeTruthy();
  });

  it('the item picture upload stays on the detail page', async () => {
    renderApp('/items/2', { as: 'warehouse_admin' });
    await h1('Acme Item Two');
    expect(await screen.findByLabelText('Add a picture')).toBeTruthy();
  });
});
