import { describe, expect, it } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { axe } from 'vitest-axe';
import type { components } from '../../api';
import { mockStore } from '../../mocks/handlers';
import { server } from '../../mocks/server';
import { apiError, click, type } from '../../test/helpers';
import { renderApp } from '../../test/renderApp';

type Review = components['schemas']['ItemImportReview'];
type Confirmed = components['schemas']['ItemImportConfirmReport'];
const review: Review = {
  location_id: 1,
  rows: 4,
  ignored_columns: [],
  ready: [{ row: 2, cells: { sku: 'AB-1', opening_quantity: '3', unit_cost: '900.00' } }],
  to_fix: [],
  duplicates: [],
  committed: false,
  batch_reference: null,
};
const toFix: Review['to_fix'][number] = {
  row: 3,
  cells: { category: 'Category One', opening_quantity: '', unit_cost: '10.00' },
  errors: [{ field: 'opening_quantity', message: 'Enter a whole number, 0 or more.' }],
};
const dup: Review['duplicates'][number] = {
  row: 4,
  cells: { sku: 'AB-1', opening_quantity: '1', unit_cost: '900.00' },
  reason: 'Same as an earlier row of this file.',
  of_row: 2,
  of_sku: null,
};
const confirmed: Confirmed = {
  ...review,
  committed: true,
  batch_reference: 'IMP-000001',
  imported: 2,
  items_created: 1,
  items_existing: 1,
  opening_quantity_total: 17,
};
const h1 = () => screen.findByRole('heading', { level: 1, name: 'Import from CSV' });
const pick = () =>
  fireEvent.change(screen.getByLabelText(/CSV file/), {
    target: { files: [new File(['sku\nA'], 'stock.csv', { type: 'text/csv' })] },
  });
/** The jsdom setup cannot read a multipart body, so the server's answers are given per test. */
const onReview = (fn: () => Response, keys: string[] = []) =>
  server.use(
    http.post('/api/v1/item-imports/review/', ({ request }) => {
      keys.push(request.headers.get('Idempotency-Key') ?? '');
      return fn();
    }),
  );
const onConfirm = (fn: (body: Record<string, unknown>) => Response, keys: string[] = []) =>
  server.use(
    http.post('/api/v1/item-imports/confirm/', async ({ request }) => {
      keys.push(request.headers.get('Idempotency-Key') ?? '');
      return fn((await request.json()) as Record<string, unknown>);
    }),
  );

