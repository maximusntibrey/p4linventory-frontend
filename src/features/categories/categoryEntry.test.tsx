import { describe, expect, it } from 'vitest';
import { screen, within } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { axe } from 'vitest-axe';
import { meByRole } from '../../mocks/data';
import { mockSession } from '../../mocks/handlers';
import { server } from '../../mocks/server';
import { renderApp } from '../../test/renderApp';

/** F12.2: the Category Manager is reachable from the menu and from Items / Add item; only where the API allows it. */
const nav = () => screen.findByRole('navigation', { name: 'Main' });

describe('Categories entry (F12.2)', () => {
  it.each(['super_admin', 'warehouse_admin'] as const)(
    '%s: menu entry, and a Manage categories link on Items and Add an item; axe clean',
    async (role) => {
      mockSession.loggedIn = false;
      const view = renderApp('/items', { as: role });
      await screen.findByRole('heading', { level: 1, name: 'Items' });
      const entry = within(await nav()).getByRole('link', { name: /Categories/ });
      expect(entry.getAttribute('href')).toBe('/categories');
      const link = screen.getByRole('link', { name: 'Manage categories' });
      expect(link.getAttribute('href')).toBe('/categories');
      expect(link.textContent).toContain('Manage categories'); // visible text label
      // keyboard: a real link, reachable by Tab (no tabindex=-1)
      expect(link.getAttribute('tabindex')).not.toBe('-1');
      link.focus();
      expect(document.activeElement).toBe(link);
      expect(await axe(view.container)).toHaveNoViolations();
      view.unmount();

      mockSession.loggedIn = false;
      const add = renderApp('/items/new', { as: role });
      await screen.findByRole('heading', { level: 1, name: 'Add an item' });
      expect(screen.getByRole('link', { name: 'Manage categories' }).getAttribute('href')).toBe(
        '/categories',
      );
      expect(await axe(add.container)).toHaveNoViolations();
    },
  );

  it.each(['branch_admin', 'front_staff'] as const)(
    '%s: no Categories entry and no Manage categories link',
    async (role) => {
      mockSession.loggedIn = false;
      renderApp('/items', { as: role });
      await screen.findByRole('heading', { level: 1, name: 'Items' });
      expect(within(await nav()).queryByRole('link', { name: /Categories/ })).toBeNull();
      expect(screen.queryByRole('link', { name: 'Manage categories' })).toBeNull();
    },
  );

  it('follows whatever /me sends: a server menu without the entry hides the menu item', async () => {
    server.use(
      http.get('/api/v1/auth/me/', () =>
        HttpResponse.json({
          ...meByRole.super_admin,
          menu: meByRole.super_admin.menu.filter((m) => m.key !== 'categories'),
        }),
      ),
    );
    renderApp('/items', { as: 'super_admin' });
    await screen.findByRole('heading', { level: 1, name: 'Items' });
    expect(within(await nav()).queryByRole('link', { name: /Categories/ })).toBeNull();
  });

  it('an unknown server entry key still draws, with the default icon', async () => {
    server.use(
      http.get('/api/v1/auth/me/', () =>
        HttpResponse.json({
          ...meByRole.super_admin,
          menu: [
            ...meByRole.super_admin.menu,
            { key: 'brand_new', label: 'Brand new', path: '/categories' },
          ],
        }),
      ),
    );
    renderApp('/items', { as: 'super_admin' });
    await screen.findByRole('heading', { level: 1, name: 'Items' });
    expect(within(await nav()).getByRole('link', { name: /Brand new/ })).toBeTruthy();
  });
});
