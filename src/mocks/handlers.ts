import { http, HttpResponse, type RequestHandler } from 'msw';
import type { components } from '../api/schema';
import { checkCsv, csvReviewRows, parseCsv, reviewRows } from './csvReport';
import type { ReviewRow } from './csvReport';
import * as d from './data';

type S = components['schemas'];

/** Mock login state. Starts logged out so the login screen can be built against it. Tests set or reset it. */
export const mockSession: {
  loggedIn: boolean;
  role: d.MockRole;
  /** Login ID of the signed-in mock user; unset means the role's default user. */
  loginId?: string;
  /** One-time password not changed yet (USR-0004): every endpoint but me, password, logout and csrf gives 403. */
  mustChange: boolean;
  /** Branch chosen with PUT working-branch; undefined means the role's default, null means none chosen yet. */
  workingBranch?: S['Branch'] | null;
} = {
  loggedIn: false,
  role: 'super_admin',
  mustChange: false,
};
/** A reader without `items.view_cost` (the central warehouse role) gets receipt lines without the cost. */
const receiptFor = (r: S['GoodsReceipt']): S['GoodsReceipt'] =>
  me().permissions.includes('items.view_cost')
    ? r
    : {
        ...r,
        lines: r.lines.map((l) => {
          const line = { ...l };
          delete line.unit_cost;
          return line;
        }),
      };

const me = (): S['Me'] => {
  const base = {
    ...d.meByRole[mockSession.role],
    ...(mockSession.workingBranch !== undefined && { working_branch: mockSession.workingBranch }),
  } satisfies S['Me'];
  const user = d.users.find((u) => u.login_id === mockSession.loginId) ?? base.user;
  // v0.1.2: true only for Front Staff with no branch yet; never for the Super Admin.
  const mustPick = mockSession.role === 'front_staff' && base.working_branch === null;
  const must = mockSession.mustChange;
  return {
    ...base,
    must_pick_branch: mustPick,
    must_change_password: must,
    user: {
      ...user,
      must_change_password: must,
      status: must
        ? 'pending_activation'
        : user.status === 'pending_activation'
          ? 'active'
          : user.status,
    },
  };
};
const text = (v: unknown, fallback: string) => (typeof v === 'string' ? v : fallback);
const flag = (v: unknown, fallback: boolean) => (typeof v === 'boolean' ? v : fallback);

const err = (
  status: number,
  code: string,
  message: string,
  errors: S['Error']['errors'] = [],
  headers?: HeadersInit,
) => HttpResponse.json({ code, message, errors } satisfies S['Error'], { status, headers });
const invalid = (errors: S['Error']['errors']) =>
  err(400, 'validation_error', 'Check the highlighted fields.', errors);
/** CR14 server rules for a role set: the location kind it takes and the permissions it offers. */
const assignmentErrors = (
  roles: S['RoleCode'][],
  locationId: number | null | undefined,
  permissions?: S['PersonPermission'][],
) => {
  const rules = d.assignmentRules.filter((r) => roles.includes(r.role));
  const errors: S['Error']['errors'] = [];
  const kinds = new Set(rules.map((r) => r.location_kind).filter((k) => k !== 'none'));
  const loc = d.branches.find((b) => b.id === locationId);
  if (locationId != null && kinds.size === 0)
    errors.push({
      field: 'permanent_location_id',
      message: 'This role takes no permanent location.',
    });
  else if (locationId != null && !kinds.has(loc?.branch_type ?? ('none' as never)))
    errors.push({
      field: 'permanent_location_id',
      message: `This role needs a ${[...kinds].join(' or ')}.`,
    });
  else if (locationId == null && rules.some((r) => r.location_required))
    errors.push({
      field: 'permanent_location_id',
      message: 'Choose a permanent location for this role.',
    });
  const allowed = new Set(rules.flatMap((r) => r.permissions));
  (permissions ?? []).forEach((p) => {
    if (!allowed.has(p))
      errors.push({ field: 'permissions', message: `This role cannot be given ${p}.` });
  });
  return errors;
};
const unauthorized = () => err(401, 'not_authenticated', 'Log in to continue.');
const forbidden = () => err(403, 'forbidden', 'You cannot do this.');
const notFound = () => err(404, 'not_found', 'No such record.');
const page = <T>(results: T[]) =>
  HttpResponse.json({
    count: results.length,
    page: 1,
    page_size: 25,
    next: null,
    previous: null,
    results,
  });
/** A page of `rows` honouring `page` and `page_size` (default 25), with the contract's envelope. */
export const paged = <T>(request: Request, rows: T[]) => {
  const p = new URL(request.url).searchParams;
  const size = Math.min(Math.max(Number(p.get('page_size')) || 25, 1), 100);
  const n = Math.max(Number(p.get('page')) || 1, 1);
  return HttpResponse.json({
    count: rows.length,
    page: n,
    page_size: size,
    next: n * size < rows.length ? `?page=${n + 1}` : null,
    previous: n > 1 ? `?page=${n - 1}` : null,
    results: rows.slice((n - 1) * size, n * size),
  });
};
/** Contract 0.7.0: the type is required on create (`optional` on edit); an unknown type is 400. */
const branchTypeError = (sent: unknown, optional: boolean) =>
  (sent === undefined && optional) || sent === 'branch' || sent === 'warehouse'
    ? null
    : invalid([{ field: 'branch_type', message: 'Choose Branch or Warehouse.' }]);
const byId = <T extends { id: number }>(rows: T[], id: unknown) =>
  rows.find((r) => r.id === Number(id));

/** Contract 0.7.0 warehouse_id on goods receipts and dispatches: default, 400 and 403 wrong_branch. */
const resolveWarehouse = (sent: unknown): S['Branch'] | Response => {
  const active = mockStore.branches.filter((x) => x.kind === 'warehouse' && x.is_active);
  let w: S['Branch'] | undefined;
  if (sent === undefined || sent === null) {
    if (active.length !== 1)
      return invalid([{ field: 'warehouse_id', message: 'Choose a warehouse.' }]);
    w = active[0];
  } else {
    w = active.find((x) => x.id === sent);
    if (!w) return invalid([{ field: 'warehouse_id', message: 'Choose an active warehouse.' }]);
  }
  if (mockSession.role === 'warehouse_admin' && w.id !== me().working_branch?.id)
    return err(403, 'wrong_branch', 'You can only work in your own warehouse.');
  return w;
};

const freshServices = () => ({
  enabled: true,
  settings: structuredClone(d.serviceSettings),
  types: structuredClone(d.serviceTypes),
  customers: structuredClone(d.serviceCustomers),
  jobs: structuredClone(d.serviceJobs),
  quotes: structuredClone(d.serviceQuotes),
  parts: [] as S['ServiceJobPart'][],
  payments: [] as (S['ServicePayment'] & { job_id: number })[],
});

type CmsContent = Pick<
  S['CmsBlock'],
  | 'slug'
  | 'title'
  | 'subtitle'
  | 'body'
  | 'link_url'
  | 'button_label'
  | 'seo_title'
  | 'seo_description'
  | 'position'
  | 'item_ids'
>;
type CmsRow = S['CmsBlock'] & {
  /** What each version held, so a rollback can restore it. */
  history: { revision: S['CmsRevision']; content: CmsContent }[];
};
const cmsContent = (b: S['CmsBlock']): CmsContent => ({
  slug: b.slug,
  title: b.title,
  subtitle: b.subtitle,
  body: b.body,
  link_url: b.link_url,
  button_label: b.button_label,
  seo_title: b.seo_title,
  seo_description: b.seo_description,
  position: b.position,
  item_ids: [...b.item_ids],
});
const cmsRow = (b: Partial<S['CmsBlock']> & Pick<S['CmsBlock'], 'id' | 'kind'>): CmsRow => {
  const row: S['CmsBlock'] = {
    slug: '',
    title: '',
    subtitle: '',
    body: '',
    link_url: '',
    button_label: '',
    badge: '',
    title_accent: '',
    title_end: '',
    accent_text: '',
    icon: '',
    group: '',
    category_id: null,
    image_url: null,
    alt_text: '',
    seo_title: '',
    seo_description: '',
    position: 0,
    status: 'draft',
    live_state: 'draft',
    starts_at: null,
    ends_at: null,
    version: 1,
    item_ids: [],
    updated_at: d.t,
    ...b,
  };
  return {
    ...row,
    history: [
      {
        revision: {
          version: row.version,
          reason: 'Created',
          actor_name: 'Yaw Adjei',
          created_at: d.t,
        },
        content: cmsContent(row),
      },
    ],
  };
};
/** Online catalogue overrides per item id and the API keys (contract 1.20.0; FST6.1). */
const freshShop = () => ({
  online: {} as Record<number, Partial<S['OnlineItem']>>,
  keys: [
    {
      id: 1,
      name: 'Storefront',
      prefix: 'p4l_live_ab',
      rate_limit: '',
      created_at: d.t,
      last_used_at: d.t,
      revoked_at: null,
    },
    {
      id: 2,
      name: 'Old storefront',
      prefix: 'p4l_live_cd',
      rate_limit: '600/min',
      created_at: d.t,
      last_used_at: null,
      revoked_at: d.t,
    },
  ] as S['ApiKey'][],
  keyCounter: 2,
});
const freshCms = () => ({
  counter: 10,
  blocks: [
    cmsRow({
      id: 1,
      kind: 'banner',
      title: 'Back to school laptops',
      subtitle: 'Student prices all month',
      link_url: '/laptops',
      button_label: 'Shop laptops',
      image_url: '/media/cms/mock-1.png',
      alt_text: 'A student carrying a laptop',
      status: 'published',
      live_state: 'live',
    }),
    cmsRow({ id: 2, kind: 'announcement', title: 'Free delivery in Accra this week', position: 1 }),
    cmsRow({
      id: 3,
      kind: 'page',
      slug: 'returns',
      title: 'Returns',
      body: 'Return a laptop within 7 days.',
    }),
    cmsRow({
      id: 4,
      kind: 'promo',
      title: 'Black Friday',
      status: 'published',
      live_state: 'scheduled',
      starts_at: '2099-11-27T08:00:00Z',
    }),
  ],
});

/** Items made or changed during this mock session. Tests reset it after each test. */
export const mockStore = {
  items: structuredClone(d.costedItems),
  stock: structuredClone(d.stock),
  dispatches: structuredClone(d.dispatches),
  receipts: [structuredClone(d.goodsReceipt)],
  sales: structuredClone(d.sales),
  activity: structuredClone(d.activityEvents),
  branches: structuredClone(d.branches),
  /** Categories with their attributes (contract). */
  categories: structuredClone(d.categories),
  /** Customers by canonical phone; BA and FS see only those with a sale at their branch. */
  customers: structuredClone(d.customers),
  /** The signed-in user's notifications (contract 0.10.0); the bell screen is a later step. */
  notifications: [] as S['Notification'][],
  /** Warehouse stock adjustments (contract 0.10.0), newest last. */
  adjustments: [] as S['StockAdjustment'][],
  /** Branch adjustment requests (contract 1.1.0). Minimal until the screens (F18.1) exist. */
  branchAdjustments: [] as S['BranchAdjustmentRequest'][],
  /** Branch price ranges by item id (contract 0.10.0 price-overrides). */
  overrides: {} as Record<number, S['BranchOverride'][]>,
  /** Resolutions per dispatch line id (the shortfall id). */
  resolutions: {} as Record<number, S['Shortfall']['resolutions']>,
  resolutionCount: 0,
  imports: 0,
  /** Receipt shares by receipt number; the token is kept apart (the API shows it once). */
  shares: {} as Record<string, (S['ReceiptShare'] & { token: string })[]>,
  priceRequests: [] as S['PriceRequest'][],
  /** Dated promotions per item id (contract 1.0.0 price-windows; the screen is a later step). */
  priceWindows: {} as Record<number, S['PriceWindow'][]>,
  reportHistory: structuredClone(d.reportHistory),
  /** Pictures per item id, in order. */
  images: {} as Record<number, S['ItemImage'][]>,
  /** Services (contract 1.11.0). `enabled` is the SERVICES_ENABLED flag; mock mode starts with it on. */
  services: freshServices(),
  /** Store content blocks (contract 1.11.0, CMS editors FST5.1). */
  cms: freshCms(),
  /** Online catalogue and API keys (FST6.1). */
  shop: freshShop(),
};
/** A share as the list shows it: never the secret token. */
const stripToken = (x: S['ReceiptShare'] & { token: string }): S['ReceiptShare'] =>
  Object.fromEntries(Object.entries(x).filter(([k]) => k !== 'token')) as S['ReceiptShare'];
export const resetMockStore = () => {
  replays.clear();
  mockStore.items = structuredClone(d.costedItems);
  mockStore.stock = structuredClone(d.stock);
  mockStore.dispatches = structuredClone(d.dispatches);
  mockStore.receipts = [structuredClone(d.goodsReceipt)];
  mockStore.sales = structuredClone(d.sales);
  mockStore.activity = structuredClone(d.activityEvents);
  // In place: the by-id handler keeps this array reference.
  mockStore.branches.splice(0, mockStore.branches.length, ...structuredClone(d.branches));
  mockStore.categories.splice(0, mockStore.categories.length, ...structuredClone(d.categories));
  mockStore.customers = structuredClone(d.customers);
  mockStore.overrides = {};
  mockStore.adjustments = [];
  mockStore.branchAdjustments = [];
  adjustDeltas.clear();
  mockStore.notifications = [];
  mockStore.services = freshServices();
  mockStore.cms = freshCms();
  mockStore.shop = freshShop();
  mockStore.resolutions = {};
  mockStore.resolutionCount = 0;
  mockStore.imports = 0;
  mockStore.shares = {};
  mockStore.priceRequests = [];
  mockStore.priceWindows = {};
  mockStore.reportHistory = structuredClone(d.reportHistory);
  mockStore.images = {};
};
/**
 * A fresh install: no categories, items, stock, movements, receipts, dispatches or sales (branches and
 * users stay). The dev server starts like this; tests that need data use the neutral fixtures in data.ts.
 */
export const emptyMockStore = () => {
  mockStore.items = [];
  mockStore.stock = [];
  mockStore.dispatches = [];
  mockStore.receipts = [];
  mockStore.sales = [];
  mockStore.categories.splice(0, mockStore.categories.length);
  mockStore.customers = [];
  mockStore.overrides = {};
};
const withoutCost = (row: S['ItemWithCost']) =>
  Object.fromEntries(Object.entries(row).filter(([k]) => k !== 'average_cost')) as S['Item'];
/** The range in force at a branch: its own override, else the item's base range (nothing set means null). */
const rangeAt = (row: S['Item'], branchId?: number) => {
  const o = branchId
    ? (mockStore.overrides[row.id] ?? []).find((x) => x.branch_id === branchId)
    : undefined;
  return { min: o?.min_price ?? row.min_price ?? null, max: o?.max_price ?? row.max_price ?? null };
};
/**
 * An item as the caller may see it, never with cost. SA and WA get the base range; BA the effective range of
 * the own branch; Front Staff only the effective maximum; the central warehouse no minimum (contract 0.10.0).
 */
const itemView = (row: S['ItemWithCost']): S['Item'] => {
  const out = withoutCost(row);
  const own = ownBranchId();
  if (own !== undefined) {
    const r = rangeAt(row, own);
    const { min_price: _min, ...rest } = out;
    void _min;
    const shown = { ...rest, max_price: r.max, selling_price: r.max };
    return mockSession.role === 'branch_admin' ? { ...shown, min_price: r.min } : shown;
  }
  if (mockSession.role === 'central_warehouse') {
    const { min_price: _hidden, ...rest } = out;
    void _hidden;
    return rest;
  }
  return out;
};
const moneyText = /^\d+\.\d{2}$/;
/** Ghana numbers in any common form are one customer: +233 and the nine digits. Null when it is not a Ghana number. */
const canonicalPhone = (v: string): string | null => {
  const digits = v.replace(/[\s()-]/g, '').replace(/^\+/, '');
  const national = digits.startsWith('233') ? digits.slice(3) : digits.replace(/^0/, '');
  return /^\d{9}$/.test(national) && /^\+?\d+$/.test(v.replace(/[\s()-]/g, ''))
    ? `+233${national}`
    : null;
};
const retiredFields = [
  'name',
  'description',
  'show_on_website',
  'search_keywords',
  'key_specs',
  'selling_price',
  'brand_id',
];
/**
 * Attribute filters (B13.13): `attr[key]=value` (text equals in any case, number, decimal, date, boolean, select;
 * a multiselect holds the value) and `attr[key][min]` / `[max]` for number, decimal and date.
 */
const attrMatches = (item: S['ItemWithCost'], p: URLSearchParams) => {
  for (const [name, wanted] of p.entries()) {
    const m = /^attr\[([^\]]+)\](?:\[(min|max)\])?$/.exec(name);
    if (!m) continue;
    const [, key, bound] = m;
    const have = item.dynamic_attributes[key];
    if (have === undefined || have === null) return false;
    if (bound) {
      const [x, y] = [String(have), wanted];
      const numeric = !Number.isNaN(Number(x)) && !Number.isNaN(Number(y));
      const [a, b] = numeric ? [Number(x), Number(y)] : [x, y];
      if (bound === 'min' ? a < b : a > b) return false;
    } else if (Array.isArray(have)) {
      if (!have.map(String).includes(wanted)) return false;
    } else if (String(have).toLowerCase() !== wanted.toLowerCase()) return false;
  }
  return true;
};
const matchItems = (rows: S['ItemWithCost'][], request: Request) => {
  const p = new URL(request.url).searchParams;
  const q = (p.get('q') ?? '').toLowerCase();
  return rows.filter(
    (r) =>
      (!q ||
        [r.name, r.sku, ...Object.values(r.dynamic_attributes).map(String)].some((v) =>
          v.toLowerCase().includes(q),
        )) &&
      (!p.get('status') || r.status === p.get('status')) &&
      (!p.get('category_id') || r.category_id === Number(p.get('category_id'))) &&
      attrMatches(r, p),
  );
};
const num = (v: unknown, fallback: number) => (typeof v === 'number' ? v : fallback);
const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);
const categoryOf = (id: number) => mockStore.categories.find((c) => c.id === id);

/**
 * Checks `dynamic_attributes` like the contract says: only active attributes of the category, one value
 * type per data type, empty values dropped. Returns the cleaned object or the 400 errors.
 */
const cleanAttributes = (
  categoryId: number,
  sent: unknown,
): { values: Record<string, unknown> } | { errors: S['Error']['errors'] } => {
  const attrs = categoryOf(categoryId)?.attributes ?? [];
  const values: Record<string, unknown> = {};
  const errors: S['Error']['errors'] = [];
  for (const [key, v] of Object.entries(isObject(sent) ? sent : {})) {
    const field = `dynamic_attributes.${key}`;
    const a = attrs.find((x) => x.internal_key === key && x.is_active);
    if (!a) {
      errors.push({ field, message: 'This attribute is not used by the category.' });
      continue;
    }
    if (v === '' || v === null || (Array.isArray(v) && v.length === 0)) continue;
    const bad = (message: string) => errors.push({ field, message });
    if (a.data_type === 'date') {
      // ISO yyyy-mm-dd and a real calendar day.
      const real =
        typeof v === 'string' &&
        /^\d{4}-\d{2}-\d{2}$/.test(v) &&
        new Date(`${v}T00:00:00Z`).toISOString().startsWith(v);
      if (real) values[key] = v;
      else bad('Enter a real date as yyyy-mm-dd.');
      continue;
    }
    switch (a.data_type) {
      case 'text':
        if (typeof v !== 'string' || v.length > 200) bad('Enter text of at most 200 characters.');
        else values[key] = v;
        break;
      case 'number':
        if (typeof v !== 'number' || !Number.isInteger(v)) bad('Enter a whole number.');
        else values[key] = v;
        break;
      case 'decimal':
        if (typeof v !== 'string' || !/^-?\d+(\.\d+)?$/.test(v)) bad('Enter a decimal number.');
        else values[key] = v;
        break;
      case 'boolean':
        if (typeof v !== 'boolean') bad('Send true or false.');
        else values[key] = v;
        break;
      case 'select':
        if (typeof v !== 'string' || !a.options.includes(v)) bad('Choose one of the options.');
        else values[key] = v;
        break;
      case 'multiselect':
        if (
          !Array.isArray(v) ||
          new Set(v).size !== v.length ||
          !v.every((x) => typeof x === 'string' && a.options.includes(x))
        )
          bad('Choose distinct options from the list.');
        else values[key] = v;
        break;
    }
  }
  return errors.length ? { errors } : { values };
};
/** What a draft may omit but an active item needs: required attributes of the category with no value. */
const missingRequired = (row: S['Item']): S['Error']['errors'] =>
  (categoryOf(row.category_id)?.attributes ?? [])
    .filter(
      (a) => a.required && a.is_active && row.dynamic_attributes[a.internal_key] === undefined,
    )
    .map((a) => ({
      field: `dynamic_attributes.${a.internal_key}`,
      message: `${a.name} is needed to activate this item.`,
    }));
/**
 * B18.1 (CR18): Name and Brand are the built-in, required attributes of every category. A write that carries
 * `dynamic_attributes` must have both (blank is 400 on `dynamic_attributes.name` / `.brand`).
 */
const nameBrandErrors = (values: Record<string, unknown>): S['Error']['errors'] =>
  (['name', 'brand'] as const)
    .filter((k) => typeof values[k] !== 'string' || (values[k] as string).trim() === '')
    .map((k) => ({
      field: `dynamic_attributes.${k}`,
      message: `${k === 'name' ? 'Name' : 'Brand'} is required.`,
    }));
/** The item name is the typed Name; `brand` and `display_name` (Brand + Name, brand not repeated) follow. */
const nameFields = (values: Record<string, unknown>, sku: string) => {
  const name = typeof values.name === 'string' && values.name.trim() ? values.name.trim() : sku;
  const brand =
    typeof values.brand === 'string' && values.brand.trim() ? values.brand.trim() : null;
  const display_name =
    brand && !name.toLowerCase().startsWith(brand.toLowerCase()) ? `${brand} ${name}` : name;
  return { name, brand, display_name };
};
/** Checks the base range of a create or edit: both Money, 0 < min <= max, the pair checked together. */
const priceErrors = (b: Record<string, unknown>, row?: S['Item']): S['Error']['errors'] => {
  const errors: S['Error']['errors'] = [];
  const sent = (k: 'min_price' | 'max_price') => {
    if (b[k] === undefined) return undefined;
    if (typeof b[k] !== 'string' || !moneyText.test(b[k]) || Number(b[k]) <= 0) {
      errors.push({ field: k, message: 'Enter a price above 0 with 2 decimals, such as 1250.00.' });
      return null;
    }
    return b[k] as string;
  };
  const min = sent('min_price');
  const max = sent('max_price');
  if (!row && (min === undefined) !== (max === undefined))
    errors.push({
      field: min === undefined ? 'min_price' : 'max_price',
      message: 'Send the minimum and the maximum together.',
    });
  const lo = min === undefined ? row?.min_price : min;
  const hi = max === undefined ? row?.max_price : max;
  if (errors.length === 0 && lo && hi && Number(lo) > Number(hi))
    errors.push({ field: 'min_price', message: 'The minimum cannot be above the maximum.' });
  return errors;
};
/** The only item fields a create or update may change; anything else in the body is dropped. */
const applyItem = (b: Record<string, unknown>, row: S['ItemWithCost']): S['ItemWithCost'] => {
  const category_id = num(b.category_id, row.category_id);
  const min_price = typeof b.min_price === 'string' ? b.min_price : row.min_price;
  const max_price = typeof b.max_price === 'string' ? b.max_price : row.max_price;
  return {
    ...row,
    category_id,
    min_price,
    max_price,
    selling_price: max_price,
    needs_minimum: Boolean(max_price) && !min_price,
    updated_at: d.t,
  };
};
const saveItem = (row: S['ItemWithCost']) => {
  const i = mockStore.items.findIndex((x) => x.id === row.id);
  if (i >= 0) mockStore.items[i] = row;
  else mockStore.items.push(row);
  return row;
};
const readJson = async (request: Request) => (await request.json()) as Record<string, unknown>;

type Resolver = Parameters<typeof http.get>[1];
/** Unsafe requests need the CSRF header, like the real server (403 csrf_failed). Checked before login state. */
const csrf =
  (fn: Resolver): Resolver =>
  (info) =>
    info.request.headers.get('X-CSRFToken')
      ? fn(info)
      : err(403, 'csrf_failed', 'CSRF token missing or incorrect.');
const post = (path: string, fn: Resolver) => http.post(path, csrf(fn));
const put = (path: string, fn: Resolver) => http.put(path, csrf(fn));
const patch = (path: string, fn: Resolver) => http.patch(path, csrf(fn));
/** Me, password change and logout only need a session (they work before the forced password change). */
const loggedIn =
  (fn: Resolver): Resolver =>
  (info) =>
    mockSession.loggedIn ? fn(info) : unauthorized();
/** Every other logged-in endpoint also answers 403 password_change_required until the one-time password is changed. */
export const authed = (fn: Resolver): Resolver =>
  loggedIn((info) =>
    mockSession.mustChange
      ? err(403, 'password_change_required', 'Change your password to continue.')
      : fn(info),
  );
/** Answers kept per key and path, so a replay returns the first answer (contract v0.1.1). Cleared with the mock store. */
const replays = new Map<string, { body: string; status: number; answer: string }>();
/** The contract requires an Idempotency-Key on these POSTs; the same key and body replays, another body is 409. */
const keyed =
  (fn: Resolver): Resolver =>
  async (info) => {
    const key = info.request.headers.get('Idempotency-Key');
    if (!key) return invalid([{ field: null, message: 'Idempotency-Key header is required.' }]);
    const id = key + ' ' + new URL(info.request.url).pathname;
    // Only JSON bodies are compared; an upload is replayed by key alone.
    const body = info.request.headers.get('Content-Type')?.includes('json')
      ? await info.request.clone().text()
      : '';
    const seen = replays.get(id);
    if (seen) {
      return seen.body === body
        ? new Response(seen.answer || null, {
            status: seen.status,
            headers: { 'Content-Type': 'application/json' },
          })
        : err(409, 'idempotency_conflict', 'This key was already used for a different request.');
    }
    const res = (await fn(info)) as Response;
    if (res.ok) replays.set(id, { body, status: res.status, answer: await res.clone().text() });
    return res;
  };
/** State-changing operations: logged in, then the Idempotency-Key check. */
const writeAuthed = (fn: Resolver): Resolver => authed(keyed(fn));
/** Only a Manage prices holder (SA, WA) may send min_price or max_price (403 permission_denied). */
const priceDenied = (b: Record<string, unknown>) =>
  (b.min_price !== undefined || b.max_price !== undefined) &&
  !me().permissions.includes('prices.manage')
    ? err(403, 'permission_denied', 'You may not set prices.')
    : undefined;
/** Category management needs items.manage (Super Admin, Warehouse Admin); others get 403. */
const categoryAdmin =
  (fn: Resolver): Resolver =>
  (info) =>
    me().permissions.includes('items.manage') ? fn(info) : forbidden();
const dataTypes = [
  'text',
  'number',
  'decimal',
  'boolean',
  'select',
  'multiselect',
  'date',
] as const;
/** 409 like the contract's Error body, with the clashing field named. */
const conflict = (field: string, message: string) =>
  HttpResponse.json(
    { code: 'conflict', message, errors: [{ field, message }] } satisfies S['Error'],
    { status: 409 },
  );
/** A reorder body must list every row exactly once. */
const sameIds = (sent: unknown, rows: { id: number }[]): sent is number[] =>
  Array.isArray(sent) &&
  sent.length === rows.length &&
  new Set(sent).size === sent.length &&
  rows.every((r) => sent.includes(r.id));
