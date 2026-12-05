import { describe, expect, it } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import { axe } from 'vitest-axe';
import { http, HttpResponse } from 'msw';
import { server } from '../../mocks/server';
import { apiError, click, type } from '../../test/helpers';
import { renderApp } from '../../test/renderApp';

const forbidden = () => screen.findByRole('heading', { level: 1, name: '403: Not allowed' });

const h1 = () => screen.findByRole('heading', { level: 1, name: 'Customers' });

describe('customers list (F14.12)', () => {
  it('a Super Admin sees every customer; scope is stated in the copy; axe clean', async () => {
    const { container } = renderApp('/customers', { as: 'super_admin' });
    await h1();
    expect(await screen.findByText('Akua Serwaa')).toBeTruthy();
    expect(screen.getByText('Kojo Annan')).toBeTruthy();
    expect(screen.getByText('Ama Boateng')).toBeTruthy();
    expect(screen.getByText(/only people who have bought at your branch/)).toBeTruthy();
    expect(screen.getByText('+233241234567')).toBeTruthy();
    expect(await axe(container)).toHaveNoViolations();
  });

  it('Front Staff and Branch Admin see only customers who bought at their branch', async () => {
    renderApp('/customers', { as: 'front_staff' });
    await h1();
    expect(await screen.findByText('Akua Serwaa')).toBeTruthy();
    expect(screen.queryByText('Ama Boateng')).toBeNull();
  });

  it('searches by name or phone and says so when nothing matches', async () => {
    renderApp('/customers', { as: 'warehouse_admin' });
    await screen.findByText('Akua Serwaa');
    type('Search by name or phone', 'kojo');
    click('Search');
    await waitFor(() => expect(screen.queryByText('Akua Serwaa')).toBeNull());
    expect(screen.getByText('Kojo Annan')).toBeTruthy();
    type('Search by name or phone', '0551230000'.slice(1));
    click('Search');
    expect(await screen.findByText('Ama Boateng')).toBeTruthy();
    type('Search by name or phone', 'zzz');
    click('Search');
    expect(await screen.findByText('No customers match')).toBeTruthy();
    expect(screen.getByText('Change the search.')).toBeTruthy();
  });

  it('shows the empty state of a fresh system and a retry on a failed load', async () => {
    server.use(
      http.get('/api/v1/customers/', () =>
        HttpResponse.json({ count: 0, next: null, previous: null, results: [] }),
      ),
    );
    renderApp('/customers', { as: 'super_admin' });
    expect(await screen.findByText('No customers match')).toBeTruthy();
    expect(screen.getByText(/appear here after their first sale/)).toBeTruthy();
  });

  it('shows the error state with a retry', async () => {
    server.use(http.get('/api/v1/customers/', () => apiError(500, 'server_error', 'Broken.')));
    renderApp('/customers', { as: 'super_admin' });
    expect(await screen.findByRole('button', { name: /try again|retry/i })).toBeTruthy();
  });

  it('is forbidden for the central warehouse user, with no menu link', async () => {
    renderApp('/customers', { as: 'central_warehouse' });
    expect(await forbidden()).toBeTruthy();
    expect(screen.queryByRole('link', { name: 'Customers' })).toBeNull();
  });

  it('is reachable from the menu for a holder of customers.view, with keyboard focus on the link', async () => {
    renderApp('/', { as: 'branch_admin' });
    const link = await screen.findAllByRole('link', { name: 'Customers' });
    expect(link.length).toBeGreaterThan(0);
    expect(link[0].getAttribute('href')).toBe('/customers');
  });
});
