import { describe, expect, it } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { axe } from 'vitest-axe';
import { mockStore } from '../../mocks/handlers';
import { server } from '../../mocks/server';
import { click, type } from '../../test/helpers';
import { renderApp } from '../../test/renderApp';

const panel = async () => within(await screen.findByRole('region', { name: 'Share RCP-000001' }));

describe('share a receipt (F15.6)', () => {
  it('creates a secure link, shows it once with copy, lists the share and revokes it; axe clean', async () => {
    const { container } = renderApp('/sales/1', { as: 'branch_admin' });
    const p = await panel();
    click('Create secure link');
    const link = (await p.findByLabelText('Secure link')) as HTMLInputElement;
    expect(link.value).toMatch(/\/r\/[A-Za-z0-9]{22}$/);
    expect(p.getByText(/shown only now/)).toBeTruthy();
    expect(await p.findByRole('list', { name: 'Shares of this receipt' })).toBeTruthy();
    expect(await axe(container)).toHaveNoViolations();
    fireEvent.click(p.getByRole('button', { name: /^Revoke the link/ }));
    await waitFor(() => expect(mockStore.shares['RCP-000001'][0].status).toBe('revoked'));
    expect(await p.findByText('Revoked')).toBeTruthy();
  });

  it('e-mails the link: checks the address, says when e-mail is not set up', async () => {
    renderApp('/sales/1', { as: 'front_staff' });
    const p = await panel();
    fireEvent.change(p.getByLabelText('How to share'), { target: { value: 'email' } });
    type('Customer e-mail', 'not-an-address');
    click('Send by e-mail');
    expect(await p.findByText(/Enter the customer’s e-mail address/)).toBeTruthy();
    type('Customer e-mail', 'akua@example.com');
    click('Send by e-mail');
    expect(await p.findByText(/E-mail is not set up yet/)).toBeTruthy();
  });

  it('checks the hours before sending', async () => {
    renderApp('/sales/1', { as: 'super_admin' });
    const p = await panel();
    type('Link valid for (hours)', '9999');
    click('Create secure link');
    expect(await p.findByText('Enter whole hours, 1 to 720.')).toBeTruthy();
  });

  it('Warehouse Admin has no sale screen, so no share panel', async () => {
    renderApp('/sales/1', { as: 'warehouse_admin' });
    expect(await screen.findByRole('heading', { level: 1, name: '403: Not allowed' })).toBeTruthy();
  });
});

describe('public receipt page (F15.6)', () => {
  it('opens with the token and no login: no navigation, customer name only, PDF download; axe clean', async () => {
    mockStore.shares['RCP-000001'] = [
      {
        id: 1,
        channel: 'link',
        email_status: '',
        created_at: '2026-11-23T14:05:00Z',
        expires_at: '2026-12-31T14:05:00Z',
        revoked_at: null,
        status: 'active',
        view_count: 0,
        last_viewed_at: null,
        token: 'abcdefghijklmnopqrstuv',
      },
    ];
    const { container } = renderApp('/r/abcdefghijklmnopqrstuv');
    expect(await screen.findByRole('article', { name: 'Receipt RCP-000001' })).toBeTruthy();
    expect(screen.queryByRole('navigation')).toBeNull();
    expect(screen.queryByRole('banner')).toBeNull();
    expect(screen.queryByText(/233241234567|akua@example.com/)).toBeNull();
    expect(screen.queryByRole('region', { name: /Share/ })).toBeNull();
    expect(screen.getByRole('button', { name: /^Download receipt RCP-000001/ })).toBeTruthy();
    expect(await axe(container)).toHaveNoViolations();
  });

  it('an unknown, expired or revoked link shows one message', async () => {
    mockStore.shares['RCP-000001'] = [
      {
        id: 1,
        channel: 'link',
        email_status: '',
        created_at: '2026-11-23T14:05:00Z',
        expires_at: '2026-11-24T14:05:00Z',
        revoked_at: null,
        status: 'expired',
        view_count: 0,
        last_viewed_at: null,
        token: 'expiredtokenexpiredto',
      },
    ];
    for (const t of ['expiredtokenexpiredto', 'nosuchtokennosuchtokn']) {
      const v = renderApp(`/r/${t}`);
      expect(await screen.findByText('This link has expired or is not valid')).toBeTruthy();
      expect(screen.queryByRole('article')).toBeNull();
      v.unmount();
    }
  });

  it('FIX-2: the public page drops phone and e-mail even if the snapshot carries them', async () => {
    mockStore.shares['RCP-000001'] = [
      {
        id: 1,
        channel: 'link',
        email_status: '',
        created_at: '2026-11-23T14:05:00Z',
        expires_at: '2026-12-31T14:05:00Z',
        revoked_at: null,
        status: 'active',
        view_count: 0,
        last_viewed_at: null,
        token: 'abcdefghijklmnopqrstuv',
      },
    ];
    server.use(
      http.get('/api/v1/public/receipts/:token/', () =>
        HttpResponse.json({
          number: 'RCP-000001',
          kind: 'receipt',
          issued_at: '2026-11-23T14:05:00Z',
          expires_at: '2026-12-31T14:05:00Z',
          snapshot: {
            shop: 'Payless4Laptops',
            branch: 'Accra',
            sale_reference: 'SAL-1',
            sold_at: '2026-11-23T14:05:00Z',
            staff_name: 'Yaw Asante',
            payment_method: 'cash',
            customer: { name: 'Akua', phone: '+233241234567', email: 'akua@example.com' },
            lines: [],
            total: '0.00',
          },
        }),
      ),
    );
    renderApp('/r/abcdefghijklmnopqrstuv');
    expect(await screen.findByText('Akua')).toBeTruthy();
    expect(document.body.textContent).not.toMatch(/233241234567|akua@example.com/);
  });

  it('FIX-6: the seller shows from staff_name alone, never "Not recorded"', async () => {
    server.use(
      http.get('/api/v1/sales/:id/receipts/', () =>
        HttpResponse.json([
          {
            number: 'RCP-000001',
            kind: 'receipt',
            issued_at: '2026-11-23T14:05:00Z',
            snapshot: {
              shop: 'Payless4Laptops',
              branch: 'Accra',
              sale_reference: 'SAL-1',
              sold_at: '2026-11-23T14:05:00Z',
              staff_name: 'Yaw Asante',
              payment_method: 'cash',
              customer: null,
              lines: [],
              total: '0.00',
            },
          },
        ]),
      ),
    );
    renderApp('/sales/1', { as: 'super_admin' });
    const a = await screen.findByRole('article', { name: 'Receipt RCP-000001' });
    expect(within(a).getByText('Yaw Asante')).toBeTruthy();
  });
});