/** The CR1 text fields: a unit up to 20 characters and help text up to 300. */
const fieldErrors = (b: Record<string, unknown>): S['Error']['errors'] => [
  ...(typeof b.unit === 'string' && b.unit.trim().length > 20
    ? [{ field: 'unit', message: 'Use 20 characters or fewer.' }]
    : []),
  ...(typeof b.help_text === 'string' && b.help_text.trim().length > 300
    ? [{ field: 'help_text', message: 'Use 300 characters or fewer.' }]
    : []),
];
/** select and multiselect need a non-empty list of distinct options; other types take none. */
const optionErrors = (type: string | undefined, options: string[]): S['Error']['errors'] => {
  if (type !== 'select' && type !== 'multiselect') return [];
  if (options.length === 0) return [{ field: 'options', message: 'Add at least one option.' }];
  if (new Set(options).size !== options.length || options.some((o) => !o || o.length > 200))
    return [{ field: 'options', message: 'Options must be different and 1 to 200 characters.' }];
  return [];
};
/** Cost endpoints are for SA/WA; the mock's Branch Admin and Front Staff sessions get 403. */
const costed =
  (fn: Resolver): Resolver =>
  (info) =>
    mockSession.role === 'branch_admin' || mockSession.role === 'front_staff'
      ? forbidden()
      : fn(info);
/** BA and WA have a fixed location and cannot choose a working branch (403). */
/** Branch Admin and Front Staff see only their own branch; undefined means no such limit. */
const ownBranchId = () =>
  mockSession.role === 'branch_admin' || mockSession.role === 'front_staff'
    ? (me().working_branch?.id ?? 0)
    : undefined;
/** Branch adjustment screens: who may read the list, and which requests a caller may see (SA all, BA own branch, FS own). */
const branchAdjustAllowed = () =>
  me().permissions.includes('adjustments.request') ||
  me().permissions.includes('adjustments.approve');
const inAdjustScope = (r: S['BranchAdjustmentRequest']) =>
  me().all_branches
    ? true
    : me().permissions.includes('adjustments.approve')
      ? r.branch_id === me().working_branch?.id
      : r.requested_by === me().user.login_id;
/** What each approved branch adjustment did to on hand, so an approved reversal can undo it. */
const adjustDeltas = new Map<number, { item_id: number; delta: number }[]>();
/** The stock row of an item at a location, made empty on first use (like a first receipt). */
const stockRow = (locationId: number, item: S['Item']) => {
  let row = mockStore.stock.find((r) => r.location_id === locationId && r.item_id === item.id);
  if (!row) {
    row = {
      location_id: locationId,
      location_name: d.byBranch(String(locationId))?.name ?? '',
      item_id: item.id,
      sku: item.sku,
      item_name: item.name,
      on_hand: 0,
      reserved: 0,
      available: 0,
      quarantined: 0,
      reorder_level: null,
      low_stock: false,
    };
    mockStore.stock.push(row);
  }
  return row;
};
const fixedLocation = () =>
  mockSession.role === 'branch_admin' || mockSession.role === 'warehouse_admin';
const one = <T extends { id: number }>(rows: T[], view: (row: T) => object = (r) => r): Resolver =>
  authed(({ params }) => {
    const row = byId(rows, params.id);
    return row ? HttpResponse.json(view(row)) : notFound();
  });

/** Super Admin only (403 for everyone else, like the real costed endpoints). */
const costedSa =
  (fn: Resolver): Resolver =>
  (info) =>
    mockSession.role === 'super_admin' ? fn(info) : forbidden();
/** A sale with each line's cost snapshot: the item's average cost, 2 dp. */
const withSaleCost = (sale: S['Sale']): S['CostedSale'] => ({
  ...sale,
  lines: sale.lines.map((l) => ({
    ...l,
    min_price: mockStore.items.find((i) => i.id === l.item_id)?.min_price ?? '0.00',
    unit_cost: mockStore.items.find((i) => i.id === l.item_id)?.average_cost ?? '0.00',
  })),
});

/**
 * What a committed import does, like the real server: an existing SKU gets its opening quantity added
 * (a re-import adds again); a new SKU becomes a Draft item with no price, then gets its quantity.
 * Exported so the tests can run it without a multipart upload.
 */
export const commitCsv = (input: string | Record<string, string>[], locationId: number) => {
  for (const row of typeof input === 'string' ? parseCsv(input) : input) {
    let item = mockStore.items.find((i) => row.sku && i.sku === row.sku);
    if (!item) {
      const id = Math.max(0, ...mockStore.items.map((i) => i.id)) + 1;
      const sku = row.sku || `SKU-${String(id).padStart(6, '0')}`;
      const category = mockStore.categories.find((c) => c.name === row.category);
      const categoryId = category?.id ?? mockStore.items[0].category_id;
      const values = Object.fromEntries(
        Object.entries(row).filter(
          ([k, v]) =>
            v &&
            ![
              'sku',
              'category',
              'opening_quantity',
              'unit_cost',
              'min_price',
              'max_price',
              'reorder_level',
              'bin_label',
            ].includes(k),
        ),
      );
      item = saveItem({
        ...mockStore.items[0],
        id,
        sku,
        ...nameFields(values, sku),
        category_id: categoryId,
        dynamic_attributes: values,
        status: 'draft',
        min_price: null,
        max_price: null,
        selling_price: null,
        needs_minimum: false,
        average_cost: row.unit_cost,
        image_url: null,
      });
    }
    const stock = stockRow(locationId, item);
    const qty = Number(row.opening_quantity);
    stock.on_hand += qty;
    stock.available += qty;
  }
};

const importCategories = () =>
  mockStore.categories.map((c) => ({
    name: c.name,
    keys: (c.attributes ?? []).map((a) => a.internal_key),
  }));

/** Customers the caller may see: SA and WA all; BA and FS those with a sale (any status) at their own branch. */
const customersInScope = (): S['Customer'][] => {
  const own = ownBranchId();
  return [...mockStore.customers]
    .reverse()
    .filter(
      (c) =>
        own === undefined ||
        mockStore.sales.some((s) => s.customer?.id === c.id && s.location.id === own),
    );
};
/** Activity the caller may see: SA all, WA the warehouse, BA the own branch (contract 0.5.0). */
const activityScope = (): ((e: S['ActivityEvent']) => boolean) => {
  if (mockSession.role === 'warehouse_admin') return (e) => e.branch_id === d.warehouse.id;
  const own = ownBranchId();
  return own === undefined ? () => true : (e) => e.branch_id === own;
};
/** Activity list and export share scope, filters and ordering (contract 0.6.0). Returns an error response or the rows. */
const activityRows = (request: Request): Response | S['ActivityEvent'][] => {
  if (!me().permissions.includes('activity.view')) return forbidden();
  const p = new URL(request.url).searchParams;
  const own = ownBranchId();
  // `location_id` is the alias of `branch_id` (B17.6).
  const askedLocation = p.get('location_id') ?? p.get('branch_id');
  if (own !== undefined && askedLocation && Number(askedLocation) !== own)
    return err(403, 'wrong_branch', 'That is not your branch.');
  const day = /^\d{4}-\d{2}-\d{2}$/;
  const from = p.get('date_from');
  const to = p.get('date_to');
  const bad = [
    ['date_from', from],
    ['date_to', to],
  ].flatMap(([field, v]) =>
    v && (!day.test(v) || Number.isNaN(Date.parse(v)))
      ? [{ field, message: 'Use a date like 2026-11-24.' }]
      : [],
  );
  const ordering = p.get('ordering') ?? '-timestamp';
  if (!/^-?(timestamp|user|action)$/.test(ordering))
    bad.push({ field: 'ordering', message: 'Use timestamp, user or action, with an optional -.' });
  if (bad.length) return invalid(bad);
  if (from && to && from > to)
    return invalid([{ field: 'date_to', message: 'The end date is before the start date.' }]);
  const scope = activityScope();
  const q = (p.get('search') ?? '').toLowerCase();
  const key = (e: S['ActivityEvent']) =>
    ordering.endsWith('user') ? e.user_login_id : ordering.endsWith('action') ? e.action : e.id;
  const dir = ordering.startsWith('-') ? -1 : 1;
  return mockStore.activity
    .filter(
      (e) =>
        scope(e) &&
        (!p.get('user_id') || e.user_id === Number(p.get('user_id'))) &&
        (!askedLocation || e.branch_id === Number(askedLocation)) &&
        (!p.get('role') || e.user_role === p.get('role')) &&
        (!p.get('action') || e.action === p.get('action')) &&
        (!p.get('target_type') || e.target_type === p.get('target_type')) &&
        (!q ||
          [e.action, e.target_type, e.target_ref, e.user_login_id].some((v) =>
            v.toLowerCase().includes(q),
          )) &&
        // Accra is UTC+0 all year, so the calendar day is the ISO date.
        (!from || e.occurred_at.slice(0, 10) >= from) &&
        (!to || e.occurred_at.slice(0, 10) <= to),
    )
    .sort((x, y) => (key(x) < key(y) ? -dir : key(x) > key(y) ? dir : y.id - x.id));
};
const newestFirst = (rows: S['ActivityEvent'][]) => [...rows].sort((a, b) => b.id - a.id);

/** Shortfalls (dispatch lines received short) the caller may see: SA all, WA by sender, BA by destination. */
const shortfallRows = (): S['Shortfall'][] =>
  mockStore.dispatches.flatMap((disp) =>
    disp.lines.flatMap((l) => {
      if (disp.status === 'rejected') return [];
      if (l.qty_accepted === null || l.qty_sent <= l.qty_accepted) return [];
      const own = ownBranchId();
      if (mockSession.role === 'warehouse_admin' && disp.origin.id !== me().working_branch?.id)
        return [];
      if (mockSession.role === 'branch_admin' && disp.destination.id !== own) return [];
      const resolutions = mockStore.resolutions[l.id] ?? [];
      const resolved = resolutions.reduce((n, r) => n + r.quantity, 0);
      const shortfall = l.qty_sent - l.qty_accepted;
      return [
        {
          id: l.id,
          dispatch_id: disp.id,
          dispatch_reference: disp.reference,
          origin: disp.origin,
          destination: disp.destination,
          item_id: l.item_id,
          sku: l.sku,
          item_name: l.item_name,
          qty_sent: l.qty_sent,
          qty_accepted: l.qty_accepted,
          shortfall,
          resolved_quantity: resolved,
          remaining: shortfall - resolved,
          status: shortfall - resolved > 0 ? ('open' as const) : ('resolved' as const),
          received_at: disp.received_at ?? null,
          resolutions,
        },
      ];
    }),
  );

/** The location routes under `/locations/` and, until the old names go (OQ-B17-7), under `/branches/`. */
const locationHandlers = (base: string): RequestHandler[] => [
  http.get(
    `${base}/`,
    authed(({ request }) => {
      const params = new URL(request.url).searchParams;
      const only = params.get('branch');
      const kind = params.get('kind');
      const type = params.get('location_type') ?? params.get('branch_type');
      const active = params.get('is_active');
      return page(
        mockStore.branches.filter(
          (b) =>
            (!kind || b.kind === kind) &&
            (!type || b.branch_type === type) &&
            (!active || String(b.is_active) === active) &&
            (!only || b.id === Number(only)),
        ),
      );
    }),
  ),
  post(
    `${base}/`,
    writeAuthed(async ({ request }) => {
      const b = await readJson(request);
      // `location_type` is the alias of `branch_type` (B17.6, F17.5).
      const sent = b.location_type ?? b.branch_type;
      const typeError = branchTypeError(sent, false);
      if (typeError) return typeError;
      const branch_type = sent === 'warehouse' ? 'warehouse' : 'branch';
      const row = {
        id: Math.max(0, ...mockStore.branches.map((x) => x.id)) + 1,
        kind: branch_type,
        branch_type,
        location_type: branch_type,
        code: text(b.code, ''),
        name: text(b.name, ''),
        is_active: true,
        created_at: d.t,
        updated_at: d.t,
      } satisfies S['Branch'];
      mockStore.branches.push(row);
      return HttpResponse.json(row, { status: 201 });
    }),
  ),
  http.get(`${base}/:id/`, one(mockStore.branches)),
  patch(
    `${base}/:id/`,
    writeAuthed(async ({ params, request }) => {
      const row = byId(mockStore.branches, params.id);
      if (!row) return notFound();
      const b = await readJson(request);
      const sent = b.location_type ?? b.branch_type;
      const typeError = branchTypeError(sent, true);
      if (typeError) return typeError;
      const type = (sent as S['Branch']['branch_type'] | undefined) ?? row.branch_type;
      // A warehouse becomes a branch only while no stock, receipt or dispatch references it.
      if (
        row.branch_type === 'warehouse' &&
        type === 'branch' &&
        (mockStore.stock.some((r) => r.location_id === row.id) ||
          mockStore.receipts.some((r) => r.location_id === row.id) ||
          mockStore.dispatches.some((x) => x.origin.id === row.id))
      )
        return invalid([
          { field: 'branch_type', message: 'This warehouse is in use and cannot become a branch.' },
        ]);
      Object.assign(row, {
        code: text(b.code, row.code),
        name: text(b.name, row.name),
        branch_type: type,
        location_type: type,
        kind: type,
      });
      return HttpResponse.json(row);
    }),
  ),
  post(
    `${base}/:id/deactivate/`,
    writeAuthed(({ params }) => {
      const row = byId(mockStore.branches, params.id);
      if (!row) return notFound();
      if (
        row.kind === 'warehouse' &&
        mockStore.branches.filter((x) => x.kind === 'warehouse' && x.is_active).length < 2
      ) {
        return err(
          409,
          'invalid_status_transition',
          'The last active warehouse cannot be deactivated.',
        );
      }
      return HttpResponse.json({ ...row, is_active: false });
    }),
  ),
  post(
    `${base}/:id/activate/`,
    writeAuthed(({ params }) => {
      const row = byId(mockStore.branches, params.id);
      return row ? HttpResponse.json({ ...row, is_active: true }) : notFound();
    }),
  ),
];

// ---- Services (contract 1.11.0, CR16). While the flag is off every operation but the settings read is 404. ----
const CLOSED_JOB: S['ServiceJobStatus'][] = [
  'collected',
  'declined',
  'cancelled',
  'abandoned',
  'unrepairable',
];
/** The moves the mock offers (plan section 4); the real server decides per role and guard at the moment of the call. */
const NEXT_JOB: Record<S['ServiceJobStatus'], S['ServiceJobStatus'][]> = {
  received: ['diagnosing', 'cancelled'],
  diagnosing: ['quoted', 'cancelled'],
  quoted: ['approved', 'declined', 'cancelled'],
  approved: ['in_progress', 'at_vendor', 'cancelled'],
  in_progress: ['quoted', 'ready', 'unrepairable', 'cancelled'],
  at_vendor: ['quoted', 'ready', 'unrepairable', 'cancelled'],
  ready: ['collected', 'abandoned', 'cancelled'],
  collected: [],
  declined: [],
  cancelled: [],
  abandoned: [],
  unrepairable: [],
};
const NEEDS_REASON = ['declined', 'cancelled', 'unrepairable', 'abandoned'];
/** Cost is for Super Admin, Warehouse Admin and Branch Admin (plan 6, decision 11); other roles get no key at all. */
const seesCost = () =>
  ['super_admin', 'warehouse_admin', 'branch_admin'].includes(mockSession.role);
const centsOf = (m: string) => Math.round(Number(m) * 100);
const moneyOf = (c: number) => (c / 100).toFixed(2);
const jobView = (j: S['ServiceJobDetail']): S['ServiceJobDetail'] => {
  const view: S['ServiceJobDetail'] = { ...j, allowed_transitions: NEXT_JOB[j.status] };
  delete view.cost;
  if (seesCost()) {
    const parts = mockStore.services.parts
      .filter((p) => p.job_id === j.id)
      .reduce((n, p) => n + centsOf(p.line_cost ?? '0.00'), 0);
    const other = mockSession.role === 'branch_admin' ? undefined : '0.00';
    view.cost = {
      parts_cost: moneyOf(parts),
      vendor_fee: '0.00',
      ...(other && { other_costs: other }),
      total_cost: moneyOf(parts),
      margin: moneyOf(centsOf(j.charge) - parts),
    };
  }
  return view;
};
const jobRow = (j: S['ServiceJobDetail']): S['ServiceJob'] => {
  const { timeline: _timeline, cost: _cost, ...row } = jobView(j);
  void _timeline;
  void _cost;
  return row;
};
const customerView = (c: d.MockServiceCustomer): S['ServiceCustomer'] => {
  const { branch_ids: _branches, ...row } = c;
  void _branches;
  return row;
};
const canPhone = (v: string) => v.replace(/[\s-]/g, '');
const phoneOk = (v: string) => canonicalPhone(v) !== null;
const emailOk = (v: string) => v === '' || /^\S+@\S+\.\S+$/.test(v);
const svcCan = (a: S['Me']['permissions'][number]) => me().permissions.includes(a);
/** Flag off: 404 for everything but the settings read. Then the permission, then the work. */
const svc =
  (permission: S['Me']['permissions'][number], fn: Resolver): Resolver =>
  (info) =>
    !mockStore.services.enabled ? notFound() : svcCan(permission) ? fn(info) : forbidden();
const svcRead = (fn: Resolver) => authed(svc('services.view', fn));
const svcWrite = (permission: S['Me']['permissions'][number], fn: Resolver) =>
  writeAuthed(svc(permission, fn));
const customerInScope = (c: d.MockServiceCustomer) => {
  const own = ownBranchId();
  return own === undefined || c.branch_ids.includes(own);
};
const jobInScope = (j: S['ServiceJobDetail']) => {
  const own = ownBranchId();
  return own === undefined || j.location_id === own;
};
const nextRef = (rows: { id: number }[]) => Math.max(0, ...rows.map((r) => r.id)) + 1;
const timelineEntry = (
  kind: S['ServiceTimelineEntry']['kind'],
  from: string,
  to: string,
  reason: string,
  data: Record<string, unknown> = {},
): S['ServiceTimelineEntry'] => ({
  id: Date.now() + Math.floor(Math.random() * 1000),
  kind,
  from_status: from,
  to_status: to,
  reason,
  data,
  actor_name: me().user.full_name,
  actor_role: mockSession.role,
  created_at: d.t,
});
const money = (v: unknown) => typeof v === 'string' && moneyText.test(v);

const serviceHandlers: RequestHandler[] = [
  http.get(
    '/api/v1/service-settings/',
    authed(() =>
      svcCan('services.view')
        ? HttpResponse.json({
            ...mockStore.services.settings,
            enabled: mockStore.services.enabled,
          } satisfies S['ServiceSettings'])
        : forbidden(),
    ),
  ),
  patch(
    '/api/v1/service-settings/',
    svcWrite('services.settings.manage', async ({ request }) => {
      const b = await readJson(request);
      const keys = [
        'tolerance_percent',
        'tax_enabled',
        'tax_rate',
        'quote_validity_days',
        'verbal_approval_threshold',
        'abandoned_days',
      ];
      const sent = keys.filter((k) => b[k] !== undefined);
      if (sent.length === 0) return invalid([{ field: null, message: 'Send at least one field.' }]);
      const errors: S['Error']['errors'] = [];
      for (const k of ['tolerance_percent', 'tax_rate', 'verbal_approval_threshold'])
        if (b[k] !== undefined && !money(b[k]))
          errors.push({ field: k, message: 'Enter an amount with two decimals, like 10.00.' });
      if (errors.length) return invalid(errors);
      Object.assign(mockStore.services.settings, Object.fromEntries(sent.map((k) => [k, b[k]])), {
        updated_at: d.t,
      });
      return HttpResponse.json({
        ...mockStore.services.settings,
        enabled: mockStore.services.enabled,
      });
    }),
  ),

  // Customers: SA and WA see all, BA and FS those registered or served at their branch.
  http.get(
    '/api/v1/service-customers/',
    svcRead(({ request }) => {
      const p = new URL(request.url).searchParams;
      const q = (p.get('search') ?? '').trim().toLowerCase();
      const archived = p.get('archived') ?? 'false';
      const rows = mockStore.services.customers
        .filter(customerInScope)
        .filter((c) => archived === 'all' || c.archived === (archived === 'true'))
        .filter(
          (c) =>
            !q ||
            c.name.toLowerCase().includes(q) ||
            c.reference.toLowerCase().includes(q) ||
            canPhone(c.phone).includes(canPhone(q)),
        )
        .sort((a, b) => a.name.localeCompare(b.name))
        .map(customerView);
      return paged(request, rows);
    }),
  ),
  post(
    '/api/v1/service-customers/',
    svcWrite('services.manage', async ({ request }) => {
      const b = await readJson(request);
      const name = text(b.name, '').trim();
      const phone = text(b.phone, '').trim();
      const email = text(b.email, '').trim();
      const errors: S['Error']['errors'] = [];
      if (!name) errors.push({ field: 'name', message: 'Enter the customer name.' });
      if (!phone || !phoneOk(phone))
        errors.push({ field: 'phone', message: 'Enter a valid phone number.' });
      if (!emailOk(email)) errors.push({ field: 'email', message: 'Enter a valid email address.' });
      if (errors.length) return invalid(errors);
      const known = mockStore.services.customers.find(
        (c) => canonicalPhone(c.phone) === canonicalPhone(phone),
      );
      if (known) {
        if (known.archived)
          return err(
            409,
            'customer_archived',
            `${known.reference} is archived and cannot be used.`,
          );
        if (b.use_existing !== true)
          return err(
            409,
            'duplicate_phone',
            `This phone number is already registered as ${known.reference}.`,
          );
        const own = ownBranchId();
        if (own !== undefined && !known.branch_ids.includes(own)) known.branch_ids.push(own);
        return HttpResponse.json(customerView(known));
      }
      const id = nextRef(mockStore.services.customers);
      const own = ownBranchId();
      const row: d.MockServiceCustomer = {
        id,
        reference: `CUS-${String(id).padStart(6, '0')}`,
        name,
        phone: canonicalPhone(phone) ?? phone,
        email,
        address: text(b.address, '').trim(),
        notes: text(b.notes, '').trim(),
        archived: false,
        created_at: d.t,
        updated_at: d.t,
        branch_ids: own === undefined ? [] : [own],
      };
      mockStore.services.customers.push(row);
      return HttpResponse.json(customerView(row), { status: 201 });
    }),
  ),
  http.get(
    '/api/v1/service-customers/:id/',
    svcRead(({ params }) => {
      const row = byId(mockStore.services.customers, params.id);
      return row && customerInScope(row) ? HttpResponse.json(customerView(row)) : notFound();
    }),
  ),
  patch(
    '/api/v1/service-customers/:id/',
    svcWrite('services.manage', async ({ params, request }) => {
      const row = byId(mockStore.services.customers, params.id);
      if (!row || !customerInScope(row)) return notFound();
      const b = await readJson(request);
      if (b.phone !== undefined)
        return invalid([{ field: 'phone', message: 'The phone number cannot be changed.' }]);
      const protectedField = ['name', 'email', 'archived'].some((k) => b[k] !== undefined);
      if (protectedField && !svcCan('customers.edit')) return forbidden();
      const errors: S['Error']['errors'] = [];
      if (b.name !== undefined && !text(b.name, '').trim())
        errors.push({ field: 'name', message: 'Enter the customer name.' });
      if (b.email !== undefined && !emailOk(text(b.email, '').trim()))
        errors.push({ field: 'email', message: 'Enter a valid email address.' });
      if (errors.length) return invalid(errors);
      row.name = text(b.name, row.name).trim();
      row.email = text(b.email, row.email).trim();
      row.address = text(b.address, row.address).trim();
      row.notes = text(b.notes, row.notes).trim();
      row.archived = flag(b.archived, row.archived);
      row.updated_at = d.t;
      return HttpResponse.json(customerView(row));
    }),
  ),

  // Service types (catalogue): everyone with services.view reads; services.catalog.manage writes.
  http.get(
    '/api/v1/service-types/',
    svcRead(({ request }) => {
      const active = new URL(request.url).searchParams.get('active');
      return paged(
        request,
        mockStore.services.types.filter(
          (t) => active === null || t.is_active === (active === 'true'),
        ),
      );
    }),
  ),
  post(
    '/api/v1/service-types/',
    svcWrite('services.catalog.manage', async ({ request }) => {
      const b = await readJson(request);
      const name = text(b.name, '').trim();
      if (!name) return invalid([{ field: 'name', message: 'Enter the service type name.' }]);
      if (mockStore.services.types.some((t) => t.name.toLowerCase() === name.toLowerCase()))
        return err(409, 'duplicate_name', 'A service type with that name already exists.');
      const row: S['ServiceType'] = {
        id: nextRef(mockStore.services.types),
        name,
        description: text(b.description, ''),
        default_warranty_days:
          typeof b.default_warranty_days === 'number' ? b.default_warranty_days : 0,
        is_active: flag(b.is_active, true),
        suggested_min: typeof b.suggested_min === 'string' ? b.suggested_min : null,
        suggested_max: typeof b.suggested_max === 'string' ? b.suggested_max : null,
        taxable: flag(b.taxable, false),
        min_deposit_percent: text(b.min_deposit_percent, '0.00'),
      };
      mockStore.services.types.push(row);
      return HttpResponse.json(row, { status: 201 });
    }),
  ),
  http.get(
    '/api/v1/service-types/:id/',
    svcRead(({ params }) => {
      const row = byId(mockStore.services.types, params.id);
      return row ? HttpResponse.json(row) : notFound();
    }),
  ),
  patch(
    '/api/v1/service-types/:id/',
    svcWrite('services.catalog.manage', async ({ params, request }) => {
      const row = byId(mockStore.services.types, params.id);
      if (!row) return notFound();
      const b = await readJson(request);
      const name = text(b.name, row.name).trim();
      if (!name) return invalid([{ field: 'name', message: 'Enter the service type name.' }]);
      if (
        mockStore.services.types.some(
          (t) => t.id !== row.id && t.name.toLowerCase() === name.toLowerCase(),
        )
      )
        return err(409, 'duplicate_name', 'A service type with that name already exists.');
      Object.assign(row, {
        name,
        description: text(b.description, row.description),
        is_active: flag(b.is_active, row.is_active),
        taxable: flag(b.taxable, row.taxable),
      });
      return HttpResponse.json(row);
    }),
  ),

  // Jobs: branch staff see their branch; a job elsewhere is 404.
  http.get(
    '/api/v1/service-jobs/',
    svcRead(({ request }) => {
      const p = new URL(request.url).searchParams;
      const status = p.get('status');
      if (status && !(status in NEXT_JOB))
        return invalid([{ field: 'status', message: 'Choose a valid status.' }]);
      const q = (p.get('search') ?? '').trim().toLowerCase();
      const rows = [...mockStore.services.jobs]
        .reverse()
        .filter(jobInScope)
        .filter(
          (j) =>
            (!status || j.status === status) &&
            (!p.get('provider_type') || j.provider_type === p.get('provider_type')) &&
            (!p.get('priority') || j.priority === p.get('priority')) &&
            (!p.get('customer_id') || j.customer.id === Number(p.get('customer_id'))) &&
            (!p.get('vendor_id') || j.vendor_id === Number(p.get('vendor_id'))) &&
            (!p.get('location_id') || j.location_id === Number(p.get('location_id'))) &&
            (p.get('open') !== 'true' || !CLOSED_JOB.includes(j.status)) &&
            (!q ||
              [j.reference, j.device_description, j.customer.name, j.customer.phone].some((v) =>
                v.toLowerCase().includes(q),
              )),
        )
        .map(jobRow);
      return paged(request, rows);
    }),
  ),
  post(
    '/api/v1/service-jobs/',
    svcWrite('services.manage', async ({ request }) => {
      const b = await readJson(request);
      const own = ownBranchId();
      const errors: S['Error']['errors'] = [];
      const customer = byId(mockStore.services.customers, b.customer_id);
      if (!customer || !customerInScope(customer))
        errors.push({ field: 'customer_id', message: 'Choose a customer you can see.' });
      const type = byId(mockStore.services.types, b.service_type_id);
      if (!type || !type.is_active)
        errors.push({ field: 'service_type_id', message: 'Choose a service type.' });
      if (!text(b.device_description, '').trim())
        errors.push({ field: 'device_description', message: 'Enter the device.' });
      if (!text(b.fault_reported, '').trim())
        errors.push({ field: 'fault_reported', message: 'Describe the fault.' });
      const asked = typeof b.location_id === 'number' ? b.location_id : undefined;
      if (own !== undefined && asked !== undefined && asked !== own)
        return err(403, 'wrong_branch', 'You can only work in your own branch.');
      const where = byId(mockStore.branches, own ?? asked);
      if (!where) errors.push({ field: 'location_id', message: 'Choose a branch.' });
      if (errors.length) return invalid(errors);
      if (
        ['provider_type', 'technician_id', 'vendor_id'].some((k) => b[k]) &&
        !svcCan('services.assign')
      )
        return forbidden();
      const id = nextRef(mockStore.services.jobs);
      const row: S['ServiceJobDetail'] = {
        ...structuredClone(d.serviceJobs[0]),
        id,
        reference: `SJ-${String(id).padStart(4, '0')}`,
        location_id: where!.id,
        location_name: where!.name,
        customer: {
          id: customer!.id,
          reference: customer!.reference,
          name: customer!.name,
          phone: customer!.phone,
        },
        service_type_id: type!.id,
        service_type_name: type!.name,
        device_description: text(b.device_description, '').trim(),
        device_brand: text(b.device_brand, '').trim(),
        device_model: text(b.device_model, '').trim(),
        accessories: text(b.accessories, '').trim(),
        intake_condition: text(b.intake_condition, '').trim(),
        password_held: flag(b.password_held, false),
        fault_reported: text(b.fault_reported, '').trim(),
        diagnosis: text(b.diagnosis, '').trim(),
        priority: b.priority === 'urgent' ? 'urgent' : 'normal',
        expected_ready_date:
          typeof b.expected_ready_date === 'string' ? b.expected_ready_date : null,
        status: 'received',
        version: 1,
        timeline: [timelineEntry('created', '', 'received', '')],
      };
      mockStore.services.jobs.push(row);
      return HttpResponse.json(jobView(row), { status: 201 });
    }),
  ),
  http.get(
    '/api/v1/service-jobs/:id/',
    svcRead(({ params }) => {
      const row = byId(mockStore.services.jobs, params.id);
      return row && jobInScope(row) ? HttpResponse.json(jobView(row)) : notFound();
    }),
  ),
  patch(
    '/api/v1/service-jobs/:id/',
    svcWrite('services.manage', async ({ params, request }) => {
      const row = byId(mockStore.services.jobs, params.id);
      if (!row || !jobInScope(row)) return notFound();
      const b = await readJson(request);
      if (typeof b.version !== 'number')
        return invalid([{ field: 'version', message: 'Send the version of the job you saw.' }]);
      if (b.version !== row.version)
        return err(409, 'version_conflict', 'Someone changed this job. Reload it and try again.');
      if (CLOSED_JOB.includes(row.status))
        return err(409, 'job_closed', 'This job is closed and cannot be edited.');
      const provider = ['provider_type', 'technician_id', 'vendor_id'].some(
        (k) => b[k] !== undefined,
      );
      if (provider && !svcCan('services.assign')) return forbidden();
      const fields = [
        'device_description',
        'device_brand',
        'device_model',
        'accessories',
        'intake_condition',
        'fault_reported',
        'diagnosis',
      ] as const;
      const changed: string[] = [];
      for (const k of fields)
        if (typeof b[k] === 'string') {
          row[k] = b[k];
          changed.push(k);
        }
      if (b.priority === 'normal' || b.priority === 'urgent') row.priority = b.priority;
      if (typeof b.password_held === 'boolean') row.password_held = b.password_held;
      if (b.expected_ready_date !== undefined)
        row.expected_ready_date =
          typeof b.expected_ready_date === 'string' ? b.expected_ready_date : null;
      row.version += 1;
      row.updated_at = d.t;
      row.timeline.push(timelineEntry('edit', row.status, row.status, '', { fields: changed }));
      return HttpResponse.json(jobView(row));
    }),
  ),
  post(
    '/api/v1/service-jobs/:id/transition/',
    svcWrite('services.manage', async ({ params, request }) => {
      const row = byId(mockStore.services.jobs, params.id);
      if (!row || !jobInScope(row)) return notFound();
      const b = await readJson(request);
      if (typeof b.version !== 'number')
        return invalid([{ field: 'version', message: 'Send the version of the job you saw.' }]);
      if (b.version !== row.version)
        return err(409, 'version_conflict', 'Someone changed this job. Reload it and try again.');
      const target = b.target as S['ServiceJobStatus'];
      if (!NEXT_JOB[row.status].includes(target))
        return err(
          409,
          'invalid_status_transition',
          'This job cannot move to that status from where it is.',
        );
      const reason = text(b.reason, '').trim();
      if (NEEDS_REASON.includes(target) && !reason)
        return invalid([{ field: 'reason', message: 'Give a reason.' }]);
      const payload = (b.payload && typeof b.payload === 'object' ? b.payload : {}) as Record<
        string,
        unknown
      >;
      if (target === 'collected' && !text(payload.collector_name, '').trim())
        return invalid([{ field: 'payload.collector_name', message: 'Enter who collected it.' }]);
      const blocked = (message: string) => err(409, 'transition_blocked', message);
      const quotes = mockStore.services.quotes.filter((q) => q.job_id === row.id);
      if (
        target === 'quoted' &&
        row.status === 'diagnosing' &&
        !quotes.some((q) => q.state === 'issued')
      )
        return blocked('Issue a quote with at least one line first.');
      if (target === 'approved' && !quotes.some((q) => q.state === 'approved'))
        return blocked('Record the customer approval on the current quote first.');
      if (target === 'collected' && centsOf(row.balance) > 0 && payload.override_balance !== true)
        return blocked('The balance is not paid.');
      if (
        target === 'cancelled' &&
        mockStore.services.parts.some((p) => p.job_id === row.id && p.outstanding_quantity > 0)
      )
        return blocked('Return or write off the parts on this job first.');
      row.timeline.push(timelineEntry('status', row.status, target, reason, payload));
      if (target === 'ready') {
        row.ready_at = new Date().toISOString();
        if (typeof payload.warranty_days === 'number') row.warranty_days = payload.warranty_days;
      }
      if (target === 'collected') {
        row.collected_at = new Date().toISOString();
        row.collector_name = text(payload.collector_name, '').trim();
      }
      row.status = target;
      row.version += 1;
      row.updated_at = d.t;
      return HttpResponse.json(jobView(row));
    }),
  ),
];

