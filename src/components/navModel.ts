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
 * Groups built only from what /me returns, so a screen the server does not list is never shown.
 * Menu = the server's menu; More = home links it does not repeat; Configure = Audit Logs, when the server
 * offers the `activity` entry (the entry is the permission signal, the route guard still checks `activity.view`).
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
    permission: 'transfers.branch_to_branch',
    entry: { key: 'transfer', label: 'Transfer stock', path: '/transfers/new' },
  },
  {
    permission: 'price_requests.view',
    entry: { key: 'price_requests', label: 'Price requests', path: '/price-requests' },
  },
  { permission: 'reports.sales', entry: { key: 'reports', label: 'Reports', path: '/reports' } },
  { permission: 'reports.stock', entry: { key: 'reports', label: 'Reports', path: '/reports' } },
];

export function navGroups(
  me: Pick<Me, 'menu' | 'home_links'> & Partial<Pick<Me, 'permissions'>>,
): NavGroupModel[] {
  // The entry is the server's signal; the action must be listed too, so a stale entry never exposes the log.
  const hasAudit =
    [...me.menu, ...me.home_links].some((e) => e.key === AUDIT_KEY) &&
    (me.permissions === undefined || me.permissions.includes('activity.view'));
  const menuPaths = new Set(me.menu.map((e) => e.path));
  const menu = me.menu.filter((e) => e.key !== AUDIT_KEY).map(raw);
  const linked = me.home_links.filter((e) => e.key !== AUDIT_KEY && !menuPaths.has(e.path));
  const seen = new Set([...menuPaths, ...linked.map((e) => e.path)]);
  const actions = actionEntries
    .filter((a) => me.permissions?.includes(a.permission) && !seen.has(a.entry.path))
    .map((a) => a.entry)
    .filter((e, i, all) => all.findIndex((x) => x.path === e.path) === i); // one entry for two permissions
  const more = [...linked, ...actions].map(raw);
  return [
    { label: 'Menu', items: menu },
    { label: 'More', items: more },
    {
      label: 'Configure',
      items: hasAudit ? [{ key: AUDIT_KEY, to: AUDIT_LOGS_PATH, label: 'Audit Logs' }] : [],
    },
  ].filter((s) => s.items.length > 0);
}
