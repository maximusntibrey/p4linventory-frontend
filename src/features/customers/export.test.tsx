import { describe, expect, it } from 'vitest';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { renderApp } from '../../test/renderApp';
import { buildCustomerCsv, csvCell } from './exportCustomers';

describe('customer export (F14.17)', () => {
  it('neutralises spreadsheet formulas and doubles quotes', () => {
    expect(csvCell('=SUM(A1)')).toBe(`"'=SUM(A1)"`);
    expect(csvCell('say "hi"')).toBe('"say ""hi"""');
    expect(csvCell(null)).toBe('""');
  });

  it('builds the file from the list and each summary, one row per customer', async () => {
    renderApp('/customers', { as: 'super_admin' });
    await screen.findByRole('heading', { level: 1, name: 'Customers' });
    const seen: string[] = [];
    const csv = await buildCustomerCsv('', (d, t) => seen.push(`${d}/${t}`));
    const lines = csv.trim().split('\n');
    expect(lines[0]).toContain('"Lifetime spend (GHS)"');
    expect(lines.length).toBeGreaterThan(1);
    expect(csv).toContain('CUS-000001');
    expect(seen.at(-1)).toMatch(/^(\d+)\/\1$/);
  });

  it('is offered to Super Admin and Warehouse Admin and downloads; Branch Admin and Front Staff have no button', async () => {
    URL.createObjectURL = () => 'blob:x';
    URL.revokeObjectURL = () => undefined;
    const a = renderApp('/customers', { as: 'super_admin' });
    const b = await screen.findByRole('button', { name: 'Export customers (CSV)' });
    fireEvent.click(b);
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Export customers (CSV)' })).toBeTruthy(),
    );
    a.unmount();
    for (const role of ['warehouse_admin'] as const) {
      const v = renderApp('/customers', { as: role });
      expect(await screen.findByRole('button', { name: 'Export customers (CSV)' })).toBeTruthy();
      v.unmount();
    }
    for (const role of ['branch_admin', 'front_staff'] as const) {
      const v = renderApp('/customers', { as: role });
      await screen.findByRole('heading', { level: 1, name: 'Customers' });
      expect(screen.queryByRole('button', { name: /Export customers/ })).toBeNull();
      v.unmount();
    }
  });
});
