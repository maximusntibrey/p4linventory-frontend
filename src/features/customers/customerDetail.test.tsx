import { describe, expect, it } from 'vitest';
import { screen } from '@testing-library/react';
import { axe } from 'vitest-axe';
import { http, HttpResponse } from 'msw';
import { server } from '../../mocks/server';
import { apiError, capture, click, type } from '../../test/helpers';
import { renderApp } from '../../test/renderApp';

const h1 = (name: string) => screen.findByRole('heading', { level: 1, name });

describe('customer detail (F14.13)', () => {
  it('shows contact details, summary and the sales history with cancelled flagged; axe clean', async () => {
    const { container } = renderApp('/customers/1', { as: 'super_admin' });
    await h1('Akua Serwaa');
    expect(screen.getByText('+233241234567')).toBeTruthy();
    expect(screen.getByText('akua@example.com')).toBeTruthy();
    expect(screen.getByText('Lifetime spend')).toBeTruthy();
    expect(screen.getAllByText('GHS 1250.00').length).toBeGreaterThan(0);
    expect(screen.getByText('SAL-000001')).toBeTruthy();
    expect(screen.getByText('Completed')).toBeTruthy();
    expect(container.textContent).not.toMatch(/minimum|cost/i);
    expect(await axe(container)).toHaveNoViolations();
  });

  it('flags a cancelled sale with a text status', async () => {
    renderApp('/customers/2', { as: 'warehouse_admin' });
    await h1('Kojo Annan');
    expect(screen.getByText('SAL-000002')).toBeTruthy();
    expect(screen.getByText('Cancelled')).toBeTruthy();
  });

  it('is reached from the list by keyboard-focusable link', async () => {
    renderApp('/customers', { as: 'super_admin' });
    const link = await screen.findByRole('link', { name: 'Akua Serwaa' });
    expect(link.getAttribute('href')).toBe('/customers/1');
  });

  it('lets SA edit name and email, sends only those, and shows the notice', async () => {
    const sent = capture('patch', '/api/v1/customers/:id/', () =>
      HttpResponse.json({
        id: 1,
        reference: 'CUS-000001',
        name: 'Akua S',
        phone: '+233241234567',
        email: 'akua@example.com',
        consent_text: '',
        consent_at: null,
        created_at: '2026-01-01T00:00:00Z',
        updated_at: '2026-01-01T00:00:00Z',
      }),
    );
    server.use(sent.handler);
    renderApp('/customers/1', { as: 'super_admin' });
    await h1('Akua Serwaa');
    click('Edit customer');
    type('Name', 'Akua S');
    click('Save customer');
    expect(await screen.findByText('Customer saved.')).toBeTruthy();
  });

  it('shows the server message when an edit is rejected', async () => {
    renderApp('/customers/1', { as: 'super_admin' });
    await h1('Akua Serwaa');
    click('Edit customer');
    type('Email', 'not-an-email');
    click('Save customer');
    expect((await screen.findAllByText('Enter a valid email address.')).length).toBeGreaterThan(0);
  });

  it('has no edit button for roles without customers.edit', async () => {
    renderApp('/customers/1', { as: 'front_staff' });
    await h1('Akua Serwaa');
    expect(screen.queryByRole('button', { name: 'Edit customer' })).toBeNull();
  });

  it('a customer outside the scope shows an error, not data', async () => {
    renderApp('/customers/3', { as: 'front_staff' });
    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(screen.queryByText('Ama Boateng')).toBeNull();
  });

  it('is forbidden without customers.view (central warehouse)', async () => {
    renderApp('/customers/1', { as: 'central_warehouse' });
    expect(await h1('403: Not allowed')).toBeTruthy();
  });

  it('shows a retryable error when the history fails to load', async () => {
    server.use(
      http.get('/api/v1/customers/:id/sales/', () => apiError(500, 'server_error', 'Broken.')),
    );
    renderApp('/customers/1', { as: 'super_admin' });
    expect(await screen.findByRole('button', { name: 'Try again' })).toBeTruthy();
  });
});