// ---- Service job detail (contract 1.17.0): quotes, parts, events, payments and the two PDFs. ----
const pdf = (name: string) =>
  new HttpResponse('%PDF-1.4\n% mock receipt\n%%EOF\n', {
    status: 200,
    headers: {
      'Content-Type': 'application/pdf',
      'Content-Disposition': `attachment; filename="${name}"`,
      'Cache-Control': 'no-store',
    },
  });
const signedMoney = /^-?\d+\.\d{2}$/;
const todayIso = () => new Date().toISOString().slice(0, 10);
const jobOf = (id: unknown) => {
  const row = byId(mockStore.services.jobs, id);
  return row && jobInScope(row) ? row : undefined;
};
const quotesOf = (jobId: number) =>
  mockStore.services.quotes
    .filter((q) => q.job_id === jobId)
    .sort((a, b) => b.revision - a.revision);
const quoteView = (q: S['ServiceQuote']): S['ServiceQuote'] => ({
  ...q,
  expired: q.state === 'issued' && q.valid_until !== null && q.valid_until < todayIso(),
});
const paymentsOf = (jobId: number) => mockStore.services.payments.filter((p) => p.job_id === jobId);
const paidCents = (jobId: number) =>
  paymentsOf(jobId).reduce((n, p) => n + centsOf(p.signed_amount), 0);
/** The job's money figures follow the ledger and the approved quote (the server computes them; the mock mirrors that). */
const syncMoney = (job: S['ServiceJobDetail']) => {
  const approved = quotesOf(job.id).find((q) => q.state === 'approved');
  job.charge = approved ? approved.total : '0.00';
  job.paid_total = moneyOf(paidCents(job.id));
  job.balance = moneyOf(Math.max(0, centsOf(job.charge) - paidCents(job.id)));
  job.updated_at = new Date().toISOString();
};
const summaryOf = (job: S['ServiceJobDetail']): S['ServicePaymentSummary'] => {
  const type = mockStore.services.types.find((t) => t.id === job.service_type_id);
  const pct = Number(type?.min_deposit_percent ?? 0);
  return {
    charge: job.charge,
    paid_total: job.paid_total,
    balance: job.balance,
    deposit_required: moneyOf(Math.round((centsOf(job.charge) * pct) / 100)),
  };
};
const BLANK_LINE_ERR = 'Check the quote lines.';
type LineResult = { lines: S['ServiceQuoteLine'][] } | { errors: S['Error']['errors'] };
const buildLines = (input: unknown): LineResult => {
  if (!Array.isArray(input)) return { errors: [{ field: 'lines', message: BLANK_LINE_ERR }] };
  const errors: S['Error']['errors'] = [];
  const lines: S['ServiceQuoteLine'][] = input.map((raw, i) => {
    const l = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
    const at = (f: string) => `lines[${i}].${f}`;
    const type = l.line_type as S['ServiceQuoteLine']['line_type'];
    if (!['labour', 'part', 'vendor_fee_passthrough', 'other'].includes(type))
      errors.push({ field: at('line_type'), message: 'Choose a line type.' });
    const description = text(l.description, '').trim();
    if (!description) errors.push({ field: at('description'), message: 'Describe the line.' });
    const quantity = Number(l.quantity);
    if (!Number.isInteger(quantity) || quantity < 1)
      errors.push({
        field: at('quantity'),
        message: 'Quantity must be a whole number, 1 or more.',
      });
    const price = typeof l.unit_price === 'string' ? l.unit_price : '';
    if (!signedMoney.test(price))
      errors.push({ field: at('unit_price'), message: 'Enter the price with two decimals.' });
    const discount = l.is_discount === true;
    if (signedMoney.test(price) && price.startsWith('-') && !discount)
      errors.push({ field: at('unit_price'), message: 'Only a discount line can be negative.' });
    const discountReason = text(l.discount_reason, '').trim();
    if (discount && !discountReason)
      errors.push({ field: at('discount_reason'), message: 'Give a reason for the discount.' });
    const unit = signedMoney.test(price) ? centsOf(price) : 0;
    return {
      id: i + 1,
      line_type: type,
      description,
      quantity,
      unit_price: price,
      line_total: moneyOf(unit * (Number.isInteger(quantity) ? quantity : 0)),
      item_id: typeof l.item_id === 'number' ? l.item_id : null,
      taxable: flag(l.taxable, true),
      is_discount: discount,
      discount_reason: discountReason,
    };
  });
  return errors.length ? { errors } : { lines };
};
const retotal = (q: S['ServiceQuote']) => {
  const { tax_enabled, tax_rate } = mockStore.services.settings;
  const sub = q.lines.reduce((n, l) => n + centsOf(l.line_total), 0);
  const taxable = q.lines.filter((l) => l.taxable).reduce((n, l) => n + centsOf(l.line_total), 0);
  const tax = tax_enabled ? Math.round((taxable * Number(tax_rate)) / 100) : 0;
  q.subtotal = moneyOf(sub);
  q.tax = moneyOf(tax);
  q.total = moneyOf(sub + tax);
};
const applyQuoteBody = (q: S['ServiceQuote'], b: Record<string, unknown>) => {
  if (typeof b.reason === 'string') q.reason = b.reason.trim();
  if (b.valid_until !== undefined)
    q.valid_until = typeof b.valid_until === 'string' ? b.valid_until : null;
  if (typeof b.no_charge === 'boolean') q.no_charge = b.no_charge;
  if (b.lines !== undefined) {
    const built = buildLines(b.lines);
    if ('errors' in built) return built.errors;
    q.lines = built.lines;
  }
  retotal(q);
  return undefined;
};
const touchJob = (job: S['ServiceJobDetail'], note: string, data: Record<string, unknown> = {}) => {
  job.timeline.push(timelineEntry('quote', job.status, job.status, note, data));
  job.updated_at = new Date().toISOString();
};
const partView = (p: S['ServiceJobPart']): S['ServiceJobPart'] => {
  if (seesCost()) return p;
  const { unit_cost: _u, line_cost: _l, cost_known: _k, ...rest } = p;
  void [_u, _l, _k];
  return rest;
};
const PARTS_OPEN: S['ServiceJobStatus'][] = [
  'diagnosing',
  'quoted',
  'approved',
  'in_progress',
  'at_vendor',
];
const partLine = (p: S['ServiceJobPart']) => {
  p.outstanding_quantity = p.written_off ? 0 : p.quantity - p.returned_quantity;
  p.line_cost = moneyOf((p.quantity - p.returned_quantity) * centsOf(p.unit_cost ?? '0.00'));
};
const moneyIn = (v: unknown) => typeof v === 'string' && /^\d+\.\d{2}$/.test(v) && Number(v) > 0;
const PAID_STOP: S['ServiceJobStatus'][] = ['collected', 'cancelled', 'abandoned'];
const WORK_STARTED: S['ServiceJobStatus'][] = ['in_progress', 'at_vendor', 'ready', 'collected'];
const refundBlock = (job: S['ServiceJobDetail']) =>
  mockSession.role === 'front_staff'
    ? forbidden()
    : mockSession.role === 'branch_admin' &&
        (WORK_STARTED.includes(job.status) ||
          mockStore.services.parts.some((p) => p.job_id === job.id))
      ? err(
          403,
          'refund_needs_admin',
          'Work has started: a Warehouse Admin or Super Admin must do this.',
        )
      : undefined;
const receiptNumber = () => `SR-${String(mockStore.services.payments.length + 1).padStart(4, '0')}`;
const withSummary = (p: S['ServicePayment'], job: S['ServiceJobDetail']) =>
  HttpResponse.json({ ...p, summary: summaryOf(job) }, { status: 201 });

const serviceJobDetailHandlers: RequestHandler[] = [
  // Quotes
  http.get(
    '/api/v1/service-jobs/:id/quotes/',
    svcRead(({ params, request }) => {
      const job = jobOf(params.id);
      return job ? paged(request, quotesOf(job.id).map(quoteView)) : notFound();
    }),
  ),
  post(
    '/api/v1/service-jobs/:id/quotes/',
    svcWrite('services.manage', async ({ params, request }) => {
      const job = jobOf(params.id);
      if (!job) return notFound();
      const raw = await request.text();
      const b = (raw ? JSON.parse(raw) : {}) as Record<string, unknown>;
      const all = quotesOf(job.id);
      if (!['diagnosing', 'quoted'].includes(job.status))
        return err(
          409,
          'quote_not_allowed',
          'A quote can only be started while diagnosing or quoted.',
        );
      if (all.some((q) => q.state === 'draft'))
        return err(409, 'draft_exists', 'Finish or issue the draft revision first.');
      const revision = all.length + 1;
      if (revision > 1 && !text(b.reason, '').trim())
        return invalid([{ field: 'reason', message: 'Say why the quote changes.' }]);
      const q: S['ServiceQuote'] = {
        id: nextRef(mockStore.services.quotes),
        number: `SQ-${String(job.id).padStart(4, '0')}-${revision}`,
        job_id: job.id,
        revision,
        state: 'draft',
        is_current: false,
        expired: false,
        reason: '',
        no_charge: false,
        subtotal: '0.00',
        tax: '0.00',
        total: '0.00',
        valid_until: null,
        created_by_name: me().user.full_name,
        created_at: new Date().toISOString(),
        issued_at: null,
        approved_by_name: '',
        approval_method: '',
        approval_recorded_by_name: null,
        approved_at: null,
        approval_note: '',
        lines: structuredClone(all[0]?.lines ?? []),
      };
      const problems = applyQuoteBody(q, b);
      if (problems) return invalid(problems);
      mockStore.services.quotes.push(q);
      touchJob(job, '', { quote: q.number, event: 'created' });
      return HttpResponse.json(quoteView(q), { status: 201 });
    }),
  ),
  http.get(
    '/api/v1/service-jobs/:id/quotes/:revision/',
    svcRead(({ params }) => {
      const job = jobOf(params.id);
      const q = job && quotesOf(job.id).find((x) => x.revision === Number(params.revision));
      return q ? HttpResponse.json(quoteView(q)) : notFound();
    }),
  ),
  patch(
    '/api/v1/service-jobs/:id/quotes/:revision/',
    svcWrite('services.manage', async ({ params, request }) => {
      const job = jobOf(params.id);
      const q = job && quotesOf(job.id).find((x) => x.revision === Number(params.revision));
      if (!job || !q) return notFound();
      if (q.state !== 'draft')
        return err(409, 'quote_frozen', 'An issued quote cannot change. Write a new revision.');
      const problems = applyQuoteBody(q, await readJson(request));
      return problems ? invalid(problems) : HttpResponse.json(quoteView(q));
    }),
  ),
  post(
    '/api/v1/service-jobs/:id/quotes/:revision/issue/',
    svcWrite('services.manage', ({ params }) => {
      const job = jobOf(params.id);
      const q = job && quotesOf(job.id).find((x) => x.revision === Number(params.revision));
      if (!job || !q) return notFound();
      if (q.state !== 'draft') return err(409, 'quote_frozen', 'This revision is already issued.');
      if (q.lines.length === 0)
        return invalid([{ field: 'lines', message: 'Add at least one line.' }]);
      if (centsOf(q.total) === 0 && !(q.no_charge && q.reason))
        return invalid([
          { field: 'no_charge', message: 'A zero total needs "No charge" and a reason.' },
        ]);
      for (const old of quotesOf(job.id))
        if (old.state === 'issued' || old.state === 'approved') {
          old.state = 'superseded';
          old.is_current = false;
        }
      const days = mockStore.services.settings.quote_validity_days;
      q.state = 'issued';
      q.is_current = true;
      q.issued_at = new Date().toISOString();
      q.valid_until ??= new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);
      syncMoney(job);
      touchJob(job, '', { quote: q.number, event: 'issued' });
      return HttpResponse.json(quoteView(q));
    }),
  ),
  post(
    '/api/v1/service-jobs/:id/quotes/:revision/approve/',
    svcWrite('services.manage', async ({ params, request }) => {
      const job = jobOf(params.id);
      const q = job && quotesOf(job.id).find((x) => x.revision === Number(params.revision));
      if (!job || !q) return notFound();
      const b = await readJson(request);
      const errors: S['Error']['errors'] = [];
      if (!text(b.approved_by_name, '').trim())
        errors.push({ field: 'approved_by_name', message: 'Enter who approved.' });
      const method = b.method as S['ServiceQuote']['approval_method'];
      if (!['in_person', 'phone', 'message', 'written', 'walk_in_verbal'].includes(method))
        errors.push({ field: 'method', message: 'Choose how it was approved.' });
      if (errors.length) return invalid(errors);
      if (q.state !== 'issued' || !q.is_current || job.status !== 'quoted')
        return err(
          409,
          'quote_not_current',
          'Only the current issued quote of a quoted job can be approved.',
        );
      if (quoteView(q).expired)
        return err(409, 'quote_expired', 'This quote has expired. Issue a new revision.');
      const limit = centsOf(mockStore.services.settings.verbal_approval_threshold);
      if (
        method === 'walk_in_verbal' &&
        (!text(b.note, '').trim() || limit === 0 || centsOf(q.total) > limit)
      )
        return err(
          409,
          'verbal_not_allowed',
          'A verbal approval needs a note and a total at or under the threshold.',
        );
      q.state = 'approved';
      q.approved_by_name = text(b.approved_by_name, '').trim();
      q.approval_method = method;
      q.approval_recorded_by_name = me().user.full_name;
      q.approved_at = new Date().toISOString();
      q.approval_note = text(b.note, '').trim();
      syncMoney(job);
      touchJob(job, '', { quote: q.number, event: 'approved' });
      return HttpResponse.json(quoteView(q));
    }),
  ),
  post(
    '/api/v1/service-jobs/:id/quotes/:revision/decline/',
    svcWrite('services.manage', async ({ params, request }) => {
      const job = jobOf(params.id);
      const q = job && quotesOf(job.id).find((x) => x.revision === Number(params.revision));
      if (!job || !q) return notFound();
      const reason = text((await readJson(request)).reason, '').trim();
      if (!reason) return invalid([{ field: 'reason', message: 'Give a reason.' }]);
      if (q.state !== 'issued' || !q.is_current)
        return err(409, 'quote_not_current', 'Only the current issued quote can be declined.');
      q.state = 'declined';
      q.is_current = false;
      q.approval_note = reason;
      touchJob(job, reason, { quote: q.number, event: 'declined' });
      return HttpResponse.json(quoteView(q));
    }),
  ),

  // Parts
  http.get(
    '/api/v1/service-jobs/:id/parts/',
    svcRead(({ params, request }) => {
      const job = jobOf(params.id);
      return job
        ? paged(request, mockStore.services.parts.filter((p) => p.job_id === job.id).map(partView))
        : notFound();
    }),
  ),
  post(
    '/api/v1/service-jobs/:id/parts/',
    svcWrite('services.manage', async ({ params, request }) => {
      const job = jobOf(params.id);
      if (!job) return notFound();
      const b = await readJson(request);
      const item = mockStore.items.find((i) => i.id === b.item_id);
      const quantity = Number(b.quantity);
      const errors: S['Error']['errors'] = [];
      if (!item) errors.push({ field: 'item_id', message: 'Choose an item.' });
      if (!Number.isInteger(quantity) || quantity < 1)
        errors.push({ field: 'quantity', message: 'Quantity must be a whole number, 1 or more.' });
      if (errors.length) return invalid(errors);
      if (!PARTS_OPEN.includes(job.status))
        return err(409, 'parts_not_allowed', 'Parts cannot be issued to a job in this status.');
      const row = mockStore.stock.find(
        (s) => s.location_id === job.location_id && s.item_id === item!.id,
      );
      if (!row || row.available < quantity)
        return err(
          409,
          'insufficient_stock',
          `Only ${row?.available ?? 0} in stock at ${job.location_name}.`,
        );
      row.on_hand -= quantity;
      row.available -= quantity;
      const cost = item!.average_cost;
      const part: S['ServiceJobPart'] = {
        id: nextRef(mockStore.services.parts),
        job_id: job.id,
        item_id: item!.id,
        sku: item!.sku,
        item_name: item!.name,
        location_id: job.location_id,
        location_name: job.location_name,
        quantity,
        returned_quantity: 0,
        outstanding_quantity: quantity,
        written_off: false,
        written_off_reason: '',
        issued_by_name: me().user.full_name,
        issued_at: new Date().toISOString(),
        returns: [],
        unit_cost: cost ?? '0.00',
        line_cost: '0.00',
        cost_known: cost !== null,
      };
      partLine(part);
      mockStore.services.parts.push(part);
      job.timeline.push(
        timelineEntry('part', job.status, job.status, '', { sku: item!.sku, quantity }),
      );
      return HttpResponse.json(partView(part), { status: 201 });
    }),
  ),
  post(
    '/api/v1/service-jobs/:id/parts/:part_id/return/',
    svcWrite('services.manage', async ({ params, request }) => {
      const job = jobOf(params.id);
      const part =
        job &&
        byId(
          mockStore.services.parts.filter((p) => p.job_id === job.id),
          params.part_id,
        );
      if (!job || !part) return notFound();
      const b = await readJson(request);
      const quantity = Number(b.quantity);
      if (!Number.isInteger(quantity) || quantity < 1)
        return invalid([
          { field: 'quantity', message: 'Quantity must be a whole number, 1 or more.' },
        ]);
      if (job.status === 'collected') return err(409, 'job_closed', 'This job is closed.');
      if (part.written_off) return err(409, 'part_written_off', 'This part was written off.');
      if (quantity > part.outstanding_quantity)
        return err(
          409,
          'return_exceeds_issue',
          `Only ${part.outstanding_quantity} is still on the job.`,
        );
      const row = mockStore.stock.find(
        (s) => s.location_id === part.location_id && s.item_id === part.item_id,
      );
      if (row) {
        row.on_hand += quantity;
        row.available += quantity;
      }
      part.returned_quantity += quantity;
      part.returns.push({
        id: part.returns.length + 1,
        quantity,
        reason: text(b.reason, '').trim(),
        returned_by_name: me().user.full_name,
        returned_at: new Date().toISOString(),
      });
      partLine(part);
      return HttpResponse.json(partView(part));
    }),
  ),
  post(
    '/api/v1/service-jobs/:id/parts/:part_id/write-off/',
    svcWrite('services.manage', async ({ params, request }) => {
      const job = jobOf(params.id);
      const part =
        job &&
        byId(
          mockStore.services.parts.filter((p) => p.job_id === job.id),
          params.part_id,
        );
      if (!job || !part) return notFound();
      if (mockSession.role === 'front_staff') return forbidden();
      const reason = text((await readJson(request)).reason, '').trim();
      if (!reason) return invalid([{ field: 'reason', message: 'Give a reason.' }]);
      if (part.outstanding_quantity === 0)
        return err(409, 'nothing_to_write_off', 'Nothing is left to write off.');
      part.written_off = true;
      part.written_off_reason = reason;
      partLine(part);
      return HttpResponse.json(partView(part));
    }),
  ),

  // The audit trail: needs the audit right as well (Front Staff 403).
  http.get(
    '/api/v1/service-jobs/:id/events/',
    svcRead(({ params, request }) => {
      const job = jobOf(params.id);
      if (!job) return notFound();
      if (!svcCan('activity.view')) return forbidden();
      const rows: S['ActivityEvent'][] = [...job.timeline].reverse().map((e) => ({
        id: e.id,
        occurred_at: e.created_at,
        user_id: null,
        user_login_id: e.actor_name,
        user_role: e.actor_role,
        branch_id: job.location_id,
        branch_name: job.location_name,
        location_id: job.location_id,
        location_name: job.location_name,
        action: e.kind === 'status' ? 'service_job_status_changed' : `service_job_${e.kind}`,
        target_type: 'service_job',
        target_ref: job.reference,
        is_self_approval: false,
      }));
      return paged(request, rows);
    }),
  ),

  // Customer payments ledger
  http.get(
    '/api/v1/service-jobs/:id/payments/',
    svcRead(async ({ params, request }) => {
      const job = jobOf(params.id);
      if (!job) return notFound();
      const body = (await paged(request, paymentsOf(job.id)).json()) as Record<string, unknown>;
      return HttpResponse.json({ ...body, summary: summaryOf(job) });
    }),
  ),
  post(
    '/api/v1/service-jobs/:id/payments/',
    svcWrite('services.manage', async ({ params, request }) => {
      const job = jobOf(params.id);
      if (!job) return notFound();
      const b = await readJson(request);
      const kind = b.kind as S['ServicePaymentKind'];
      const errors: S['Error']['errors'] = [];
      if (!['deposit', 'part_payment', 'final_payment', 'refund'].includes(kind))
        errors.push({ field: 'kind', message: 'Choose what kind of payment this is.' });
      if (!['cash', 'mobile_money', 'card'].includes(b.payment_method as string))
        errors.push({ field: 'payment_method', message: 'Choose a payment method.' });
      if (!moneyIn(b.amount))
        errors.push({ field: 'amount', message: 'Enter an amount above zero, with two decimals.' });
      const reason = text(b.reason, '').trim();
      if (kind === 'refund' && !reason)
        errors.push({ field: 'reason', message: 'Give a reason for the refund.' });
      if (errors.length) return invalid(errors);
      if (PAID_STOP.includes(job.status))
        return err(409, 'job_closed', 'This job takes no new money.');
      const amount = centsOf(b.amount as string);
      const paid = paidCents(job.id);
      const quotes = quotesOf(job.id).filter(
        (q) => q.state !== 'draft' && q.state !== 'superseded',
      );
      if (kind === 'refund') {
        const blocked = refundBlock(job);
        if (blocked) return blocked;
        if (amount > paid)
          return err(409, 'refund_exceeds_paid', 'A refund cannot be more than was paid.');
      } else if (kind === 'deposit') {
        if (quotes.length === 0) return err(409, 'no_quote', 'Issue a quote first.');
        if (paid + amount > centsOf(quotes[0].total))
          return err(409, 'overpayment', 'That would take the total paid above the quote.');
      } else {
        if (quotes.length === 0) return err(409, 'no_quote', 'Issue a quote first.');
        if (!quotes.some((q) => q.state === 'approved'))
          return err(409, 'quote_not_approved', 'The customer has not approved the quote.');
        if (paid + amount > centsOf(job.charge))
          return err(409, 'overpayment', 'That would take the total paid above the charge.');
        if (kind === 'final_payment' && amount !== centsOf(job.balance))
          return err(409, 'final_payment_not_balance', 'A final payment must equal the balance.');
      }
      const entry = {
        id: nextRef(mockStore.services.payments),
        job_id: job.id,
        receipt_number: receiptNumber(),
        kind,
        entry: kind === 'refund' ? ('refund' as const) : ('payment' as const),
        payment_method: b.payment_method as S['PaymentMethodCode'],
        amount: b.amount as string,
        signed_amount: moneyOf(kind === 'refund' ? -amount : amount),
        reference: text(b.reference, '').trim(),
        reason,
        received_by_name: me().user.full_name,
        received_at: new Date().toISOString(),
        reverses_receipt_number: null,
        reversed: false,
      };
      mockStore.services.payments.push(entry);
      syncMoney(job);
      return withSummary(entry, job);
    }),
  ),
  post(
    '/api/v1/service-jobs/:id/payments/:payment_id/reverse/',
    svcWrite('services.manage', async ({ params, request }) => {
      const job = jobOf(params.id);
      const orig = job && byId(paymentsOf(job.id), params.payment_id);
      if (!job || !orig) return notFound();
      const reason = text((await readJson(request)).reason, '').trim();
      if (!reason) return invalid([{ field: 'reason', message: 'Give a reason.' }]);
      const blocked = refundBlock(job);
      if (blocked) return blocked;
      if (orig.entry === 'reversal')
        return err(409, 'already_a_reversal', 'A reversal cannot be reversed.');
      if (orig.reversed) return err(409, 'already_reversed', 'This entry was already reversed.');
      const signed = -centsOf(orig.signed_amount);
      const after = paidCents(job.id) + signed;
      if (after < 0)
        return err(409, 'reversal_exceeds_paid', 'That would leave less than nothing paid.');
      const cap = centsOf(job.charge);
      if (signed > 0 && cap > 0 && after > cap)
        return err(409, 'overpayment', 'That would take the total paid above the charge.');
      orig.reversed = true;
      const entry = {
        ...orig,
        id: nextRef(mockStore.services.payments),
        receipt_number: receiptNumber(),
        entry: 'reversal' as const,
        signed_amount: moneyOf(signed),
        reason,
        received_by_name: me().user.full_name,
        received_at: new Date().toISOString(),
        reverses_receipt_number: orig.receipt_number,
        reversed: false,
      };
      mockStore.services.payments.push(entry);
      syncMoney(job);
      return withSummary(entry, job);
    }),
  ),
  http.get(
    '/api/v1/service-jobs/:id/payments/:payment_id/receipt/',
    svcRead(({ params }) => {
      const job = jobOf(params.id);
      const p = job && byId(paymentsOf(job.id), params.payment_id);
      return p ? pdf(`${p.receipt_number}.pdf`) : notFound();
    }),
  ),
  http.get(
    '/api/v1/service-jobs/:id/intake-receipt/',
    svcRead(({ params }) => {
      const job = jobOf(params.id);
      return job ? pdf(`${job.reference}-intake.pdf`) : notFound();
    }),
  ),
];

