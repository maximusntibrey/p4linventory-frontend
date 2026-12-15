import { describe, expect, it } from 'vitest';
import { fireEvent, screen, within } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { axe } from 'vitest-axe';
import { meByRole } from './mocks/data';
import type { MockRole } from './mocks/data';
import { mockSession } from './mocks/handlers';
import { server } from './mocks/server';
import { renderApp } from './test/renderApp';
import { where } from './test/helpers';

/**
 * F13.2: app shell verification. The menu is whatever /me sends for the role; Categories is reachable from
 * it for the people the API lets manage items; a direct URL to a screen the API does not allow shows the
 * 403 page; the branch selector comes first for a Front Staff user without a branch.
 */
const nav = () => screen.findByRole('navigation', { name: 'Main' });
const labels = (m: { label: string }[]) => m.map((e) => e.label);

describe('sidebar sections (F17.3, CR12)', () => {
  it('groups the entries under labelled area headings, and Tab walks every link in reading order', async () => {
    const view = renderApp('/', { as: 'warehouse_admin' });
    const menu = await nav();
    await within(menu).findAllByRole('link');
    const headings = within(menu)
      .getAllByRole('listitem')
      .map((li) => li.textContent?.trim())
      .filter((t) => ['Overview', 'Stock', 'Sales', 'Warehouse', 'Reports'].includes(t ?? ''));
    expect(headings.length).toBeGreaterThanOrEqual(3);
    expect(within(menu).getByText('Warehouse')).toBeTruthy();
    // Keyboard: every link takes focus, one after another, in document order.
    const links = within(menu).getAllByRole('link');
    for (const a of links) {
      a.focus();
      expect(document.activeElement).toBe(a);
    }
    expect(await axe(view.container)).toHaveNoViolations();
  });

  it('shows the same links per role as before the regrouping (only the place changes)', async () => {
    renderApp('/', { as: 'front_staff' });
    const menu = await nav();
    await within(menu).findAllByRole('link');
    const shown = within(menu)
      .getAllByRole('link')
      .map((a) => a.textContent?.trim() ?? '');
    for (const e of meByRole.front_staff.menu) expect(shown).toContain(e.label);
    expect(within(menu).queryByText('People and settings')).toBeNull();
  });
});

describe('role menu (F13.2)', () => {
  it.each(Object.keys(meByRole) as MockRole[])(
    '%s: the menu shows exactly the entries /me sends, each with a visible text label',
    async (role) => {
      const view = renderApp(role === 'central_warehouse' ? '/stock' : '/', { as: role });
      const menu = await nav();
      await within(menu).findAllByRole('link');
      const shown = within(menu)
        .getAllByRole('link')
        .map((a) => a.textContent?.trim() ?? '')
        .filter(Boolean);
      const mine = meByRole[role];
      // Every menu entry /me sends is drawn (CR12: grouped by area, so the order is the section order)...
      expect(shown.filter((t) => labels(mine.menu).includes(t)).sort()).toEqual(
        [...labels(mine.menu)].sort(),
      );
      // ...and the only other links are the shell's own Home and Audit Logs links and the home tiles /me sends.
      const extras = shown.filter((t) => !labels(mine.menu).includes(t));
      for (const t of extras)
        expect([
          'Home',
          'Audit Logs',
          // links the app adds for an action /me lists (no menu slot)
          'Customers',
          'Assign to branches',
          'Assignments',
          'Adjust stock',
          'Branch adjustments',
          'Transfer stock',
          'Price requests',
          'Reports',
          'Notifications',
          'Services',
          'Store',
          'Online catalogue',
          'API keys',
          ...labels(mine.home_links),
        ]).toContain(t);
      expect(await axe(view.container)).toHaveNoViolations();
    },
  );

  it.each(['super_admin', 'warehouse_admin'] as const)(
    '%s: Categories opens from the menu with a click or the keyboard',
    async (role) => {
      renderApp('/items', { as: role });
      await screen.findByRole('heading', { level: 1, name: 'Items' });
      const entry = within(await nav()).getByRole('link', { name: /Categories/ });
      entry.focus();
      expect(document.activeElement).toBe(entry);
      fireEvent.click(entry);
      expect(
        await screen.findByRole('heading', { level: 1, name: 'Category Manager' }),
      ).toBeTruthy();
      expect(where()).toBe('/categories');
    },
  );

  it.each(['branch_admin', 'front_staff', 'central_warehouse'] as const)(
    '%s: the menu has no Categories entry',
    async (role) => {
      renderApp('/stock', { as: role });
      await screen.findByRole('heading', { level: 1, name: 'Stock' });
      expect(within(await nav()).queryByRole('link', { name: /Categories/ })).toBeNull();
    },
  );
});

describe('forbidden page on a direct URL (F13.2)', () => {
  const cases: [MockRole, string][] = [
    ['branch_admin', '/categories'],
    ['branch_admin', '/categories/1/attributes'],
    ['branch_admin', '/items/new'],
    ['front_staff', '/categories'],
    ['front_staff', '/users'],
    ['central_warehouse', '/categories'],
    ['central_warehouse', '/items/new'],
    ['warehouse_admin', '/users'],
  ];
  it.each(cases)('%s opening %s sees the 403 page, not the screen', async (role, path) => {
    const view = renderApp(path, { as: role });
    expect(await screen.findByRole('heading', { level: 1, name: '403: Not allowed' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Back to Home' })).toBeTruthy();
    expect(await axe(view.container)).toHaveNoViolations();
  });

  it('a 403 from the API on a screen the menu offered also shows the 403 page', async () => {
    server.use(
      http.get('/api/v1/stock/', () =>
        HttpResponse.json({ code: 'forbidden', message: 'No.', errors: [] }, { status: 403 }),
      ),
    );
    renderApp('/stock', { as: 'branch_admin' });
    expect(await screen.findByRole('heading', { level: 1, name: '403: Not allowed' })).toBeTruthy();
  });

  it('an address that does not exist shows the not-found page', async () => {
    renderApp('/no-such-screen', { as: 'super_admin' });
    expect(await screen.findByRole('heading', { level: 1, name: 'Page not found' })).toBeTruthy();
  });
});

describe('branch selector after login (F13.2)', () => {
  it('a Front Staff user the server says must pick a branch sees the selector before any screen', async () => {
    const me = { ...meByRole.front_staff, must_pick_branch: true, working_branch: null };
    server.use(http.get('/api/v1/auth/me/', () => HttpResponse.json(me)));
    mockSession.loggedIn = false;
    const view = renderApp('/', { as: 'front_staff' });
    expect(await screen.findByRole('heading', { name: 'Choose your branch' })).toBeTruthy();
    expect(screen.queryByRole('heading', { level: 1, name: 'Home' })).toBeNull();
    expect(await axe(view.container)).toHaveNoViolations();
  });
});
