import type { Me } from '../auth/session';

/** Where the audit log lives. The server's `activity` entry (menu or home link) opens this screen. */
export const AUDIT_LOGS_PATH = '/audit-logs';
const AUDIT_KEY = 'activity';

type Entry = Me['menu'][number];

/** A server menu or home link as the app shows it: the `activity` entry becomes Audit Logs. */
export const resolveEntry = (e: Entry): Entry =>
  e.key === AUDIT_KEY ? { ...e, label: 'Audit Logs', path: AUDIT_LOGS_PATH } : e;

export type NavGroupModel = { label: string; items: { key: string; to: string; label: string }[] };

const raw = (e: Entry) => ({ key: e.key, to: e.path, label: e.label });

/**
 * Sections built only from what /me returns, so a screen the server does not list is never shown (CR12 regrouping
 * changes where an entry sits, never who sees it). Audit Logs shows when the server offers the `activity` entry
 * (the entry is the permission signal, the route guard still checks `activity.view`).
 */
/**
 * Screens the server's menu has no slot for (it holds at most 5 entries). Each opens only with the action
 * /me lists for it, so a user without the action never sees the link.
 */
const actionEntries: { permission: Me['permissions'][number]; entry: Entry }[] = [
  {
    permission: 'customers.view',
    entry: { key: 'customers', label: 'Customers', path: '/customers' },
  },
  {
    permission: 'dispatches.create',
    entry: { key: 'assign', label: 'Assign to branches', path: '/assignments/new' },
  },
  {
    permission: 'dispatches.view',
    entry: { key: 'assignments', label: 'Assignments', path: '/assignments' },
  },
  {
    permission: 'warehouse.adjust',
    entry: { key: 'adjust', label: 'Adjust stock', path: '/adjustments' },
  },
  {
    permission: 'adjustments.request',
    entry: { key: 'branch_adjust', label: 'Branch adjustments', path: '/branch-adjustments' },
  },
  {
    permission: 'adjustments.approve',
    entry: { key: 'branch_adjust', label: 'Branch adjustments', path: '/branch-adjustments' },
  },
  {
    permission: 'transfers.branch_to_branch',
    entry: { key: 'transfer', label: 'Transfer stock', path: '/transfers/new' },
  },
  {
    permission: 'price_requests.view',
    entry: { key: 'price_requests', label: 'Price requests', path: '/price-requests' },
  },
  { permission: 'reports.sales', entry: { key: 'reports', label: 'Reports', path: '/reports' } },
  { permission: 'reports.stock', entry: { key: 'reports', label: 'Reports', path: '/reports' } },
  {
    permission: 'shop.content.manage',
    entry: { key: 'store', label: 'Store', path: '/store' },
  },
  {
    permission: 'shop.catalogue.publish',
    entry: { key: 'online_catalogue', label: 'Online catalogue', path: '/online-catalogue' },
  },
  {
    permission: 'shop.settings.manage',
    entry: { key: 'api_keys', label: 'API keys', path: '/api-keys' },
  },
  {
    permission: 'notifications.view',
    entry: { key: 'notifications', label: 'Notifications', path: '/notifications' },
  },
];

/** Services (CR16) joins the menu only while the API says the module is on, and only for a holder of services.view. */
const servicesEntry: Entry = { key: 'services', label: 'Services', path: '/services' };

/** Section order in the drawer. Which entries exist still comes only from /me; this only decides where an entry sits. */
const SECTIONS = [
  'Overview',
  'Stock',
  'Sales',
  'Services',
  'Store',
  'Warehouse',
  'Reports',
  'People and settings',
  'More',
] as const;
export type Section = (typeof SECTIONS)[number];

/** Looks only: the section of a known entry key. An entry not listed here lands in "More", so nothing is ever hidden. */
const sectionOf: Record<string, Section> = {
  home: 'Overview',
  items: 'Stock',
  categories: 'Stock',
  stock: 'Stock',
  find: 'Stock',
  receive: 'Stock',
  adjust: 'Stock',
  branch_adjust: 'Stock',
  transfer: 'Stock',
  shortfalls: 'Stock',
  sell: 'Sales',
  sales: 'Sales',
  customers: 'Sales',
  price_requests: 'Sales',
  services: 'Services',
  store: 'Store',
  online_catalogue: 'Store',
  api_keys: 'Store',
  warehouse: 'Warehouse',
  receive_stock: 'Warehouse',
  dispatch: 'Warehouse',
  assign: 'Warehouse',
  assignments: 'Warehouse',
  reports: 'Reports',
  users: 'People and settings',
  branches: 'People and settings',
  [AUDIT_KEY]: 'People and settings',
};

export function navGroups(
  me: Pick<Me, 'menu' | 'home_links'> & Partial<Pick<Me, 'permissions'>>,
  options: { services?: boolean } = {},
): NavGroupModel[] {
  // The entry is the server's signal; the action must be listed too, so a stale entry never exposes the log.
  const hasAudit =
    [...me.menu, ...me.home_links].some((e) => e.key === AUDIT_KEY) &&
    (me.permissions === undefined || me.permissions.includes('activity.view'));
  const menuPaths = new Set(me.menu.map((e) => e.path));
  const menu = me.menu.filter((e) => e.key !== AUDIT_KEY);
  const linked = me.home_links.filter((e) => e.key !== AUDIT_KEY && !menuPaths.has(e.path));
  const seen = new Set([...menuPaths, ...linked.map((e) => e.path)]);
  const actions = [
    ...actionEntries,
    ...(options.services ? [{ permission: 'services.view' as const, entry: servicesEntry }] : []),
  ]
    .filter((a) => me.permissions?.includes(a.permission) && !seen.has(a.entry.path))
    .map((a) => a.entry)
    .filter((e, i, all) => all.findIndex((x) => x.path === e.path) === i); // one entry for two permissions
  const all = [...menu, ...linked, ...actions].map(raw);
  if (hasAudit) all.push({ key: AUDIT_KEY, to: AUDIT_LOGS_PATH, label: 'Audit Logs' });
  return SECTIONS.map((label) => ({
    label,
    items: all.filter((i) => (sectionOf[i.key] ?? 'More') === label),
  })).filter((s) => s.items.length > 0);
}
