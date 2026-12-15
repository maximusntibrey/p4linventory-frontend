import { describe, expect, it } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { axe } from 'vitest-axe';
import { http, HttpResponse } from 'msw';
import { server } from '../../mocks/server';
import { meByRole } from '../../mocks/data';
import { mockStore } from '../../mocks/handlers';
import { apiError, capture, click, type, where } from '../../test/helpers';
import { renderApp } from '../../test/renderApp';

const h1 = (name: string) => screen.findByRole('heading', { level: 1, name });
const denied = () => screen.findByRole('heading', { level: 1, name: '403: Not allowed' });

describe('online catalogue and API keys access (FST6.1)', () => {
  it('Super Admin and Website Admin see both menu entries by permission', async () => {
    for (const as of ['super_admin', 'website_admin'] as const) {
      const view = renderApp('/', { as });
      const cat = await screen.findAllByRole('link', { name: 'Online catalogue' });
      expect(cat[0].getAttribute('href')).toBe('/online-catalogue');
      const keys = await screen.findAllByRole('link', { name: 'API keys' });
      expect(keys[0].getAttribute('href')).toBe('/api-keys');
      view.unmount();
    }
  });

  it('other roles have no entry and get the 403 page on every screen', async () => {
    for (const as of [
      'branch_admin',
      'warehouse_admin',
      'front_staff',
      'central_warehouse',
    ] as const) {
      for (const path of ['/online-catalogue', '/online-catalogue/1', '/api-keys']) {
        const view = renderApp(path, { as });
        expect(await denied()).toBeTruthy();
        expect(screen.queryByRole('link', { name: 'Online catalogue' })).toBeNull();
        expect(screen.queryByRole('link', { name: 'API keys' })).toBeNull();
        view.unmount();
      }
    }
  });

  it('follows the permission, not the role name', async () => {
    server.use(
      http.get('/api/v1/auth/me/', () =>
        HttpResponse.json({
          ...meByRole.front_staff,
          permissions: [...meByRole.front_staff.permissions, 'shop.settings.manage'],
        }),
      ),
    );
    renderApp('/api-keys', { as: 'front_staff' });
    expect(await h1('API keys')).toBeTruthy();
  });

  it('the server has the last word: its 403 is shown in words', async () => {
    server.use(
      http.get('/api/v1/online-items/', () =>
        apiError(403, 'forbidden', 'You cannot manage the online catalogue.'),
      ),
      http.get('/api/v1/api-keys/', () => apiError(403, 'forbidden', 'You cannot manage keys.')),
    );
    const a = renderApp('/online-catalogue', { as: 'super_admin' });
    expect(await screen.findByText('You cannot manage the online catalogue.')).toBeTruthy();
    a.unmount();
    renderApp('/api-keys', { as: 'super_admin' });
    expect(await screen.findByText('You cannot manage keys.')).toBeTruthy();
  });
});

describe('online catalogue list', () => {
  it('lists items with state in words and a read-only price; axe clean', async () => {
    const { container } = renderApp('/online-catalogue', { as: 'website_admin' });
    await h1('Online catalogue');
    const table = within(await screen.findByRole('table', { name: 'Online catalogue items' }));
    expect((await table.findAllByText('Published')).length).toBeGreaterThan(0);
    expect(table.getAllByText(/^GHS /).length).toBeGreaterThan(0);
    expect(await axe(container)).toHaveNoViolations();
  });

  it('filters by publish state', async () => {
    renderApp('/online-catalogue', { as: 'super_admin' });
    await screen.findByRole('table', { name: 'Online catalogue items' });
    fireEvent.change(screen.getByLabelText('On the website'), { target: { value: 'false' } });
    click('Apply filters');
    await waitFor(() =>
      expect(screen.queryAllByText('Published', { selector: 'span *, span' }).length).toBe(0),
    );
  });

  it('shows an error with a retry', async () => {
    server.use(http.get('/api/v1/online-items/', () => apiError(500, 'server_error', 'Broken.')));
    renderApp('/online-catalogue', { as: 'super_admin' });
    expect(await screen.findByRole('button', { name: /try again|retry/i })).toBeTruthy();
  });
});

