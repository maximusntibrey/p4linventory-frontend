import { expect } from '@playwright/test';
import type { Page } from '@playwright/test';

/** Dev logins of the local backend. Passwords come from E2E_* variables, never from code. */
export const ROLES = {
  super_admin: { login: 'SA-0001', env: 'E2E_SA_0001_PASSWORD' },
  warehouse_admin: { login: 'USR-0001', env: 'E2E_WAREHOUSE_ADMIN_PASSWORD' },
  branch_admin: { login: 'USR-0002', env: 'E2E_BRANCH_ADMIN_PASSWORD' },
  front_staff: { login: 'USR-0003', env: 'E2E_FRONT_STAFF_PASSWORD' },
  central_warehouse: { login: 'USR-0004', env: 'E2E_CENTRAL_WAREHOUSE_PASSWORD' },
} as const;
export type Role = keyof typeof ROLES;

export const unique = () => Date.now().toString(36).toUpperCase();

export type Watch = {
  calls: { method: string; url: string; status: number }[];
  consoleErrors: string[];
  pageErrors: string[];
  /** 4xx/5xx the test judged correct (substring of "METHOD status path"). */
  expected: string[];
  /** Fails the test on any unexpected failure, banner or blank page. */
  assertClean: () => Promise<void>;
};

const BANNER = /server cannot be reached|could not reach the server/i;

/** Records every API call, console error and page error for the page. */
export function watch(page: Page): Watch {
  const w: Watch = {
    calls: [],
    consoleErrors: [],
    pageErrors: [],
    // The first /me before sign-in is how the app learns it has no session.
    expected: ['GET 401 /api/v1/auth/me/'],
    assertClean: async () => {
      const bad = w.calls.filter(
        (c) =>
          (c.status === 0 || c.status >= 400) &&
          !w.expected.some((e) => `${c.method} ${c.status} ${new URL(c.url).pathname}`.includes(e)),
      );
      expect(bad, 'unexpected failing API calls').toEqual([]);
      const errs = w.consoleErrors.filter(
        (m) =>
          !/Failed to load resource: the server responded with a status of 4\d\d/.test(m) || false,
      );
      expect(errs, 'console errors').toEqual([]);
      expect(w.pageErrors, 'uncaught page errors').toEqual([]);
      await expect(page.getByText(BANNER)).toHaveCount(0);
      await expect(page.getByText(/something went wrong while showing this page/i)).toHaveCount(0);
      expect((await page.locator('body').innerText()).trim().length, 'blank page').toBeGreaterThan(
        20,
      );
    },
  };
  page.on('response', async (r) => {
    if (!r.url().includes('/api/v1/')) return;
    w.calls.push({ method: r.request().method(), url: r.url(), status: r.status() });
    if (process.env.E2E_TRACE)
      console.log(`  ${r.status()} ${r.request().method()} ${new URL(r.url()).pathname}`);
    if (r.status() >= 400) {
      const body = await r.text().catch(() => '');
      console.log(
        `[${r.status()}] ${r.request().method()} ${new URL(r.url()).pathname} ${body.slice(0, 700)}`,
      );
    }
  });
  page.on('requestfailed', (r) => {
    // ERR_ABORTED = the page navigated away mid-request; not a failure of the call.
    if (r.url().includes('/api/v1/') && r.failure()?.errorText !== 'net::ERR_ABORTED')
      w.calls.push({ method: r.method(), url: r.url(), status: 0 });
  });
  page.on('console', (m) => {
    if (m.type() === 'error') w.consoleErrors.push(m.text());
  });
  page.on('pageerror', (e) => w.pageErrors.push(String(e)));
  page.on('dialog', (d) => void d.dismiss());
  page.addInitScript(() =>
    addEventListener('unhandledrejection', (e) => console.error('UNHANDLED REJECTION', e.reason)),
  );
  return w;
}

export function password(role: Role): string {
  const v = process.env[ROLES[role].env];
  if (!v) throw new Error(`Set ${ROLES[role].env} to run the real-API specs.`);
  return v;
}

export async function signIn(page: Page, role: Role) {
  await page.goto('/login');
  await page.getByLabel('Login ID').fill(ROLES[role].login);
  await page.getByLabel('Password').fill(password(role));
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('heading', { name: 'Sign in' })).toHaveCount(0, { timeout: 15_000 });
  await expect(page.getByRole('banner').first()).toBeVisible();
}

/** Full navigation (a real reload; the cookie session survives, unlike mock mode). */
export async function open(page: Page, path: string) {
  await page.goto(path);
  await expect(page.getByRole('banner').first()).toBeVisible();
}

