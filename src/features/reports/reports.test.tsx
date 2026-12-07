import { describe, expect, it } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { http } from 'msw';
import { axe } from 'vitest-axe';
import { server } from '../../mocks/server';
import { apiError, type as typeInto } from '../../test/helpers';
import { renderApp } from '../../test/renderApp';

const h1 = () => screen.findByRole('heading', { level: 1, name: 'Reports' });

describe('reports page', () => {
  it('Super Admin: Sales and Stock tabs, shows the server report with totals and a table; axe clean', async () => {
    const { container } = renderApp('/reports', { as: 'super_admin' });
    await h1();
    const tabs = screen.getByRole('radiogroup', { name: 'Report type' });
    expect(within(tabs).getByRole('radio', { name: 'Sales' })).toBeTruthy();
    expect(within(tabs).getByRole('radio', { name: 'Stock' })).toBeTruthy();
    expect(await axe(container)).toHaveNoViolations();
    fireEvent.click(screen.getByRole('button', { name: 'Show report' }));
    expect(await screen.findByRole('heading', { level: 2, name: 'Sales report' })).toBeTruthy();
    const totals = screen.getByLabelText('Totals');
    expect(totals.textContent).toMatch(/Net total/);
    expect(totals.textContent).toMatch(/GHS \d/);
    expect(screen.getByRole('table', { name: 'By branch' })).toBeTruthy();
    expect(await axe(container)).toHaveNoViolations();
  });

  it('Stock tab for Super Admin sends the stock filters', async () => {
    let asked = '';
    server.events.on('request:start', ({ request }) => {
      if (request.url.includes('/reports/stock/')) asked = request.url;
    });
    renderApp('/reports', { as: 'super_admin' });
    await h1();
    fireEvent.click(screen.getByRole('radio', { name: 'Stock' }));
    fireEvent.change(await screen.findByLabelText('Stock level'), { target: { value: 'low' } });
    typeInto('Search item or SKU', 'One');
    fireEvent.click(screen.getByRole('button', { name: 'Show report' }));
    expect(await screen.findByRole('heading', { level: 2, name: 'Stock report' })).toBeTruthy();
    expect(asked).toContain('flag=low');
    expect(asked).toContain('q=One');
  });

  it('FIX-9: Front Staff gets the 403 page from the route guard; Warehouse Admin sees the Stock report only', async () => {
    const wa = renderApp('/reports', { as: 'warehouse_admin' });
    await h1();
    expect(screen.queryByRole('radiogroup', { name: 'Report type' })).toBeNull();
    expect(screen.getByRole('form', { name: 'Stock report' })).toBeTruthy();
    wa.unmount();
    renderApp('/reports', { as: 'front_staff' });
    expect(await screen.findByRole('heading', { level: 1, name: '403: Not allowed' })).toBeTruthy();
  });

  it('is in the menu for a role with a report permission and not for Front Staff', async () => {
    const a = renderApp('/', { as: 'branch_admin' });
    expect(await screen.findByRole('link', { name: 'Reports' })).toBeTruthy();
    a.unmount();
    renderApp('/', { as: 'front_staff' });
    await screen.findByRole('banner');
    expect(screen.queryByRole('link', { name: 'Reports' })).toBeNull();
  });

  it('refuses a backwards period before asking the server', async () => {
    renderApp('/reports', { as: 'branch_admin' });
    await h1();
    typeInto('From', '2026-12-10');
    typeInto('To', '2026-12-01');
    fireEvent.click(screen.getByRole('button', { name: 'Show report' }));
    expect(await screen.findByText('The end date is before the start date.')).toBeTruthy();
  });

  it('shows the API refusal for another branch and downloads PDF, CSV and Excel through the export parameter', async () => {
    const asked: string[] = [];
    server.events.on('request:start', ({ request }) => {
      if (request.url.includes('export='))
        asked.push(new URL(request.url).searchParams.get('export') ?? '');
    });
    URL.createObjectURL = () => 'blob:x';
    URL.revokeObjectURL = () => undefined;
    renderApp('/reports', { as: 'branch_admin' });
    await h1();
    fireEvent.click(screen.getByRole('button', { name: 'Show report' }));
    await screen.findByRole('heading', { level: 2, name: 'Sales report' });
    for (const label of ['Download PDF', 'Download CSV', 'Download Excel'])
      fireEvent.click(screen.getByRole('button', { name: label }));
    await waitFor(() => expect(asked.sort()).toEqual(['csv', 'pdf', 'xlsx']));
    server.use(
      http.get('/api/v1/reports/sales/', () =>
        apiError(403, 'wrong_branch', 'You can only report on your own branch.'),
      ),
    );
    fireEvent.click(screen.getByRole('button', { name: 'Show report' }));
    // same period: the cached report stays; a changed period asks again and shows the refusal
    typeInto('From', '2026-11-01');
    fireEvent.click(screen.getByRole('button', { name: 'Show report' }));
    expect(await screen.findByText(/own branch/)).toBeTruthy();
  });
});

describe('stored report history (F15.8)', () => {
  it('lists the stored daily, weekly and monthly files, filters them and downloads one; axe clean', async () => {
    URL.createObjectURL = () => 'blob:x';
    URL.revokeObjectURL = () => undefined;
    let got = '';
    server.events.on('request:start', ({ request }) => {
      if (request.url.includes('/download/')) got = new URL(request.url).pathname;
    });
    const { container } = renderApp('/reports', { as: 'super_admin' });
    await h1();
    fireEvent.click(screen.getByRole('radio', { name: 'Stored reports' }));
    await screen.findByText('Daily 2026-11-22');
    expect(screen.getByText('Monthly 2026-10')).toBeTruthy();
    expect(screen.getAllByText('All branches').length).toBeGreaterThan(0);
    expect(await axe(container)).toHaveNoViolations();
    fireEvent.change(screen.getByLabelText('Report period'), { target: { value: 'weekly' } });
    await waitFor(() => expect(screen.queryByText(/Daily 2026-11-22/)).toBeNull());
    fireEvent.click(screen.getByRole('button', { name: /Download weekly report 2026-W47 as CSV/ }));
    await waitFor(() => expect(got).toBe('/api/v1/report-history/2/download/'));
  });

  it('Branch Admin sees only own-branch files; Warehouse Admin has no stored sales reports', async () => {
    const a = renderApp('/reports', { as: 'branch_admin' });
    await h1();
    fireEvent.click(screen.getByRole('radio', { name: 'Stored reports' }));
    await screen.findByText('Daily 2026-11-22');
    expect(screen.queryByText('Monthly 2026-10')).toBeNull();
    a.unmount();
    renderApp('/reports', { as: 'warehouse_admin' });
    await h1();
    expect(screen.queryByRole('radio', { name: 'Stored reports' })).toBeNull();
  });
});
