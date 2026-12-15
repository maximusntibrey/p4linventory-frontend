import type { components } from '../api/schema';

type S = components['schemas'];

// Mock data only: shapes come from the contract schemas, values are made up for demos.
export const t = '2026-11-23T14:05:00Z';

export const warehouse: S['Branch'] = {
  id: 1,
  kind: 'warehouse',
  branch_type: 'warehouse',
  location_type: 'warehouse',
  code: 'WH',
  name: 'Central Warehouse',
  is_active: true,
  created_at: t,
  updated_at: t,
};
export const branchA: S['Branch'] = {
  id: 2,
  kind: 'branch',
  branch_type: 'branch',
  location_type: 'branch',
  code: 'ACC',
  name: 'Accra Branch',
  is_active: true,
  created_at: t,
  updated_at: t,
};
export const branchB: S['Branch'] = {
  id: 3,
  kind: 'branch',
  branch_type: 'branch',
  location_type: 'branch',
  code: 'KUM',
  name: 'Kumasi Branch',
  is_active: true,
  created_at: t,
  updated_at: t,
};
export const branches = [warehouse, branchA, branchB];
export const byBranch = (id: string | null) => branches.find((b) => String(b.id) === id);

/** CR14 (GET /users/assignment-rules/): what each role may be given. Mirrors the backend defaults. */
export const assignmentRules: S['RoleAssignmentRule'][] = [
  {
    role: 'super_admin',
    permissions: ['manage_prices', 'discount'],
    location_kind: 'none',
    location_required: false,
  },
  {
    role: 'warehouse_admin',
    permissions: ['manage_prices', 'discount'],
    location_kind: 'warehouse',
    location_required: true,
  },
  { role: 'central_warehouse', permissions: [], location_kind: 'none', location_required: false },
  {
    role: 'branch_admin',
    permissions: ['discount'],
    location_kind: 'branch',
    location_required: true,
  },
  {
    role: 'front_staff',
    permissions: ['receive_stock', 'discount'],
    location_kind: 'none',
    location_required: false,
  },
  // Contract 1.3.0 (CR17). The contract gives no table for it: no person permissions, no location [INFERRED, OQ-F17-2].
  { role: 'website_admin', permissions: [], location_kind: 'none', location_required: false },
];

export const users: S['User'][] = [
  {
    id: 1,
    login_id: 'SA-0001',
    full_name: 'Ama Mensah',
    status: 'active',
    roles: ['super_admin'],
    permanent_location_id: null,
    must_change_password: false,
    permissions: [],
    last_login_at: t,
    created_at: t,
  },
  {
    id: 2,
    login_id: 'BA-0001',
    full_name: 'Kofi Boateng',
    status: 'active',
    roles: ['branch_admin'],
    permanent_location_id: branchA.id,
    must_change_password: false,
    permissions: ['receive_stock'],
    last_login_at: null,
    created_at: t,
  },
  {
    id: 3,
    login_id: 'USR-0003',
    full_name: 'Esi Owusu',
    status: 'active',
    roles: ['front_staff'],
    permanent_location_id: null,
    must_change_password: false,
    permissions: [],
    last_login_at: null,
    created_at: t,
  },
  {
    id: 4,
    login_id: 'WA-0001',
    full_name: 'Yaw Asante',
    status: 'active',
    roles: ['warehouse_admin'],
    permanent_location_id: warehouse.id,
    must_change_password: false,
    permissions: [],
    last_login_at: null,
    created_at: t,
  },
  // Mock login for the forced password change: any password except "wrong" or "locked" works.
  {
    id: 5,
    login_id: 'USR-0004',
    full_name: 'Efua Quaye',
    status: 'pending_activation',
    roles: ['front_staff'],
    permanent_location_id: null,
    must_change_password: true,
    permissions: [],
    last_login_at: null,
    created_at: t,
  },
  // The read-only central warehouse user: no permanent location, no cost, no writes.
  {
    id: 6,
    login_id: 'USR-0013',
    full_name: 'Naa Adjei',
    status: 'active',
    roles: ['central_warehouse'],
    permanent_location_id: null,
    must_change_password: false,
    permissions: [],
    last_login_at: null,
    created_at: t,
  },
];