/** A valid 1x1 PNG for picture uploads. */
export const PNG = {
  name: 'pixel.png',
  mimeType: 'image/png',
  buffer: Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
    'base64',
  ),
};

/** Picks the first real option of a select (index 0 is the placeholder). */
export async function pickFirst(page: Page, label: string) {
  const select = page.getByLabel(label, { exact: true });
  await expect(select.locator('option')).not.toHaveCount(1);
  await select.selectOption({ index: 1 });
}

/** Every page of the app a role can open must show something. */
export async function expectNotBlank(page: Page) {
  await expect(async () => {
    expect((await page.locator('main').innerText()).trim().length).toBeGreaterThan(5);
  }).toPass();
}

/** Working-branch screen: pick `name` when the app asks for it (Front Staff and Super Admin on branch screens). */
export async function pickBranchIfAsked(page: Page, name: string) {
  const ask = page.getByRole('heading', { name: /choose your branch|switch branch/i });
  if (await ask.isVisible().catch(() => false)) {
    await page.getByRole('button', { name: new RegExp(name) }).click();
    await expect(ask).toHaveCount(0);
  }
}

export async function openProfileItem(page: Page, name: string | RegExp) {
  // The menu closes when the shell re-renders under it (a /me refresh): open it again until the click lands.
  await expect(async () => {
    await page
      .getByRole('banner')
      .first()
      .getByRole('button', { name: 'Open profile menu' })
      .click();
    await page
      .getByRole('menuitem', { name })
      .or(page.getByRole('button', { name }))
      .first()
      .click({ timeout: 3000 });
  }).toPass({ timeout: 30_000 });
}

export async function logOut(page: Page) {
  await openProfileItem(page, 'Log out');
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
}

/**
 * The real backend starts empty (no seeded categories or items), so a spec builds what it needs (CR1).
 * As Super Admin: a category with one required, searchable whole-number attribute, then an item of it with
 * the category, that attribute, a price and a picture, activated. Returns the item and category
 * names (unique per run). Needs a Super Admin session already signed in.
 *
 * Price: the current item form (contract 0.9.0) has one "Selling price (GHS)" field. When the form moves to
 * the CR6/CR8 range ("Minimum price" and "Maximum price", after the F14.2 sync) the helper fills the range
 * instead, with the maximum as the list price.
 */
export async function createActiveItem(page: Page): Promise<{ item: string; category: string }> {
  const tag = unique();
  const category = `E2E Category ${tag}`;
  const item = `E2E Item ${tag}`;
  const attribute = 'Screen size';
  await open(page, '/categories');
  await page.getByRole('button', { name: 'Add a category' }).click();
  await page.getByLabel('Internal key').fill(`e2e-${tag.toLowerCase()}`);
  await page.getByLabel('Category name').fill(category);
  await page.getByRole('button', { name: 'Save category' }).click();
  await expect(page.getByText(category).first()).toBeVisible();

  // The category's attributes: one required number the item must carry before it can be activated.
  await page.getByRole('link', { name: `Attributes of ${category}` }).click();
  await page.getByRole('button', { name: 'Add an attribute' }).first().click();
  await page.getByLabel('Internal key').fill('screen_size');
  await page.getByLabel('Data type').selectOption({ label: 'Whole number' });
  await page.getByLabel('Attribute name').fill(attribute);
  await page.getByLabel('Needed to activate an item').check();
  await page.getByLabel('Searchable').check();
  await page.getByRole('button', { name: 'Save attribute' }).click();
  await expect(page.getByText(attribute).first()).toBeVisible();

  await open(page, '/items/new');
  await page.getByLabel('Name', { exact: true }).fill(item);
  await page.getByLabel('Category', { exact: true }).selectOption({ label: category });
  await page.getByLabel(new RegExp(attribute)).fill('15');
  const min = page.getByLabel(/Minimum price/i);
  if (await min.count()) {
    await min.fill('1000.00');
    await page.getByLabel(/Maximum price/i).fill('1250.00');
  } else {
    await page.getByLabel('Selling price (GHS)').fill('1250.00');
  }
  await page.getByRole('button', { name: 'Save as draft' }).click();
  await expect(page.getByRole('heading', { name: item, level: 1 })).toBeVisible();
  await page.getByLabel('Add a picture').setInputFiles(PNG);
  const uploaded = page.waitForResponse(
    (r) => r.url().includes('/image/') && r.request().method() === 'PUT',
  );
  await page.getByRole('button', { name: 'Upload picture' }).click();
  expect((await uploaded).status()).toBe(200);
  await page.waitForLoadState('networkidle');
  await page.getByRole('button', { name: 'Activate item' }).click();
  await expect(page.getByText(/is now Active/)).toBeVisible();
  return { item, category };
}