/** Live state from the publish state and the schedule, as the server derives it. */
const cmsLiveState = (b: S['CmsBlock']): S['CmsBlock']['live_state'] => {
  if (b.status === 'draft') return 'draft';
  const now = Date.now();
  if (b.starts_at && Date.parse(b.starts_at) > now) return 'scheduled';
  if (b.ends_at && Date.parse(b.ends_at) <= now) return 'expired';
  return 'live';
};
const cmsOut = (r: CmsRow): S['CmsBlock'] => {
  const { history: _history, ...b } = r;
  void _history;
  return { ...b, live_state: cmsLiveState(r) };
};
const cmsKinds = ['banner', 'slide', 'promo', 'announcement', 'collection', 'page'];
const cmsTextKeys = [
  'slug',
  'title',
  'subtitle',
  'body',
  'link_url',
  'button_label',
  'seo_title',
  'seo_description',
] as const;
const cmsMax: Record<string, number> = {
  slug: 60,
  title: 200,
  subtitle: 300,
  body: 20000,
  link_url: 300,
  button_label: 60,
  seo_title: 70,
  seo_description: 160,
};
/** The shape checks of the contract; the rules about what a published block needs are the server's, copied here only to answer like it. */
const cmsFieldErrors = (b: Record<string, unknown>) => {
  const errors: S['Error']['errors'] = [];
  for (const k of cmsTextKeys) {
    const v = b[k];
    if (v === undefined) continue;
    if (typeof v !== 'string') errors.push({ field: k, message: 'Enter text.' });
    else if (v.length > cmsMax[k])
      errors.push({ field: k, message: `Use at most ${cmsMax[k]} characters.` });
  }
  if (typeof b.link_url === 'string' && b.link_url && !/^(\/(?!\/)|https:\/\/)/.test(b.link_url))
    errors.push({
      field: 'link_url',
      message: 'Use a store path such as /laptops or an https address.',
    });
  if (
    b.position !== undefined &&
    !(Number.isInteger(b.position) && Number(b.position) >= 0 && Number(b.position) <= 10000)
  )
    errors.push({ field: 'position', message: 'Enter a whole number from 0 to 10000.' });
  if (
    b.item_ids !== undefined &&
    !(
      Array.isArray(b.item_ids) &&
      b.item_ids.length <= 24 &&
      b.item_ids.every((n) => Number.isInteger(n) && n >= 1)
    )
  )
    errors.push({ field: 'item_ids', message: 'A collection holds at most 24 items.' });
  return errors;
};
/** Mock rule [INFERRED]: a published block needs a title, and a banner or slide a picture. */
const cmsIncomplete = (r: S['CmsBlock']) =>
  !r.title.trim() || ((r.kind === 'banner' || r.kind === 'slide') && !r.image_url);
const cmsIncompleteAnswer = () =>
  err(409, 'content_incomplete', 'Add the missing content before this block goes live.');
const cmsRevise = (r: CmsRow, reason: string) => {
  r.version += 1;
  r.updated_at = new Date().toISOString();
  r.history.unshift({
    revision: {
      version: r.version,
      reason,
      actor_name: me().user.full_name,
      created_at: r.updated_at,
    },
    content: cmsContent(r),
  });
};
const cmsAllowed = () => me().permissions.includes('shop.content.manage');
const cmsRead = (fn: (info: Parameters<Resolver>[0], r: CmsRow) => Response | Promise<Response>) =>
  authed((info) => {
    if (!cmsAllowed()) return forbidden();
    const r = mockStore.cms.blocks.find((x) => x.id === Number(info.params.id));
    return r ? fn(info, r) : notFound();
  });
const cmsWrite = (fn: (info: Parameters<Resolver>[0], r: CmsRow) => Response | Promise<Response>) =>
  writeAuthed((info) => {
    if (!cmsAllowed()) return forbidden();
    const r = mockStore.cms.blocks.find((x) => x.id === Number(info.params.id));
    return r ? fn(info, r) : notFound();
  });
const cmsMaxBytes = 5 * 1024 * 1024;

const cmsHandlers: RequestHandler[] = [
  http.get(
    '/api/v1/cms/blocks/',
    authed(({ request }) => {
      if (!cmsAllowed()) return forbidden();
      const p = new URL(request.url).searchParams;
      const rows = mockStore.cms.blocks
        .map(cmsOut)
        .filter(
          (b) =>
            (!p.get('kind') || b.kind === p.get('kind')) &&
            (!p.get('status') || b.status === p.get('status')) &&
            (!p.get('live_state') || b.live_state === p.get('live_state')),
        )
        .sort((a, b) => a.position - b.position || a.id - b.id);
      return paged(request, rows);
    }),
  ),
  post(
    '/api/v1/cms/blocks/',
    writeAuthed(async ({ request }) => {
      if (!cmsAllowed()) return forbidden();
      const b = await readJson(request);
      const errors = cmsFieldErrors(b);
      if (typeof b.kind !== 'string' || !cmsKinds.includes(b.kind))
        errors.push({ field: 'kind', message: 'Choose what kind of block this is.' });
      const slug = text(b.slug, '').trim();
      if ((b.kind === 'page' || b.kind === 'collection') && !slug)
        errors.push({
          field: 'slug',
          message: 'A page or collection needs an address name (slug).',
        });
      if (errors.length) return invalid(errors);
      if (slug && mockStore.cms.blocks.some((x) => x.kind === b.kind && x.slug === slug))
        return err(409, 'conflict', 'Another block of this kind already uses this slug.');
      const row = cmsRow({
        ...(b as Partial<S['CmsBlock']>),
        id: ++mockStore.cms.counter,
        kind: b.kind as S['CmsKind'],
        slug,
        updated_at: new Date().toISOString(),
      });
      mockStore.cms.blocks.push(row);
      return HttpResponse.json(cmsOut(row), { status: 201 });
    }),
  ),
  http.get(
    '/api/v1/cms/blocks/:id/',
    cmsRead((_i, r) => HttpResponse.json(cmsOut(r))),
  ),
  patch(
    '/api/v1/cms/blocks/:id/',
    cmsWrite(async ({ request }, r) => {
      const b = await readJson(request);
      if (!Number.isInteger(b.version))
        return invalid([{ field: 'version', message: 'Send the version you edited.' }]);
      const errors = cmsFieldErrors(b);
      if (errors.length) return invalid(errors);
      if (b.version !== r.version)
        return err(
          409,
          'version_conflict',
          'Someone else changed this block. Load the latest version and try again.',
        );
      const slug = typeof b.slug === 'string' ? b.slug.trim() : undefined;
      if (
        slug &&
        mockStore.cms.blocks.some((x) => x.id !== r.id && x.kind === r.kind && x.slug === slug)
      )
        return err(409, 'conflict', 'Another block of this kind already uses this slug.');
      const next = {
        ...r,
        ...(b as Partial<S['CmsBlock']>),
        version: r.version,
        ...(slug !== undefined && { slug }),
      };
      if (r.status === 'published' && cmsIncomplete(next)) return cmsIncompleteAnswer();
      Object.assign(r, next);
      cmsRevise(r, 'Edited');
      return HttpResponse.json(cmsOut(r));
    }),
  ),
  post(
    '/api/v1/cms/blocks/:id/publish/',
    cmsWrite(async ({ request }, r) => {
      const b = await readJson(request);
      const errors: S['Error']['errors'] = [];
      for (const k of ['starts_at', 'ends_at'])
        if (b[k] != null && Number.isNaN(Date.parse(String(b[k]))))
          errors.push({ field: k, message: 'Enter a date and time.' });
      if (
        b.starts_at &&
        b.ends_at &&
        Date.parse(String(b.ends_at)) <= Date.parse(String(b.starts_at))
      )
        errors.push({ field: 'ends_at', message: 'The end must be after the start.' });
      if (errors.length) return invalid(errors);
      if (cmsIncomplete(r)) return cmsIncompleteAnswer();
      r.status = 'published';
      r.starts_at = typeof b.starts_at === 'string' ? b.starts_at : null;
      r.ends_at = typeof b.ends_at === 'string' ? b.ends_at : null;
      r.updated_at = new Date().toISOString();
      return HttpResponse.json(cmsOut(r));
    }),
  ),
  post(
    '/api/v1/cms/blocks/:id/unpublish/',
    cmsWrite((_i, r) => {
      r.status = 'draft';
      r.updated_at = new Date().toISOString();
      return HttpResponse.json(cmsOut(r));
    }),
  ),
  post(
    '/api/v1/cms/blocks/:id/image/',
    cmsWrite(async ({ request }, r) => {
      // The multipart body is read as text. jsdom's FormData cannot be read back in unit tests (reading aborts the request):
      // there the checks that need the body are skipped (the screen checks the file and the alt text before it sends; the e2e spec runs in a real browser).
      let raw: string | undefined;
      if (!globalThis.navigator?.userAgent.includes('jsdom')) {
        try {
          raw = await request.text();
        } catch {
          raw = undefined;
        }
      }
      const part = (name: string) =>
        raw?.split(/--[^\r\n]+/).find((x) => x.includes(`name="${name}"`));
      const alt =
        raw === undefined
          ? 'Picture'
          : (part('alt_text')?.split(/\r?\n\r?\n/)[1] ?? '').replace(/\r?\n$/, '').trim();
      const image = part('image');
      const file =
        raw === undefined
          ? { type: 'image/png', size: 0 }
          : image
            ? {
                type: /Content-Type:\s*([^\r\n]+)/i.exec(image)?.[1]?.trim() ?? '',
                size: raw.length,
              }
            : undefined;
      const errors: S['Error']['errors'] = [];
      if (!file) errors.push({ field: 'image', message: 'Choose a picture.' });
      else if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type))
        errors.push({ field: 'image', message: 'Use a JPEG, PNG or WebP picture.' });
      if (!alt)
        errors.push({
          field: 'alt_text',
          message: 'Describe the picture for people who cannot see it.',
        });
      else if (alt.length > 200)
        errors.push({ field: 'alt_text', message: 'Use at most 200 characters.' });
      if (errors.length) return invalid(errors);
      if (file!.size > cmsMaxBytes) return err(413, 'file_too_large', 'This picture is over 5 MB.');
      r.image_url = `/media/cms/mock-${r.id}-${r.version + 1}.png`;
      r.alt_text = alt;
      cmsRevise(r, 'Picture changed');
      return HttpResponse.json(cmsOut(r));
    }),
  ),
  patch(
    '/api/v1/cms/blocks/:id/image/',
    cmsWrite(async ({ request }, r) => {
      const alt = text((await readJson(request)).alt_text, '').trim();
      if (!alt) return invalid([{ field: 'alt_text', message: 'Alt text cannot be blank.' }]);
      if (alt.length > 200)
        return invalid([{ field: 'alt_text', message: 'Use at most 200 characters.' }]);
      if (!r.image_url) return err(409, 'conflict', 'There is no picture to describe.');
      r.alt_text = alt;
      cmsRevise(r, 'Alt text changed');
      return HttpResponse.json(cmsOut(r));
    }),
  ),
  http.delete(
    '/api/v1/cms/blocks/:id/image/',
    cmsWrite((_i, r) => {
      if (!r.image_url) return err(409, 'conflict', 'There is no picture to remove.');
      if (r.status === 'published' && (r.kind === 'banner' || r.kind === 'slide'))
        return cmsIncompleteAnswer();
      r.image_url = null;
      r.alt_text = '';
      cmsRevise(r, 'Picture removed');
      return HttpResponse.json(cmsOut(r));
    }),
  ),
  post(
    '/api/v1/cms/blocks/:id/rollback/',
    cmsWrite(async ({ request }, r) => {
      const b = await readJson(request).catch(() => ({}) as Record<string, unknown>);
      const target = Number.isInteger(b.version) ? Number(b.version) : r.version - 1;
      const found = r.history.find((h) => h.revision.version === target);
      if (!found || target >= r.version)
        return err(409, 'conflict', 'There is no earlier version to go back to.');
      Object.assign(r, found.content);
      cmsRevise(r, `Rolled back to version ${target}`);
      return HttpResponse.json(cmsOut(r));
    }),
  ),
  post(
    '/api/v1/cms/blocks/:id/preview-link/',
    cmsWrite((_i, r) => {
      const token = `mock-preview-${r.id}-${Date.now().toString(36)}`;
      return HttpResponse.json(
        {
          token,
          expires_at: new Date(Date.now() + 24 * 3600 * 1000).toISOString(),
        } satisfies S['CmsPreviewLink'],
        { status: 201 },
      );
    }),
  ),
  http.get(
    '/api/v1/cms/blocks/:id/revisions/',
    cmsRead(({ request }, r) =>
      paged(
        request,
        r.history.map((h) => h.revision),
      ),
    ),
  ),
];

/** Online catalogue and API keys (contract 1.20.0, FST6.1). Mock rules follow the contract text; the server decides in real mode. */
const catalogueAllowed = () => me().permissions.includes('shop.catalogue.publish');
const keysAllowed = () => me().permissions.includes('shop.settings.manage');
const slugOf = (name: string) =>
  name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80);
const onlineOut = (item: S['ItemWithCost']): S['OnlineItem'] => {
  const o = mockStore.shop.online[item.id] ?? {};
  const published = o.published ?? item.show_on_website;
  return {
    id: item.id,
    sku: item.sku,
    name: item.display_name || item.name,
    category_id: item.category_id,
    status: item.status,
    published,
    featured: o.featured ?? false,
    best_seller: o.best_seller ?? false,
    new_arrival: o.new_arrival ?? false,
    featured_order: o.featured_order ?? 0,
    best_seller_order: o.best_seller_order ?? 0,
    new_arrival_order: o.new_arrival_order ?? 0,
    slug: o.slug ?? (published ? slugOf(item.display_name || item.name) : ''),
    seo_title: o.seo_title ?? '',
    seo_description: o.seo_description ?? '',
    max_price: item.max_price ?? null,
    publishable: item.status === 'active' && item.max_price != null,
    published_at: published ? (o.published_at ?? d.t) : null,
  };
};
const refusedOnline = [
  'max_price',
  'min_price',
  'price',
  'cost',
  'quantity',
  'on_hand',
  'stock',
  'sku',
  'name',
];
const onlineHandlers: RequestHandler[] = [
  http.get(
    '/api/v1/online-items/',
    authed(({ request }) => {
      if (!catalogueAllowed()) return forbidden();
      const p = new URL(request.url).searchParams;
      const q = (p.get('q') ?? '').trim().toLowerCase();
      const rows = mockStore.items
        .map(onlineOut)
        .filter(
          (r) =>
            (!p.get('published') || String(r.published) === p.get('published')) &&
            (!q || `${r.name} ${r.sku} ${r.slug}`.toLowerCase().includes(q)),
        );
      return paged(request, rows);
    }),
  ),
  http.get(
    '/api/v1/online-items/:id/',
    authed(({ params }) => {
      if (!catalogueAllowed()) return forbidden();
      const item = byId(mockStore.items, params.id);
      return item ? HttpResponse.json(onlineOut(item)) : notFound();
    }),
  ),
  patch(
    '/api/v1/online-items/:id/',
    writeAuthed(async ({ request, params }) => {
      if (!catalogueAllowed()) return forbidden();
      const item = byId(mockStore.items, params.id);
      if (!item) return notFound();
      const b = await readJson(request);
      const bad = refusedOnline.filter((k) => k in b);
      if (bad.length)
        return invalid(bad.map((field) => ({ field, message: 'This cannot be changed here.' })));
      const errors: S['Error']['errors'] = [];
      if (typeof b.seo_title === 'string' && b.seo_title.length > 70)
        errors.push({ field: 'seo_title', message: 'Use 70 characters or fewer.' });
      if (typeof b.seo_description === 'string' && b.seo_description.length > 160)
        errors.push({ field: 'seo_description', message: 'Use 160 characters or fewer.' });
      if (
        b.slug !== undefined &&
        (typeof b.slug !== 'string' ||
          b.slug.length > 80 ||
          !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(b.slug) ||
          !/[a-z]/.test(b.slug))
      )
        errors.push({
          field: 'slug',
          message: 'Use lower-case letters, digits and single dashes, with at least one letter.',
        });
      if (errors.length) return invalid(errors);
      const before = onlineOut(item);
      if (typeof b.slug === 'string' && b.slug !== before.slug) {
        const taken = mockStore.items.some((x) => x.id !== item.id && onlineOut(x).slug === b.slug);
        if (taken)
          return err(409, 'conflict', 'This slug is already taken by another item.', [
            { field: 'slug', message: 'This slug is already taken by another item.' },
          ]);
      }
      if (b.published === true && !before.published && !before.publishable)
        return err(
          409,
          'item_not_publishable',
          'Only an Active item with a price can be published.',
        );
      const next = { ...(mockStore.shop.online[item.id] ?? {}) } as Record<string, unknown>;
      for (const k of [
        'published',
        'featured',
        'best_seller',
        'new_arrival',
        'featured_order',
        'best_seller_order',
        'new_arrival_order',
        'slug',
        'seo_title',
        'seo_description',
      ])
        if (k in b) next[k] = b[k];
      if (b.published === true && !before.published) {
        next.published_at = new Date().toISOString();
        if (!before.slug) next.slug ??= slugOf(item.display_name || item.name);
        saveItem({ ...item, show_on_website: true });
      }
      if (b.published === false) saveItem({ ...item, show_on_website: false });
      mockStore.shop.online[item.id] = next as Partial<S['OnlineItem']>;
      return HttpResponse.json(onlineOut(byId(mockStore.items, item.id)!));
    }),
  ),
  http.get(
    '/api/v1/api-keys/',
    authed(({ request }) => {
      if (!keysAllowed()) return forbidden();
      return paged(request, [...mockStore.shop.keys].reverse());
    }),
  ),
  post(
    '/api/v1/api-keys/',
    writeAuthed(async ({ request }) => {
      if (!keysAllowed()) return forbidden();
      const b = await readJson(request);
      const name = text(b.name, '').trim();
      const rate = text(b.rate_limit, '').trim();
      const errors: S['Error']['errors'] = [];
      if (!name || name.length > 80)
        errors.push({ field: 'name', message: 'Give the key a name of 1 to 80 characters.' });
      if (rate && !/^\d+\/(sec|min|hour|day)$/.test(rate))
        errors.push({
          field: 'rate_limit',
          message: 'Use the form 600/min (sec, min, hour or day).',
        });
      if (errors.length) return invalid(errors);
      const n = ++mockStore.shop.keyCounter;
      const made: S['ApiKey'] = {
        id: n,
        name,
        prefix: `p4l_live_${String(n).padStart(2, '0')}`,
        rate_limit: rate,
        created_at: new Date().toISOString(),
        last_used_at: null,
        revoked_at: null,
      };
      mockStore.shop.keys.push(made);
      return HttpResponse.json(
        { ...made, key: `${made.prefix}_MOCK-SECRET-SHOWN-ONCE-${n}` } satisfies S['ApiKeyCreated'],
        { status: 201 },
      );
    }),
  ),
  post(
    '/api/v1/api-keys/:id/revoke/',
    writeAuthed(({ params }) => {
      if (!keysAllowed()) return forbidden();
      const row = byId(mockStore.shop.keys, params.id);
      if (!row) return notFound();
      if (row.revoked_at) return err(409, 'conflict', 'This key is already revoked.');
      row.revoked_at = new Date().toISOString();
      return HttpResponse.json(row);
    }),
  ),
];