const entry = (key: string, label: string, path: string) => ({ key, label, path });
const menus = {
  super_admin: [
    entry('home', 'Home', '/'),
    entry('items', 'Items', '/items'),
    entry('categories', 'Categories', '/categories'),
    entry('warehouse', 'Warehouse', '/warehouse'),
    entry('branches', 'Branches and warehouses', '/branches'),
    entry('users', 'Users', '/users'),
  ],
  warehouse_admin: [
    entry('home', 'Home', '/'),
    entry('items', 'Items', '/items'),
    entry('categories', 'Categories', '/categories'),
    entry('receive_stock', 'Receive stock', '/receive-stock'),
    entry('dispatch', 'Dispatch', '/dispatch'),
    entry('find', 'Find', '/find'),
  ],
  // The central warehouse user has no dashboard: its landing is the first menu screen.
  central_warehouse: [
    entry('stock', 'Stock', '/stock'),
    entry('receive_stock', 'Receipts', '/receive-stock'),
    entry('dispatch', 'Dispatch', '/dispatch'),
    entry('find', 'Find', '/find'),
  ],
  branch_admin: [
    entry('home', 'Home', '/'),
    entry('sell', 'Sell', '/sell'),
    entry('find', 'Find', '/find'),
    entry('stock', 'Stock', '/stock'),
    entry('receive', 'Receive', '/receive'),
  ],
  front_staff: [
    entry('sell', 'Sell', '/sell'),
    entry('find', 'Find', '/find'),
    entry('stock', 'Stock', '/stock'),
    entry('receive', 'Receive', '/receive'),
    entry('sales', 'Sales', '/sales'),
  ],
} satisfies Record<string, S['Me']['menu']>;

/** Home tiles as /me gives them in contract 0.5.2: the screens the full menus cannot hold. */
const homeLinks = {
  super_admin: [
    entry('activity', 'Activity', '/activity'),
    entry('shortfalls', 'Shortfalls', '/shortfalls'),
    entry('sell', 'Sell', '/sell'),
    entry('find', 'Find', '/find'),
    entry('receive', 'Receive', '/receive'),
    entry('sales', 'Sales', '/sales'),
  ],
  warehouse_admin: [
    entry('activity', 'Activity', '/activity'),
    entry('shortfalls', 'Shortfalls', '/shortfalls'),
  ],
  branch_admin: [
    entry('activity', 'Activity', '/activity'),
    entry('shortfalls', 'Shortfalls', '/shortfalls'),
    entry('sales', 'Sales', '/sales'),
  ],
  central_warehouse: [],
  front_staff: [],
} satisfies Record<string, S['Me']['home_links']>;

export const me: S['Me'] = {
  user: users[0],
  active_role: 'super_admin',
  // The Super Admin works across all branches and is never asked to pick one.
  working_branch: null,
  must_pick_branch: false,
  all_branches: true,
  can_assign_multiple_roles: true,
  must_change_password: false,
  permissions: [
    'shop.content.manage',
    'shop.catalogue.publish',
    'shop.settings.manage',
    'users.manage',
    'users.view',
    'branches.manage',
    'branches.view',
    'working_branch.select',
    'items.view',
    'items.manage',
    'items.view_cost',
    'prices.manage',
    'stock.view',
    'stock.lookup_other_branches',
    'goods_receipts.manage',
    'dispatches.create',
    'dispatches.view',
    'dispatches.waiting',
    'dispatches.receive',
    'sales.record',
    'receipts.download',
    'sales.cancel',
    'items.import',
    'activity.view',
    'shortfalls.resolve',
    'find.use',
    'dashboard.view',
    'prices.view_all_ranges',
    'warehouse.view',
    'reports.sales',
    'reports.stock',
    'price_requests.decide',
    'price_requests.view',
    'warehouse.adjust',
    'transfers.branch_to_branch',
    'customers.view',
    'customers.edit',
    'adjustments.request',
    'adjustments.approve',
    'notifications.view',
    'services.view',
    'services.manage',
    'services.assign',
    'services.catalog.manage',
    'services.settings.manage',
  ],
  menu: menus.super_admin,
  home_links: homeLinks.super_admin,
  catalog: { has_active_category: true, can_create_categories: true },
};

