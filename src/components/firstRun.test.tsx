import { describe, expect, it } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { axe } from 'vitest-axe';
import type { MockRole } from '../mocks/data';
import { meByRole } from '../mocks/data';
import { emptyMockStore, mockSession } from '../mocks/handlers';
import { server } from '../mocks/server';
import { renderApp } from '../test/renderApp';

/**
 * F13.3: on a system with no category yet, every first screen says what to do next. People who may manage
 * items (permission items.manage, not a role name) get a create prompt; everyone else is told to ask an admin.
 * The mock store is emptied the way a fresh install is: no categories, items, stock or movements.
 */
const prompt = () => screen.findByRole('heading', { name: 'Start by creating a category' });
const askAdmin = () => screen.findByRole('heading', { name: 'Nothing is set up yet' });
const open = (path: string, as: MockRole) => {
  emptyMockStore();
  mockSession.loggedIn = false;
  return renderApp(path, { as });
};

describe('first-run empty states (F13.3)', () => {
  describe.each(['super_admin', 'warehouse_admin'] as const)('%s', (role) => {
    it.each(['/', '/items', '/items/new', '/stock', '/warehouse'])(
      '%s shows the create-a-category prompt with a visible, keyboard-reachable link',
      async (path) => {
        const view = open(path, role);
        await prompt();
        const link = screen.getByRole('link', { name: /Create a category/ });
        expect(link.getAttribute('href')).toBe('/categories');
        expect(link.textContent).toContain('Create a category');
        link.focus();
        expect(document.activeElement).toBe(link);
        expect(screen.queryByRole('heading', { name: 'Nothing is set up yet' })).toBeNull();
        expect(await axe(view.container)).toHaveNoViolations();
      },
    );
  });

  describe.each(['branch_admin', 'front_staff', 'central_warehouse'] as const)('%s', (role) => {
    const paths = role === 'central_warehouse' ? ['/items', '/stock'] : ['/', '/items', '/stock'];
    it.each(paths)(
      '%s asks them to ask an administrator and offers no create button',
      async (path) => {
        const view = open(path, role);
        await askAdmin();
        expect(screen.getByText(/Ask an administrator to set up the first category/)).toBeTruthy();
        expect(screen.queryByRole('link', { name: /Create a category/ })).toBeNull();
        expect(await axe(view.container)).toHaveNoViolations();
      },
    );
  });

  it('Warehouse, for someone who cannot manage items, asks them to ask an administrator', async () => {
    open('/warehouse', 'branch_admin');
    await askAdmin();
  });

  it('a system that has categories shows the normal screens, not the prompt', async () => {
    mockSession.loggedIn = false;
    renderApp('/items', { as: 'super_admin' });
    await screen.findByRole('heading', { level: 1, name: 'Items' });
    await screen.findByRole('table', { name: 'Items' });
    expect(screen.queryByRole('heading', { name: 'Start by creating a category' })).toBeNull();
  });

  it('does not flash the prompt while the categories are still loading', async () => {
    mockSession.loggedIn = false;
    renderApp('/items/new', { as: 'super_admin' });
    await screen.findByRole('heading', { level: 1, name: 'Add an item' });
    await screen.findByLabelText('Category');
    expect(screen.queryByRole('heading', { name: 'Start by creating a category' })).toBeNull();
  });

  it('FIX-2: a user without items.view fires no categories request (and sees no prompt)', async () => {
    let calls = 0;
    const base = meByRole.front_staff;
    server.use(
      http.get('/api/v1/auth/me/', () =>
        HttpResponse.json({
          ...base,
          permissions: base.permissions.filter((p) => p !== 'items.view'),
        }),
      ),
      http.get('/api/v1/categories/', () => {
        calls++;
        return HttpResponse.json([]);
      }),
    );
    mockSession.loggedIn = false;
    renderApp('/stock', { as: 'front_staff' });
    await screen.findByRole('heading', { level: 1, name: 'Stock' });
    await waitFor(() => expect(screen.queryByRole('status')).toBeNull());
    expect(calls).toBe(0);
    expect(screen.queryByRole('heading', { name: 'Nothing is set up yet' })).toBeNull();
  });

  it('a user with items.view still loads the categories once', async () => {
    let calls = 0;
    server.use(
      http.get('/api/v1/categories/', () => {
        calls++;
        return HttpResponse.json([]);
      }),
    );
    mockSession.loggedIn = false;
    renderApp('/stock', { as: 'front_staff' });
    await askAdmin();
    expect(calls).toBe(1);
  });
});
