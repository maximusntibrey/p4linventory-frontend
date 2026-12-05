import { describe, expect, it } from 'vitest';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { axe } from 'vitest-axe';
import { categories, meByRole } from '../../mocks/data';
import { server } from '../../mocks/server';
import { apiError, click, type } from '../../test/helpers';
import { renderApp } from '../../test/renderApp';

const PATH = '/api/v1/warehouse/summary/';
const h1 = () => screen.findByRole('heading', { level: 1, name: 'Warehouse' });

describe('Warehouse page (F14.7), against the contract mock', () => {
  describe.each(['super_admin', 'warehouse_admin'] as const)('%s', (role) => {
    it('shows the four figures per item with text flags, and is axe clean', async () => {
      const { container } = renderApp('/warehouse', { as: role });
      await h1();
      await screen.findByText('Item One');
      const table = screen.getByRole('table', { name: 'Warehouse stock' });
      for (const h of ['Total', 'Unassigned', 'In transit', 'Assigned']) {
        expect(screen.getAllByText(h).length).toBeGreaterThan(0);
      }
      expect(table.textContent).toContain('SKU-000001');
      expect(table.textContent).toMatch(/OK|Low stock|Zero stock/);
      expect(table.textContent).not.toContain('Not shown');
      expect(await axe(container)).toHaveNoViolations();
    });
  });

  it('a Branch Admin sees own assignments only, with the hidden totals marked as not shown', async () => {
    renderApp('/warehouse', { as: 'branch_admin' });
    await h1();
    await screen.findByText('Item One');
    expect(screen.getAllByText('Not shown').length).toBeGreaterThan(0);
  });

  it('search, category, status and stock level go to the server and only matches stay', async () => {
    const seen: string[] = [];
    server.use(
      http.get(PATH, ({ request }) => {
        seen.push(new URL(request.url).search);
        return undefined;
      }),
    );
    renderApp('/warehouse', { as: 'super_admin' });
    await screen.findByText('Item One');
    await screen.findByRole('option', { name: 'Category One' });
    type('Category', '1');
    type('Item status', 'active');
    type('Stock level', 'low');
    click('Search');
    await waitFor(() =>
      expect(
        seen.some(
          (s) =>
            s.includes('category_id=1') && s.includes('status=active') && s.includes('flag=low'),
        ),
      ).toBe(true),
    );
    expect(await screen.findByText('No warehouse stock matches')).toBeTruthy();
  });

  it('offers the searchable attributes of the chosen category and sends them as attr[key]', async () => {
    const seen: string[] = [];
    const withSearchable = categories.map((c) =>
      c.id === 1
        ? {
            ...c,
            attributes: c.attributes.map((a) =>
              a.internal_key === 'variant' ? { ...a, is_searchable: true } : a,
            ),
          }
        : c,
    );
    server.use(
      http.get('/api/v1/categories/', () => HttpResponse.json(withSearchable)),
      http.get(PATH, ({ request }) => {
        seen.push(new URL(request.url).search);
        return undefined;
      }),
    );
    renderApp('/warehouse', { as: 'warehouse_admin' });
    await screen.findByText('Item One');
    await screen.findByRole('option', { name: 'Category One' });
    expect(screen.queryByLabelText('Variant')).toBeNull();
    type('Category', '1');
    type('Variant', 'beta');
    click('Search');
    await waitFor(() => expect(seen.some((s) => s.includes('attr%5Bvariant%5D=beta'))).toBe(true));
  });

  it('searching sends q and keeps the keyboard path (form submit)', async () => {
    const seen: string[] = [];
    server.use(
      http.get(PATH, ({ request }) => {
        seen.push(new URL(request.url).search);
        return undefined;
      }),
    );
    renderApp('/warehouse', { as: 'super_admin' });
    await screen.findByText('Item One');
    fireEvent.change(screen.getByLabelText('Search by item name, SKU or attribute'), {
      target: { value: 'Two' },
    });
    fireEvent.submit(screen.getByRole('search'));
    await waitFor(() => expect(seen.some((s) => s.includes('q=Two'))).toBe(true));
    await waitFor(() => expect(screen.queryByText('Item One')).toBeNull());
    expect(screen.getByText('Item Two')).toBeTruthy();
  });

  it('an empty answer shows the empty state', async () => {
    server.use(
      http.get(PATH, () =>
        HttpResponse.json({
          count: 0,
          page: 1,
          page_size: 25,
          next: null,
          previous: null,
          results: [],
        }),
      ),
    );
    renderApp('/warehouse', { as: 'super_admin' });
    expect(await screen.findByText('No warehouse stock matches')).toBeTruthy();
  });

  it('a server error shows an error state with a retry, not a blank page', async () => {
    server.use(http.get(PATH, () => apiError(500, 'server_error', 'Broken.')));
    renderApp('/warehouse', { as: 'super_admin' });
    expect(await screen.findByRole('button', { name: /try again|retry/i })).toBeTruthy();
  });

  it('Front Staff are forbidden and no warehouse request is made', async () => {
    let calls = 0;
    server.use(
      http.get(PATH, () => {
        calls++;
        return undefined;
      }),
    );
    const { container } = renderApp('/warehouse', { as: 'front_staff' });
    expect(await screen.findByRole('heading', { name: '403: Not allowed' })).toBeTruthy();
    expect(screen.queryByRole('table')).toBeNull();
    expect(calls).toBe(0);
    expect(await axe(container)).toHaveNoViolations();
  });

  it('shows the forbidden state when the server itself answers 403', async () => {
    server.use(http.get(PATH, () => apiError(403, 'permission_denied', 'No.')));
    renderApp('/warehouse', { as: 'branch_admin' });
    expect(await screen.findByRole('heading', { name: '403: Not allowed' })).toBeTruthy();
    expect(screen.queryByRole('table')).toBeNull();
  });

  it('a user whose /me lacks warehouse.view gets Forbidden and no request is made', async () => {
    let calls = 0;
    const base = meByRole.super_admin;
    server.use(
      http.get('/api/v1/auth/me/', () =>
        HttpResponse.json({
          ...base,
          permissions: base.permissions.filter((p) => p !== 'warehouse.view'),
        }),
      ),
      http.get(PATH, () => {
        calls++;
        return undefined;
      }),
    );
    renderApp('/warehouse', { as: 'super_admin' });
    expect(await screen.findByRole('heading', { name: '403: Not allowed' })).toBeTruthy();
    expect(calls).toBe(0);
  });
});
