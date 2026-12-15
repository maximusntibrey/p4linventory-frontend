import { describe, expect, it } from 'vitest';
import { fireEvent, screen, within } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { axe } from 'vitest-axe';
import { server } from '../mocks/server';
import { meByRole, type MockRole } from '../mocks/data';
import { mockSession } from '../mocks/handlers';
import { renderApp } from '../test/renderApp';

const where = () => screen.getByTestId('where').textContent;
const menuLabels = () =>
  within(screen.getByRole('navigation', { name: 'Main' }))
    .getAllByRole('link')
    .filter((a) => !a.querySelector('img')) // the logo link
    .map((a) => a.textContent);

describe('route guards', () => {
  it('signed out: any app page goes to the login screen', async () => {
    renderApp('/items');
    expect(await screen.findByRole('heading', { level: 1, name: 'Sign in' })).toBeTruthy();
    expect(where()).toBe('/login');
  });

  it('after signing in the user returns to the page they asked for', async () => {
    renderApp('/items');
    await screen.findByRole('heading', { name: 'Sign in' });
    fireEvent.change(screen.getByLabelText('Login ID'), { target: { value: 'SA-0001' } });
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'pass' } });
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(await screen.findByRole('heading', { level: 1, name: 'Items' })).toBeTruthy();
    expect(where()).toBe('/items');
  });

  it('a page the server does not allow shows a clear 403 page', async () => {
    const { container } = renderApp('/users', { as: 'branch_admin' });
    expect(await screen.findByRole('heading', { level: 1, name: '403: Not allowed' })).toBeTruthy();
    expect(screen.getByText(/not allowed to open this page/)).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Back to Home' })).toBeTruthy();
    expect(await axe(container)).toHaveNoViolations();
  });

  it('a page the same user is allowed opens', async () => {
    renderApp('/stock', { as: 'branch_admin' });
    expect(await screen.findByRole('heading', { level: 1, name: 'Stock' })).toBeTruthy();
  });

  it('the sell screen follows the menu, since the contract has no sell permission', async () => {
    renderApp('/sell', { as: 'warehouse_admin' });
    expect(await screen.findByRole('heading', { name: '403: Not allowed' })).toBeTruthy();
  });

  it('a user who must change the one-time password is held on that screen', async () => {
    mockSession.loginId = 'USR-0004';
    mockSession.mustChange = true;
    renderApp('/items', { as: 'front_staff' });
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Choose a new password' }),
    ).toBeTruthy();
    expect(where()).toBe('/password-change');
  });

  it('the forced-change screen is closed to a user who has no change pending', async () => {
    renderApp('/password-change', { as: 'super_admin' });
    expect(await screen.findByRole('heading', { level: 1, name: 'Home' })).toBeTruthy();
    expect(where()).toBe('/');
  });

  it('a server error while loading the session offers a retry', async () => {
    server.use(http.get('/api/v1/auth/me/', () => HttpResponse.error()));
    renderApp('/', { as: 'super_admin' });
    expect((await screen.findByRole('alert')).textContent).toContain('Could not reach the server.');
    expect(screen.getByRole('button', { name: 'Try again' })).toBeTruthy();
  });
});

describe('menu comes from the me response', () => {
  it.each([
    [
      'super_admin',
      ['Home', 'Items', 'Categories', 'Warehouse', 'Branches and warehouses', 'Users'],
      [
        'Shortfalls',
        'Sell',
        'Find',
        'Receive',
        'Sales',
        'Customers',
        'Assign to branches',
        'Assignments',
        'Adjust stock',
        'Branch adjustments',
        'Transfer stock',
        'Price requests',
        'Reports',
      ],
      true,
    ],
    [
      'warehouse_admin',
      ['Home', 'Items', 'Categories', 'Receive stock', 'Dispatch', 'Find'],
      [
        'Shortfalls',
        'Customers',
        'Assign to branches',
        'Assignments',
        'Adjust stock',
        'Price requests',
        'Reports',
      ],
      true,
    ],
    [
      'branch_admin',
      ['Home', 'Sell', 'Find', 'Stock', 'Receive'],
      [
        'Shortfalls',
        'Sales',
        'Customers',
        'Assignments',
        'Branch adjustments',
        'Transfer stock',
        'Price requests',
        'Reports',
      ],
      true,
    ],
    [
      'front_staff',
      ['Sell', 'Find', 'Stock', 'Receive', 'Sales'],
      ['Customers', 'Branch adjustments'],
      false,
    ],
  ] as [MockRole, string[], string[], boolean][])(
    '%s mock session',
    async (role, menu, more, audit) => {
      const { container } = renderApp(role === 'front_staff' ? '/stock' : '/', { as: role });
      await screen.findByRole('navigation', { name: 'Main' });
      // Notifications (notifications.view) and Services (services.view while the module is on) are added by permission.
      await screen.findByRole('link', { name: 'Services' });
      // Every user also has a Home, added by the app when the server menu omits it.
      // Store, Online catalogue and API keys (shop.* actions) are Super Admin's only here: Website Admin has its own test in store.test.tsx.
      const all = [
        ...menu,
        ...more,
        'Notifications',
        'Services',
        ...(role === 'super_admin' ? ['Store', 'Online catalogue', 'API keys'] : []),
        ...(audit ? ['Audit Logs'] : []),
      ];
      // CR12: the links are grouped by area, so the order changes; the set of links per role does not.
      expect([...menuLabels()].sort()).toEqual(
        [...(menu.includes('Home') ? all : ['Home', ...all])].sort(),
      );
      expect(meByRole[role].menu.map((m) => m.label)).toEqual(menu);
      expect(await axe(container)).toHaveNoViolations();
    },
  );

  it('draws exactly what the server sends, whatever the role says', async () => {
    server.use(
      http.get('/api/v1/auth/me/', () =>
        HttpResponse.json({
          ...meByRole.super_admin,
          menu: [{ key: 'home', label: 'Home', path: '/' }],
          home_links: [],
          // the action-driven links (Customers, Assign, Transfer) need an action; none is listed here
          permissions: ['items.view'],
        }),
      ),
    );
    renderApp('/', { as: 'super_admin' });
    await screen.findByRole('navigation', { name: 'Main' });
    expect(menuLabels()).toEqual(['Home']);
  });

  it('draws every menu entry the server sends (no cap) and labels the groups', async () => {
    const menu = ['a', 'b', 'c', 'd', 'e', 'f', 'g'].map((k) => ({
      key: k,
      label: `Entry ${k}`,
      path: `/${k}`,
    }));
    server.use(
      http.get('/api/v1/auth/me/', () =>
        HttpResponse.json({
          ...meByRole.super_admin,
          menu,
          home_links: [],
          permissions: ['items.view'],
        }),
      ),
    );
    renderApp('/', { as: 'super_admin' });
    await screen.findByRole('navigation', { name: 'Main' });
    expect(menuLabels()).toHaveLength(8); // seven server entries plus Home
    expect(
      within(screen.getByRole('navigation', { name: 'Main' })).getByText('Overview'),
    ).toBeInTheDocument();
  });

  it('every nav entry shows its text label next to the icon', async () => {
    renderApp('/', { as: 'super_admin' });
    const nav = await screen.findByRole('navigation', { name: 'Main' });
    for (const a of within(nav)
      .getAllByRole('link')
      .filter((l) => !l.querySelector('img'))) {
      expect(a.textContent?.trim().length).toBeGreaterThan(0);
      expect(a.querySelector('[aria-hidden="true"]')).not.toBeNull();
    }
  });
});