/** The mock Website Admin (login WEB-0001). Kept out of `users` so the staff lists and counts stay as they are. */
export const websiteAdminUser: S['User'] = {
  id: 90,
  login_id: 'WEB-0001',
  full_name: 'Yaw Adjei',
  status: 'active',
  roles: ['website_admin'],
  permanent_location_id: null,
  must_change_password: false,
  permissions: [],
  last_login_at: null,
  created_at: t,
};

/** Mock sessions by role. Menus follow the FE requirements table; Branch Admin and Front Staff get no cost permission. */
export type MockRole =
  | 'super_admin'
  | 'warehouse_admin'
  | 'central_warehouse'
  | 'branch_admin'
  | 'front_staff'
  | 'website_admin';
export const meByRole: Record<MockRole, S['Me']> = {
  super_admin: me,
  warehouse_admin: {
    must_change_password: false,
    menu: menus.warehouse_admin,
    home_links: homeLinks.warehouse_admin,
    must_pick_branch: false,
    all_branches: false,
    can_assign_multiple_roles: false,
    user: users[3],
    active_role: 'warehouse_admin',
    working_branch: warehouse,
    catalog: { has_active_category: true, can_create_categories: true },
    permissions: [
      'price_requests.decide',
      'price_requests.view',
      'branches.view',
      'items.view',
      'items.manage',
      'items.view_cost',
      'prices.manage',
      'stock.view',
      'stock.lookup_other_branches',
      'goods_receipts.manage',
      'goods_receipts.view',
      'items.import',
      'dispatches.create',
      'dispatches.view',
      'activity.view',
      'shortfalls.resolve',
      'find.use',
      'dashboard.view',
      'prices.view_all_ranges',
      'warehouse.view',
      'reports.stock',
      'warehouse.adjust',
      'customers.view',
      'customers.edit',
      'notifications.view',
      'services.view',
      'services.manage',
      'services.assign',
      'services.catalog.manage',
    ],
  },
  central_warehouse: {
    must_change_password: false,
    menu: menus.central_warehouse,
    home_links: homeLinks.central_warehouse,
    must_pick_branch: false,
    all_branches: false,
    can_assign_multiple_roles: false,
    user: users[5],
    active_role: 'central_warehouse',
    working_branch: null,
    catalog: { has_active_category: true, can_create_categories: false },
    permissions: [
      'branches.view',
      'items.view',
      'stock.view',
      'stock.lookup_other_branches',
      'dispatches.view',
      'find.use',
      'goods_receipts.view',
      'dispatches.create',
      'warehouse.view',
      'warehouse.adjust',
      'reports.stock',
      'notifications.view',
    ],
  },
  branch_admin: {
    must_change_password: false,
    menu: menus.branch_admin,
    home_links: homeLinks.branch_admin,
    must_pick_branch: false,
    all_branches: false,
    can_assign_multiple_roles: false,
    user: users[1],
    active_role: 'branch_admin',
    working_branch: branchA,
    catalog: { has_active_category: true, can_create_categories: false },
    permissions: [
      'price_requests.submit',
      'price_requests.view',
      'branches.view',
      'items.view',
      'stock.view',
      'warehouse.view',
      'reports.sales',
      'reports.stock',
      'dispatches.view',
      'dispatches.waiting',
      'dispatches.receive',
      'sales.record',
      'receipts.download',
      'sales.cancel',
      'activity.view',
      'shortfalls.resolve',
      'find.use',
      'dashboard.view',
      'transfers.branch_to_branch',
      'customers.view',
      'adjustments.request',
      'adjustments.approve',
      'notifications.view',
      'services.view',
      'services.manage',
      'services.assign',
    ],
  },
  front_staff: {
    must_change_password: false,
    menu: menus.front_staff,
    home_links: homeLinks.front_staff,
    must_pick_branch: false,
    all_branches: false,
    can_assign_multiple_roles: false,
    user: users[2],
    active_role: 'front_staff',
    working_branch: branchA,
    catalog: { has_active_category: true, can_create_categories: false },
    permissions: [
      'working_branch.select',
      'items.view',
      'stock.view',
      'dispatches.waiting',
      'dispatches.receive',
      'sales.record',
      'receipts.download',
      'find.use',
      'customers.view',
      'adjustments.request',
      'notifications.view',
      'services.view',
      'services.manage',
    ],
  },
  // Contract 1.3.0 and 1.11.0 (CR17): Website Admin holds the shop.* actions. Only shop.content.manage has a screen yet (FST5.1).
  website_admin: {
    must_change_password: false,
    menu: [entry('store', 'Store', '/store')],
    home_links: [],
    must_pick_branch: false,
    all_branches: false,
    can_assign_multiple_roles: false,
    user: websiteAdminUser,
    active_role: 'website_admin',
    working_branch: null,
    catalog: { has_active_category: true, can_create_categories: false },
    permissions: ['shop.content.manage', 'shop.catalogue.publish', 'shop.settings.manage'],
  },
};
/** The mock session role for a login ID (WEB-0001 is the Website Admin; an unknown ID is the Super Admin). */
export const roleOfLogin = (loginId: unknown): MockRole | null => {
  if (loginId === websiteAdminUser.login_id) return 'website_admin';
  const role = users.find((u) => u.login_id === loginId)?.roles[0];
  if (role === 'website_admin') return 'website_admin';
  return role ?? 'super_admin';
};

