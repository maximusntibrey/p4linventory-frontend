import { describe, expect, it } from 'vitest';
import { screen, within } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { server } from './mocks/server';
import type { MockRole } from './mocks/data';
import { renderApp } from './test/renderApp';

/**
 * F15.15: the screen checklist. One row per CR9 screen: who may open it, who gets the 403 page, what the screen
 * says while it works, and how it is reached (the menu or its More group, or a link from another screen).
 * Each row is tested for: it opens for an allowed role, a forbidden role gets the 403 page, an API failure shows a
 * retry (list screens), and the menu entry exists for the allowed role (menu screens).
 */
type Screen = {
  path: string;
  heading: string | RegExp;
  allowed: MockRole;
  forbidden?: MockRole;
  /** The label of its menu entry (or More link) for the allowed role. Omit for a screen reached by a link. */
  menu?: string;
  /** The list endpoint whose failure the screen must show with a retry. */
  list?: string;
};

const screens: Screen[] = [
  {
    path: '/sell',
    heading: 'Sell',
    allowed: 'front_staff',
    forbidden: 'warehouse_admin',
    menu: 'Sell',
  },
  {
    path: '/sales',
    heading: 'Sales',
    allowed: 'front_staff',
    forbidden: 'warehouse_admin',
    menu: 'Sales',
    list: '/api/v1/sales/',
  },
  {
    path: '/sales/1',
    heading: /^Sale SAL-/,
    allowed: 'branch_admin',
    forbidden: 'warehouse_admin',
  },
  {
    path: '/reports',
    heading: 'Reports',
    allowed: 'branch_admin',
    forbidden: 'front_staff',
    menu: 'Reports',
  },
  {
    path: '/customers',
    heading: 'Customers',
    allowed: 'super_admin',
    forbidden: 'central_warehouse',
    menu: 'Customers',
    list: '/api/v1/customers/',
  },
  {
    path: '/customers/1',
    heading: /Akua Serwaa|Customer/,
    allowed: 'super_admin',
    forbidden: 'central_warehouse',
  },
  {
    path: '/price-requests',
    heading: 'Price requests',
    allowed: 'branch_admin',
    forbidden: 'front_staff',
    menu: 'Price requests',
    list: '/api/v1/price-requests/',
  },
  {
    path: '/assignments',
    heading: 'Assignments',
    allowed: 'warehouse_admin',
    forbidden: 'front_staff',
    menu: 'Assignments',
    list: '/api/v1/assignments/',
  },
  {
    path: '/assignments/new',
    heading: 'Assign to branches',
    allowed: 'super_admin',
    forbidden: 'branch_admin',
    menu: 'Assign to branches',
  },
  {
    path: '/transfers/new',
    heading: 'Transfer stock',
    allowed: 'branch_admin',
    forbidden: 'warehouse_admin',
    menu: 'Transfer stock',
  },
  {
    path: '/adjustments',
    heading: 'Adjust stock',
    allowed: 'warehouse_admin',
    forbidden: 'branch_admin',
    menu: 'Adjust stock',
  },
  {
    path: '/branch-adjustments',
    heading: 'Branch adjustments',
    allowed: 'branch_admin',
    forbidden: 'warehouse_admin',
    menu: 'Branch adjustments',
    list: '/api/v1/branch-adjustments/',
  },
  {
    path: '/warehouse',
    heading: 'Warehouse',
    allowed: 'warehouse_admin',
    forbidden: 'front_staff',
    list: '/api/v1/warehouse/summary/',
  },
  {
    path: '/stock',
    heading: 'Stock',
    allowed: 'front_staff',
    menu: 'Stock',
    list: '/api/v1/stock/',
  },
  { path: '/find', heading: 'Find', allowed: 'front_staff', menu: 'Find', list: '/api/v1/stock/' },
  {
    path: '/items',
    heading: 'Items',
    allowed: 'super_admin',
    menu: 'Items',
    list: '/api/v1/costed-items/',
  },
  {
    path: '/items/new',
    heading: 'Add an item',
    allowed: 'warehouse_admin',
    forbidden: 'branch_admin',
  },
  {
    path: '/items/import',
    heading: 'Import from CSV',
    allowed: 'warehouse_admin',
    forbidden: 'branch_admin',
  },
  {
    path: '/categories',
    heading: 'Category Manager',
    allowed: 'super_admin',
    forbidden: 'branch_admin',
    menu: 'Categories',
  },
  {
    path: '/dispatches',
    heading: 'Dispatch',
    allowed: 'super_admin',
    forbidden: 'front_staff',
    list: '/api/v1/dispatches/',
  },
  {
    path: '/receive',
    heading: 'Receive',
    allowed: 'branch_admin',
    forbidden: 'warehouse_admin',
    menu: 'Receive',
  },
  {
    path: '/shortfalls',
    heading: 'Shortfalls',
    allowed: 'branch_admin',
    forbidden: 'front_staff',
    list: '/api/v1/shortfalls/',
  },
  {
    path: '/branches',
    heading: 'Branches and warehouses',
    allowed: 'super_admin',
    forbidden: 'front_staff',
    menu: 'Branches and warehouses',
    list: '/api/v1/locations/',
  },
  {
    path: '/users',
    heading: 'Users',
    allowed: 'super_admin',
    forbidden: 'branch_admin',
    menu: 'Users',
    list: '/api/v1/users/',
  },
  {
    path: '/audit-logs',
    heading: 'Audit Logs',
    allowed: 'super_admin',
    forbidden: 'front_staff',
    menu: 'Audit Logs',
    list: '/api/v1/activity-log/',
  },
];

const h1 = (name: string | RegExp) => screen.findByRole('heading', { level: 1, name });

describe('screen checklist (F15.15)', () => {
  it.each(screens)('$path opens for $allowed', async (s) => {
    renderApp(s.path, { as: s.allowed });
    expect(await h1(s.heading)).toBeTruthy();
  });

  it.each(screens.filter((s) => s.forbidden))('$path is the 403 page for $forbidden', async (s) => {
    renderApp(s.path, { as: s.forbidden });
    expect(await h1('403: Not allowed')).toBeTruthy();
  });

  it.each(screens.filter((s) => s.list))('$path shows a retry when its list fails', async (s) => {
    server.use(
      http.get(s.list!, () =>
        HttpResponse.json(
          { code: 'server_error', message: 'Broken.', errors: [] },
          { status: 500 },
        ),
      ),
    );
    renderApp(s.path, { as: s.allowed });
    expect(await screen.findByRole('button', { name: /try again|retry/i })).toBeTruthy();
  });

  it.each(screens.filter((s) => s.menu))(
    '$path is reachable from the menu as "$menu"',
    async (s) => {
      renderApp('/', { as: s.allowed });
      const nav = await screen.findByRole('navigation', { name: 'Main' });
      expect(await within(nav).findByRole('link', { name: s.menu })).toBeTruthy();
    },
  );
});