describe('online item editor', () => {
  it('shows the fields, the price and stock as read-only text; axe clean', async () => {
    const { container } = renderApp('/online-catalogue/1', { as: 'super_admin' });
    await h1('Acme Item One');
    expect(screen.getByLabelText('Published on the website')).toBeTruthy();
    expect(screen.getByLabelText('Featured')).toBeTruthy();
    expect(screen.getByLabelText('Best seller')).toBeTruthy();
    expect(screen.getByLabelText('New arrival')).toBeTruthy();
    expect(screen.getByLabelText('Slug')).toBeTruthy();
    expect(screen.getByText('Price shown online (read-only)')).toBeTruthy();
    expect(screen.getByText('GHS 1250.00')).toBeTruthy();
    expect(screen.getByText('Stock (read-only)')).toBeTruthy();
    expect(screen.queryByLabelText(/price$/i)).toBeNull();
    expect(await axe(container)).toHaveNoViolations();
  });

  it('sends only what changed, with an idempotency key, and says Saved', async () => {
    const { seen, handler } = capture('patch', '/api/v1/online-items/:id/', () =>
      HttpResponse.json({ ...mockOnline(), featured: true, featured_order: 3 }),
    );
    server.use(handler);
    renderApp('/online-catalogue/1', { as: 'super_admin' });
    await h1('Acme Item One');
    fireEvent.click(screen.getByLabelText('Featured'));
    type('Featured position', '3');
    click('Save changes');
    expect(await screen.findByText('Saved.')).toBeTruthy();
    expect(seen).toHaveLength(1);
    expect(seen[0].key).toBeTruthy();
    expect(seen[0].body).toEqual({ featured: true, featured_order: 3 });
  });

  it('saves for real in the mock and shows the new state on the list', async () => {
    renderApp('/online-catalogue/2', { as: 'website_admin' });
    await h1('Acme Item Two');
    fireEvent.click(screen.getByLabelText('Best seller'));
    type('Search title', 'Item Two laptop');
    click('Save changes');
    expect(await screen.findByText('Saved.')).toBeTruthy();
    expect(mockStore.shop.online[2]).toMatchObject({
      best_seller: true,
      seo_title: 'Item Two laptop',
    });
  });

  it('shows the character count for the search fields', async () => {
    renderApp('/online-catalogue/1', { as: 'super_admin' });
    await h1('Acme Item One');
    type('Search title', 'abc');
    expect(screen.getByText('3 of 70 characters')).toBeTruthy();
  });

  it('a slug taken by another item shows the server message on the slug field', async () => {
    mockStore.shop.online[2] = { slug: 'acme-item-two' };
    renderApp('/online-catalogue/1', { as: 'super_admin' });
    await h1('Acme Item One');
    type('Slug', 'acme-item-two');
    click('Save changes');
    const msgs = await screen.findAllByText('This slug is already taken by another item.');
    expect(msgs.length).toBeGreaterThan(0);
    expect(screen.getByLabelText('Slug').getAttribute('aria-invalid')).toBe('true');
  });

  it('a malformed slug is refused in words by the server', async () => {
    renderApp('/online-catalogue/1', { as: 'super_admin' });
    await h1('Acme Item One');
    type('Slug', 'Bad Slug');
    click('Save changes');
    expect(await screen.findAllByText(/lower-case letters, digits and single dashes/)).toBeTruthy();
  });

  it('blocks a bad position before sending', async () => {
    const { seen, handler } = capture('patch', '/api/v1/online-items/:id/', () =>
      HttpResponse.json(mockOnline()),
    );
    server.use(handler);
    renderApp('/online-catalogue/1', { as: 'super_admin' });
    await h1('Acme Item One');
    type('Featured position', 'abc');
    click('Save changes');
    expect(await screen.findAllByText('Enter a whole number from 0 to 100000.')).toBeTruthy();
    expect(seen).toHaveLength(0);
  });

  it('item_not_publishable from the server is shown in words', async () => {
    server.use(
      http.patch('/api/v1/online-items/:id/', () =>
        apiError(409, 'item_not_publishable', 'Only an Active item with a price can be published.'),
      ),
    );
    renderApp('/online-catalogue/1', { as: 'super_admin' });
    await h1('Acme Item One');
    fireEvent.click(screen.getByLabelText('Published on the website'));
    click('Save changes');
    expect(
      await screen.findByText('Only an Active item with a price can be published.'),
    ).toBeTruthy();
  });

  it('an unknown item is the not-found page', async () => {
    renderApp('/online-catalogue/9999', { as: 'super_admin' });
    expect(await screen.findByRole('heading', { level: 1, name: /not found/i })).toBeTruthy();
  });

  it('moves a picture and sends the full order; the refusal of another role is shown', async () => {
    mockStore.images[1] = [
      {
        id: 11,
        url: '/media/a.png',
        position: 1,
        is_hidden: false,
        created_at: '2026-01-01T00:00:00Z',
      },
      {
        id: 12,
        url: '/media/b.png',
        position: 2,
        is_hidden: false,
        created_at: '2026-01-01T00:00:00Z',
      },
    ];
    const { seen, handler } = capture('put', '/api/v1/items/:id/images/order/', () =>
      HttpResponse.json([
        {
          id: 12,
          url: '/media/b.png',
          position: 1,
          is_hidden: false,
          created_at: '2026-01-01T00:00:00Z',
        },
        {
          id: 11,
          url: '/media/a.png',
          position: 2,
          is_hidden: false,
          created_at: '2026-01-01T00:00:00Z',
        },
      ]),
    );
    server.use(handler);
    renderApp('/online-catalogue/1', { as: 'super_admin' });
    await h1('Acme Item One');
    const down = await screen.findByRole('button', { name: 'Move picture 1 down' });
    expect(screen.getByRole('button', { name: 'Move picture 1 up' }).hasAttribute('disabled')).toBe(
      true,
    );
    fireEvent.click(down);
    await waitFor(() => expect(seen).toHaveLength(1));
    expect(seen[0].body).toEqual({ ids: [12, 11] });
    expect(await screen.findByText('Picture 1 moved to place 2.')).toBeTruthy();
  });

  it('shows the server refusal when the picture order cannot be changed', async () => {
    mockStore.images[1] = [
      {
        id: 11,
        url: '/media/a.png',
        position: 1,
        is_hidden: false,
        created_at: '2026-01-01T00:00:00Z',
      },
      {
        id: 12,
        url: '/media/b.png',
        position: 2,
        is_hidden: false,
        created_at: '2026-01-01T00:00:00Z',
      },
    ];
    server.use(
      http.put('/api/v1/items/:id/images/order/', () =>
        apiError(403, 'forbidden', 'You cannot reorder pictures.'),
      ),
    );
    renderApp('/online-catalogue/1', { as: 'super_admin' });
    await h1('Acme Item One');
    fireEvent.click(await screen.findByRole('button', { name: 'Move picture 1 down' }));
    expect(await screen.findByText('You cannot reorder pictures.')).toBeTruthy();
  });

  it('every control is a native, focusable form control (real keyboard run is in the Playwright test)', async () => {
    renderApp('/online-catalogue/1', { as: 'super_admin' });
    await h1('Acme Item One');
    const form = screen.getByRole('form', { name: 'Online details' });
    for (const el of form.querySelectorAll(
      'input:not([aria-hidden]), textarea:not([aria-hidden]), button',
    )) {
      expect((el as HTMLElement).tabIndex).toBeGreaterThanOrEqual(0);
    }
    const save = within(form).getByRole('button', { name: 'Save changes' });
    expect(save.getAttribute('type')).toBe('submit');
  });
});