export const dashboard: S['Dashboard'] = {
  role: 'super_admin',
  location: branchA,
  waiting_dispatches: 1,
  in_transit_dispatches: 1,
  active_items: 1,
  stock_per_location: [
    { location_id: 1, location_name: warehouse.name, on_hand: 12, available: 10 },
    { location_id: 2, location_name: branchA.name, on_hand: 3, available: 3 },
  ],
  // The mock handler fills these from the stores, scoped to the caller.
  low_stock_count: 0,
  low_stock: [],
  recent_activity: [],
};

const ev = (
  id: number,
  hour: string,
  user: { id: number; login_id: string; roles: string[] },
  branch: S['Branch'] | null,
  action: string,
  target_type: string,
  target_ref: string,
): S['ActivityEvent'] => ({
  id,
  occurred_at: `2026-11-2${id < 4 ? 3 : 4}T${hour}:00Z`,
  user_id: user.id,
  user_login_id: user.login_id,
  user_role: user.roles[0],
  branch_id: branch?.id ?? null,
  branch_name: branch?.name ?? null,
  location_id: branch?.id ?? null,
  location_name: branch?.name ?? null,
  action,
  target_type,
  target_ref,
  is_self_approval: false,
});
/** Audit events, oldest first (the API lists newest first). Metadata only, no before/after values, no cost. */
export const activityEvents: S['ActivityEvent'][] = [
  ev(1, '08:10', users[3], warehouse, 'goods_receipt_created', 'goods_receipt', 'GRN-000001'),
  ev(2, '09:20', users[3], warehouse, 'dispatch_created', 'dispatch', 'TRF-000001'),
  ev(3, '10:30', users[3], warehouse, 'dispatch_created', 'dispatch', 'TRF-000002'),
  ev(4, '11:45', users[1], branchA, 'dispatch_received', 'dispatch', 'TRF-000003'),
  ev(5, '13:00', users[2], branchA, 'sale_recorded', 'sale', 'SAL-000001'),
  ev(6, '14:05', users[0], null, 'user_created', 'user', 'USR-0004'),
];

let attrId = 0;
const attr = (
  internal_key: string,
  name: string,
  data_type: S['AttributeDataType'],
  extra: { options?: string[]; required?: boolean; locked?: 'name' | 'brand' } = {},
): S['Attribute'] => ({
  id: ++attrId,
  internal_key,
  name,
  data_type,
  options: extra.options ?? [],
  required: extra.required ?? false,
  is_active: true,
  display_order: attrId,
  unit: '',
  help_text: '',
  is_searchable: false,
  show_in_list: false,
  is_locked: extra.locked !== undefined,
  locked_role: extra.locked ?? null,
});
/**
 * B18.1 (CR18): every category carries the locked, required Name and Brand, first in the list. Their ids sit
 * in their own range (1000 up) so the ids of the other attributes stay as they were.
 */
const builtIn = (categoryId: number): S['Attribute'][] =>
  (['name', 'brand'] as const).map((role, i) => ({
    id: 1000 + categoryId * 10 + i,
    internal_key: role,
    name: role === 'name' ? 'Name' : 'Brand',
    data_type: 'text' as const,
    options: [],
    required: true,
    is_active: true,
    display_order: 0,
    unit: '',
    help_text: '',
    is_searchable: false,
    show_in_list: false,
    is_locked: true,
    locked_role: role,
  }));