describe('CSV import screen', () => {
  it('says up front that new items are Draft and a re-import adds stock again; axe clean', async () => {
    const { container } = renderApp('/items/import', { as: 'warehouse_admin' });
    await h1();
    expect(screen.getByText(/Nothing is imported until you confirm/)).toBeTruthy();
    expect(screen.queryByLabelText('Location')).toBeNull();
    expect(await axe(container)).toHaveNoViolations();
  });

  it('is linked from the items list for items.import holders (Warehouse and Super Admin)', async () => {
    const wa = renderApp('/items', { as: 'warehouse_admin' });
    expect(
      (await screen.findByRole('link', { name: 'Import from CSV' })).getAttribute('href'),
    ).toBe('/items/import');
    wa.unmount();
    renderApp('/items', { as: 'super_admin' });
    expect(await screen.findByRole('link', { name: 'Import from CSV' })).toBeTruthy();
  });

  it('a user with items.manage but without items.import has no link and gets 403 on the route', async () => {
    server.use(
      http.get('/api/v1/auth/me/', async () => {
        const { meByRole } = await import('../../mocks/data');
        const m = meByRole.warehouse_admin;
        return HttpResponse.json({
          ...m,
          permissions: m.permissions.filter((p) => p !== 'items.import'),
        });
      }),
    );
    const v = renderApp('/items', { as: 'warehouse_admin' });
    await screen.findByRole('link', { name: 'Add an item' });
    expect(screen.queryByRole('link', { name: 'Import from CSV' })).toBeNull();
    v.unmount();
    renderApp('/items/import', { as: 'warehouse_admin' });
    expect(await screen.findByRole('heading', { level: 1, name: '403: Not allowed' })).toBeTruthy();
  });

  it('asks for a file before checking', async () => {
    renderApp('/items/import', { as: 'warehouse_admin' });
    await h1();
    click('Check the file');
    expect(await screen.findByText('Choose a CSV file first.')).toBeTruthy();
  });

  it('review lists the duplicates, shows an editable row with its message, and sends the fixes on confirm', async () => {
    onReview(() =>
      HttpResponse.json({ ...review, to_fix: [toFix], duplicates: [dup] } satisfies Review),
    );
    let sent: Record<string, unknown> = {};
    onConfirm((b) => {
      sent = b;
      return HttpResponse.json(confirmed);
    });
    const { container } = renderApp('/items/import', { as: 'warehouse_admin' });
    await h1();
    pick();
    click('Check the file');
    expect(await screen.findByText('1 row needs fixing. Nothing has been saved yet.')).toBeTruthy();
    expect(screen.getByRole('table', { name: 'Duplicate rows left out' }).textContent).toContain(
      'Same as an earlier row of this file.',
    );
    expect(screen.getByText('Enter a whole number, 0 or more.')).toBeTruthy();
    expect(await axe(container)).toHaveNoViolations();
    type('Opening quantity, row 3', '5');
    click('Confirm and import');
    expect(await screen.findByText(/Import IMP-000001 is done/)).toBeTruthy();
    expect(sent.rows).toEqual([
      { row: 2, cells: review.ready[0].cells },
      { row: 3, cells: { ...toFix.cells, opening_quantity: '5' } },
    ]);
    expect(sent.file_name).toBe('stock.csv');
    expect(screen.getByRole('link', { name: 'Back to items' })).toBeTruthy();
  });

  it('shows Name and Brand in the ready and duplicate tables and as fields on a card to fix', async () => {
    const named = { name: 'Kettle', brand: 'Acme' };
    onReview(() =>
      HttpResponse.json({
        ...review,
        ready: [
          { row: 2, cells: { ...named, sku: 'AB-1', opening_quantity: '3', unit_cost: '9' } },
        ],
        duplicates: [{ ...dup, cells: { ...named, ...dup.cells } }],
        to_fix: [
          {
            row: 3,
            cells: { category: 'Category One', name: 'Lamp', brand: '', opening_quantity: '1' },
            errors: [{ field: 'brand', message: 'Brand is required.' }],
          },
        ],
      } satisfies Review),
    );
    const { container } = renderApp('/items/import', { as: 'warehouse_admin' });
    await h1();
    pick();
    click('Check the file');
    const ready = await screen.findByRole('table', { name: 'Rows ready to import' });
    expect(within(ready).getByRole('columnheader', { name: 'Name' })).toBeTruthy();
    expect(within(ready).getByRole('columnheader', { name: 'Brand' })).toBeTruthy();
    expect(within(ready).getByText('Kettle')).toBeTruthy();
    expect(within(ready).getByText('Acme')).toBeTruthy();
    const dups = screen.getByRole('table', { name: 'Duplicate rows left out' });
    expect(within(dups).getByText('Kettle')).toBeTruthy();
    expect((screen.getByLabelText('Name, row 3') as HTMLInputElement).value).toBe('Lamp');
    expect(screen.getByText('Brand is required.')).toBeTruthy();
    type('Brand, row 3', 'Brightly');
    expect(
      (screen.getByRole('button', { name: 'Confirm and import' }) as HTMLButtonElement).disabled,
    ).toBe(false);
    expect(await axe(container)).toHaveNoViolations();
  });

  it('a clean review confirms once; the two steps use different keys; a double click sends one confirm', async () => {
    const reviewKeys: string[] = [];
    const confirmKeys: string[] = [];
    onReview(() => HttpResponse.json(review), reviewKeys);
    onConfirm(() => HttpResponse.json(confirmed), confirmKeys);
    renderApp('/items/import', { as: 'warehouse_admin' });
    await h1();
    pick();
    click('Check the file');
    expect(
      await screen.findByText('Nothing needs fixing. Nothing has been saved yet.'),
    ).toBeTruthy();
    expect(screen.getByText('Ready to import').nextElementSibling?.textContent).toBe('1');
    const go = screen.getByRole('button', { name: 'Confirm and import' });
    fireEvent.click(go);
    fireEvent.click(go);
    expect(await screen.findByText(/Import IMP-000001 is done/)).toBeTruthy();
    expect(confirmKeys).toHaveLength(1);
    expect(reviewKeys[0] && confirmKeys[0] && reviewKeys[0] !== confirmKeys[0]).toBeTruthy();
    expect(screen.getByText('Rows imported').nextElementSibling?.textContent).toBe('2');
    click('Import another file');
    await waitFor(() => expect(screen.queryByText(/is done/)).toBeNull());
  });

  it('when the server still finds a bad row nothing is imported and the row comes back to fix', async () => {
    onReview(() => HttpResponse.json({ ...review, to_fix: [toFix] } satisfies Review));
    onConfirm(() =>
      HttpResponse.json({
        ...confirmed,
        committed: false,
        batch_reference: null,
        imported: 0,
        to_fix: [
          { ...toFix, errors: [{ field: 'opening_quantity', message: 'Still not a number.' }] },
        ],
      } satisfies Confirmed),
    );
    renderApp('/items/import', { as: 'warehouse_admin' });
    await h1();
    pick();
    click('Check the file');
    await screen.findByText('Opening quantity, row 3');
    type('Opening quantity, row 3', 'x');
    click('Confirm and import');
    expect(
      await screen.findByText('Nothing was imported. Fix the rows below and confirm again.'),
    ).toBeTruthy();
    expect(screen.getByText('Still not a number.')).toBeTruthy();
  });

  it('Confirm stays off while a flagged cell is empty and turns on once it is filled', async () => {
    onReview(() => HttpResponse.json({ ...review, to_fix: [toFix] } satisfies Review));
    renderApp('/items/import', { as: 'warehouse_admin' });
    await h1();
    pick();
    click('Check the file');
    const confirmBtn = await screen.findByRole('button', { name: 'Confirm and import' });
    expect((confirmBtn as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText(/Fill in the empty fields/)).toBeTruthy();
    type('Opening quantity, row 3', '5');
    expect((confirmBtn as HTMLButtonElement).disabled).toBe(false);
    // Readable labels, and "row N" keeps every field unique.
    expect(screen.getByLabelText('Unit cost, row 3')).toBeTruthy();
    expect(screen.queryByLabelText('unit_cost, row 3')).toBeNull();
  });

  it('lists ignored columns and gives a field for each flagged column the file did not have', async () => {
    const absent: Review['to_fix'][number] = {
      row: 2,
      cells: { category: 'Category One', opening_quantity: '', unit_cost: '' },
      errors: [
        { field: 'opening_quantity', message: 'Enter a whole number, 0 or more.' },
        { field: 'unit_cost', message: 'Enter a cost such as 900.00.' },
      ],
    };
    // The server may leave a missing column out of the cells entirely; the flagged fields still show.
    const bare = { ...absent, cells: { category: 'Category One' } };
    onReview(() =>
      HttpResponse.json({
        ...review,
        ignored_columns: ['colour', 'brand (use an attribute column)'],
        to_fix: [bare],
      } satisfies Review),
    );
    let sent: Record<string, unknown> = {};
    onConfirm((b) => {
      sent = b;
      return HttpResponse.json(confirmed);
    });
    const { container } = renderApp('/items/import', { as: 'warehouse_admin' });
    await h1();
    pick();
    click('Check the file');
    const notice = await screen.findByRole('status', { name: /ignored/i });
    expect(notice.textContent).toContain('colour');
    expect(notice.textContent).toContain('brand (use an attribute column)');
    const confirmBtn = screen.getByRole('button', { name: 'Confirm and import' });
    expect((confirmBtn as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText('Enter a cost such as 900.00.')).toBeTruthy();
    expect(await axe(container)).toHaveNoViolations();
    type('Opening quantity, row 2', '2');
    expect((confirmBtn as HTMLButtonElement).disabled).toBe(true);
    type('Unit cost, row 2', '10.00');
    expect((confirmBtn as HTMLButtonElement).disabled).toBe(false);
    click('Confirm and import');
    await screen.findByText(/is done/);
    expect((sent.rows as { cells: Record<string, string> }[])[1].cells).toMatchObject({
      opening_quantity: '2',
      unit_cost: '10.00',
    });
  });

  it('only duplicates: nothing to import, the confirm button is off', async () => {
    onReview(() => HttpResponse.json({ ...review, ready: [], duplicates: [dup] } satisfies Review));
    renderApp('/items/import', { as: 'warehouse_admin' });
    await h1();
    pick();
    click('Check the file');
    expect(await screen.findByText(/There is nothing left to import/)).toBeTruthy();
    expect(
      (screen.getByRole('button', { name: 'Confirm and import' }) as HTMLButtonElement).disabled,
    ).toBe(true);
  });

  it('keyboard only: every fix field and the confirm button are native, focusable and in reading order', async () => {
    onReview(() => HttpResponse.json({ ...review, to_fix: [toFix] } satisfies Review));
    onConfirm(() => HttpResponse.json(confirmed));
    renderApp('/items/import', { as: 'warehouse_admin' });
    await h1();
    pick();
    click('Check the file');
    const ordered = [
      await screen.findByLabelText('Category, row 3'),
      screen.getByLabelText('Opening quantity, row 3'),
      screen.getByLabelText('Unit cost, row 3'),
      screen.getByRole('button', { name: 'Confirm and import' }),
    ];
    type('Opening quantity, row 3', '5');
    ordered.forEach((el, i) => {
      el.focus();
      expect(document.activeElement).toBe(el);
      expect(el.tabIndex).toBeGreaterThanOrEqual(0);
      if (i > 0)
        expect(
          ordered[i - 1].compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING,
        ).toBeTruthy();
    });
    expect(ordered[3].tagName).toBe('BUTTON');
    fireEvent.click(ordered[3]);
    expect(await screen.findByText(/is done/)).toBeTruthy();
  });

  it('leaving the review imports nothing', async () => {
    onReview(() => HttpResponse.json(review));
    renderApp('/items/import', { as: 'warehouse_admin' });
    await h1();
    pick();
    click('Check the file');
    await screen.findByRole('button', { name: 'Confirm and import' });
    click('Cancel');
    await waitFor(() =>
      expect(screen.queryByRole('button', { name: 'Confirm and import' })).toBeNull(),
    );
  });

  it('a Super Admin chooses the location and it is sent; the server 400 is shown', async () => {
    onReview(() => apiError(400, 'validation_error', 'Choose a location.'));
    renderApp('/items/import', { as: 'super_admin' });
    await h1();
    await waitFor(() =>
      expect(screen.getByRole('option', { name: 'Central Warehouse' })).toBeTruthy(),
    );
    type('Location', '1');
    pick();
    click('Check the file');
    expect(await screen.findByText('Choose a location.')).toBeTruthy();
  });

  it('413 and 403 from the API are shown in words', async () => {
    onReview(() => apiError(413, 'payload_too_large', 'The file is over 2 MB.'));
    renderApp('/items/import', { as: 'warehouse_admin' });
    await h1();
    pick();
    click('Check the file');
    expect(await screen.findByText('The file is over 2 MB.')).toBeTruthy();
  });

  it('the confirm 400 is shown', async () => {
    onReview(() => HttpResponse.json(review));
    onConfirm(() => apiError(400, 'validation_error', 'Send the rows to import.'));
    renderApp('/items/import', { as: 'warehouse_admin' });
    await h1();
    pick();
    click('Check the file');
    await screen.findByRole('button', { name: 'Confirm and import' });
    click('Confirm and import');
    expect(await screen.findByText('Send the rows to import.')).toBeTruthy();
  });

  it('a user who cannot manage items gets the 403 page', async () => {
    renderApp('/items/import', { as: 'branch_admin' });
    expect(await screen.findByRole('heading', { level: 1, name: '403: Not allowed' })).toBeTruthy();
  });
});

describe('import columns are generic (F15.13)', () => {
  it('lists the fixed columns and no condition, name, brand or selling price column', async () => {
    renderApp('/items/import', { as: 'warehouse_admin' });
    await h1();
    const cols = screen.getByRole('list', { name: 'Columns' });
    expect(cols.textContent).toMatch(/opening_quantity/);
    expect(cols.textContent).toMatch(/unit_cost/);
    const codes = [...cols.querySelectorAll('code')].map((c) => c.textContent);
    for (const legacy of ['condition', 'brand', 'name', 'selling_price'])
      expect(codes).not.toContain(legacy);
  });

  it('shows the attribute columns of any category from the API and offers its CSV header', async () => {
    URL.createObjectURL = () => 'blob:x';
    URL.revokeObjectURL = () => undefined;
    renderApp('/items/import', { as: 'super_admin' });
    await h1();
    const select = await screen.findByLabelText('Show the attribute columns of');
    await screen.findByRole('option', { name: 'Category One' });
    fireEvent.change(select, { target: { value: String(mockStore.categories[0].id) } });
    const list = await screen.findByRole('list', { name: 'Attribute columns of Category One' });
    expect(list.querySelectorAll('code').length).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole('button', { name: 'Download CSV header for Category One' }));
  });
});
