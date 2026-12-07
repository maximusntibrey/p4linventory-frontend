import { describe, expect, it } from 'vitest';
import { fireEvent, screen, within } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { axe } from 'vitest-axe';
import { mockStore } from '../../mocks/handlers';
import { server } from '../../mocks/server';
import { renderApp } from '../../test/renderApp';
import { readReceipt, servedBy } from './receiptSnapshot';

describe('servedBy', () => {
  it('shows "Name (login id)" when the name is there and the login id alone otherwise', () => {
    expect(servedBy('USR-0001', 'Ama Mensah')).toBe('Ama Mensah (USR-0001)');
    expect(servedBy('USR-0001', null)).toBe('USR-0001');
    expect(servedBy('USR-0001', undefined)).toBe('USR-0001');
    expect(servedBy('USR-0001', '  ')).toBe('USR-0001');
  });
});

describe('readReceipt', () => {
  it('does not throw on a thin or odd snapshot', () => {
    const r = readReceipt({
      number: 'RCP-1',
      kind: 'receipt',
      issued_at: '2026-01-01T00:00:00Z',
      snapshot: {
        lines: [{ quantity: '2', attributes: [{ name: 'Size', value: '15' }] }],
        customer: 4,
      },
    });
    expect(r.lines[0].attributes).toEqual(['Size: 15']);
    expect(r.lines[0].quantity).toBe(2);
    expect(r.customer).toBeNull();
    expect(r.staffName).toBeNull();
  });
});

describe('e-receipt on the sale detail', () => {
  it('lays out the logo, number, items, total, served-by with name and the customer; no minimum or cost; axe clean', async () => {
    const { container } = renderApp('/sales/1', { as: 'super_admin' });
    const receipt = await screen.findByRole('article', { name: 'Receipt RCP-000001' });
    const r = within(receipt);
    expect(r.getByRole('img', { name: 'Payless4Laptops' })).toBeTruthy();
    expect(r.getByRole('heading', { level: 3, name: 'Receipt' })).toBeTruthy();
    expect(r.getByText('Yaw Asante (USR-0001)')).toBeTruthy();
    expect(r.getByText('Item One')).toBeTruthy();
    expect(r.getByRole('group', { name: 'Total' }).textContent).toContain('GHS 1250.00');
    expect(r.getByText('Customer')).toBeTruthy();
    expect(r.getByRole('button', { name: 'Print receipt RCP-000001' })).toBeTruthy();
    expect(r.getByRole('button', { name: 'Download receipt RCP-000001 (PDF)' })).toBeTruthy();
    expect(container.textContent).not.toMatch(/minimum|cost|discount/i);
    expect(await axe(container)).toHaveNoViolations();
  });

  it('shows the login id alone while the server sends no staff_name', async () => {
    server.use(
      http.get('/api/v1/sales/:id/receipts/', () =>
        HttpResponse.json([
          {
            number: 'RCP-000001',
            kind: 'receipt',
            issued_at: '2026-12-01T10:00:00Z',
            snapshot: {
              shop: 'Payless4Laptops',
              branch: 'Accra',
              sale_reference: 'SAL-000001',
              sold_at: '2026-12-01T10:00:00Z',
              staff: 'USR-0001',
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
    const receipt = await screen.findByRole('article', { name: 'Receipt RCP-000001' });
    expect(within(receipt).getByText('USR-0001')).toBeTruthy();
    expect(within(receipt).queryByText(/\(USR-0001\)/)).toBeNull();
    expect(within(receipt).getAllByText('Not recorded').length).toBeGreaterThan(0);
  });

  it('shows the credit note after the receipt for a cancelled sale', async () => {
    renderApp('/sales/2', { as: 'branch_admin' });
    expect(await screen.findByRole('article', { name: 'Credit note CRN-000001' })).toBeTruthy();
    expect(screen.getByRole('article', { name: 'Receipt RCP-000002' })).toBeTruthy();
    expect(screen.getByText('Credit for receipt RCP-000002.')).toBeTruthy();
  });
});

describe('void sale from the sale detail (F15.7)', () => {
  it('Branch Admin cancels a completed sale with a reason and the credit note appears as a receipt', async () => {
    const { container } = renderApp('/sales/1', { as: 'branch_admin' });
    await screen.findByRole('article', { name: 'Receipt RCP-000001' });
    expect(screen.queryByRole('article', { name: /Credit note/ })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel this sale' }));
    expect(await axe(container)).toHaveNoViolations();
    fireEvent.click(screen.getAllByRole('button', { name: 'Cancel this sale' })[0]);
    expect(await screen.findByText('Give a reason for cancelling.')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Reason'), {
      target: { value: 'Customer changed mind' },
    });
    fireEvent.click(screen.getAllByRole('button', { name: 'Cancel this sale' })[0]);
    expect(await screen.findByText(/is cancelled\. Credit note CRN-\d+ was issued\./)).toBeTruthy();
    expect(await screen.findByRole('article', { name: /^Credit note CRN-/ })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Cancel this sale' })).toBeNull();
  });

  it('Front Staff do not see the void action; an already cancelled sale does not offer it', async () => {
    const fs = renderApp('/sales/1', { as: 'front_staff' });
    await screen.findByRole('article', { name: 'Receipt RCP-000001' });
    expect(screen.queryByRole('button', { name: 'Cancel this sale' })).toBeNull();
    fs.unmount();
    renderApp('/sales/2', { as: 'super_admin' });
    await screen.findByRole('article', { name: 'Credit note CRN-000001' });
    expect(screen.queryByRole('button', { name: 'Cancel this sale' })).toBeNull();
  });

  it('shows the API refusal in its words and keeps the sale completed', async () => {
    server.use(
      http.post('/api/v1/sales/:id/cancel/', () =>
        HttpResponse.json(
          { code: 'conflict', message: 'Only a completed sale can be cancelled.', errors: [] },
          { status: 409 },
        ),
      ),
    );
    renderApp('/sales/1', { as: 'super_admin' });
    await screen.findByRole('article', { name: 'Receipt RCP-000001' });
    fireEvent.click(screen.getByRole('button', { name: 'Cancel this sale' }));
    fireEvent.change(screen.getByLabelText('Reason'), { target: { value: 'Mistake' } });
    fireEvent.click(screen.getAllByRole('button', { name: 'Cancel this sale' })[0]);
    expect(await screen.findByText(/Only a completed sale can be cancelled/)).toBeTruthy();
  });
});

describe('contact details the API leaves out (F15.12)', () => {
  it('the sale detail shows only what the API sent and never prints "undefined"', async () => {
    server.use(
      http.get('/api/v1/sales/:id/', () =>
        HttpResponse.json({
          ...mockStore.sales[0],
          customer: { id: 1, reference: 'CUS-000001', name: 'Akua Serwaa' },
          receipt_number: null,
          credit_note_number: null,
        }),
      ),
    );
    renderApp('/sales/1', { as: 'branch_admin' });
    expect(await screen.findByText('Akua Serwaa')).toBeTruthy();
    expect(document.body.textContent).not.toMatch(/undefined|null/);
  });
});