const variantAttr = () =>
  attr('variant', 'Variant', 'select', {
    options: ['alpha', 'beta', 'gamma'],
    required: true,
  });
/** Generic categories with their attributes (contract). The old fixed fields are now attributes. */
export const categories: S['Category'][] = [
  {
    id: 1,
    internal_key: 'category-one',
    name: 'Category One',
    is_active: true,
    display_order: 1,
    attributes: [
      ...builtIn(1),
      attr('subtype', 'Type', 'select', { options: ['Type A', 'Type B'] }),
      attr('model_name', 'Model', 'text', { required: true }),
      attr('mpn', 'Part number (MPN)', 'text'),
      variantAttr(),
      attr('grade', 'Grade', 'select', { options: ['A', 'B', 'C'] }),
      attr('size_cm', 'Size (cm)', 'number', { required: true }),
      attr('finish', 'Finish', 'select', { options: ['Matte', 'Gloss'] }),
      attr('weight_kg', 'Weight (kg)', 'decimal'),
      attr('fragile', 'Fragile', 'boolean'),
      attr('tags', 'Tags', 'multiselect', { options: ['Red', 'Green', 'Blue'] }),
    ],
  },
  {
    id: 2,
    internal_key: 'category-two',
    name: 'Category Two',
    is_active: true,
    display_order: 2,
    attributes: [
      ...builtIn(2),
      attr('subtype', 'Type', 'select', { options: ['Type C', 'Type D'] }),
      attr('model_name', 'Model', 'text', { required: true }),
      variantAttr(),
    ],
  },
  {
    id: 3,
    internal_key: 'category-three',
    name: 'Category Three',
    is_active: true,
    display_order: 3,
    attributes: [
      ...builtIn(3),
      attr('model_name', 'Model', 'text', { required: true }),
      attr('length_cm', 'Length (cm)', 'number', { required: true }),
      attr('subtype', 'Type', 'select', { options: ['Type E', 'Type F'] }),
      attr('mpn', 'Part number (MPN)', 'text'),
      variantAttr(),
    ],
  },
];
export const items: S['Item'][] = [
  {
    id: 1,
    sku: 'SKU-000001',
    name: 'Item One',
    brand: 'Acme',
    display_name: 'Acme Item One',
    category_id: 1,
    unit_of_measure: 'piece',
    status: 'active',
    dynamic_attributes: {
      name: 'Item One',
      brand: 'Acme',
      subtype: 'Type A',
      model_name: 'M-100',
      mpn: 'P-100',
      variant: 'beta',
      grade: 'A',
      size_cm: 8,
    },
    image_url: null,
    show_on_website: true,
    min_price: '1000.00',
    max_price: '1250.00',
    needs_minimum: false,
    selling_price: '1250.00',
    created_at: t,
    updated_at: t,
  },
  {
    id: 2,
    sku: 'SKU-000002',
    name: 'Item Two',
    brand: 'Acme',
    display_name: 'Acme Item Two',
    category_id: 3,
    unit_of_measure: 'piece',
    status: 'draft',
    dynamic_attributes: {
      name: 'Item Two',
      brand: 'Acme',
      model_name: 'M-200',
      mpn: 'P-200',
      variant: 'alpha',
      length_cm: 65,
    },
    image_url: null,
    show_on_website: false,
    min_price: null,
    max_price: null,
    needs_minimum: false,
    selling_price: null,
    created_at: t,
    updated_at: t,
  },
];

export const stock: S['StockBalance'][] = [
  {
    location_id: warehouse.id,
    location_name: warehouse.name,
    item_id: 1,
    sku: 'SKU-000001',
    item_name: 'Item One',
    on_hand: 12,
    reserved: 2,
    available: 10,
    quarantined: 0,
    reorder_level: 5,
    low_stock: false,
  },
  {
    location_id: branchA.id,
    location_name: branchA.name,
    item_id: 1,
    sku: 'SKU-000001',
    item_name: 'Item One',
    on_hand: 3,
    reserved: 0,
    available: 3,
    quarantined: 1,
    reorder_level: 5,
    low_stock: true,
  },
  {
    location_id: branchB.id,
    location_name: branchB.name,
    item_id: 1,
    sku: 'SKU-000001',
    item_name: 'Item One',
    on_hand: 2,
    reserved: 2,
    available: 0,
    quarantined: 0,
    reorder_level: null,
    low_stock: false,
  },
];

