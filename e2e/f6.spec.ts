import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import type { components } from '../src/api/schema';
import { sideways, stubAuth, stubData } from './stub';

type S = components['schemas'];

const stockBranch = {
  id: 2,
  kind: 'branch',
  branch_type: 'branch',
  location_type: 'branch',
  code: 'ACC',
  name: 'Accra Branch',
  is_active: true,
} satisfies S['Branch'];
const stockRows = [
  {
    location_id: 2,
    location_name: 'Accra Branch',
    item_id: 1,
    sku: 'SKU-000001',
    item_name: 'Item One',
    on_hand: 4,
    reserved: 1,
    available: 3,
    quarantined: 0,
    reorder_level: null,
    low_stock: false,
  },
] satisfies S['StockBalance'][];

async function setup(page: Page, permissions: S['Me']['permissions'] = ['find.use', 'stock.view']) {
  await stubAuth(page, { signedIn: true, frontStaff: true });
  await stubData(page);
  // Registered after stubAuth, so this /me wins: Front Staff with find.use and a working branch.
  await page.route('**/api/v1/auth/me/', (route) =>
    route.fulfill({
      json: {
        user: {
          id: 3,
          login_id: 'USR-0003',
          full_name: 'Esi Owusu',
          status: 'active',
          roles: ['front_staff'],
          permanent_location_id: null,
          must_change_password: false,
          permissions: [],
        },
        active_role: 'front_staff',
        working_branch: stockBranch,
        must_pick_branch: false,
        all_branches: false,
        can_assign_multiple_roles: false,
        must_change_password: false,
        permissions,
        menu: [{ key: 'find', label: 'Find', path: '/find' }],
        home_links: [],
        catalog: { has_active_category: true, can_create_categories: false },
      } satisfies S['Me'],
    }),
  );
  await page.route('**/api/v1/stock/**', (r) =>
    r.fulfill({
      json: { count: 1, page: 1, page_size: 25, next: null, previous: null, results: stockRows },
    }),
  );
  await page.route('**/api/v1/items/1/branch-availability/', (r) =>
    r.fulfill({
      json: [
        {
          branch_id: 3,
          branch_name: 'Kumasi Branch',
          location_id: 3,
          location_name: 'Kumasi Branch',
          kind: 'branch',
          quantity: 5,
          max_price: '1250.00',
        },
        {
          branch_id: 4,
          branch_name: 'Takoradi Branch With A Rather Long Name',
          location_id: 4,
          location_name: 'Takoradi Branch With A Rather Long Name',
          kind: 'branch',
          quantity: 0,
          max_price: '1250.00',
        },
      ] satisfies S['BranchAvailability'][],
    }),
  );
}

