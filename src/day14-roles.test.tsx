import { describe, expect, it } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import { axe } from 'vitest-axe';
import { activityEvents, branchA, meByRole, users } from './mocks/data';
import type { MockRole } from './mocks/data';
import { mockStore } from './mocks/handlers';
import { click, openProfile, type } from './test/helpers';
import { renderApp } from './test/renderApp';

const forbidden = () => screen.findByRole('heading', { level: 1, name: '403: Not allowed' });

describe('central_warehouse: menu, guards and forbidden states (F13.6)', () => {
  it('the menu holds the all-warehouses screens and nothing for branches, selling, users or audit', async () => {
    renderApp('/stock', { as: 'central_warehouse' });
    await screen.findByRole('heading', { level: 1 });
    const names = meByRole.central_warehouse.menu.map((m) => m.label);
    expect(names).toEqual(['Stock', 'Receipts', 'Dispatch', 'Find']);
    for (const bad of [
      'Sell',
      'Sales',
      'Users',
      'Branches',
      'Categories',
      'Audit Logs',
      'Customers',
    ]) {
      expect(screen.queryByRole('link', { name: bad })).toBeNull();
    }
    // the stock-moving actions the role holds are offered as links
    expect(
      (await screen.findAllByRole('link', { name: 'Assign to branches' })).length,
    ).toBeGreaterThan(0);
    expect(screen.queryByRole('link', { name: 'Transfer stock' })).toBeNull();
  });

  it.each([
    ['/sell', 'selling'],
    ['/sales', 'sales'],
    ['/users', 'users'],
    ['/audit-logs', 'audit'],
    ['/customers', 'customers'],
    ['/categories', 'categories'],
    ['/transfers/new', 'transfers'],
    ['/shortfalls', 'shortfalls'],
  ])('%s is the Forbidden page for the central warehouse user (%s)', async (path) => {
    renderApp(path, { as: 'central_warehouse' });
    expect(await forbidden()).toBeTruthy();
  });

  it.each(['/stock', '/warehouse', '/goods-receipts', '/assignments/new', '/find', '/dispatches'])(
    '%s opens for the central warehouse user',
    async (path) => {
      renderApp(path, { as: 'central_warehouse' });
      await screen.findByRole('heading', { level: 1 });
      expect(screen.queryByRole('heading', { name: '403: Not allowed' })).toBeNull();
    },
  );

  it('reads the receipts of every warehouse without cost; axe clean', async () => {
    const { container } = renderApp('/goods-receipts', { as: 'central_warehouse' });
    await screen.findByRole('heading', { level: 1, name: 'Receipts' });
    expect(screen.queryByText(/GHS/)).toBeNull();
    expect(await axe(container)).toHaveNoViolations();
  });
});

describe('role visibility per matrix (F12.1)', () => {
  const rows: [MockRole, string, boolean][] = [
    ['front_staff', '/assignments/new', false],
    ['front_staff', '/transfers/new', false],
    ['front_staff', '/audit-logs', false],
    ['front_staff', '/users', false],
    ['front_staff', '/customers', true],
    ['branch_admin', '/assignments/new', false],
    ['branch_admin', '/transfers/new', true],
    ['branch_admin', '/audit-logs', true],
    ['branch_admin', '/customers', true],
    ['branch_admin', '/users', false],
    ['warehouse_admin', '/transfers/new', false],
    ['warehouse_admin', '/assignments/new', true],
    ['warehouse_admin', '/customers', true],
    ['warehouse_admin', '/sell', false],
    ['super_admin', '/transfers/new', true],
    ['super_admin', '/assignments/new', true],
    ['super_admin', '/customers', true],
  ];
  it.each(rows)('%s at %s: opens=%s', async (role, path, opens) => {
    renderApp(path, { as: role });
    if (opens) {
      await screen.findByRole('heading', { level: 1 });
      expect(screen.queryByRole('heading', { name: '403: Not allowed' })).toBeNull();
    } else {
      expect(await forbidden()).toBeTruthy();
    }
  });
});

describe('no audit exposure outside the permitted roles (F14.9)', () => {
  const roles: MockRole[] = [
    'super_admin',
    'warehouse_admin',
    'central_warehouse',
    'branch_admin',
    'front_staff',
  ];
  it.each(roles)(
    '%s: an Audit Logs link, widget or export exists only with activity.view',
    async (role) => {
      const holds = meByRole[role].permissions.includes('activity.view');
      renderApp(role === 'front_staff' || role === 'central_warehouse' ? '/find' : '/', {
        as: role,
      });
      await screen.findAllByRole('heading');
      await openProfile();
      expect(screen.queryAllByRole('link', { name: 'Audit Logs' }).length > 0).toBe(holds);
      expect(screen.queryByText(/recent activity/i)).toBeNull();
      expect(screen.queryByRole('button', { name: 'Export CSV' })).toBeNull();
    },
  );

  it('a stale activity entry in the menu does not show the link without the permission', async () => {
    const { navGroups } = await import('./components/navModel');
    const groups = navGroups({
      menu: [{ key: 'activity', label: 'Activity', path: '/activity' }],
      home_links: [],
      permissions: ['find.use'],
    });
    expect(groups).toEqual([]);
  });

  it('Front Staff and the central warehouse user get the Forbidden page at the audit address', async () => {
    renderApp('/audit-logs', { as: 'front_staff' });
    expect(await forbidden()).toBeTruthy();
  });
});

describe('audit scope for a Branch Admin and the job-type filter (F14.16, F14.1)', () => {
  it('a Branch Admin sees Super Admin events that touch the own branch, never Super Admin internal events', async () => {
    mockStore.activity.push(
      {
        ...activityEvents[0],
        id: 20,
        user_id: users[0].id,
        user_login_id: 'SA-0001',
        user_role: 'super_admin',
        branch_id: branchA.id,
        branch_name: branchA.name,
        action: 'price_override_set',
        target_type: 'item',
        target_ref: 'SKU-000001',
      },
      {
        ...activityEvents[0],
        id: 21,
        user_id: users[0].id,
        user_login_id: 'SA-0001',
        user_role: 'super_admin',
        branch_id: null,
        branch_name: null,
        action: 'working_branch_set',
        target_type: 'user',
        target_ref: 'SA-0001',
      },
    );
    renderApp('/audit-logs', { as: 'branch_admin' });
    await screen.findByRole('heading', { level: 1, name: 'Audit Logs' });
    expect(await screen.findByText('Price override set')).toBeTruthy();
    expect(screen.queryByText('Working branch set')).toBeNull();
    // no user or job-type filter for a Branch Admin
    click('Filter');
    expect(screen.queryByLabelText('Job type')).toBeNull();
  });

  it('a Super Admin filters by job type; the choice is sent to the API', async () => {
    renderApp('/audit-logs', { as: 'super_admin' });
    await screen.findByText('Goods receipt created');
    click('Filter');
    const job = await screen.findByLabelText('Job type');
    expect(within(job).getAllByRole('option')).toHaveLength(6);
    type('Job type', 'front_staff');
    click('Apply filters');
    await waitFor(() => expect(screen.queryByText('Goods receipt created')).toBeNull());
    expect(await screen.findByText('Sale recorded')).toBeTruthy();
  });

  it('a Warehouse Admin has no job-type filter', async () => {
    renderApp('/audit-logs', { as: 'warehouse_admin' });
    await screen.findByText('Goods receipt created');
    click('Filter');
    expect(screen.queryByLabelText('Job type')).toBeNull();
  });
});