export const stockMovements: S['StockMovement'][] = [
  {
    id: 1,
    created_at: t,
    location_id: warehouse.id,
    location_name: warehouse.name,
    item_id: 1,
    sku: 'SKU-000001',
    item_name: 'Item One',
    bucket: 'on_hand',
    quantity_delta: 12,
    balance_after: 12,
    movement_type: 'supplier_receipt',
    source_type: 'goods_receipt',
    source_ref: 'GRN-000001',
    actor_login_id: 'BA-0001',
    note: '',
  },
];

/** Cost variants, served only by the costed endpoints (SA/WA). Item 2 has had no receipt yet, so its cost is null. */
export const costedItems: S['ItemWithCost'][] = [
  { ...items[0], average_cost: '900.00' },
  { ...items[1], average_cost: null },
];
export const costedStock: S['StockBalanceWithCost'][] = stock.map((row) => ({
  ...row,
  average_cost: '900.00',
}));

export const availability: S['BranchAvailability'][] = [
  {
    branch_id: branchA.id,
    branch_name: branchA.name,
    location_id: branchA.id,
    location_name: branchA.name,
    kind: 'branch',
    quantity: 3,
    max_price: '1250.00',
  },
  {
    branch_id: branchB.id,
    branch_name: branchB.name,
    location_id: branchB.id,
    location_name: branchB.name,
    kind: 'branch',
    quantity: 0,
    max_price: '1250.00',
  },
];

export const goodsReceipt: S['GoodsReceipt'] = {
  id: 1,
  reference: 'GRN-000001',
  location_id: warehouse.id,
  supplier_name: 'Sample Supplier Ltd',
  notes: '',
  lines: [
    {
      id: 1,
      item_id: 1,
      sku: 'SKU-000001',
      item_name: 'Item One',
      quantity: 12,
      unit_cost: '900.00',
    },
  ],
  received_at: t,
  received_by: 'BA-0001',
};

export const dispatch: S['Dispatch'] = {
  id: 1,
  reference: 'TRF-000001',
  origin: warehouse,
  destination: branchA,
  status: 'in_transit',
  lines: [
    {
      id: 1,
      item_id: 1,
      sku: 'SKU-000001',
      item_name: 'Item One',
      qty_sent: 2,
      qty_received: null,
      qty_accepted: null,
      qty_rejected: null,
      shortfall: 0,
      line_note: null,
    },
    {
      id: 2,
      item_id: 2,
      sku: 'SKU-000002',
      item_name: 'Item Two',
      qty_sent: 5,
      qty_received: null,
      qty_accepted: null,
      qty_rejected: null,
      shortfall: 0,
      line_note: null,
    },
  ],
  dispatched_at: t,
  dispatched_by: 'BA-0001',
  received_at: null,
  received_by: null,
  receive_note: null,
  has_open_discrepancy: false,
};

/** A second delivery, waiting at Kumasi. */
const dispatchKumasi: S['Dispatch'] = {
  ...dispatch,
  id: 2,
  reference: 'TRF-000002',
  destination: branchB,
  lines: [{ ...dispatch.lines[0], id: 3, qty_sent: 3 }],
};

/** A delivery already received short: 5 sent, 3 accepted, the rest an open shortfall. */
const dispatchShort: S['Dispatch'] = {
  ...dispatch,
  id: 3,
  reference: 'TRF-000003',
  status: 'partially_received',
  lines: [
    {
      ...dispatch.lines[0],
      id: 4,
      qty_sent: 5,
      qty_received: 3,
      qty_accepted: 3,
      qty_rejected: 0,
      shortfall: 2,
    },
  ],
  received_at: t,
  received_by: 'USR-0003',
  receive_note: 'Two boxes did not arrive.',
  has_open_discrepancy: true,
};

export const dispatches: S['Dispatch'][] = [dispatch, dispatchKumasi, dispatchShort];