test('find: my stock, other branches by name and quantity, no sideways scroll, 44 px targets', async ({
  page,
}) => {
  await setup(page);
  await page.goto('/find');
  await expect(page.getByRole('heading', { level: 1, name: 'Find' })).toBeVisible();
  await expect(page.getByText('3 available')).toBeVisible();
  const btn = page.getByRole('button', { name: /other locations for Item One/ });
  expect((await btn.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  await btn.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByText('Kumasi Branch')).toBeVisible();
  await expect(page.getByText('5 available')).toBeVisible();
  await expect(page.getByText('Takoradi Branch With A Rather Long Name')).toBeVisible();
  // CR6 (F15.2): other branches show their list (maximum) price, never a cost or a minimum.
  await expect(page.getByText(/cost|minimum/i)).toHaveCount(0);
  expect(await sideways(page)).toBeLessThanOrEqual(0);
});

const hpSale = {
  id: 7,
  reference: 'SAL-000007',
  location: stockBranch,
  staff: 'USR-0003',
  staff_name: 'Esi Owusu',
  status: 'completed',
  payment_method: 'cash',
  customer: { id: 1, reference: 'CUS-000001', name: 'Esi Test', phone: '+233241234567', email: '' },
  total: '2500.00',
  sold_at: '2026-11-24T10:00:00Z',
  lines: [
    {
      id: 1,
      item_id: 1,
      sku: 'SKU-000001',
      item_name: 'Item One',
      quantity: 2,
      unit_price: '1250.00',
      max_price: '1250.00',
      discount: '0.00',
      line_total: '2500.00',
    },
  ],
  receipt_number: 'RCP-000007',
  credit_note_number: null,
  cancellation: null,
} satisfies S['Sale'];

test('sell: four steps (items, customer, payment, confirm), a running total, the server total at the end; 360 px and 44 px', async ({
  page,
}) => {
  await setup(page, ['sales.record', 'stock.view']);
  const posted: unknown[] = [];
  await page.route('**/api/v1/items/1/', (r) =>
    r.fulfill({
      json: {
        id: 1,
        sku: 'SKU-000001',
        name: 'Item One',
        selling_price: '1250.00',
        max_price: '1250.00',
        needs_minimum: false,
        status: 'active',
      },
    }),
  );
  await page.route('**/api/v1/sales/', (r) => {
    posted.push(r.request().postDataJSON());
    return r.fulfill({ status: 201, json: hpSale });
  });
  await page.goto('/sell');
  await expect(page.getByRole('heading', { level: 1, name: 'Sell' })).toBeVisible();
  await page.getByLabel('Find an item to sell').fill('One');
  await page.keyboard.press('Enter');
  await page.getByRole('button', { name: 'Add Item One' }).click();
  await page.getByLabel('Quantity: Item One').fill('2');
  await expect(page.getByText('GHS 2500.00')).toBeVisible();
  expect(await sideways(page)).toBeLessThanOrEqual(0);
  await expect(page.getByLabel('Price each (GHS): Item One')).toHaveValue('1250.00');
  const next = page.getByRole('button', { name: 'Next: customer' });
  expect((await next.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  await next.click();
  await page.getByLabel('Customer phone').fill('024 123 4567');
  await page.getByLabel('Customer name').fill('Esi Test');
  expect(await sideways(page)).toBeLessThanOrEqual(0);
  await page.getByRole('button', { name: 'Next: payment' }).click();
  await page.getByLabel('Payment method').selectOption('cash');
  await page.getByRole('button', { name: 'Next: confirm' }).click();
  expect(await sideways(page)).toBeLessThanOrEqual(0);
  await page.getByRole('button', { name: 'Confirm sale' }).click();
  await expect(page.getByText('Sale SAL-000007 is recorded.')).toBeVisible();
  await expect(page.getByText(/GHS|cost/i).first()).toBeVisible();
  await expect(page.getByText(/average|cost price/i)).toHaveCount(0);
  expect(posted).toEqual([
    {
      payment_method: 'cash',
      customer: {
        name: 'Esi Test',
        phone: '024 123 4567',
        consent_text: expect.stringContaining('Payless4Laptops keeps'),
      },
      lines: [{ item_id: 1, quantity: 2 }],
    },
  ]);
  expect(await sideways(page)).toBeLessThanOrEqual(0);
});

test('sales list: cancel needs a reason and a confirm, then shows the Cancelled badge', async ({
  page,
}) => {
  await setup(page, ['sales.record', 'sales.cancel', 'stock.view']);
  let sale: S['Sale'] = hpSale;
  await page.route(/\/api\/v1\/sales\/(\?.*)?$/, (r) =>
    r.fulfill({
      json: { count: 1, page: 1, page_size: 25, next: null, previous: null, results: [sale] },
    }),
  );
  await page.route('**/api/v1/sales/7/cancel/', (r) => {
    sale = {
      ...hpSale,
      status: 'cancelled',
      credit_note_number: 'CRN-000007',
      cancellation: {
        reason: (r.request().postDataJSON() as { reason: string }).reason,
        cancelled_by: 'USR-0003',
        cancelled_role: 'branch_admin',
        cancelled_at: '2026-11-24T11:00:00Z',
      },
    };
    return r.fulfill({ json: sale });
  });
  await page.goto('/sales');
  await expect(page.getByRole('cell', { name: 'SAL-000007', exact: true })).toBeVisible();
  await expect(page.locator('span', { hasText: /^Completed$/ }).last()).toBeVisible();
  const open = page.getByRole('button', { name: 'Cancel sale SAL-000007' });
  expect((await open.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  await open.focus();
  await page.keyboard.press('Enter');
  await page.getByRole('button', { name: 'Cancel this sale' }).click();
  await expect(page.getByText('Give a reason for cancelling.')).toBeVisible();
  await page.getByLabel('Reason').fill('Wrong item');
  expect(await sideways(page)).toBeLessThanOrEqual(0);
  await page.getByRole('button', { name: 'Cancel this sale' }).click();
  await expect(page.locator('span', { hasText: /^Cancelled$/ }).last()).toBeVisible();
  await expect(page.getByText(/Reason: Wrong item/)).toBeVisible();
  expect(await sideways(page)).toBeLessThanOrEqual(0);
});

test('CSV import: review with a row to fix, fill it in, then confirm', async ({ page }) => {
  await stubAuth(page, { signedIn: true });
  await stubData(page);
  const base = {
    location_id: 1,
    rows: 2,
    ignored_columns: [],
    duplicates: [],
    committed: false,
    batch_reference: null,
  };
  await page.route('**/api/v1/item-imports/review/', (r) =>
    r.fulfill({
      json: {
        ...base,
        ready: [{ row: 2, cells: { category: 'Category One', opening_quantity: '3' } }],
        to_fix: [
          {
            row: 3,
            cells: { category: 'Category One', unit_cost: '' },
            errors: [{ field: 'unit_cost', message: 'Enter a cost such as 900.00.' }],
          },
        ],
      } satisfies S['ItemImportReview'],
    }),
  );
  let sent: { rows: { row: number; cells: Record<string, string> }[] } | undefined;
  await page.route('**/api/v1/item-imports/confirm/', (r) => {
    sent = r.request().postDataJSON();
    return r.fulfill({
      json: {
        ...base,
        ready: [],
        to_fix: [],
        committed: true,
        batch_reference: 'IMP-000001',
        imported: 2,
        items_created: 1,
        items_existing: 1,
        opening_quantity_total: 8,
      } satisfies S['ItemImportConfirmReport'],
    });
  });
  await page.goto('/items/import');
  await expect(page.getByRole('heading', { level: 1, name: 'Import from CSV' })).toBeVisible();
  await expect(page.getByText(/Nothing is imported until you confirm/)).toBeVisible();
  await page.getByLabel('Location').selectOption({ label: 'Central Warehouse' });
  const csv = { name: 'stock.csv', mimeType: 'text/csv', buffer: Buffer.from('sku,x') };
  await page.getByLabel(/CSV file/).setInputFiles(csv);
  await page.getByRole('button', { name: 'Check the file' }).click();
  await expect(page.getByText('1 row needs fixing. Nothing has been saved yet.')).toBeVisible();
  await expect(page.getByText('Enter a cost such as 900.00.').first()).toBeVisible();
  const confirm = page.getByRole('button', { name: 'Confirm and import' });
  await expect(confirm).toBeDisabled();
  expect(await sideways(page)).toBeLessThanOrEqual(0);
  const cost = page.getByLabel(/Unit cost, row 3/);
  await cost.focus();
  await page.keyboard.type('900.00');
  await expect(confirm).toBeEnabled();
  expect((await confirm.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  expect(await sideways(page)).toBeLessThanOrEqual(0);
  await confirm.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByText(/Import IMP-000001 is done/)).toBeVisible();
  expect(sent?.rows.map((r) => r.row)).toEqual([2, 3]);
  expect(sent?.rows[1]?.cells.unit_cost).toBe('900.00');
});