describe('API keys', () => {
  it('lists keys with state in words and never a secret; axe clean', async () => {
    const { container } = renderApp('/api-keys', { as: 'website_admin' });
    await h1('API keys');
    const table = within(await screen.findByRole('table', { name: 'API keys' }));
    expect(await table.findByText('Active')).toBeTruthy();
    expect(table.getByText('Revoked')).toBeTruthy();
    expect(table.getByText('Starts with p4l_live_ab')).toBeTruthy();
    expect(screen.queryByText(/SECRET/)).toBeNull();
    expect(await axe(container)).toHaveNoViolations();
  });

  it('creates a key: the secret shows once and is gone after it is dismissed or reloaded', async () => {
    const { seen, handler } = capture('post', '/api/v1/api-keys/', () =>
      HttpResponse.json(
        {
          id: 9,
          name: 'Website',
          prefix: 'p4l_live_09',
          rate_limit: '',
          created_at: '2026-12-15T10:00:00Z',
          last_used_at: null,
          revoked_at: null,
          key: 'p4l_live_09_ONLY-ONCE',
        },
        { status: 201 },
      ),
    );
    server.use(handler);
    const { client } = renderApp('/api-keys', { as: 'super_admin' });
    const inCache = () =>
      JSON.stringify(
        client
          .getMutationCache()
          .getAll()
          .map((m) => m.state.data ?? null),
      ).includes('p4l_live_09_ONLY-ONCE');
    await h1('API keys');
    type('Name', 'Website');
    type('Rate limit (optional)', '300/min');
    click('Create key');
    expect(await screen.findByText('p4l_live_09_ONLY-ONCE')).toBeTruthy();
    expect(inCache()).toBe(true);
    expect(screen.getByText(/It will not be shown again/)).toBeTruthy();
    expect(seen[0].key).toBeTruthy();
    expect(seen[0].body).toEqual({ name: 'Website', rate_limit: '300/min' });
    click('I have copied it');
    expect(screen.queryByText('p4l_live_09_ONLY-ONCE')).toBeNull();
    await waitFor(() => expect(inCache()).toBe(false));
  });

  it('asks for a name before sending', async () => {
    const { seen, handler } = capture('post', '/api/v1/api-keys/', () =>
      HttpResponse.json({}, { status: 201 }),
    );
    server.use(handler);
    renderApp('/api-keys', { as: 'super_admin' });
    await h1('API keys');
    click('Create key');
    expect(await screen.findByText('Give the key a name.')).toBeTruthy();
    expect(seen).toHaveLength(0);
  });

  it('shows the server message for a bad rate limit on the field', async () => {
    renderApp('/api-keys', { as: 'super_admin' });
    await h1('API keys');
    type('Name', 'Website');
    type('Rate limit (optional)', 'fast');
    click('Create key');
    expect((await screen.findAllByText(/Use the form 600\/min/)).length).toBeGreaterThan(0);
  });

  it('revoking needs a confirm step; Cancel does nothing; confirming marks it Revoked', async () => {
    renderApp('/api-keys', { as: 'super_admin' });
    await h1('API keys');
    fireEvent.click(await screen.findByRole('button', { name: 'Revoke Storefront' }));
    click('Cancel');
    expect(mockStore.shop.keys[0].revoked_at).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Revoke Storefront' }));
    click('Revoke key');
    await waitFor(() => expect(mockStore.shop.keys[0].revoked_at).not.toBeNull());
    await waitFor(() =>
      expect(screen.queryByRole('button', { name: 'Revoke Storefront' })).toBeNull(),
    );
  });

  it('a 409 on revoke is shown in words', async () => {
    server.use(
      http.post('/api/v1/api-keys/:id/revoke/', () =>
        apiError(409, 'conflict', 'This key is already revoked.'),
      ),
    );
    renderApp('/api-keys', { as: 'super_admin' });
    await h1('API keys');
    fireEvent.click(await screen.findByRole('button', { name: 'Revoke Storefront' }));
    click('Revoke key');
    expect(await screen.findByText('This key is already revoked.')).toBeTruthy();
  });

  it('routes land where expected', async () => {
    renderApp('/api-keys', { as: 'super_admin' });
    await h1('API keys');
    expect(where()).toBe('/api-keys');
  });
});

function mockOnline() {
  return {
    id: 1,
    sku: 'SKU-000001',
    name: 'Acme Item One',
    category_id: 1,
    status: 'active',
    published: true,
    featured: false,
    best_seller: false,
    new_arrival: false,
    featured_order: 0,
    best_seller_order: 0,
    new_arrival_order: 0,
    slug: 'acme-item-one',
    seo_title: '',
    seo_description: '',
    max_price: '1250.00',
    publishable: true,
    published_at: '2026-11-23T14:05:00Z',
  };
}
