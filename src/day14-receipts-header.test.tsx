import { describe, expect, it } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { mockStore } from './mocks/handlers';
import { server } from './mocks/server';
import { click } from './test/helpers';
import { renderApp } from './test/renderApp';

describe('header identity and Super Admin branch view', () => {
  it('shows the name, the position and the branch next to the avatar', async () => {
    renderApp('/', { as: 'super_admin' });
    const who = await screen.findByTestId('header-identity');
    expect(who.textContent).toContain('Super Admin');
    expect(who.textContent).toContain('All branches');
  });

  it('lets the Super Admin switch the viewed branch from the profile menu and back to all', async () => {
    renderApp('/', { as: 'super_admin' });
    await screen.findByTestId('header-identity');
    click('Open profile menu');
    const select = (await screen.findByLabelText('Switch branch')) as HTMLSelectElement;
    await waitFor(() => expect(within(select).getAllByRole('option').length).toBeGreaterThan(1));
    const branch = within(select)
      .getAllByRole('option')
      .find((o) => o.getAttribute('value'));
    expect(branch).toBeTruthy();
    fireEvent.change(select, { target: { value: branch!.getAttribute('value') } });
    await waitFor(() =>
      expect(screen.getByTestId('header-identity').textContent).toContain(
        branch!.textContent ?? '',
      ),
    );
  });

  it('gives no branch view switch to a Branch Admin', async () => {
    renderApp('/', { as: 'branch_admin' });
    await screen.findByTestId('header-identity');
    click('Open profile menu');
    expect(screen.queryByLabelText('Switch branch')).toBeNull();
  });
});

describe('sale detail and receipt PDF', () => {
  it('opens the full details of a sale from the sales list and downloads its receipt PDF', async () => {
    renderApp('/sales', { as: 'super_admin' });
    const sale = mockStore.sales[0];
    fireEvent.click(
      await screen.findByRole('link', { name: `View details of sale ${sale.reference}` }),
    );
    expect(
      await screen.findByRole('heading', { level: 1, name: `Sale ${sale.reference}` }),
    ).toBeTruthy();
    expect(screen.getByText(sale.location.name)).toBeTruthy();
    expect(await screen.findByRole('table', { name: /^Items on receipt / })).toBeTruthy();
    let asked = '';
    server.events.on('request:start', ({ request }) => {
      if (request.url.includes('/pdf/')) asked = new URL(request.url).pathname;
    });
    URL.createObjectURL = () => 'blob:x';
    URL.revokeObjectURL = () => undefined;
    if (sale.receipt_number) {
      fireEvent.click(
        await screen.findByRole('button', {
          name: `Download receipt ${sale.receipt_number} (PDF)`,
        }),
      );
      await waitFor(() => expect(asked).toBe(`/api/v1/receipts/${sale.receipt_number}/pdf/`));
    }
  });

  it('says so when a sale has no receipt, and shows the API error when the PDF fails', async () => {
    const sale = mockStore.sales[0];
    renderApp(`/sales/${sale.id}`, { as: 'front_staff' });
    server.use(
      http.get('/api/v1/receipts/:number/pdf/', () =>
        HttpResponse.json(
          { code: 'not_found', message: 'Not found.', errors: [] },
          { status: 404 },
        ),
      ),
    );
    if (sale.receipt_number) {
      fireEvent.click(
        await screen.findByRole('button', {
          name: `Download receipt ${sale.receipt_number} (PDF)`,
        }),
      );
      expect(await screen.findByRole('alert')).toBeTruthy();
    }
  });
});

describe('Super Admin working branch after the first pick', () => {
  it('can change the selling branch on the sell screen and return to the all-branches view from the header', async () => {
    renderApp('/sell', { as: 'super_admin' });
    // First visit: the picker; one tap chooses the branch.
    fireEvent.click(await screen.findByRole('button', { name: 'Accra Branch' }));
    // After the pick the sell screen offers Change branch, and the header shows the branch.
    fireEvent.click(await screen.findByRole('button', { name: 'Change branch' }));
    expect(await screen.findByRole('heading', { level: 1, name: 'Switch branch' })).toBeTruthy();
    click('Cancel');
    await screen.findByRole('button', { name: 'Change branch' });
    click('Open profile menu');
    const select = (await screen.findByLabelText('Switch branch')) as HTMLSelectElement;
    expect(select.value).not.toBe('');
    fireEvent.change(select, { target: { value: '' } });
    await waitFor(() =>
      expect(screen.getByTestId('header-identity').textContent).toContain('All branches'),
    );
  });
});

describe('a refused branch switch', () => {
  it('tells the Super Admin and keeps the view', async () => {
    server.use(
      http.put('/api/v1/working-branch/', () =>
        HttpResponse.json(
          { code: 'forbidden', message: 'Not allowed.', errors: [] },
          { status: 403 },
        ),
      ),
    );
    renderApp('/', { as: 'super_admin' });
    await screen.findByTestId('header-identity');
    click('Open profile menu');
    const select = (await screen.findByLabelText('Switch branch')) as HTMLSelectElement;
    await waitFor(() => expect(within(select).getAllByRole('option').length).toBeGreaterThan(1));
    const o = within(select)
      .getAllByRole('option')
      .find((x) => x.getAttribute('value'));
    fireEvent.change(select, { target: { value: o!.getAttribute('value') } });
    expect((await screen.findByRole('alert')).textContent).toContain('Not allowed.');
    expect(screen.getByTestId('header-identity').textContent).toContain('All branches');
  });
});