export const handlers: RequestHandler[] = [
  ...serviceHandlers,
  ...serviceJobDetailHandlers,
  ...cmsHandlers,
  ...onlineHandlers,
  // ---- Contract 0.11.0 additions: assignments list, minimum prices, public catalogue, receipts, reports,
  // reconciliation and the warehouse summary. ----
  http.get(
    '/api/v1/assignments/',
    authed(({ request }) => {
      if (mockSession.role === 'front_staff') return forbidden();
      const p = new URL(request.url).searchParams;
      const ownBranch = mockSession.role === 'branch_admin' ? me().working_branch?.id : undefined;
      if (p.get('branch_id') && ownBranch !== undefined && Number(p.get('branch_id')) !== ownBranch)
        return err(403, 'wrong_branch', 'You can only see your own branch.');
      const word = (s: S['Dispatch']['status']) =>
        s === 'in_transit' ? 'pending' : s === 'rejected' ? 'rejected' : 'approved';
      const rows = mockStore.dispatches
        .filter((x) => x.origin.kind === 'warehouse' && x.destination.kind === 'branch')
        .filter((x) => ownBranch === undefined || x.destination.id === ownBranch)
        .filter((x) => !p.get('branch_id') || x.destination.id === Number(p.get('branch_id')))
        .filter((x) => !p.get('warehouse_id') || x.origin.id === Number(p.get('warehouse_id')))
        .filter((x) => !p.get('status') || word(x.status) === p.get('status'))
        .reverse()
        .map((x): S['Assignment'] => ({
          id: x.id,
          reference: x.reference,
          warehouse: x.origin,
          branch: x.destination,
          status: word(x.status),
          partial: x.status === 'partially_received',
          returned_to_unassigned: x.status === 'rejected',
          assigned_by: x.dispatched_by,
          assigned_at: x.dispatched_at,
          decided_by: x.received_by ?? null,
          decided_at: x.received_at ?? null,
          decision_note: x.receive_note ?? null,
          lines: x.lines.map((l) => ({
            id: l.id,
            item_id: l.item_id,
            sku: l.sku,
            item_name: l.item_name,
            quantity: l.qty_sent,
            quantity_accepted: l.qty_accepted ?? null,
            quantity_rejected: l.qty_rejected ?? null,
          })),
        }));
      return paged(request, rows);
    }),
  ),
  http.get(
    '/api/v1/items/missing-minimum/',
    authed(({ request }) => {
      if (!me().permissions.includes('prices.manage')) return forbidden();
      const p = new URL(request.url).searchParams;
      const q = (p.get('q') ?? '').toLowerCase();
      const rows = mockStore.items
        .filter((i) => i.status !== 'discontinued' && (!i.max_price || !i.min_price))
        .filter((i) => !p.get('category_id') || i.category_id === Number(p.get('category_id')))
        .filter((i) => !q || i.name.toLowerCase().includes(q) || i.sku.toLowerCase().includes(q))
        .map((i): S['MissingMinimum'] => ({
          id: i.id,
          sku: i.sku,
          name: i.name,
          category_id: i.category_id,
          status: i.status,
          max_price: i.max_price ?? null,
          problem: i.max_price ? 'No minimum price is set.' : 'No price is set.',
        }));
      return paged(request, rows);
    }),
  ),
  post(
    '/api/v1/items/bulk-minimum/',
    writeAuthed(async ({ request }) => {
      if (!me().permissions.includes('prices.manage')) return forbidden();
      const b = await readJson(request);
      const lines = (Array.isArray(b.lines) ? b.lines : []) as Record<string, unknown>[];
      if (lines.length === 0)
        return invalid([{ field: 'lines', message: 'Add at least one item.' }]);
      const errors: S['Error']['errors'] = [];
      const result: S['BulkMinimumResult']['items'] = [];
      lines.forEach((l, i) => {
        const item = mockStore.items.find((x) => x.id === l.item_id);
        const min = l.min_price;
        if (!item)
          return void errors.push({ field: `lines.${i}.item_id`, message: 'No such item.' });
        if (typeof min !== 'string' || !moneyText.test(min) || Number(min) <= 0)
          return void errors.push({
            field: `lines.${i}.min_price`,
            message: 'Enter a price above 0 with 2 decimals, such as 1250.00.',
          });
        if (!item.max_price)
          return void errors.push({
            field: `lines.${i}.item_id`,
            message: 'Set the maximum price first.',
          });
        if (Number(min) > Number(item.max_price))
          return void errors.push({
            field: `lines.${i}.min_price`,
            message: 'The minimum cannot be above the maximum.',
          });
        result.push({
          item_id: item.id,
          sku: item.sku,
          old_min_price: item.min_price ?? null,
          min_price: min,
        });
      });
      if (errors.length) return invalid(errors);
      for (const r of result) {
        const item = mockStore.items.find((x) => x.id === r.item_id)!;
        item.min_price = r.min_price;
        item.needs_minimum = false;
      }
      return HttpResponse.json({
        requested: lines.length,
        changed: result.filter((r) => r.old_min_price !== r.min_price).length,
        items: result,
      } satisfies S['BulkMinimumResult']);
    }),
  ),
  // The public catalogue has no login: only Active, website items with a price, maximum price only.
  http.get('/api/v1/public/items/', ({ request }) => {
    const p = new URL(request.url).searchParams;
    const q = (p.get('q') ?? '').toLowerCase();
    const inStock = (id: number) =>
      mockStore.stock.some(
        (r) =>
          r.item_id === id &&
          r.available > 0 &&
          (!p.get('branch_id') || r.location_id === Number(p.get('branch_id'))),
      );
    const rows = mockStore.items
      .filter((i) => i.status === 'active' && i.show_on_website && i.max_price)
      .filter((i) => !p.get('category_id') || i.category_id === Number(p.get('category_id')))
      .filter((i) => !q || i.name.toLowerCase().includes(q) || i.sku.toLowerCase().includes(q))
      .filter((i) => !p.get('in_stock') || inStock(i.id) === (p.get('in_stock') === 'true'))
      .filter((i) =>
        [...p.entries()].every(([k, v]) => {
          const m = /^attr\[([^\]]+)\]$/.exec(k);
          return !m || String(i.dynamic_attributes[m[1]]) === v;
        }),
      )
      .map((i): S['PublicItem'] => ({
        id: i.id,
        sku: i.sku,
        name: i.name,
        category: { id: i.category_id, name: categoryOf(i.category_id)?.name ?? '' },
        attributes: i.dynamic_attributes,
        image_url: i.image_url ?? null,
        image_urls: i.image_url ? [i.image_url] : [],
        in_stock: inStock(i.id),
        availability: inStock(i.id) ? 'in_stock' : 'out_of_stock',
        featured: false,
        best_seller: false,
        new_arrival: false,
        slug: mockStore.shop.online[i.id]?.slug ?? '',
        max_price: i.max_price as string,
      }));
    return paged(request, rows);
  }),
  http.get(
    '/api/v1/sales/:id/receipts/',
    authed(({ params }) => {
      if (!['super_admin', 'branch_admin', 'front_staff'].includes(mockSession.role))
        return forbidden();
      const own = ownBranchId();
      const sale = mockStore.sales.find(
        (s) => s.id === Number(params.id) && (own === undefined || s.location.id === own),
      );
      if (!sale) return notFound();
      const snapshot = (kind: S['ReceiptKind']) => ({
        kind,
        shop: 'Payless4Laptops',
        branch: sale.location.name,
        sale_reference: sale.reference,
        sold_at: sale.sold_at,
        staff: sale.staff,
        // The backend adds the seller's name next to the login id (B14.13 follow-up); the screen shows "Name (login id)".
        staff_name: d.users.find((u) => u.login_id === sale.staff)?.full_name ?? null,
        customer: sale.customer
          ? { name: sale.customer.name, phone: sale.customer.phone, email: sale.customer.email }
          : null,
        payment_method: sale.payment_method,
        lines: sale.lines.map((l) => ({
          sku: l.sku,
          item_name: l.item_name,
          category:
            categoryOf(mockStore.items.find((i) => i.id === l.item_id)?.category_id ?? 0)?.name ??
            '',
          attributes: mockStore.items.find((i) => i.id === l.item_id)?.dynamic_attributes ?? {},
          quantity: l.quantity,
          unit_price: l.unit_price,
          line_total: l.line_total,
        })),
        total: sale.total,
        ...(kind === 'credit_note' && { original_receipt: sale.receipt_number }),
      });
      const out: S['Receipt'][] = [];
      if (sale.receipt_number)
        out.push({
          number: sale.receipt_number,
          kind: 'receipt',
          issued_at: sale.sold_at,
          snapshot: snapshot('receipt'),
        });
      if (sale.credit_note_number)
        out.push({
          number: sale.credit_note_number,
          kind: 'credit_note',
          issued_at: sale.cancellation?.cancelled_at ?? sale.sold_at,
          snapshot: snapshot('credit_note'),
        });
      return HttpResponse.json(out);
    }),
  ),
  http.get(
    '/api/v1/receipts/:number/pdf/',
    authed(({ params }) => {
      if (!['super_admin', 'branch_admin', 'front_staff'].includes(mockSession.role))
        return forbidden();
      const own = ownBranchId();
      const sale = mockStore.sales.find(
        (s) =>
          (s.receipt_number === params.number || s.credit_note_number === params.number) &&
          (own === undefined || s.location.id === own),
      );
      if (!sale) return notFound();
      return new Response('%PDF-1.4\n%mock receipt\n', {
        headers: {
          'Content-Type': 'application/pdf',
          'Content-Disposition': `attachment; filename="${String(params.number)}.pdf"`,
          'Cache-Control': 'no-store',
        },
      });
    }),
  ),
  http.get(
    '/api/v1/reports/sales/',
    authed(({ request }) => {
      if (!me().permissions.includes('reports.sales')) return forbidden();
      const p = new URL(request.url).searchParams;
      const from = p.get('date_from');
      const to = p.get('date_to');
      if (!from || !to)
        return invalid([
          ...(from ? [] : [{ field: 'date_from', message: 'This field is required.' }]),
          ...(to ? [] : [{ field: 'date_to', message: 'This field is required.' }]),
        ]);
      const own = ownBranchId();
      if (p.get('branch') && own !== undefined && Number(p.get('branch')) !== own)
        return err(403, 'wrong_branch', 'You can only report on your own branch.');
      const mine = mockStore.sales.filter((s) => own === undefined || s.location.id === own);
      const done = mine.filter((s) => s.status === 'completed');
      const cents = (m: string) => Math.round(Number(m) * 100);
      const money = (c: number) => (c / 100).toFixed(2);
      const net = done.reduce((n, s) => n + cents(s.total), 0);
      const cancelled = mine.filter((s) => s.status === 'cancelled');
      const exportAs = p.get('export');
      if (exportAs)
        return new Response('report\n', {
          headers: {
            'Content-Type':
              exportAs === 'pdf'
                ? 'application/pdf'
                : exportAs === 'csv'
                  ? 'text/csv'
                  : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
            'Content-Disposition': `attachment; filename="sales-report.${exportAs}"`,
          },
        });
      return HttpResponse.json({
        report: 'sales',
        title: 'Sales report',
        generated_at: d.t,
        filters: { Period: `${from} to ${to}` },
        summary: {
          sales_count: done.length,
          units: done.reduce((n, s) => n + s.lines.reduce((u, l) => u + l.quantity, 0), 0),
          list_total: money(net),
          discount_total: '0.00',
          net_total: money(net),
          cancelled_count: cancelled.length,
          cancelled_total: money(cancelled.reduce((n, s) => n + cents(s.total), 0)),
        },
        sections: {
          by_branch: [...new Set(done.map((s) => s.location.name))].map((name) => ({
            branch: name,
            net_total: money(
              done.filter((s) => s.location.name === name).reduce((n, s) => n + cents(s.total), 0),
            ),
          })),
        },
      } satisfies S['ReportDocument']);
    }),
  ),
  http.get(
    '/api/v1/reports/stock/',
    authed(({ request }) => {
      if (!me().permissions.includes('reports.stock')) return forbidden();
      const p = new URL(request.url).searchParams;
      if (!p.get('date_from') || !p.get('date_to'))
        return invalid([{ field: 'date_from', message: 'Choose the period.' }]);
      const own = ownBranchId();
      const rows = mockStore.stock.filter((r) => own === undefined || r.location_id === own);
      const exportAs = p.get('export');
      if (exportAs)
        return new Response('report\n', {
          headers: {
            'Content-Type':
              exportAs === 'pdf'
                ? 'application/pdf'
                : exportAs === 'csv'
                  ? 'text/csv'
                  : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
            'Content-Disposition': `attachment; filename="stock-report.${exportAs}"`,
          },
        });
      const sum = (k: 'on_hand' | 'reserved' | 'available' | 'quarantined') =>
        rows.reduce((n, r) => n + r[k], 0);
      return HttpResponse.json({
        report: 'stock',
        title: 'Stock report',
        generated_at: d.t,
        filters: { Period: `${p.get('date_from')} to ${p.get('date_to')}` },
        summary: {
          stock_rows: rows.length,
          on_hand: sum('on_hand'),
          reserved: sum('reserved'),
          available: sum('available'),
          quarantined: sum('quarantined'),
          low_rows: rows.filter((r) => r.low_stock).length,
          zero_rows: rows.filter((r) => r.on_hand === 0).length,
        },
        sections: {
          levels: rows.map((r) => ({
            location: r.location_name,
            sku: r.sku,
            item: r.item_name,
            on_hand: r.on_hand,
            reserved: r.reserved,
            available: r.available,
            low: r.low_stock,
            zero: r.on_hand === 0,
          })),
        },
      } satisfies S['ReportDocument']);
    }),
  ),
  http.get(
    '/api/v1/stock/branch-reconciliation/',
    authed(({ request }) => {
      if (mockSession.role === 'front_staff') return forbidden();
      const p = new URL(request.url).searchParams;
      const own = mockSession.role === 'branch_admin' ? me().working_branch?.id : undefined;
      if (p.get('branch_id') && own !== undefined && Number(p.get('branch_id')) !== own)
        return err(403, 'wrong_branch', 'You can only see your own branch.');
      const q = (p.get('q') ?? '').toLowerCase();
      const branchIds = new Set(
        mockStore.branches.filter((b) => b.kind === 'branch').map((b) => b.id),
      );
      const rows = mockStore.stock
        .filter((r) => branchIds.has(r.location_id))
        .filter((r) => own === undefined || r.location_id === own)
        .filter((r) => !p.get('branch_id') || r.location_id === Number(p.get('branch_id')))
        .filter(
          (r) => !q || r.item_name.toLowerCase().includes(q) || r.sku.toLowerCase().includes(q),
        )
        .map((r): S['ReconciliationRow'] => {
          const received = mockStore.dispatches
            .filter((x) => x.destination.id === r.location_id && x.origin.kind === 'warehouse')
            .flatMap((x) => x.lines)
            .filter((l) => l.item_id === r.item_id)
            .reduce((n, l) => n + (l.qty_accepted ?? 0), 0);
          const credits = mockStore.sales
            .filter((s) => s.location.id === r.location_id && s.status === 'cancelled')
            .flatMap((s) => s.lines)
            .filter((l) => l.item_id === r.item_id)
            .reduce((n, l) => n + l.quantity, 0);
          const opening = Math.max(r.on_hand - received - credits, 0);
          return {
            branch_id: r.location_id,
            branch_name: r.location_name,
            item_id: r.item_id,
            sku: r.sku,
            item_name: r.item_name,
            on_hand: r.on_hand,
            opening_balance: opening,
            cancel_credits: credits,
            received_from_warehouses: received,
            without_warehouse_source: opening + credits,
            flags: [
              ...(opening > 0 ? (['opening_balance'] as const) : []),
              ...(credits > 0 ? (['cancel_credit'] as const) : []),
            ],
          };
        });
      return paged(request, rows);
    }),
  ),
  http.get(
    '/api/v1/warehouse/summary/',
    authed(({ request }) => {
      if (!me().permissions.includes('warehouse.view')) return forbidden();
      const p = new URL(request.url).searchParams;
      const q = (p.get('q') ?? '').toLowerCase();
      const ownBranch = mockSession.role === 'branch_admin' ? me().working_branch?.id : undefined;
      const warehouses = mockStore.branches.filter(
        (b) =>
          b.kind === 'warehouse' &&
          (!p.get('warehouse_id') || b.id === Number(p.get('warehouse_id'))),
      );
      const whIds = new Set(warehouses.map((w) => w.id));
      const attrFilters = [...p.entries()].flatMap(([k, v]) => {
        const m = /^attr\[([^\]]+)\]$/.exec(k);
        return m ? [[m[1], v] as const] : [];
      });
      const rows = mockStore.items
        .filter((i) => i.status !== 'discontinued')
        .filter((i) => !p.get('status') || i.status === p.get('status'))
        .filter((i) => !p.get('category_id') || i.category_id === Number(p.get('category_id')))
        .filter(
          (i) =>
            !q ||
            i.name.toLowerCase().includes(q) ||
            i.sku.toLowerCase().includes(q) ||
            Object.values(i.dynamic_attributes).some((v) => String(v).toLowerCase().includes(q)),
        )
        .filter((i) => attrFilters.every(([k, v]) => String(i.dynamic_attributes[k]) === v))
        .map((i): S['WarehouseSummaryRow'] | null => {
          const held = mockStore.stock.filter(
            (r) => r.item_id === i.id && whIds.has(r.location_id),
          );
          const branches = mockStore.stock.filter(
            (r) => r.item_id === i.id && !whIds.has(r.location_id),
          );
          const onHand = held.reduce((n, r) => n + r.on_hand, 0);
          const unassigned = held.reduce((n, r) => n + r.available, 0);
          const inTransit = held.reduce((n, r) => n + r.reserved, 0);
          const assigned = branches.reduce((n, r) => n + r.on_hand, 0);
          const hidden = ownBranch !== undefined;
          const visible = branches.filter(
            (r) => ownBranch === undefined || r.location_id === ownBranch,
          );
          const low = held.some((r) => r.low_stock);
          const zero = onHand === 0;
          if (p.get('flag') === 'low' && !low) return null;
          if (p.get('flag') === 'zero' && !zero) return null;
          const cat = categoryOf(i.category_id);
          return {
            item_id: i.id,
            sku: i.sku,
            name: i.name,
            category_id: i.category_id,
            status: i.status,
            total: hidden ? null : onHand + assigned,
            unassigned: hidden ? null : unassigned,
            on_hold: hidden ? null : 0,
            in_transit: hidden ? 0 : inTransit,
            assigned: visible.reduce((n, r) => n + r.on_hand, 0),
            assignments: visible.map((r) => ({
              branch_id: r.location_id,
              branch_name: r.location_name,
              quantity: r.on_hand,
              available: r.available,
              in_transit: r.reserved,
            })),
            list_columns: (cat?.attributes ?? [])
              .filter((a) => a.is_active && a.show_in_list)
              .map((a) => ({
                key: a.internal_key,
                name: a.name,
                data_type: a.data_type,
                unit: a.unit ?? '',
                value: i.dynamic_attributes[a.internal_key] ?? null,
              })),
            low_stock: low,
            zero_stock: zero,
          };
        })
        .filter((r): r is S['WarehouseSummaryRow'] => r !== null);
      return paged(request, rows);
    }),
  ),

  http.get('/health/', () => HttpResponse.json({ status: 'ok', database: 'ok' })),

  http.get('/api/v1/auth/csrf/', () => HttpResponse.json({ csrf_token: 'mock-csrf-token' })),
  post('/api/v1/auth/login/', async ({ request }) => {
    const b = await readJson(request);
    if (!b.login_id || !b.password) {
      return invalid([
        ...(b.login_id ? [] : [{ field: 'login_id', message: 'This field is required.' }]),
        ...(b.password ? [] : [{ field: 'password', message: 'This field is required.' }]),
      ]);
    }
    if (b.password === 'wrong') {
      return err(401, 'invalid_credentials', 'Login ID or password is not right.');
    }
    if (b.password === 'locked') {
      return err(429, 'rate_limited', 'Too many failed attempts.', [], { 'Retry-After': '900' });
    }
    const role = d.roleOfLogin(b.login_id);
    if (!role) {
      return err(403, 'forbidden', 'This role has no screens in this app yet.');
    }
    mockSession.loggedIn = true;
    mockSession.role = role;
    mockSession.loginId = typeof b.login_id === 'string' ? b.login_id : undefined;
    mockSession.mustChange = d.users.some(
      (u) => u.login_id === b.login_id && u.must_change_password,
    );
    return HttpResponse.json(me());
  }),
  post(
    '/api/v1/auth/logout/',
    loggedIn(() => {
      mockSession.loggedIn = false;
      mockSession.mustChange = false;
      return new HttpResponse(null, { status: 204 });
    }),
  ),
  http.get(
    '/api/v1/auth/me/',
    loggedIn(() => HttpResponse.json(me())),
  ),
  post(
    '/api/v1/auth/password/',
    loggedIn(async ({ request }) => {
      const b = await readJson(request);
      if (b.current_password === 'locked') {
        return err(429, 'rate_limited', 'Too many wrong passwords.', [], { 'Retry-After': '900' });
      }
      if (b.current_password === 'wrong') {
        return invalid([
          { field: 'current_password', message: 'Your current password is not right.' },
        ]);
      }
      if (typeof b.new_password !== 'string' || b.new_password.length < 10) {
        return invalid([{ field: 'new_password', message: 'Use at least 10 characters.' }]);
      }
      if (b.new_password === b.current_password) {
        return invalid([
          { field: 'new_password', message: 'Choose a password you have not used.' },
        ]);
      }
      mockSession.mustChange = false;
      return new HttpResponse(null, { status: 204 });
    }),
  ),

  http.get(
    '/api/v1/working-branch/',
    authed(() =>
      fixedLocation() ? forbidden() : HttpResponse.json({ working_branch: me().working_branch }),
    ),
  ),
  put(
    '/api/v1/working-branch/',
    writeAuthed(async ({ request }) => {
      if (fixedLocation()) return forbidden();
      const branch = byId(mockStore.branches, (await readJson(request)).branch_id);
      if (!branch)
        return invalid([{ field: 'branch_id', message: 'Pick one of the listed branches.' }]);
      mockSession.workingBranch = branch;
      return HttpResponse.json(me());
    }),
  ),

  ...locationHandlers('/api/v1/locations'),
  ...locationHandlers('/api/v1/branches'),

  http.get(
    '/api/v1/users/',
    authed(({ request }) => {
      const url = new URL(request.url);
      const q = (url.searchParams.get('q') ?? '').toLowerCase();
      const status = url.searchParams.get('status');
      const only = url.searchParams.get('branch');
      return page(
        d.users.filter(
          (u) =>
            (!only || u.permanent_location_id === Number(only)) &&
            (!q || u.login_id.toLowerCase().includes(q) || u.full_name.toLowerCase().includes(q)) &&
            (!status || u.status === status),
        ),
      );
    }),
  ),
  post(
    '/api/v1/users/',
    writeAuthed(async ({ request }) => {
      const b = await readJson(request);
      const roles = (b.roles as S['RoleCode'][] | undefined) ?? [];
      const bad = assignmentErrors(
        roles,
        (b.permanent_location_id as number | null | undefined) ?? null,
      );
      if (bad.length) return invalid(bad);
      // CR13: the login ID prefix follows the role at creation.
      const prefixes: Partial<Record<S['RoleCode'], string>> = {
        super_admin: 'SA',
        warehouse_admin: 'WA',
        branch_admin: 'BA',
      };
      const prefix = (roles[0] && prefixes[roles[0]]) || 'USR';
      return HttpResponse.json(
        {
          ...d.users[1],
          id: 6,
          login_id: `${prefix}-0005`,
          status: 'pending_activation',
          full_name: String(b.full_name),
          roles: b.roles as S['RoleCode'][],
          must_change_password: true,
          permissions: [],
          one_time_password: 'Mock-OTP-7421',
          one_time_password_expires_at: '2026-11-26T14:05:00Z',
        } satisfies S['UserWithOneTimePassword'],
        { status: 201 },
      );
    }),
  ),
  http.get(
    '/api/v1/users/assignment-rules/',
    authed(() =>
      mockSession.role === 'super_admin' ? HttpResponse.json(d.assignmentRules) : forbidden(),
    ),
  ),
  http.get('/api/v1/users/:id/', one(d.users)),
  patch(
    '/api/v1/users/:id/',
    writeAuthed(async ({ params, request }) => {
      const row = byId(d.users, params.id);
      if (!row) return notFound();
      const b = await readJson(request);
      const nextRoles = Array.isArray(b.roles) ? (b.roles as S['RoleCode'][]) : row.roles;
      const nextLoc =
        typeof b.permanent_location_id === 'number' || b.permanent_location_id === null
          ? b.permanent_location_id
          : row.permanent_location_id;
      const bad = assignmentErrors(nextRoles, nextLoc);
      if (bad.length) return invalid(bad);
      return HttpResponse.json({
        ...row,
        full_name: text(b.full_name, row.full_name),
        roles: Array.isArray(b.roles) ? (b.roles as S['RoleCode'][]) : row.roles,
        permanent_location_id:
          typeof b.permanent_location_id === 'number' || b.permanent_location_id === null
            ? b.permanent_location_id
            : row.permanent_location_id,
      } satisfies S['User']);
    }),
  ),
  post(
    '/api/v1/users/:id/reset-password/',
    writeAuthed(({ params }) =>
      byId(d.users, params.id)
        ? HttpResponse.json({
            one_time_password: 'Mock-OTP-1138',
            one_time_password_expires_at: '2026-11-26T14:05:00Z',
          })
        : notFound(),
    ),
  ),
  post(
    '/api/v1/users/:id/status/',
    writeAuthed(async ({ params, request }) => {
      const row = byId(d.users, params.id);
      if (!row) return notFound();
      if (row.id === d.users[0].id) {
        return err(409, 'invalid_status_transition', 'You cannot change your own status.');
      }
      const b = await readJson(request);
      // pending_activation is never a target here: it ends with the first password change (400).
      if (b.status !== 'active' && b.status !== 'suspended' && b.status !== 'deactivated') {
        return invalid([{ field: 'status', message: 'Pick active, suspended or deactivated.' }]);
      }
      return HttpResponse.json({ ...row, status: b.status } satisfies S['User']);
    }),
  ),
  http.get(
    '/api/v1/users/:id/permissions/',
    authed(({ params }) => {
      const row = byId(d.users, params.id);
      return row ? HttpResponse.json({ permissions: row.permissions }) : notFound();
    }),
  ),
  put(
    '/api/v1/users/:id/permissions/',
    writeAuthed(async ({ params, request }) => {
      const row = byId(d.users, params.id);
      if (!row) return notFound();
      const b = await readJson(request);
      const allowed = new Set(
        d.assignmentRules.filter((r) => row.roles.includes(r.role)).flatMap((r) => r.permissions),
      );
      const bad = (Array.isArray(b.permissions) ? (b.permissions as S['PersonPermission'][]) : [])
        .filter((p) => !allowed.has(p))
        .map((p) => ({ field: 'permissions', message: `This role cannot be given ${p}.` }));
      if (bad.length) return invalid(bad);
      return HttpResponse.json({
        permissions: Array.isArray(b.permissions)
          ? (b.permissions as S['PersonPermission'][])
          : row.permissions,
      } satisfies S['UserPermissions']);
    }),
  ),

  http.get(
    '/api/v1/dashboard/',
    authed(({ request }) => {
      if (!me().permissions.includes('dashboard.view')) return forbidden();
      const only = d.byBranch(new URL(request.url).searchParams.get('branch'));
      const sa = mockSession.role === 'super_admin';
      const scope = activityScope();
      const where = sa ? only?.id : (me().working_branch?.id ?? 0);
      const low = mockStore.stock.filter(
        (r) => r.low_stock && (where === undefined || r.location_id === where),
      );
      return HttpResponse.json({
        ...d.dashboard,
        role: me().active_role,
        ...(sa && { location: only ?? null }),
        ...(sa ? {} : { stock_per_location: undefined }),
        low_stock_count: low.length,
        low_stock: low.slice(0, 10).map((r) => ({
          location_id: r.location_id,
          location_name: r.location_name,
          item_id: r.item_id,
          sku: r.sku,
          item_name: r.item_name,
          available: r.available,
          reorder_level: r.reorder_level ?? 0,
        })),
        recent_activity: newestFirst(mockStore.activity.filter(scope)).slice(0, 10),
      } satisfies S['Dashboard']);
    }),
  ),

  http.get(
    '/api/v1/categories/',
    authed(() => HttpResponse.json(mockStore.categories)),
  ),
  post(
    '/api/v1/categories/reorder/',
    writeAuthed(
      categoryAdmin(async ({ request }) => {
        const ids = (await readJson(request)).ids;
        if (!sameIds(ids, mockStore.categories)) {
          return invalid([{ field: 'ids', message: 'List every category exactly once.' }]);
        }
        mockStore.categories.sort((x, y) => ids.indexOf(x.id) - ids.indexOf(y.id));
        mockStore.categories.forEach((c, i) => (c.display_order = i + 1));
        return HttpResponse.json(mockStore.categories);
      }),
    ),
  ),
  post(
    '/api/v1/categories/',
    writeAuthed(
      categoryAdmin(async ({ request }) => {
        const b = await readJson(request);
        // CR11: the key is derived from the name and read-only; a key sent by a client is ignored.
        const name = text(b.name, '').trim();
        if (!name || name.length > 50)
          return invalid([{ field: 'name', message: 'Enter a name of 1 to 50 characters.' }]);
        if (mockStore.categories.some((x) => x.name.toLowerCase() === name.toLowerCase()))
          return conflict('name', 'A category with this name already exists.');
        const base =
          name
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, '-')
            .replace(/^-+|-+$/g, '')
            .replace(/^[^a-z]+/, '')
            .slice(0, 45) || 'category';
        let internal_key = base;
        for (let n = 2; mockStore.categories.some((x) => x.internal_key === internal_key); n += 1)
          internal_key = `${base}-${n}`;
        const row: S['Category'] = {
          id: Math.max(0, ...mockStore.categories.map((c) => c.id)) + 1,
          internal_key,
          name,
          is_active: true,
          display_order: mockStore.categories.length + 1,
          // B18.1: every new category starts with the locked, required Name and Brand.
          attributes: (['name', 'brand'] as const).map((role, i) => ({
            id:
              Math.max(0, ...mockStore.categories.flatMap((c) => c.attributes.map((a) => a.id))) +
              1 +
              i,
            internal_key: role,
            name: role === 'name' ? 'Name' : 'Brand',
            data_type: 'text' as const,
            options: [],
            required: true,
            is_active: true,
            display_order: i + 1,
            unit: '',
            help_text: '',
            is_searchable: false,
            show_in_list: false,
            is_locked: true,
            locked_role: role,
          })),
        };
        mockStore.categories.push(row);
        return HttpResponse.json(row, { status: 201 });
      }),
    ),
  ),
  http.get(
    '/api/v1/categories/:id/',
    authed(({ params }) => {
      const row = byId(mockStore.categories, params.id);
      return row ? HttpResponse.json(row) : notFound();
    }),
  ),
  patch(
    '/api/v1/categories/:id/',
    writeAuthed(
      categoryAdmin(async ({ params, request }) => {
        const row = byId(mockStore.categories, params.id);
        if (!row) return notFound();
        const b = await readJson(request);
        if (b.internal_key !== undefined)
          return invalid([{ field: 'internal_key', message: 'The key cannot be changed.' }]);
        if (b.name === undefined && b.is_active === undefined)
          return invalid([{ field: null, message: 'Send a name or is_active.' }]);
        const name = b.name === undefined ? row.name : text(b.name, '').trim();
        if (!name || name.length > 50)
          return invalid([{ field: 'name', message: 'Enter a name of 1 to 50 characters.' }]);
        if (
          mockStore.categories.some(
            (x) => x.id !== row.id && x.name.toLowerCase() === name.toLowerCase(),
          )
        )
          return conflict('name', 'A category with this name already exists.');
        row.name = name;
        row.is_active = flag(b.is_active, row.is_active);
        return HttpResponse.json(row);
      }),
    ),
  ),
  http.get(
    '/api/v1/categories/:id/attributes/',
    authed(({ params }) => {
      const row = byId(mockStore.categories, params.id);
      return row ? HttpResponse.json(row.attributes) : notFound();
    }),
  ),
  post(
    '/api/v1/categories/:id/attributes/reorder/',
    writeAuthed(
      categoryAdmin(async ({ params, request }) => {
        const row = byId(mockStore.categories, params.id);
        if (!row) return notFound();
        const ids = (await readJson(request)).ids;
        if (!sameIds(ids, row.attributes))
          return invalid([{ field: 'ids', message: 'List every attribute exactly once.' }]);
        row.attributes.sort((x, y) => ids.indexOf(x.id) - ids.indexOf(y.id));
        row.attributes.forEach((a, i) => (a.display_order = i + 1));
        return HttpResponse.json(row.attributes);
      }),
    ),
  ),
  post(
    '/api/v1/categories/:id/attributes/',
    writeAuthed(
      categoryAdmin(async ({ params, request }) => {
        const row = byId(mockStore.categories, params.id);
        if (!row) return notFound();
        const b = await readJson(request);
        const internal_key = text(b.internal_key, '').trim();
        const name = text(b.name, '').trim();
        const type = dataTypes.find((t) => t === b.data_type);
        const options = Array.isArray(b.options) ? b.options.map(String) : [];
        const errors: S['Error']['errors'] = [];
        if (!/^[a-z][a-z0-9_]{0,49}$/.test(internal_key))
          errors.push({
            field: 'internal_key',
            message: 'Use lower-case letters, digits and underscores, starting with a letter.',
          });
        if (!name || name.length > 100)
          errors.push({ field: 'name', message: 'Enter a name of 1 to 100 characters.' });
        if (!type) errors.push({ field: 'data_type', message: 'Choose a data type.' });
        errors.push(...optionErrors(type, options), ...fieldErrors(b));
        if (errors.length || !type) return invalid(errors);
        // B18.1: Name and Brand belong to every category already; a user attribute may not take them.
        if (row.attributes.some((a) => a.is_locked && a.name.toLowerCase() === name.toLowerCase()))
          return conflict('name', 'Name and Brand are built in and cannot be added again.');
        if (row.attributes.some((a) => a.internal_key === internal_key))
          return conflict('internal_key', 'This key is already used in this category.');
        const made: S['Attribute'] = {
          id:
            Math.max(0, ...mockStore.categories.flatMap((c) => c.attributes.map((a) => a.id))) + 1,
          internal_key,
          name,
          data_type: type,
          options: type === 'select' || type === 'multiselect' ? options : [],
          required: flag(b.required, false),
          is_active: true,
          display_order: row.attributes.length + 1,
          unit: text(b.unit, '').trim(),
          help_text: text(b.help_text, '').trim(),
          is_searchable: flag(b.is_searchable, false),
          show_in_list: flag(b.show_in_list, false),
          is_locked: false,
          locked_role: null,
        };
        row.attributes.push(made);
        return HttpResponse.json(made, { status: 201 });
      }),
    ),
  ),
  patch(
    '/api/v1/categories/:id/attributes/:attribute_id/',
    writeAuthed(
      categoryAdmin(async ({ params, request }) => {
        const row = byId(mockStore.categories, params.id);
        const attr = row && byId(row.attributes, params.attribute_id);
        if (!attr) return notFound();
        const b = await readJson(request);
        const errors: S['Error']['errors'] = [];
        if (b.internal_key !== undefined)
          errors.push({ field: 'internal_key', message: 'The key cannot be changed.' });
        if (b.data_type !== undefined)
          errors.push({ field: 'data_type', message: 'The data type cannot be changed.' });
        if (
          [
            'name',
            'options',
            'required',
            'is_active',
            'unit',
            'help_text',
            'is_searchable',
            'show_in_list',
          ].every((k) => b[k] === undefined) &&
          !errors.length
        )
          errors.push({ field: null, message: 'Send at least one field to change.' });
        const name = b.name === undefined ? attr.name : text(b.name, '').trim();
        if (!name || name.length > 100)
          errors.push({ field: 'name', message: 'Enter a name of 1 to 100 characters.' });
        const options = Array.isArray(b.options) ? b.options.map(String) : attr.options;
        errors.push(...optionErrors(attr.data_type, options), ...fieldErrors(b));
        // B18.1: a locked attribute refuses a change that weakens it (400 on that field).
        if (attr.is_locked) {
          if (b.name !== undefined && name !== attr.name)
            errors.push({ field: 'name', message: 'The label of a built-in attribute is fixed.' });
          if (b.required === false)
            errors.push({ field: 'required', message: 'A built-in attribute is always required.' });
          if (b.is_active === false)
            errors.push({
              field: 'is_active',
              message: 'A built-in attribute cannot be deactivated.',
            });
          if (Array.isArray(b.options) && b.options.length > 0)
            errors.push({ field: 'options', message: 'A built-in attribute has no options.' });
        }
        if (errors.length) return invalid(errors);
        // An option some item of the category still carries cannot go (409 with the count).
        if (attr.data_type === 'select' || attr.data_type === 'multiselect') {
          for (const removed of attr.options.filter((o) => !options.includes(o))) {
            const used = mockStore.items.filter((i) => {
              const v = (i.dynamic_attributes ?? {})[attr.internal_key];
              return (
                i.category_id === row.id && (Array.isArray(v) ? v.includes(removed) : v === removed)
              );
            }).length;
            if (used > 0)
              return conflict(
                'options',
                `The option "${removed}" is used by ${used} ${used === 1 ? 'item' : 'items'} and cannot be removed. Change those items first, or keep the option.`,
              );
          }
        }
        attr.name = name;
        if (attr.data_type === 'select' || attr.data_type === 'multiselect') attr.options = options;
        attr.required = flag(b.required, attr.required);
        attr.is_active = flag(b.is_active, attr.is_active);
        attr.unit = b.unit === undefined ? attr.unit : text(b.unit, '').trim();
        attr.help_text = b.help_text === undefined ? attr.help_text : text(b.help_text, '').trim();
        attr.is_searchable = flag(b.is_searchable, attr.is_searchable ?? false);
        attr.show_in_list = flag(b.show_in_list, attr.show_in_list ?? false);
        return HttpResponse.json(attr);
      }),
    ),
  ),
  http.get(
    '/api/v1/items/',
    authed(({ request }) => paged(request, matchItems(mockStore.items, request).map(itemView))),
  ),
  http.get(
    '/api/v1/costed-items/',
    authed(costed(({ request }) => paged(request, matchItems(mockStore.items, request)))),
  ),
  http.get(
    '/api/v1/costed-items/:id/',
    authed(
      costed(({ params }) => {
        const row = byId(mockStore.items, params.id);
        return row ? HttpResponse.json(row) : notFound();
      }),
    ),
  ),
  post(
    '/api/v1/items/',
    writeAuthed(async ({ request }) => {
      const b = await readJson(request);
      const denied = priceDenied(b);
      if (denied) return denied;
      const gone = retiredFields.filter((k) => b[k] !== undefined);
      if (gone.length)
        return invalid(
          gone.map((field) => ({ field, message: 'This field is no longer accepted.' })),
        );
      const errors: S['Error']['errors'] = [
        ...(typeof b.category_id === 'number'
          ? []
          : [{ field: 'category_id', message: 'This field is required.' }]),
        ...priceErrors(b),
      ];
      const category = typeof b.category_id === 'number' ? categoryOf(b.category_id) : undefined;
      if (typeof b.category_id === 'number' && !category?.is_active)
        errors.push({ field: 'category_id', message: 'Choose an active category.' });
      const cleaned = cleanAttributes(category?.id ?? 0, b.dynamic_attributes);
      // B18.1: Name and Brand are required on every create.
      errors.push(...nameBrandErrors(isObject(b.dynamic_attributes) ? b.dynamic_attributes : {}));
      if ('errors' in cleaned && category) errors.push(...cleaned.errors);
      if (errors.length) return invalid(errors);
      const id = Math.max(0, ...mockStore.items.map((i) => i.id)) + 1;
      const sku = `SKU-${String(id).padStart(6, '0')}`;
      const values = 'values' in cleaned ? cleaned.values : {};
      const made = applyItem(b, {
        ...d.costedItems[1],
        id,
        sku,
        status: 'draft',
        image_url: null,
        min_price: null,
        max_price: null,
        selling_price: null,
        needs_minimum: false,
        average_cost: null,
        dynamic_attributes: values,
        created_at: d.t,
      });
      const row = { ...made, ...nameFields(values, sku) };
      const twin = mockStore.items.find(
        (i) =>
          i.name.toLowerCase() === row.name.toLowerCase() &&
          i.dynamic_attributes.model_name !== undefined &&
          String(i.dynamic_attributes.model_name).toLowerCase() ===
            String(row.dynamic_attributes.model_name ?? '').toLowerCase(),
      );
      saveItem(row);
      return HttpResponse.json(
        {
          ...row,
          warnings: twin
            ? [
                {
                  code: 'duplicate_name_model',
                  message: `Looks the same as ${twin.sku} (${twin.name}).`,
                  item_id: twin.id,
                },
              ]
            : [],
        } satisfies S['ItemWithCostAndWarnings'],
        { status: 201 },
      );
    }),
  ),
  http.get(
    '/api/v1/items/:id/',
    authed(({ params }) => {
      const row = byId(mockStore.items, params.id);
      return row ? HttpResponse.json(itemView(row)) : notFound();
    }),
  ),
  patch(
    '/api/v1/items/:id/',
    writeAuthed(async ({ params, request }) => {
      const row = byId(mockStore.items, params.id);
      if (!row) return notFound();
      const b = await readJson(request);
      const denied = priceDenied(b);
      if (denied) return denied;
      const gone = retiredFields.filter((k) => b[k] !== undefined);
      if (gone.length)
        return invalid(
          gone.map((field) => ({ field, message: 'This field is no longer accepted.' })),
        );
      const bad = priceErrors(b, row);
      if (bad.length) return invalid(bad);
      const next = applyItem(b, row);
      // Changing the category clears the attribute values; a sent object REPLACES the stored one.
      const moved = next.category_id !== row.category_id;
      if (b.dynamic_attributes !== undefined || moved) {
        const cleaned = cleanAttributes(next.category_id, b.dynamic_attributes ?? {});
        if ('errors' in cleaned) return invalid(cleaned.errors);
        // Values of attributes deactivated since are kept when the client replaces the object.
        const kept = moved
          ? {}
          : Object.fromEntries(
              Object.entries(row.dynamic_attributes).filter(([k]) =>
                categoryOf(row.category_id)?.attributes.some(
                  (a) => a.internal_key === k && !a.is_active,
                ),
              ),
            );
        // B18.1: a PATCH that replaces the attributes must carry Name and Brand too.
        const missing = nameBrandErrors(cleaned.values);
        if (missing.length && b.dynamic_attributes !== undefined) return invalid(missing);
        next.dynamic_attributes = { ...kept, ...cleaned.values };
      }
      Object.assign(next, nameFields(next.dynamic_attributes, next.sku));
      return HttpResponse.json({
        ...saveItem(next),
        warnings: [],
      } satisfies S['ItemWithCostAndWarnings']);
    }),
  ),
  post(
    '/api/v1/items/:id/status/',
    writeAuthed(async ({ params, request }) => {
      const row = byId(mockStore.items, params.id);
      if (!row) return notFound();
      const to = (await readJson(request)).status;
      if (to !== 'active' && to !== 'discontinued') {
        return invalid([{ field: 'status', message: 'Pick active or discontinued.' }]);
      }
      const allowed =
        (row.status === 'draft' && to === 'active') ||
        (row.status === 'active' && to === 'discontinued');
      if (!allowed) {
        return err(409, 'invalid_status_transition', 'This item cannot move to that status.');
      }
      const missing = to === 'active' ? missingRequired(row) : [];
      if (missing.length) return invalid(missing);
      return HttpResponse.json(saveItem({ ...row, status: to }) satisfies S['ItemWithCost']);
    }),
  ),
  put(
    '/api/v1/items/:id/image/',
    writeAuthed(({ params }) => {
      const row = byId(mockStore.items, params.id);
      if (!row) return notFound();
      // The mock does not read the file (a multipart body cannot be read in the jsdom test setup). The
      // real server's 400 and 413 answers are covered with per-test overrides.
      return HttpResponse.json(
        saveItem({ ...row, image_url: '/media/items/mock.png' }) satisfies S['ItemWithCost'],
      );
    }),
  ),
  http.get(
    '/api/v1/items/:id/branch-availability/',
    authed(({ params }) =>
      byId(mockStore.items, params.id)
        ? // "Every other active branch": the caller's own working branch is left out.
          HttpResponse.json(d.availability.filter((b) => b.branch_id !== me().working_branch?.id))
        : notFound(),
    ),
  ),

  http.get(
    '/api/v1/stock/',
    authed(({ request }) => {
      const p = new URL(request.url).searchParams;
      const q = (p.get('q') ?? '').toLowerCase();
      const location = p.get('location_id');
      // Branch Admin and Front Staff see only their own branch; asking for another one is 403.
      const own =
        mockSession.role === 'branch_admin' || mockSession.role === 'front_staff'
          ? (me().working_branch?.id ?? 0)
          : undefined;
      if (own !== undefined && location && Number(location) !== own) return forbidden();
      return paged(
        request,
        mockStore.stock.filter(
          (r) =>
            (own === undefined || r.location_id === own) &&
            (!location || r.location_id === Number(location)) &&
            (!q || r.item_name.toLowerCase().includes(q) || r.sku.toLowerCase().includes(q)),
        ),
      );
    }),
  ),
  http.get(
    '/api/v1/stock/movements/',
    authed(({ request }) => {
      const p = new URL(request.url).searchParams;
      const location = p.get('location_id');
      const own =
        mockSession.role === 'branch_admin' || mockSession.role === 'front_staff'
          ? (me().working_branch?.id ?? 0)
          : undefined;
      if (own !== undefined && location && Number(location) !== own) return forbidden();
      return paged(
        request,
        d.stockMovements.filter(
          (r) =>
            (own === undefined || r.location_id === own) &&
            (!location || r.location_id === Number(location)) &&
            (!p.get('movement_type') || r.movement_type === p.get('movement_type')),
        ),
      );
    }),
  ),
  http.get('/api/v1/costed-stock/', authed(costed(() => page(d.costedStock)))),

  http.get(
    '/api/v1/goods-receipts/',
    authed(({ request }) =>
      me().permissions.includes('goods_receipts.view')
        ? paged(request, [...mockStore.receipts].reverse().map(receiptFor))
        : forbidden(),
    ),
  ),
  post(
    '/api/v1/goods-receipts/',
    writeAuthed(async ({ request }) => {
      if (!me().permissions.includes('goods_receipts.manage')) return forbidden();
      const b = await readJson(request);
      const errors: S['Error']['errors'] = [];
      const supplier = text(b.supplier_name, '').trim();
      if (!supplier) errors.push({ field: 'supplier_name', message: 'Enter the supplier name.' });
      const lines = (Array.isArray(b.lines) ? b.lines : []) as Record<string, unknown>[];
      if (lines.length === 0) errors.push({ field: 'lines', message: 'Add at least one line.' });
      lines.forEach((l, i) => {
        if (!mockStore.items.some((x) => x.id === l.item_id && x.status === 'active'))
          errors.push({
            field: `lines.${i}.item_id`,
            message: 'Only active items can be received.',
          });
        if (lines.findIndex((x) => x.item_id === l.item_id) !== i)
          errors.push({
            field: `lines.${i}.item_id`,
            message: 'This item is on the receipt twice.',
          });
        if (!Number.isInteger(l.quantity) || (l.quantity as number) < 1)
          errors.push({
            field: `lines.${i}.quantity`,
            message: 'Enter a whole number, 1 or more.',
          });
        if (typeof l.unit_cost !== 'string' || !/^\d+\.\d{2}$/.test(l.unit_cost))
          errors.push({ field: `lines.${i}.unit_cost`, message: 'Enter a cost such as 900.00.' });
      });
      const wh = resolveWarehouse(b.warehouse_id);
      if (wh instanceof Response) return errors.length && wh.status === 400 ? invalid(errors) : wh;
      if (errors.length) return invalid(errors);
      const id = mockStore.receipts.length + 1;
      const receipt: S['GoodsReceipt'] = {
        id,
        reference: `GRN-${String(id).padStart(6, '0')}`,
        location_id: wh.id,
        supplier_name: supplier,
        notes: text(b.notes, ''),
        lines: lines.map((l, i) => {
          const item = byId(mockStore.items, l.item_id)!;
          const row = stockRow(wh.id, item);
          row.on_hand += l.quantity as number;
          row.available += l.quantity as number;
          return {
            id: id * 100 + i,
            item_id: item.id,
            sku: item.sku,
            item_name: item.name,
            quantity: l.quantity as number,
            unit_cost: l.unit_cost as string,
          };
        }),
        received_at: d.t,
        received_by: me().user.login_id,
      };
      mockStore.receipts.push(receipt);
      return HttpResponse.json(receipt, { status: 201 });
    }),
  ),
  http.get(
    '/api/v1/goods-receipts/:id/',
    authed(({ params }) => {
      if (!me().permissions.includes('goods_receipts.view')) return forbidden();
      const row = byId(mockStore.receipts, params.id);
      return row ? HttpResponse.json(receiptFor(row)) : notFound();
    }),
  ),

  http.get(
    '/api/v1/dispatches/',
    authed(({ request }) => {
      const p = new URL(request.url).searchParams;
      const own = ownBranchId();
      return paged(
        request,
        mockStore.dispatches.filter(
          (x) =>
            (own === undefined || x.destination.id === own || x.origin.id === own) &&
            (!p.get('status') || x.status === p.get('status')) &&
            (!p.get('destination_id') || x.destination.id === Number(p.get('destination_id'))),
        ),
      );
    }),
  ),
  post(
    '/api/v1/dispatches/',
    writeAuthed(async ({ request }) => {
      if (!me().permissions.includes('dispatches.create')) return forbidden();
      const b = await readJson(request);
      const errors: S['Error']['errors'] = [];
      const to = mockStore.branches.find(
        (x) => x.id === b.destination_id && x.kind === 'branch' && x.is_active,
      );
      if (!to) errors.push({ field: 'destination_id', message: 'Choose an active branch.' });
      const lines = (Array.isArray(b.lines) ? b.lines : []) as Record<string, unknown>[];
      if (lines.length === 0) errors.push({ field: 'lines', message: 'Add at least one line.' });
      lines.forEach((l, i) => {
        if (!mockStore.items.some((x) => x.id === l.item_id && x.status === 'active'))
          errors.push({
            field: `lines.${i}.item_id`,
            message: 'Only active items can be dispatched.',
          });
        if (lines.findIndex((x) => x.item_id === l.item_id) !== i)
          errors.push({
            field: `lines.${i}.item_id`,
            message: 'This item is on the dispatch twice.',
          });
        if (!Number.isInteger(l.quantity) || (l.quantity as number) < 1)
          errors.push({
            field: `lines.${i}.quantity`,
            message: 'Enter a whole number, 1 or more.',
          });
      });
      const wh = resolveWarehouse(b.warehouse_id);
      if (wh instanceof Response) return errors.length && wh.status === 400 ? invalid(errors) : wh;
      if (errors.length || !to) return invalid(errors);
      for (const l of lines) {
        const item = byId(mockStore.items, l.item_id)!;
        const have = mockStore.stock.find(
          (r) => r.location_id === wh.id && r.item_id === item.id,
        )?.available;
        if ((have ?? 0) < (l.quantity as number)) {
          return err(
            409,
            'insufficient_stock',
            `Not enough ${item.name} at ${wh.name}: ${have ?? 0} available.`,
          );
        }
      }
      const id = mockStore.dispatches.length + 1;
      const made: S['Dispatch'] = {
        id,
        reference: `TRF-${String(id).padStart(6, '0')}`,
        origin: wh,
        destination: to,
        status: 'in_transit',
        lines: lines.map((l, i) => {
          const item = byId(mockStore.items, l.item_id)!;
          const row = stockRow(wh.id, item);
          row.reserved += l.quantity as number;
          row.available -= l.quantity as number;
          return {
            id: id * 100 + i,
            item_id: item.id,
            sku: item.sku,
            item_name: item.name,
            qty_sent: l.quantity as number,
            qty_received: null,
            qty_accepted: null,
            qty_rejected: null,
            shortfall: 0,
            line_note: null,
          };
        }),
        dispatched_at: d.t,
        dispatched_by: me().user.login_id,
        received_at: null,
        received_by: null,
        receive_note: null,
        has_open_discrepancy: false,
      };
      mockStore.dispatches.push(made);
      return HttpResponse.json(made, { status: 201 });
    }),
  ),
  http.get(
    '/api/v1/dispatches/waiting/',
    authed(({ request }) => {
      if (mockSession.role === 'warehouse_admin') return forbidden();
      const asked = new URL(request.url).searchParams.get('branch_id');
      const own = ownBranchId();
      if (own !== undefined && asked && Number(asked) !== own) return forbidden();
      const branch = own ?? (asked ? Number(asked) : undefined);
      if (branch === undefined)
        return invalid([{ field: 'branch_id', message: 'Choose a branch.' }]);
      return paged(
        request,
        mockStore.dispatches.filter(
          (x) => x.status === 'in_transit' && x.destination.id === branch,
        ),
      );
    }),
  ),
  http.get(
    '/api/v1/dispatches/:id/',
    authed(({ params }) => {
      const row = byId(mockStore.dispatches, params.id);
      if (!row) return notFound();
      const own = ownBranchId();
      return own !== undefined && row.destination.id !== own && row.origin.id !== own
        ? forbidden()
        : HttpResponse.json(row);
    }),
  ),
  post(
    '/api/v1/dispatches/:id/receive/',
    writeAuthed(async ({ params, request }) => {
      const row = byId(mockStore.dispatches, params.id);
      if (!row) return notFound();
      const own = ownBranchId();
      if (
        !me().permissions.includes('dispatches.receive') ||
        (own !== undefined && own !== row.destination.id)
      )
        return forbidden();
      if (row.status !== 'in_transit')
        return err(409, 'already_decided', 'This delivery already has a decision.');
      const b = await readJson(request);
      const decision = b.decision;
      if (decision !== 'approve_all' && decision !== 'approve_partial' && decision !== 'reject')
        return invalid([{ field: 'decision', message: 'Choose how to receive this delivery.' }]);
      if (decision === 'reject') {
        const reason = text(b.reason, '').trim();
        if (!reason) return invalid([{ field: 'reason', message: 'Give a reason for rejecting.' }]);
        // CR3: a rejection returns the stock to the sender at once; no shortfall is opened.
        row.status = 'rejected';
        row.receive_note = reason;
        for (const l of row.lines) {
          l.qty_received = 0;
          l.qty_accepted = 0;
          l.qty_rejected = l.qty_sent;
          l.shortfall = 0;
          const from = stockRow(row.origin.id, byId(mockStore.items, l.item_id)!);
          from.reserved = Math.max(0, from.reserved - l.qty_sent);
          from.available = from.on_hand - from.reserved;
        }
      } else {
        const got = (Array.isArray(b.lines) ? b.lines : []) as Record<string, unknown>[];
        const errors: S['Error']['errors'] = [];
        if (
          got.length !== row.lines.length ||
          !row.lines.every((l) => got.some((g) => g.line_id === l.id))
        )
          errors.push({ field: 'lines', message: 'Give every line once.' });
        got.forEach((g, i) => {
          const line = row.lines.find((l) => l.id === g.line_id);
          const r = g.qty_received;
          if (
            !line ||
            !Number.isInteger(r) ||
            !Number.isInteger(g.qty_accepted) ||
            (r as number) < 0
          )
            errors.push({
              field: `lines.${i}.qty_received`,
              message: 'Enter a whole number, 0 or more.',
            });
          else if ((r as number) > line.qty_sent)
            errors.push({
              field: `lines.${i}.qty_received`,
              message: `More than the ${line.qty_sent} that were sent.`,
            });
          else if ((g.qty_accepted as number) > (r as number))
            errors.push({ field: `lines.${i}.qty_accepted`, message: 'More than was received.' });
        });
        const short = got.some(
          (g) => g.qty_accepted !== row.lines.find((l) => l.id === g.line_id)?.qty_sent,
        );
        if (decision === 'approve_all' && short)
          errors.push({ field: 'decision', message: 'Approve all needs every line in full.' });
        if (decision === 'approve_partial' && !text(b.note, '').trim())
          errors.push({ field: 'note', message: 'Add a note about the shortfall.' });
        if (errors.length) return invalid(errors);
        for (const g of got) {
          const line = row.lines.find((l) => l.id === g.line_id)!;
          const a = g.qty_accepted as number;
          line.qty_received = g.qty_received as number;
          line.qty_accepted = a;
          line.qty_rejected = line.qty_received - a;
          line.shortfall = line.qty_sent - a;
          const item = byId(mockStore.items, line.item_id)!;
          const from = stockRow(row.origin.id, item);
          from.reserved -= a;
          from.on_hand -= a;
          const to = stockRow(row.destination.id, item);
          to.on_hand += a;
          to.available += a;
        }
        row.status = decision === 'approve_all' ? 'completed' : 'partially_received';
        row.receive_note = text(b.note, '').trim() || null;
      }
      row.received_at = d.t;
      row.received_by = me().user.login_id;
      row.has_open_discrepancy = row.lines.some((l) => l.shortfall > 0);
      return HttpResponse.json(row);
    }),
  ),

  // ---- Activity log and shortfalls (contract 0.5.0). Scope and rules live here, as on the real API. ----
  http.get(
    '/api/v1/activity-log/',
    authed(({ request }) => {
      const rows = activityRows(request);
      return rows instanceof Response ? rows : paged(request, rows);
    }),
  ),
  http.get(
    '/api/v1/activity-log/export/',
    authed(({ request }) => {
      const rows = activityRows(request);
      if (rows instanceof Response) return rows;
      const cap = 5000;
      const cell = (v: string | null) => {
        const x = v ?? '';
        return `"${(/^[=+\-@\t\r]/.test(x) ? `'${x}` : x).replace(/"/g, '""')}"`;
      };
      const lines = [
        'occurred_at,user_login_id,user_role,branch_name,action,target_type,target_ref,is_self_approval',
        ...rows
          .slice(0, cap)
          .map((e) =>
            [
              e.occurred_at,
              e.user_login_id,
              e.user_role,
              e.branch_name,
              e.action,
              e.target_type,
              e.target_ref,
              String(e.is_self_approval),
            ]
              .map(cell)
              .join(','),
          ),
      ];
      return new HttpResponse(lines.join('\n'), {
        headers: {
          'Content-Type': 'text/csv',
          'X-Export-Truncated': String(rows.length > cap),
          'Access-Control-Expose-Headers': 'X-Export-Truncated',
        },
      });
    }),
  ),
  http.get(
    '/api/v1/shortfalls/',
    authed(({ request }) => {
      if (!me().permissions.includes('shortfalls.resolve')) return forbidden();
      const p = new URL(request.url).searchParams;
      const status = p.get('status');
      if (status && status !== 'open' && status !== 'resolved')
        return invalid([{ field: 'status', message: 'Use open or resolved.' }]);
      return paged(
        request,
        shortfallRows()
          .reverse()
          .filter(
            (r) =>
              (!status || r.status === status) &&
              (!p.get('dispatch_id') || r.dispatch_id === Number(p.get('dispatch_id'))),
          ),
      );
    }),
  ),
  post(
    '/api/v1/shortfalls/:id/resolve/',
    writeAuthed(async ({ request, params }) => {
      if (!me().permissions.includes('shortfalls.resolve')) return forbidden();
      // Out of the caller's scope is the same 404 as a missing id.
      const row = shortfallRows().find((r) => r.id === Number(params.id));
      if (!row) return notFound();
      if (row.remaining === 0)
        return err(409, 'conflict', 'This shortfall is already fully resolved.');
      const b = await readJson(request);
      const errors: S['Error']['errors'] = [];
      const kinds = ['return_to_sender', 'confirm_loss', 'record_damage'];
      if (!kinds.includes(String(b.resolution)))
        errors.push({ field: 'resolution', message: 'Choose what happened to the missing items.' });
      const q = b.quantity;
      if (!Number.isInteger(q) || (q as number) < 1 || (q as number) > 1_000_000)
        errors.push({ field: 'quantity', message: 'Enter a whole number, 1 or more.' });
      else if ((q as number) > row.remaining)
        errors.push({ field: 'quantity', message: `More than the ${row.remaining} still open.` });
      const note = text(b.note, '').trim();
      if (!note) errors.push({ field: 'note', message: 'Add a note.' });
      else if (note.length > 1000)
        errors.push({ field: 'note', message: 'Keep the note to 1000 characters.' });
      if (errors.length) return invalid(errors);
      const qty = q as number;
      const item = byId(mockStore.items, row.item_id)!;
      const from = stockRow(row.origin.id, item);
      from.reserved = Math.max(0, from.reserved - qty);
      if (b.resolution !== 'return_to_sender') from.on_hand = Math.max(0, from.on_hand - qty);
      from.available = from.on_hand - from.reserved;
      if (b.resolution === 'record_damage') stockRow(row.destination.id, item).quarantined += qty;
      const disp = mockStore.dispatches.find((x) => x.id === row.dispatch_id)!;
      mockStore.resolutionCount += 1;
      const selfApproved = disp.received_by === me().user.login_id;
      (mockStore.resolutions[row.id] ??= []).push({
        reference: `RES-${String(mockStore.resolutionCount).padStart(6, '0')}`,
        action: b.resolution as S['ShortfallResolve']['resolution'],
        quantity: qty,
        note,
        resolved_by: me().user.login_id,
        resolved_role: me().active_role,
        resolved_at: d.t,
        is_self_approval: selfApproved,
      });
      mockStore.activity.push({
        id: mockStore.activity.length + 1,
        occurred_at: d.t,
        user_id: me().user.id,
        user_login_id: me().user.login_id,
        user_role: me().active_role,
        branch_id: me().working_branch?.id ?? null,
        branch_name: me().working_branch?.name ?? null,
        location_id: me().working_branch?.id ?? null,
        location_name: me().working_branch?.name ?? null,
        action: 'shortfall_resolved',
        target_type: 'dispatch_line',
        target_ref: row.dispatch_reference,
        is_self_approval: selfApproved,
      });
      return HttpResponse.json(shortfallRows().find((r) => r.id === row.id));
    }),
  ),

  // ---- Sales (contract 0.4.0). Server rules live here, as on the real API: the client sends no price. ----
  http.get(
    '/api/v1/sales/',
    authed(({ request }) => {
      if (mockSession.role === 'warehouse_admin') return forbidden();
      const p = new URL(request.url).searchParams;
      const own = ownBranchId();
      if (own !== undefined && p.get('branch') && Number(p.get('branch')) !== own)
        return err(403, 'wrong_branch', 'That is not your branch.');
      return paged(
        request,
        [...mockStore.sales]
          .reverse()
          .filter(
            (s) =>
              (own === undefined || s.location.id === own) &&
              (!p.get('branch') || s.location.id === Number(p.get('branch'))) &&
              (!p.get('status') || s.status === p.get('status')) &&
              (!p.get('payment_method') || s.payment_method === p.get('payment_method')),
          ),
      );
    }),
  ),
  post(
    '/api/v1/sales/',
    writeAuthed(async ({ request }) => {
      if (!me().permissions.includes('sales.record')) return forbidden();
      const where = me().working_branch;
      if (!where) return err(403, 'wrong_branch', 'Choose your branch first.');
      const b = await readJson(request);
      const errors: S['Error']['errors'] = [];
      if (!['cash', 'mobile_money', 'card'].includes(String(b.payment_method)))
        errors.push({ field: 'payment_method', message: 'Pick a payment method.' });
      const who = isObject(b.customer) ? b.customer : {};
      const name = text(who.name, '').trim();
      const phone = canonicalPhone(text(who.phone, ''));
      if (!name) errors.push({ field: 'customer.name', message: 'Enter the customer name.' });
      if (!phone)
        errors.push({
          field: 'customer.phone',
          message: 'Enter a Ghana phone number, such as 024 123 4567.',
        });
      const lines = (Array.isArray(b.lines) ? b.lines : []) as Record<string, unknown>[];
      if (lines.length === 0) errors.push({ field: 'lines', message: 'Add at least one item.' });
      lines.forEach((l, i) => {
        const item = byId(mockStore.items, l.item_id);
        if (!Number.isInteger(l.quantity) || (l.quantity as number) < 1)
          errors.push({
            field: `lines.${i}.quantity`,
            message: 'Enter a whole number, 1 or more.',
          });
        if (lines.findIndex((x) => x.item_id === l.item_id) !== i)
          errors.push({ field: `lines.${i}.item_id`, message: 'This item is on the sale twice.' });
        if (!item || item.status !== 'active')
          errors.push({ field: `lines.${i}.item_id`, message: 'Only active items can be sold.' });
        else {
          const range = rangeAt(item, where.id);
          if (!range.max)
            errors.push({ field: `lines.${i}.item_id`, message: 'This item has no price yet.' });
          else if (!range.min)
            errors.push({
              field: `lines.${i}.unit_price`,
              message: 'This item has no minimum price yet, so it cannot be sold.',
            });
          else if (l.unit_price !== undefined) {
            const p = l.unit_price;
            // Inclusive range of the selling branch, for every role; the message names no bound.
            if (
              typeof p !== 'string' ||
              !moneyText.test(p) ||
              Number(p) < Number(range.min) ||
              Number(p) > Number(range.max)
            )
              errors.push({
                field: `lines.${i}.unit_price`,
                message: 'This price is outside the allowed range.',
              });
          }
        }
      });
      if (errors.length) return invalid(errors);
      // Overselling: nothing is written when any line is short (409 insufficient_stock).
      const short = lines.flatMap((l, i) => {
        const row = mockStore.stock.find(
          (r) => r.location_id === where.id && r.item_id === l.item_id,
        );
        const have = row?.available ?? 0;
        return (l.quantity as number) > have
          ? [
              {
                field: `lines.${i}.quantity`,
                message: `Only ${have} of ${byId(mockStore.items, l.item_id)?.name} available.`,
              },
            ]
          : [];
      });
      if (short.length)
        return err(409, 'insufficient_stock', 'Not enough stock for this sale.', short);
      // The phone is the identity: an existing customer is reused (and keeps the stored name).
      let customer = mockStore.customers.find((c) => c.phone === phone);
      if (!customer) {
        customer = {
          id: Math.max(0, ...mockStore.customers.map((c) => c.id)) + 1,
          reference: '',
          name,
          phone: phone!,
          email: text(who.email, ''),
          consent_text: text(who.consent_text, ''),
          consent_at: who.consent_text ? d.t : null,
          created_at: d.t,
          updated_at: d.t,
        };
        customer.reference = `CUS-${String(customer.id).padStart(6, '0')}`;
        mockStore.customers.push(customer);
      }
      let cents = 0;
      const money = (c: number) => (c / 100).toFixed(2);
      const saleLines = lines.map((l, i) => {
        const item = byId(mockStore.items, l.item_id)!;
        const max = Math.round(Number(rangeAt(item, where.id).max) * 100);
        const unit =
          typeof l.unit_price === 'string' ? Math.round(Number(l.unit_price) * 100) : max;
        const row = stockRow(where.id, item);
        row.on_hand -= l.quantity as number;
        row.available -= l.quantity as number;
        cents += unit * (l.quantity as number);
        return {
          id: (mockStore.sales.length + 1) * 100 + i,
          item_id: item.id,
          sku: item.sku,
          item_name: item.name,
          quantity: l.quantity as number,
          unit_price: money(unit),
          max_price: money(max),
          discount: money(max - unit),
          line_total: money(unit * (l.quantity as number)),
        };
      });
      const id = mockStore.sales.length + 1;
      const sale: S['Sale'] = {
        id,
        reference: `SAL-${String(id).padStart(6, '0')}`,
        receipt_number: `RCP-${String(id).padStart(6, '0')}`,
        credit_note_number: null,
        location: where,
        staff: me().user.login_id,
        staff_name: me().user.full_name,
        status: 'completed',
        payment_method: String(b.payment_method),
        customer: d.customerOf(customer),
        total: money(cents),
        sold_at: d.t,
        lines: saleLines,
        cancellation: null,
      };
      mockStore.sales.push(sale);
      return HttpResponse.json(sale, { status: 201 });
    }),
  ),
  http.get(
    '/api/v1/sales/:id/',
    authed(({ params }) => {
      if (mockSession.role === 'warehouse_admin') return forbidden();
      const row = byId(mockStore.sales, params.id);
      const own = ownBranchId();
      // Another branch's sale is 404, the same as a missing id (OQ-30).
      return row && (own === undefined || row.location.id === own)
        ? HttpResponse.json(row)
        : notFound();
    }),
  ),
  post(
    '/api/v1/sales/:id/cancel/',
    writeAuthed(async ({ request, params }) => {
      if (mockSession.role !== 'super_admin' && mockSession.role !== 'branch_admin')
        return forbidden();
      const row = byId(mockStore.sales, params.id);
      const own = ownBranchId();
      if (!row || (own !== undefined && row.location.id !== own)) return notFound();
      const reason = text((await readJson(request)).reason, '').trim();
      if (!reason) return invalid([{ field: 'reason', message: 'Give a reason.' }]);
      if (row.status !== 'completed')
        return err(409, 'conflict', 'Only a completed sale can be cancelled.');
      for (const l of row.lines) {
        const r = mockStore.stock.find(
          (x) => x.location_id === row.location.id && x.item_id === l.item_id,
        );
        if (r) {
          r.on_hand += l.quantity;
          r.available += l.quantity;
        }
      }
      row.status = 'cancelled';
      row.credit_note_number = `CRN-${String(row.id).padStart(6, '0')}`;
      row.cancellation = {
        reason,
        cancelled_by: me().user.login_id,
        cancelled_role: mockSession.role,
        cancelled_at: d.t,
      };
      return HttpResponse.json(row);
    }),
  ),

  // ---- Costed sales (contract 0.4.1): Super Admin only; the cost is the item's average cost at the time. ----
  http.get(
    '/api/v1/costed-sales/',
    authed(
      costedSa(({ request }) => {
        const p = new URL(request.url).searchParams;
        return paged(
          request,
          [...mockStore.sales]
            .reverse()
            .filter(
              (s) =>
                (!p.get('branch') || s.location.id === Number(p.get('branch'))) &&
                (!p.get('status') || s.status === p.get('status')) &&
                (!p.get('payment_method') || s.payment_method === p.get('payment_method')),
            )
            .map(withSaleCost),
        );
      }),
    ),
  ),
  http.get(
    '/api/v1/costed-sales/:id/',
    authed(
      costedSa(({ params }) => {
        const row = byId(mockStore.sales, params.id);
        return row ? HttpResponse.json(withSaleCost(row)) : notFound();
      }),
    ),
  ),

  // ---- Branch price ranges (contract 0.10.0). ----
  http.get(
    '/api/v1/items/:id/price-overrides/',
    authed(({ params }) => {
      if (!me().permissions.includes('prices.view_all_ranges')) return forbidden();
      const row = byId(mockStore.items, params.id);
      if (!row) return notFound();
      const list = [...(mockStore.overrides[row.id] ?? [])].sort((a, b) =>
        a.branch_name.localeCompare(b.branch_name),
      );
      return HttpResponse.json(list satisfies S['BranchOverride'][]);
    }),
  ),
  put(
    '/api/v1/items/:id/price-overrides/',
    writeAuthed(async ({ params, request }) => {
      if (!me().permissions.includes('prices.manage')) return forbidden();
      const row = byId(mockStore.items, params.id);
      if (!row) return notFound();
      const b = await readJson(request);
      const errors: S['Error']['errors'] = [];
      const ids = Array.isArray(b.branch_ids) ? (b.branch_ids as unknown[]) : [];
      if (ids.length === 0)
        errors.push({ field: 'branch_ids', message: 'Choose at least one branch.' });
      else if (new Set(ids).size !== ids.length)
        errors.push({ field: 'branch_ids', message: 'Each branch only once.' });
      else if (
        !ids.every((id) =>
          mockStore.branches.some((x) => x.id === id && x.kind === 'branch' && x.is_active),
        )
      )
        errors.push({ field: 'branch_ids', message: 'Choose active branches.' });
      const reason = text(b.reason, '').trim();
      if (!reason) errors.push({ field: 'reason', message: 'Give a reason.' });
      else if (reason.length > 200)
        errors.push({ field: 'reason', message: 'Keep the reason to 200 characters.' });
      if ((b.min_price === undefined) !== (b.max_price === undefined))
        errors.push({ field: 'min_price', message: 'Send the minimum and the maximum together.' });
      let min = row.min_price;
      let max = row.max_price;
      if (b.min_price !== undefined && b.max_price !== undefined) {
        errors.push(...priceErrors({ min_price: b.min_price, max_price: b.max_price }, row));
        min = text(b.min_price, '');
        max = text(b.max_price, '');
      } else if (!min || !max)
        errors.push({ field: 'min_price', message: 'The item has no base range to copy yet.' });
      if (errors.length) return invalid(errors);
      const saved = (ids as number[]).map((branchId) => {
        const branch = mockStore.branches.find((x) => x.id === branchId)!;
        const one: S['BranchOverride'] = {
          branch_id: branchId,
          branch_name: branch.name,
          min_price: min!,
          max_price: max!,
          reason,
          updated_at: d.t,
        };
        const list = (mockStore.overrides[row.id] ??= []);
        const at = list.findIndex((x) => x.branch_id === branchId);
        if (at >= 0) list[at] = one;
        else list.push(one);
        return one;
      });
      return HttpResponse.json(saved);
    }),
  ),
  http.delete(
    '/api/v1/items/:id/price-overrides/:branch_id/',
    csrf(
      writeAuthed(({ params }) => {
        if (!me().permissions.includes('prices.manage')) return forbidden();
        const row = byId(mockStore.items, params.id);
        if (!row) return notFound();
        const list = mockStore.overrides[row.id] ?? [];
        const at = list.findIndex((x) => x.branch_id === Number(params.branch_id));
        if (at < 0) return notFound();
        list.splice(at, 1);
        return new HttpResponse(null, { status: 204 });
      }),
    ),
  ),

  // ---- Assignments and transfers (contract 0.10.0): reserve at the sender until the receiver decides. ----
  post(
    '/api/v1/assignments/',
    writeAuthed(async ({ request }) => {
      if (!me().permissions.includes('dispatches.create')) return forbidden();
      const b = await readJson(request);
      const wh = resolveWarehouse(b.warehouse_id);
      if (wh instanceof Response) return wh;
      const groups = (Array.isArray(b.branches) ? b.branches : []) as Record<string, unknown>[];
      const errors: S['Error']['errors'] = [];
      if (groups.length === 0)
        errors.push({ field: 'branches', message: 'Add at least one branch.' });
      groups.forEach((g, i) => {
        const to = mockStore.branches.find(
          (x) => x.id === g.destination_id && x.kind === 'branch' && x.is_active,
        );
        if (!to)
          errors.push({
            field: `branches.${i}.destination_id`,
            message: 'Choose an active branch.',
          });
        else if (groups.findIndex((x) => x.destination_id === g.destination_id) !== i)
          errors.push({
            field: `branches.${i}.destination_id`,
            message: 'This branch is listed twice.',
          });
        const lines = (Array.isArray(g.lines) ? g.lines : []) as Record<string, unknown>[];
        if (lines.length === 0)
          errors.push({ field: `branches.${i}.lines`, message: 'Add at least one item.' });
        lines.forEach((l, j) => {
          if (!mockStore.items.some((x) => x.id === l.item_id && x.status === 'active'))
            errors.push({
              field: `branches.${i}.lines.${j}.item_id`,
              message: 'Only active items can be assigned.',
            });
          if (!Number.isInteger(l.quantity) || (l.quantity as number) < 1)
            errors.push({
              field: `branches.${i}.lines.${j}.quantity`,
              message: 'Enter a whole number, 1 or more.',
            });
        });
      });
      if (errors.length) return invalid(errors);
      // The quantity of one item across all branches may not exceed what is available.
      const asked = new Map<number, number>();
      const over: S['Error']['errors'] = [];
      groups.forEach((g, i) =>
        (g.lines as Record<string, number>[]).forEach((l, j) => {
          const total = (asked.get(l.item_id) ?? 0) + l.quantity;
          asked.set(l.item_id, total);
          const have =
            mockStore.stock.find((r) => r.location_id === wh.id && r.item_id === l.item_id)
              ?.available ?? 0;
          if (total > have)
            over.push({
              field: `branches.${i}.lines.${j}.quantity`,
              message: `Only ${have} available in ${wh.name}; the branches together ask for ${total}.`,
            });
        }),
      );
      if (over.length) return err(409, 'insufficient_stock', 'Not enough unassigned stock.', over);
      const made = groups.map((g) => {
        const id = mockStore.dispatches.length + 1;
        const to = mockStore.branches.find((x) => x.id === g.destination_id)!;
        const dispatch: S['Dispatch'] = {
          id,
          reference: `TRF-${String(id).padStart(6, '0')}`,
          origin: wh,
          destination: to,
          status: 'in_transit',
          lines: (g.lines as Record<string, number>[]).map((l, i) => {
            const item = byId(mockStore.items, l.item_id)!;
            const row = stockRow(wh.id, item);
            row.reserved += l.quantity;
            row.available -= l.quantity;
            return {
              id: id * 100 + i,
              item_id: item.id,
              sku: item.sku,
              item_name: item.name,
              qty_sent: l.quantity,
              qty_received: null,
              qty_accepted: null,
              qty_rejected: null,
              shortfall: 0,
              line_note: null,
            };
          }),
          dispatched_at: d.t,
          dispatched_by: me().user.login_id,
          received_at: null,
          received_by: null,
          receive_note: null,
          has_open_discrepancy: false,
        };
        mockStore.dispatches.push(dispatch);
        return dispatch;
      });
      return HttpResponse.json(made, { status: 201 });
    }),
  ),
  post(
    '/api/v1/transfers/',
    writeAuthed(async ({ request }) => {
      if (!me().permissions.includes('transfers.branch_to_branch')) return forbidden();
      const b = await readJson(request);
      const from = mockStore.branches.find((x) => x.id === b.origin_id && x.is_active);
      const to = mockStore.branches.find((x) => x.id === b.destination_id && x.is_active);
      const errors: S['Error']['errors'] = [];
      if (!from) errors.push({ field: 'origin_id', message: 'Choose where the stock is now.' });
      if (!to) errors.push({ field: 'destination_id', message: 'Choose where it goes.' });
      if (from && to) {
        if (from.id === to.id)
          errors.push({ field: 'destination_id', message: 'Choose a different place.' });
        else if (from.kind === 'warehouse' && to.kind === 'branch')
          errors.push({
            field: 'destination_id',
            message: 'Stock from a warehouse to a branch is an assignment.',
          });
        else if (from.kind !== to.kind)
          errors.push({
            field: 'destination_id',
            message: 'Move branch to branch, or warehouse to warehouse.',
          });
      }
      const lines = (Array.isArray(b.lines) ? b.lines : []) as Record<string, unknown>[];
      if (lines.length === 0) errors.push({ field: 'lines', message: 'Add at least one item.' });
      lines.forEach((l, i) => {
        if (!mockStore.items.some((x) => x.id === l.item_id && x.status === 'active'))
          errors.push({
            field: `lines.${i}.item_id`,
            message: 'Only active items can be moved.',
          });
        if (!Number.isInteger(l.quantity) || (l.quantity as number) < 1)
          errors.push({
            field: `lines.${i}.quantity`,
            message: 'Enter a whole number, 1 or more.',
          });
      });
      if (errors.length || !from || !to) return invalid(errors);
      // A Branch Admin moves the own branch's stock only; a warehouse move is Super Admin only.
      if (from.kind === 'warehouse' && mockSession.role !== 'super_admin') return forbidden();
      if (mockSession.role === 'branch_admin' && from.id !== me().working_branch?.id)
        return err(403, 'wrong_branch', 'You can only move your own branch stock.');
      for (const l of lines) {
        const item = byId(mockStore.items, l.item_id)!;
        const have =
          mockStore.stock.find((r) => r.location_id === from.id && r.item_id === item.id)
            ?.available ?? 0;
        if (have < (l.quantity as number))
          return err(
            409,
            'insufficient_stock',
            `Not enough ${item.name} at ${from.name}: ${have} available.`,
            [{ field: `lines.${lines.indexOf(l)}.quantity`, message: `Only ${have} available.` }],
          );
      }
      const id = mockStore.dispatches.length + 1;
      const made: S['Dispatch'] = {
        id,
        reference: `TRF-${String(id).padStart(6, '0')}`,
        origin: from,
        destination: to,
        status: 'in_transit',
        lines: lines.map((l, i) => {
          const item = byId(mockStore.items, l.item_id)!;
          const row = stockRow(from.id, item);
          row.reserved += l.quantity as number;
          row.available -= l.quantity as number;
          return {
            id: id * 100 + i,
            item_id: item.id,
            sku: item.sku,
            item_name: item.name,
            qty_sent: l.quantity as number,
            qty_received: null,
            qty_accepted: null,
            qty_rejected: null,
            shortfall: 0,
            line_note: null,
          };
        }),
        dispatched_at: d.t,
        dispatched_by: me().user.login_id,
        received_at: null,
        received_by: null,
        receive_note: null,
        has_open_discrepancy: false,
      };
      mockStore.dispatches.push(made);
      return HttpResponse.json(made, { status: 201 });
    }),
  ),

  // ---- Notifications (contract 0.10.0): only the caller's own; the bell is a later step. ----
  http.get(
    '/api/v1/notifications/',
    authed(({ request }) => {
      const p = new URL(request.url).searchParams;
      const unread = p.get('unread');
      return paged(
        request,
        [...mockStore.notifications]
          .reverse()
          .filter(
            (n) =>
              (unread === null || n.is_read === (unread === 'false')) &&
              (!p.get('type') || n.type === p.get('type')),
          ),
      );
    }),
  ),
  post(
    '/api/v1/notifications/read-all/',
    writeAuthed(() => {
      const unread = mockStore.notifications.filter((n) => !n.is_read);
      for (const n of unread) {
        Object.assign(n, { is_read: true, read_at: d.t });
      }
      return HttpResponse.json({ marked: unread.length } satisfies S['MarkAllReadResult']);
    }),
  ),
  post(
    '/api/v1/notifications/:id/read/',
    writeAuthed(({ params }) => {
      const n = byId(mockStore.notifications, params.id);
      if (!n) return notFound();
      if (!n.is_read) Object.assign(n, { is_read: true, read_at: d.t });
      return HttpResponse.json(n);
    }),
  ),

  // ---- Warehouse stock adjustments (contract 0.10.0; the screen is a later step, the mock follows the contract). ----
  http.get(
    '/api/v1/stock-adjustments/',
    authed(({ request }) =>
      me().permissions.includes('warehouse.adjust')
        ? paged(request, [...mockStore.adjustments].reverse())
        : forbidden(),
    ),
  ),
  http.get(
    '/api/v1/stock-adjustments/:id/',
    authed(({ params }) => {
      if (!me().permissions.includes('warehouse.adjust')) return forbidden();
      const row = byId(mockStore.adjustments, params.id);
      return row ? HttpResponse.json(row) : notFound();
    }),
  ),
  post(
    '/api/v1/stock-adjustments/',
    writeAuthed(async ({ request }) => {
      if (!me().permissions.includes('warehouse.adjust')) return forbidden();
      const b = await readJson(request);
      const wh = resolveWarehouse(b.warehouse_id);
      if (wh instanceof Response) return wh;
      const kinds = ['damage', 'loss', 'found', 'count_correction'];
      const errors: S['Error']['errors'] = [];
      if (!kinds.includes(String(b.reason_type)))
        errors.push({ field: 'reason_type', message: 'Choose a reason type.' });
      const reason = text(b.reason, '').trim();
      if (!reason) errors.push({ field: 'reason', message: 'Give a reason.' });
      const lines = (Array.isArray(b.lines) ? b.lines : []) as Record<string, unknown>[];
      if (lines.length === 0) errors.push({ field: 'lines', message: 'Add at least one item.' });
      const made: S['StockAdjustment']['lines'] = [];
      lines.forEach((l, i) => {
        const item = byId(mockStore.items, l.item_id);
        if (!item) {
          errors.push({ field: `lines.${i}.item_id`, message: 'Choose an item.' });
          return;
        }
        const row = stockRow(wh.id, item);
        const count = b.reason_type === 'count_correction';
        const q = count ? l.counted_quantity : l.quantity;
        if (!Number.isInteger(q) || (q as number) < (count ? 0 : 1)) {
          errors.push({
            field: `lines.${i}.${count ? 'counted_quantity' : 'quantity'}`,
            message: 'Enter a whole number.',
          });
          return;
        }
        const delta = count
          ? (q as number) - row.on_hand
          : b.reason_type === 'found'
            ? (q as number)
            : -(q as number);
        if (row.on_hand + delta < row.reserved) {
          errors.push({
            field: `lines.${i}.quantity`,
            message: 'Stock cannot go below what is reserved.',
          });
          return;
        }
        made.push({
          id: mockStore.adjustments.length * 100 + i + 1,
          item_id: item.id,
          sku: item.sku,
          item_name: item.name,
          quantity_delta: delta,
          counted_quantity: count ? (q as number) : null,
          on_hand_after: row.on_hand + delta,
        });
      });
      if (errors.length)
        return errors.some((e) => e.message.startsWith('Stock cannot'))
          ? err(409, 'insufficient_stock', 'Not enough stock for this adjustment.', errors)
          : invalid(errors);
      made.forEach((l) => {
        const row = stockRow(wh.id, byId(mockStore.items, l.item_id)!);
        row.on_hand = l.on_hand_after;
        row.available = row.on_hand - row.reserved;
      });
      const id = mockStore.adjustments.length + 1;
      const adj: S['StockAdjustment'] = {
        id,
        reference: `ADJ-${String(id).padStart(6, '0')}`,
        location_id: wh.id,
        reason_type: b.reason_type as S['StockAdjustment']['reason_type'],
        reason,
        reverses_id: null,
        lines: made,
        created_by: me().user.login_id,
        created_at: d.t,
      };
      mockStore.adjustments.push(adj);
      return HttpResponse.json(adj, { status: 201 });
    }),
  ),

  // ---- Customers (contract 0.10.0). SA and WA see all; BA and FS those with a sale at their branch. ----
  http.get(
    '/api/v1/customers/',
    authed(({ request }) => {
      if (!me().permissions.includes('customers.view')) return forbidden();
      const p = new URL(request.url).searchParams;
      const q = (p.get('search') ?? '').trim().toLowerCase();
      const rows = customersInScope().filter(
        (c) =>
          !q ||
          c.name.toLowerCase().includes(q) ||
          c.phone.replace(/\s/g, '').includes(q.replace(/\s/g, '')),
      );
      const limit = Math.max(Number(p.get('limit')) || 25, 1);
      const offset = Math.max(Number(p.get('offset')) || 0, 0);
      return HttpResponse.json({
        count: rows.length,
        next: offset + limit < rows.length ? `?limit=${limit}&offset=${offset + limit}` : null,
        previous: offset > 0 ? `?limit=${limit}&offset=${Math.max(offset - limit, 0)}` : null,
        results: rows.slice(offset, offset + limit),
      });
    }),
  ),
  http.get(
    '/api/v1/customers/:id/',
    authed(({ params }) => {
      if (!me().permissions.includes('customers.view')) return forbidden();
      const row = customersInScope().find((c) => c.id === Number(params.id));
      return row ? HttpResponse.json(row) : notFound();
    }),
  ),
  patch(
    '/api/v1/customers/:id/',
    writeAuthed(async ({ params, request }) => {
      if (!me().permissions.includes('customers.edit')) return forbidden();
      const row = customersInScope().find((c) => c.id === Number(params.id));
      if (!row) return notFound();
      const b = await readJson(request);
      const errors: S['Error']['errors'] = [];
      if (b.name !== undefined && !text(b.name, '').trim())
        errors.push({ field: 'name', message: 'Enter the customer name.' });
      if (
        b.email !== undefined &&
        text(b.email, '') !== '' &&
        !/^\S+@\S+\.\S+$/.test(text(b.email, ''))
      )
        errors.push({ field: 'email', message: 'Enter a valid email address.' });
      if (errors.length) return invalid(errors);
      row.name = text(b.name, row.name).trim();
      row.email = text(b.email, row.email).trim();
      row.updated_at = d.t;
      return HttpResponse.json(row);
    }),
  ),
  http.get(
    '/api/v1/customers/:id/sales/',
    authed(({ params }) => {
      if (!me().permissions.includes('customers.view')) return forbidden();
      const customer = customersInScope().find((c) => c.id === Number(params.id));
      if (!customer) return notFound();
      const own = ownBranchId();
      const mine = mockStore.sales
        .filter(
          (s) => s.customer?.id === customer.id && (own === undefined || s.location.id === own),
        )
        .reverse();
      const done = mine.filter((s) => s.status === 'completed');
      const cents = done.reduce((n, s) => n + Math.round(Number(s.total) * 100), 0);
      const money = (c: number) => (c / 100).toFixed(2);
      return HttpResponse.json({
        customer,
        summary: {
          sales_count: done.length,
          lifetime_spend: money(cents),
          average_sale: money(done.length ? Math.round(cents / done.length) : 0),
          first_purchase_at: done.at(-1)?.sold_at ?? null,
          last_purchase_at: done[0]?.sold_at ?? null,
          branches_used: [...new Set(done.map((s) => s.location.name))],
        },
        sales: mine.map((s) => ({
          id: s.id,
          reference: s.reference,
          branch_name: s.location.name,
          status: s.status,
          total: s.total,
          sold_at: s.sold_at,
          payment_method: s.payment_method,
          lines: s.lines.map((l) => ({
            item_id: l.item_id,
            sku: l.sku,
            item_name: l.item_name,
            quantity: l.quantity,
            unit_price: l.unit_price,
            line_total: l.line_total,
          })),
        })),
      } satisfies S['CustomerSalesHistory']);
    }),
  ),

  // ---- CSV import (contract 0.4.0). ----
  post(
    '/api/v1/item-imports/',
    writeAuthed(async ({ request }) => {
      if (mockSession.role !== 'super_admin' && mockSession.role !== 'warehouse_admin')
        return forbidden();
      let form: FormData;
      try {
        form = await request.formData();
      } catch {
        return invalid([{ field: 'file', message: 'Send the CSV as a file.' }]);
      }
      const mode = form.get('dry_run');
      if (mode !== 'true' && mode !== 'false')
        return invalid([{ field: 'dry_run', message: 'dry_run must be true or false.' }]);
      const file = form.get('file');
      if (!(file instanceof Blob))
        return invalid([{ field: 'file', message: 'Choose a CSV file.' }]);
      if (file.size > 2 * 1024 * 1024)
        return err(413, 'payload_too_large', 'The file is over 2 MB.');
      const loc = form.get('location_id');
      if (mockSession.role === 'super_admin' && !loc)
        return invalid([{ field: 'location_id', message: 'Choose a location.' }]);
      const locationId = mockSession.role === 'warehouse_admin' ? d.warehouse.id : Number(loc);
      const r = checkCsv(
        await file.text(),
        mockStore.items.map((i) => i.sku),
        mockStore.categories.map((c) => ({
          name: c.name,
          keys: (c.attributes ?? []).map((a) => a.internal_key),
        })),
      );
      const commit = mode === 'false' && r.errors.length === 0;
      if (commit) {
        mockStore.imports += 1;
        commitCsv(await file.text(), locationId);
      }
      return HttpResponse.json({
        ...r,
        dry_run: mode === 'true',
        committed: commit,
        batch_reference: commit ? `IMP-${String(mockStore.imports).padStart(6, '0')}` : null,
        location_id: locationId,
      } satisfies S['ItemImportReport']);
    }),
  ),

  // ---- Branch adjustment requests (contract 1.1.0, B16.1; screens F18.1). Filing changes no stock; approval posts it. ----
  http.get(
    '/api/v1/branch-adjustments/',
    authed(({ request }) => {
      if (!branchAdjustAllowed()) return forbidden();
      const status = new URL(request.url).searchParams.get('status');
      return paged(
        request,
        [...mockStore.branchAdjustments]
          .reverse()
          .filter(inAdjustScope)
          .filter((r) => !status || r.status === status),
      );
    }),
  ),
  post(
    '/api/v1/branch-adjustments/',
    writeAuthed(async ({ request }) => {
      if (!me().permissions.includes('adjustments.request')) return forbidden();
      const b = await readJson(request);
      const errors: S['Error']['errors'] = [];
      const kinds = ['damage', 'loss', 'found', 'count_correction', 'reversal'];
      if (!kinds.includes(String(b.reason_type)))
        errors.push({ field: 'reason_type', message: 'Choose a reason type.' });
      const reason = text(b.reason, '').trim();
      if (!reason) errors.push({ field: 'reason', message: 'Give a reason.' });
      // A reversal takes its branch from the adjustment it reverses.
      const reversed = byId(mockStore.branchAdjustments, b.reverses_id);
      const branch =
        b.reason_type === 'reversal' && reversed && me().all_branches
          ? mockStore.branches.find((x) => x.id === reversed.branch_id)
          : me().all_branches
            ? mockStore.branches.find((x) => x.id === b.branch_id && x.kind === 'branch')
            : mockStore.branches.find((x) => x.id === me().working_branch?.id);
      if (!branch) errors.push({ field: 'branch_id', message: 'Choose a branch.' });
      const reversal = b.reason_type === 'reversal';
      const lines: S['BranchAdjustmentRequest']['lines'] = [];
      let original: S['BranchAdjustmentRequest'] | undefined;
      if (reversal) {
        original = byId(mockStore.branchAdjustments, b.reverses_id);
        if (!original || (branch && original.branch_id !== branch.id))
          errors.push({ field: 'reverses_id', message: 'Choose an adjustment to reverse.' });
        else if (original.status !== 'approved' || original.reason_type === 'reversal')
          return err(
            409,
            'conflict',
            'Only an approved adjustment can be reversed, and a reversal cannot.',
          );
        else if (
          mockStore.branchAdjustments.some(
            (r) => r.reverses_id === original!.id && r.status !== 'rejected',
          )
        )
          return err(409, 'conflict', 'This adjustment already has a reversal.');
      } else {
        const sent = (Array.isArray(b.lines) ? b.lines : []) as Record<string, unknown>[];
        if (sent.length === 0) errors.push({ field: 'lines', message: 'Add at least one item.' });
        const count = b.reason_type === 'count_correction';
        sent.forEach((l, i) => {
          const item = byId(mockStore.items, l.item_id);
          const q = count ? l.counted_quantity : l.quantity;
          if (!item) errors.push({ field: `lines.${i}.item_id`, message: 'Choose an item.' });
          else if (!Number.isInteger(q) || (q as number) < (count ? 0 : 1))
            errors.push({
              field: `lines.${i}.${count ? 'counted_quantity' : 'quantity'}`,
              message: 'Enter a whole number.',
            });
          else
            lines.push({
              id: i + 1,
              item_id: item.id,
              sku: item.sku,
              item_name: item.name,
              quantity: count ? null : (q as number),
              counted_quantity: count ? (q as number) : null,
            });
        });
      }
      if (errors.length || !branch) return invalid(errors);
      const id = mockStore.branchAdjustments.length + 1;
      const row: S['BranchAdjustmentRequest'] = {
        id,
        reference: `ADQ-${String(id).padStart(6, '0')}`,
        branch_id: branch.id,
        branch_name: branch.name,
        reason_type: b.reason_type as S['BranchAdjustmentRequest']['reason_type'],
        reason,
        status: 'pending',
        reverses_id: original?.id ?? null,
        reverses_reference: original?.reference ?? null,
        lines,
        requested_by: me().user.login_id,
        requested_role: mockSession.role,
        created_at: d.t,
        decision: null,
      };
      mockStore.branchAdjustments.push(row);
      return HttpResponse.json(row, { status: 201 });
    }),
  ),
  http.get(
    '/api/v1/branch-adjustments/:id/',
    authed(({ params }) => {
      if (!branchAdjustAllowed()) return forbidden();
      const row = byId(mockStore.branchAdjustments, params.id);
      return row && inAdjustScope(row) ? HttpResponse.json(row) : notFound();
    }),
  ),
  post(
    '/api/v1/branch-adjustments/:id/decision/',
    writeAuthed(async ({ params, request }) => {
      if (!me().permissions.includes('adjustments.approve')) return forbidden();
      const row = byId(mockStore.branchAdjustments, params.id);
      if (!row || !inAdjustScope(row)) return notFound();
      const self = row.requested_by === me().user.login_id;
      if (self && !me().all_branches)
        return err(403, 'forbidden', 'You cannot decide your own request.');
      if (row.status !== 'pending')
        return err(409, 'conflict', 'This request was already decided.');
      const b = await readJson(request);
      if (b.decision !== 'approved' && b.decision !== 'rejected')
        return invalid([{ field: 'decision', message: 'Choose approved or rejected.' }]);
      const note = text(b.note, '').trim();
      if (b.decision === 'rejected' && !note)
        return invalid([{ field: 'note', message: 'Give a reason for rejecting.' }]);
      let posted: { item_id: number; delta: number }[] = [];
      if (b.decision === 'approved') {
        const original = row.reverses_id
          ? byId(mockStore.branchAdjustments, row.reverses_id)
          : undefined;
        posted = original
          ? (adjustDeltas.get(original.id) ?? []).map((x) => ({ ...x, delta: -x.delta }))
          : row.lines.map((l) => {
              const on = stockRow(row.branch_id, byId(mockStore.items, l.item_id)!).on_hand;
              const delta =
                row.reason_type === 'count_correction'
                  ? (l.counted_quantity ?? 0) - on
                  : row.reason_type === 'found'
                    ? (l.quantity ?? 0)
                    : -(l.quantity ?? 0);
              return { item_id: l.item_id, delta };
            });
        const short = posted.findIndex((x) => {
          const sr = stockRow(row.branch_id, byId(mockStore.items, x.item_id)!);
          return sr.on_hand + x.delta < sr.reserved;
        });
        if (short >= 0)
          return err(409, 'insufficient_stock', 'Stock cannot go below what is reserved.', [
            {
              field: `lines.${short}.quantity`,
              message: 'Stock cannot go below what is reserved.',
            },
          ]);
        posted.forEach((x) => {
          const sr = stockRow(row.branch_id, byId(mockStore.items, x.item_id)!);
          sr.on_hand += x.delta;
          sr.available = sr.on_hand - sr.reserved;
        });
        adjustDeltas.set(row.id, posted);
      }
      row.status = b.decision;
      row.decision = {
        decision: b.decision,
        note,
        decided_by: me().user.login_id,
        decided_role: mockSession.role,
        decided_at: d.t,
        is_self_approval: self,
        adjustment_id: b.decision === 'approved' ? 900 + row.id : null,
        adjustment_reference:
          b.decision === 'approved' ? `ADJ-${String(900 + row.id).padStart(6, '0')}` : null,
      };
      return HttpResponse.json(row);
    }),
  ),

  // ---- CSV import review (contract 1.2.0, CR10): review writes nothing; confirm re-checks and imports all or nothing. ----
  post(
    '/api/v1/item-imports/review/',
    writeAuthed(async ({ request }) => {
      if (mockSession.role !== 'super_admin' && mockSession.role !== 'warehouse_admin')
        return forbidden();
      let form: FormData;
      try {
        form = await request.formData();
      } catch {
        return invalid([{ field: 'file', message: 'Send the CSV as a file.' }]);
      }
      const file = form.get('file');
      if (!(file instanceof Blob))
        return invalid([{ field: 'file', message: 'Choose a CSV file.' }]);
      if (file.size > 2 * 1024 * 1024)
        return err(413, 'payload_too_large', 'The file is over 2 MB.');
      const loc = form.get('location_id');
      if (mockSession.role === 'super_admin' && !loc)
        return invalid([{ field: 'location_id', message: 'Choose a location.' }]);
      const locationId = mockSession.role === 'warehouse_admin' ? d.warehouse.id : Number(loc);
      const { ignored, rows } = csvReviewRows(await file.text(), importCategories());
      if (rows.length === 0) return invalid([{ field: 'file', message: 'The file has no rows.' }]);
      return HttpResponse.json({
        location_id: locationId,
        rows: rows.length,
        ignored_columns: ignored,
        ...reviewRows(
          rows,
          mockStore.items.map((i) => i.sku),
          importCategories(),
        ),
        committed: false,
        batch_reference: null,
      } satisfies S['ItemImportReview']);
    }),
  ),
  post(
    '/api/v1/item-imports/confirm/',
    writeAuthed(async ({ request }) => {
      if (mockSession.role !== 'super_admin' && mockSession.role !== 'warehouse_admin')
        return forbidden();
      const b = await readJson(request);
      if (!Array.isArray(b.rows) || b.rows.length === 0)
        return invalid([{ field: 'rows', message: 'Send the rows to import.' }]);
      if (mockSession.role === 'super_admin' && typeof b.location_id !== 'number')
        return invalid([{ field: 'location_id', message: 'Choose a location.' }]);
      const locationId =
        mockSession.role === 'warehouse_admin' ? d.warehouse.id : (b.location_id as number);
      const rows = (b.rows as ReviewRow[]).map((r) => ({ row: r.row, cells: { ...r.cells } }));
      const piles = reviewRows(
        rows,
        mockStore.items.map((i) => i.sku),
        importCategories(),
      );
      const commit = piles.to_fix.length === 0 && piles.ready.length > 0;
      let created = 0;
      let existing = 0;
      let total = 0;
      if (commit) {
        const known = new Set(mockStore.items.map((i) => i.sku));
        for (const r of piles.ready) {
          if (r.cells.sku && known.has(r.cells.sku)) existing += 1;
          else created += 1;
          total += Number(r.cells.opening_quantity);
        }
        mockStore.imports += 1;
        commitCsv(
          piles.ready.map((r) => r.cells),
          locationId,
        );
      }
      return HttpResponse.json({
        ...piles,
        location_id: locationId,
        rows: rows.length,
        ignored_columns: [],
        committed: commit,
        batch_reference: commit ? `IMP-${String(mockStore.imports).padStart(6, '0')}` : null,
        imported: commit ? piles.ready.length : 0,
        items_created: created,
        items_existing: existing,
        opening_quantity_total: total,
      } satisfies S['ItemImportConfirmReport']);
    }),
  ),

  // ---- Contract 1.0.0: receipt sharing, public receipt, stored report history, price requests, item pictures. ----
  http.get(
    '/api/v1/receipts/:number/shares/',
    authed(({ params }) => {
      if (!me().permissions.includes('receipts.download')) return forbidden();
      const sale = mockStore.sales.find(
        (x) => x.receipt_number === params.number || x.credit_note_number === params.number,
      );
      const own = ownBranchId();
      if (!sale || (own !== undefined && sale.location.id !== own)) return notFound();
      return HttpResponse.json(
        [...(mockStore.shares[String(params.number)] ?? [])].reverse().map((x) => stripToken(x)),
      );
    }),
  ),
  post(
    '/api/v1/receipts/:number/shares/',
    writeAuthed(async ({ request, params }) => {
      if (!me().permissions.includes('receipts.download')) return forbidden();
      const sale = mockStore.sales.find(
        (x) => x.receipt_number === params.number || x.credit_note_number === params.number,
      );
      const own = ownBranchId();
      if (!sale || (own !== undefined && sale.location.id !== own)) return notFound();
      const b = await readJson(request);
      if (b.channel !== 'link' && b.channel !== 'email')
        return invalid([{ field: 'channel', message: 'Choose link or email.' }]);
      const hours = b.expires_in_hours === undefined ? 72 : b.expires_in_hours;
      if (!Number.isInteger(hours) || (hours as number) < 1 || (hours as number) > 720)
        return invalid([{ field: 'expires_in_hours', message: 'Use 1 to 720 hours.' }]);
      const to = text(b.email, sale.customer?.email ?? '');
      if (b.channel === 'email' && !/^\S+@\S+\.\S+$/.test(to))
        return invalid([{ field: 'email', message: 'Enter a valid email address.' }]);
      const list = (mockStore.shares[String(params.number)] ??= []);
      const token =
        `tok${String(list.length + 1).padStart(2, '0')}${String(params.number).replace(/\W/g, '')}`.padEnd(
          22,
          'x',
        );
      const made = {
        id: list.length + 1,
        channel: b.channel,
        email_status: b.channel === 'email' ? 'not_configured' : '',
        created_at: d.t,
        expires_at: new Date(Date.parse(d.t) + (hours as number) * 3_600_000).toISOString(),
        revoked_at: null,
        status: 'active',
        view_count: 0,
        last_viewed_at: null,
        token,
      } satisfies S['ReceiptShare'] & { token: string };
      list.push(made);
      const { token: secret, ...share } = made;
      return HttpResponse.json(
        {
          ...share,
          token: secret,
          link: `${globalThis.location.origin}/r/${secret}`,
        } satisfies S['ReceiptShareCreated'],
        { status: 201 },
      );
    }),
  ),
  post(
    '/api/v1/receipts/:number/shares/:id/revoke/',
    writeAuthed(({ params }) => {
      if (!me().permissions.includes('receipts.download')) return forbidden();
      const row = (mockStore.shares[String(params.number)] ?? []).find(
        (x) => x.id === Number(params.id),
      );
      if (!row) return notFound();
      if (!row.revoked_at) Object.assign(row, { revoked_at: d.t, status: 'revoked' });
      return HttpResponse.json(stripToken(row));
    }),
  ),
  http.get('/api/v1/public/receipts/:token/', ({ params }) => {
    for (const [number, list] of Object.entries(mockStore.shares)) {
      const share = list.find((x) => x.token === params.token);
      if (!share) continue;
      if (share.status !== 'active') break;
      share.view_count += 1;
      const sale = mockStore.sales.find(
        (x) => x.receipt_number === number || x.credit_note_number === number,
      )!;
      const credit = sale.credit_note_number === number;
      return HttpResponse.json({
        number,
        kind: credit ? 'credit_note' : 'receipt',
        issued_at: sale.sold_at,
        expires_at: share.expires_at,
        snapshot: {
          kind: credit ? 'credit_note' : 'receipt',
          shop: 'Payless4Laptops',
          branch: sale.location.name,
          sale_reference: sale.reference,
          sold_at: sale.sold_at,
          staff: sale.staff,
          staff_name: sale.staff_name,
          customer: sale.customer ? { name: sale.customer.name } : null,
          payment_method: sale.payment_method,
          lines: sale.lines.map((l) => ({
            sku: l.sku,
            item_name: l.item_name,
            category: '',
            attributes: {},
            quantity: l.quantity,
            unit_price: l.unit_price,
            line_total: l.line_total,
          })),
          total: sale.total,
        },
      } satisfies S['PublicReceipt']);
    }
    return err(404, 'not_found', 'This link is not valid.');
  }),
  http.get('/api/v1/public/receipts/:token/pdf/', ({ params }) => {
    const ok = Object.values(mockStore.shares).some((l) =>
      l.some((x) => x.token === params.token && x.status === 'active'),
    );
    return ok
      ? new Response('%PDF-1.4\n%mock shared receipt\n', {
          headers: { 'Content-Type': 'application/pdf' },
        })
      : err(404, 'not_found', 'This link is not valid.');
  }),

  http.get(
    '/api/v1/report-history/',
    authed(({ request }) => {
      if (!me().permissions.includes('reports.sales') || mockSession.role === 'warehouse_admin')
        return forbidden();
      const p = new URL(request.url).searchParams;
      const own = ownBranchId();
      if (p.get('branch') && own !== undefined && Number(p.get('branch')) !== own)
        return err(403, 'wrong_branch', 'You can only see your own branch.');
      return paged(
        request,
        mockStore.reportHistory.filter(
          (r) =>
            (own === undefined || r.branch?.id === own) &&
            (!p.get('period') || r.period === p.get('period')) &&
            (!p.get('file_format') || r.file_format === p.get('file_format')) &&
            (!p.get('branch') || r.branch?.id === Number(p.get('branch'))),
        ),
      );
    }),
  ),
  http.get(
    '/api/v1/report-history/:id/download/',
    authed(({ params }) => {
      if (!me().permissions.includes('reports.sales') || mockSession.role === 'warehouse_admin')
        return forbidden();
      const own = ownBranchId();
      const row = mockStore.reportHistory.find(
        (r) => r.id === Number(params.id) && (own === undefined || r.branch?.id === own),
      );
      if (!row) return notFound();
      return new Response('stored report\n', {
        headers: {
          'Content-Type':
            row.file_format === 'pdf'
              ? 'application/pdf'
              : row.file_format === 'csv'
                ? 'text/csv'
                : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
          'Content-Disposition': `attachment; filename="sales-${row.period_key}.${row.file_format}"`,
        },
      });
    }),
  ),

  http.get(
    '/api/v1/price-requests/',
    authed(({ request }) => {
      if (!me().permissions.includes('price_requests.view')) return forbidden();
      const p = new URL(request.url).searchParams;
      const own = ownBranchId();
      return paged(
        request,
        [...mockStore.priceRequests]
          .reverse()
          .filter(
            (r) =>
              (own === undefined || r.branch_id === own) &&
              (!p.get('status') || r.status === p.get('status')) &&
              (!p.get('item_id') || r.item_id === Number(p.get('item_id'))),
          ),
      );
    }),
  ),
  post(
    '/api/v1/price-requests/',
    writeAuthed(async ({ request }) => {
      if (!me().permissions.includes('price_requests.submit')) return forbidden();
      const b = await readJson(request);
      const item = byId(mockStore.items, b.item_id);
      const branch = me().working_branch;
      const errors: S['Error']['errors'] = [];
      if (!item) errors.push({ field: 'item_id', message: 'Choose an item.' });
      if (typeof b.proposed_max !== 'string' || !/^\d+\.\d{2}$/.test(b.proposed_max))
        errors.push({ field: 'proposed_max', message: 'Enter a price such as 1250.00.' });
      if (
        b.proposed_min != null &&
        (typeof b.proposed_min !== 'string' || !/^\d+\.\d{2}$/.test(b.proposed_min))
      )
        errors.push({ field: 'proposed_min', message: 'Enter a price such as 1000.00.' });
      if (
        typeof b.proposed_min === 'string' &&
        typeof b.proposed_max === 'string' &&
        Number(b.proposed_min) > Number(b.proposed_max)
      )
        errors.push({ field: 'proposed_min', message: 'The minimum cannot be above the maximum.' });
      if (!text(b.reason, '').trim()) errors.push({ field: 'reason', message: 'Give a reason.' });
      if (errors.length || !item || !branch) return invalid(errors);
      if (
        mockStore.priceRequests.some(
          (r) => r.item_id === item.id && r.branch_id === branch.id && r.status === 'pending',
        )
      )
        return err(409, 'conflict', 'This item already has a pending request at your branch.');
      const made: S['PriceRequest'] = {
        id: mockStore.priceRequests.length + 1,
        item_id: item.id,
        sku: item.sku,
        item_name: item.name,
        branch_id: branch.id,
        branch_name: branch.name,
        proposed_max: b.proposed_max as string,
        proposed_min: (b.proposed_min as string | null | undefined) ?? null,
        reason: text(b.reason, '').trim(),
        status: 'pending',
        requested_by: me().user.login_id,
        requested_at: d.t,
        decided_by: null,
        decided_at: null,
        decision_reason: '',
      };
      mockStore.priceRequests.push(made);
      return HttpResponse.json(made, { status: 201 });
    }),
  ),
  ...(['withdraw', 'approve', 'reject'] as const).map((action) =>
    post(
      `/api/v1/price-requests/:id/${action}/`,
      writeAuthed(async ({ request, params }) => {
        const need = action === 'withdraw' ? 'price_requests.submit' : 'price_requests.decide';
        if (!me().permissions.includes(need)) return forbidden();
        const row = byId(mockStore.priceRequests, params.id);
        const own = ownBranchId();
        if (!row || (own !== undefined && row.branch_id !== own)) return notFound();
        const reason = action === 'reject' ? text((await readJson(request)).reason, '').trim() : '';
        if (action === 'reject' && !reason)
          return invalid([{ field: 'reason', message: 'Give a reason.' }]);
        if (row.status !== 'pending')
          return err(409, 'conflict', 'This request is no longer pending.');
        Object.assign(row, {
          status:
            action === 'withdraw' ? 'withdrawn' : action === 'approve' ? 'approved' : 'rejected',
          decided_by: me().user.login_id,
          decided_at: d.t,
          decision_reason: reason,
        });
        if (action === 'approve')
          (mockStore.overrides[row.item_id] ??= []).push({
            branch_id: row.branch_id,
            branch_name: row.branch_name,
            min_price: row.proposed_min ?? '1.00',
            max_price: row.proposed_max,
            reason: row.reason,
            updated_at: d.t,
          });
        return HttpResponse.json(row);
      }),
    ),
  ),

  http.get(
    '/api/v1/items/:id/images/',
    authed(({ params }) => {
      const item = byId(mockStore.items, params.id);
      if (!item) return notFound();
      const list =
        mockStore.images[item.id] ??
        (item.image_url
          ? [{ id: 1, url: item.image_url, position: 1, is_hidden: false, created_at: d.t }]
          : []);
      const manager = me().permissions.includes('items.manage');
      return HttpResponse.json(list.filter((i) => manager || !i.is_hidden));
    }),
  ),
  post(
    '/api/v1/items/:id/images/',
    writeAuthed(({ params }) => {
      if (!me().permissions.includes('items.manage')) return forbidden();
      const item = byId(mockStore.items, params.id);
      if (!item) return notFound();
      const list = (mockStore.images[item.id] ??= item.image_url
        ? [{ id: 1, url: item.image_url, position: 1, is_hidden: false, created_at: d.t }]
        : []);
      if (list.length >= 8) return err(409, 'conflict', 'An item can have at most 8 pictures.');
      const made = {
        id: Math.max(0, ...list.map((i) => i.id)) + 1,
        url: `/media/items/mock-${list.length + 1}.png`,
        position: list.length + 1,
        is_hidden: false,
        created_at: d.t,
      };
      list.push(made);
      if (!item.image_url) saveItem({ ...item, image_url: made.url });
      return HttpResponse.json(made, { status: 201 });
    }),
  ),
  put(
    '/api/v1/items/:id/images/order/',
    writeAuthed(async ({ request, params }) => {
      if (!me().permissions.includes('items.manage')) return forbidden();
      const item = byId(mockStore.items, params.id);
      const list = item ? mockStore.images[item.id] : undefined;
      if (!item || !list) return notFound();
      const ids = (await readJson(request)).ids;
      if (!sameIds(ids, list))
        return invalid([{ field: 'ids', message: 'List every picture exactly once.' }]);
      mockStore.images[item.id] = ids.map((id, i) => ({
        ...list.find((x) => x.id === id)!,
        position: i + 1,
      }));
      return HttpResponse.json(mockStore.images[item.id]);
    }),
  ),
  patch(
    '/api/v1/items/:id/images/:image_id/',
    writeAuthed(async ({ request, params }) => {
      if (!me().permissions.includes('items.manage')) return forbidden();
      const item = byId(mockStore.items, params.id);
      const row = item
        ? mockStore.images[item.id]?.find((x) => x.id === Number(params.image_id))
        : undefined;
      if (!item || !row) return notFound();
      const hide = (await readJson(request)).is_hidden === true;
      const list = mockStore.images[item.id];
      if (
        hide &&
        item.status === 'active' &&
        list.filter((x) => !x.is_hidden && x.id !== row.id).length === 0
      )
        return err(409, 'conflict', 'An active item keeps at least one visible picture.');
      row.is_hidden = hide;
      return HttpResponse.json(row);
    }),
  ),

  http.get(
    '/api/v1/items/:id/price-windows/',
    authed(({ params }) => {
      if (!me().permissions.includes('prices.view_all_ranges')) return forbidden();
      if (!byId(mockStore.items, params.id)) return notFound();
      return HttpResponse.json([...(mockStore.priceWindows[Number(params.id)] ?? [])].reverse());
    }),
  ),
  post(
    '/api/v1/items/:id/price-windows/',
    writeAuthed(async ({ request, params }) => {
      if (!me().permissions.includes('prices.manage')) return forbidden();
      if (!byId(mockStore.items, params.id)) return notFound();
      const b = await readJson(request);
      const errors: S['Error']['errors'] = [];
      const price = /^\d+\.\d{2}$/;
      if (typeof b.min_price !== 'string' || !price.test(b.min_price))
        errors.push({ field: 'min_price', message: 'Enter a price such as 1000.00.' });
      if (typeof b.max_price !== 'string' || !price.test(b.max_price))
        errors.push({ field: 'max_price', message: 'Enter a price such as 1250.00.' });
      if (typeof b.starts_on !== 'string')
        errors.push({ field: 'starts_on', message: 'Choose the first day.' });
      if (typeof b.ends_on !== 'string')
        errors.push({ field: 'ends_on', message: 'Choose the last day.' });
      if (!text(b.reason, '').trim()) errors.push({ field: 'reason', message: 'Give a reason.' });
      if (errors.length) return invalid(errors);
      const list = (mockStore.priceWindows[Number(params.id)] ??= []);
      const branchId = typeof b.branch_id === 'number' ? b.branch_id : null;
      if (
        list.some(
          (w) =>
            w.status !== 'cancelled' &&
            w.branch_id === branchId &&
            !(String(b.ends_on) < w.starts_on || String(b.starts_on) > w.ends_on),
        )
      )
        return err(409, 'conflict', 'Another promotion of this item overlaps these days.');
      const made: S['PriceWindow'] = {
        id: list.length + 1,
        branch_id: branchId,
        branch_name: mockStore.branches.find((x) => x.id === branchId)?.name ?? null,
        min_price: b.min_price as string,
        max_price: b.max_price as string,
        starts_on: b.starts_on as string,
        ends_on: b.ends_on as string,
        reason: text(b.reason, '').trim(),
        status: 'scheduled',
        created_at: d.t,
      };
      list.push(made);
      return HttpResponse.json(made, { status: 201 });
    }),
  ),
  http.delete(
    '/api/v1/items/:id/price-windows/:window_id/',
    authed(
      keyed(({ params }) => {
        if (!me().permissions.includes('prices.manage')) return forbidden();
        const row = (mockStore.priceWindows[Number(params.id)] ?? []).find(
          (w) => w.id === Number(params.window_id),
        );
        if (!row) return notFound();
        if (row.status === 'ended') return err(409, 'conflict', 'This promotion has ended.');
        row.status = 'cancelled';
        return HttpResponse.json(row);
      }),
    ),
  ),
];