/** Customers. Customer 3 has no sale yet, so only SA and WA see it. */
export const customers: S['Customer'][] = [
  {
    id: 1,
    reference: 'CUS-000001',
    name: 'Akua Serwaa',
    phone: '+233241234567',
    email: 'akua@example.com',
    consent_text: '',
    consent_at: null,
    created_at: t,
    updated_at: t,
  },
  {
    id: 2,
    reference: 'CUS-000002',
    name: 'Kojo Annan',
    phone: '+233201112223',
    email: '',
    consent_text: '',
    consent_at: null,
    created_at: t,
    updated_at: t,
  },
  {
    id: 3,
    reference: 'CUS-000003',
    name: 'Ama Boateng',
    phone: '+233551230000',
    email: '',
    consent_text: '',
    consent_at: null,
    created_at: t,
    updated_at: t,
  },
];
const customerOf = (c: S['Customer']) => ({
  id: c.id,
  reference: c.reference,
  name: c.name,
  phone: c.phone,
  email: c.email,
});

/** Sales at Accra: one completed, one cancelled. No cost anywhere (the contract's Sale never carries it). */
export { customerOf };
export const sales: S['Sale'][] = [
  {
    id: 1,
    reference: 'SAL-000001',
    receipt_number: 'RCP-000001',
    credit_note_number: null,
    location: branchA,
    staff: 'WA-0001',
    staff_name: 'Yaw Asante',
    status: 'completed',
    payment_method: 'cash',
    customer: customerOf(customers[0]),
    total: '1250.00',
    sold_at: t,
    lines: [
      {
        id: 101,
        item_id: 1,
        sku: 'SKU-000001',
        item_name: 'Item One',
        quantity: 1,
        unit_price: '1250.00',
        max_price: '1250.00',
        discount: '0.00',
        line_total: '1250.00',
      },
    ],
    cancellation: null,
  },
  {
    id: 2,
    reference: 'SAL-000002',
    receipt_number: 'RCP-000002',
    credit_note_number: 'CRN-000001',
    location: branchA,
    staff: 'WA-0001',
    staff_name: 'Yaw Asante',
    status: 'cancelled',
    payment_method: 'card',
    customer: customerOf(customers[1]),
    total: '2500.00',
    sold_at: t,
    lines: [
      {
        id: 201,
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
    cancellation: {
      reason: 'Customer changed their mind',
      cancelled_by: 'USR-0003',
      cancelled_role: 'branch_admin',
      cancelled_at: t,
    },
  },
];

/** Stored scheduled sales reports (contract 1.0.0 report-history): Accra and all branches. */
export const reportHistory: S['GeneratedReport'][] = [
  {
    id: 1,
    kind: 'sales',
    period: 'daily',
    period_key: '2026-11-22',
    date_from: '2026-11-22',
    date_to: '2026-11-22',
    branch: { id: branchA.id, code: branchA.code, name: branchA.name },
    file_format: 'pdf',
    size: 20480,
    sha256: 'a'.repeat(64),
    generated_at: t,
  },
  {
    id: 2,
    kind: 'sales',
    period: 'weekly',
    period_key: '2026-W47',
    date_from: '2026-11-16',
    date_to: '2026-11-22',
    branch: { id: branchA.id, code: branchA.code, name: branchA.name },
    file_format: 'csv',
    size: 2048,
    sha256: 'b'.repeat(64),
    generated_at: t,
  },
  {
    id: 3,
    kind: 'sales',
    period: 'monthly',
    period_key: '2026-10',
    date_from: '2026-10-01',
    date_to: '2026-10-31',
    branch: null,
    file_format: 'xlsx',
    size: 40960,
    sha256: 'c'.repeat(64),
    generated_at: t,
  },
];

// ---- Services (contract 1.11.0, CR16): seeds for the mock. Customers and jobs sit at branches 2 (Accra) and 3 (Kumasi). ----
export const serviceTypes: S['ServiceType'][] = [
  ['Repair', 'Fix a fault', 90, '50.00', '300.00'],
  ['Installation', 'Install software or hardware', 30, null, null],
  ['Diagnostics', 'Find out what is wrong', 0, '20.00', '60.00'],
  ['Cleaning', 'Clean and service', 0, null, null],
].map(([name, description, warranty, min, max], i) => ({
  id: i + 1,
  name: name as string,
  description: description as string,
  default_warranty_days: warranty as number,
  is_active: name !== 'Cleaning',
  suggested_min: min as string | null,
  suggested_max: max as string | null,
  taxable: false,
  min_deposit_percent: '0.00',
}));

export const serviceSettings: S['ServiceSettings'] = {
  enabled: true,
  tolerance_percent: '10.00',
  tax_enabled: false,
  tax_rate: '0.00',
  quote_validity_days: 14,
  verbal_approval_threshold: '0.00',
  abandoned_days: 90,
  updated_at: t,
};

/** A service customer and the branches that may see them (registered or served there). */
export type MockServiceCustomer = S['ServiceCustomer'] & { branch_ids: number[] };
export const serviceCustomers: MockServiceCustomer[] = [
  ['Akua Serwaa', '+233241234567', 'akua@example.com', [branchA.id]],
  ['Kojo Annan', '+233201112223', '', [branchA.id]],
  ['Ama Boateng', '+233551230000', '', [branchB.id]],
].map(([name, phone, email, branch_ids], i) => ({
  id: i + 1,
  reference: `CUS-${String(i + 1).padStart(6, '0')}`,
  name: name as string,
  phone: phone as string,
  email: email as string,
  address: '',
  notes: '',
  archived: false,
  created_at: t,
  updated_at: t,
  branch_ids: branch_ids as number[],
}));

const jobOf = (
  id: number,
  customer: S['ServiceCustomer'],
  branch: S['Branch'],
  device: string,
  status: S['ServiceJobStatus'],
  fault: string,
): S['ServiceJobDetail'] => ({
  id,
  reference: `SJ-${String(id).padStart(4, '0')}`,
  location_id: branch.id,
  location_name: branch.name,
  customer: {
    id: customer.id,
    reference: customer.reference,
    name: customer.name,
    phone: customer.phone,
  },
  service_type_id: 1,
  service_type_name: 'Repair',
  device_description: device,
  device_brand: '',
  device_model: '',
  accessories: '',
  intake_condition: '',
  password_held: false,
  fault_reported: fault,
  diagnosis: '',
  priority: 'normal',
  expected_ready_date: null,
  provider_type: '',
  technician_id: null,
  technician_name: null,
  vendor_id: null,
  vendor_name: null,
  status,
  version: 1,
  ready_at: null,
  collected_at: null,
  collector_name: '',
  warranty_days: null,
  warranty_expires_on: null,
  charge: '0.00',
  paid_total: '0.00',
  balance: '0.00',
  allowed_transitions: [],
  created_at: t,
  updated_at: t,
  timeline: [
    {
      id: id * 10,
      kind: 'created',
      from_status: '',
      to_status: 'received',
      reason: '',
      data: {},
      actor_name: 'Front Staff',
      actor_role: 'front_staff',
      created_at: t,
    },
  ],
});
export const serviceJobs: S['ServiceJobDetail'][] = [
  jobOf(1, serviceCustomers[0], branchA, 'HP ProBook 450', 'received', 'No power'),
  jobOf(2, serviceCustomers[1], branchA, 'Dell Latitude 5400', 'quoted', 'Slow and hot'),
  jobOf(3, serviceCustomers[2], branchB, 'Lenovo ThinkPad T14', 'diagnosing', 'Broken hinge'),
];

/** An issued quote revision for the quoted job (SJ-0002), so the quote screens have something to approve. */
export const serviceQuotes: S['ServiceQuote'][] = [
  {
    id: 1,
    number: 'SQ-0002-1',
    job_id: 2,
    revision: 1,
    state: 'issued',
    is_current: true,
    expired: false,
    reason: '',
    no_charge: false,
    subtotal: '400.00',
    tax: '0.00',
    total: '400.00',
    valid_until: '2099-01-01',
    created_by_name: 'Front Staff',
    created_at: t,
    issued_at: t,
    approved_by_name: '',
    approval_method: '',
    approval_recorded_by_name: null,
    approved_at: null,
    approval_note: '',
    lines: [
      {
        id: 1,
        line_type: 'labour',
        description: 'Clean fans and repaste',
        quantity: 1,
        unit_price: '150.00',
        line_total: '150.00',
        item_id: null,
        taxable: true,
        is_discount: false,
        discount_reason: '',
      },
      {
        id: 2,
        line_type: 'part',
        description: 'Thermal paste kit',
        quantity: 1,
        unit_price: '250.00',
        line_total: '250.00',
        item_id: 1,
        taxable: true,
        is_discount: false,
        discount_reason: '',
      },
    ],
  },
];
