import { describe, expect, it } from 'vitest';
import { me as saMe } from '../mocks/data';
import { AUDIT_LOGS_PATH, navGroups } from './navModel';

const entry = (key: string, label: string, path: string) => ({ key, label, path });

describe('navGroups', () => {
  it('maps the server activity entry to an Audit Logs item under People and settings', () => {
    const groups = navGroups(saMe);
    const section = groups.find((g) => g.label === 'People and settings');
    expect(section?.items).toContainEqual(
      expect.objectContaining({ to: AUDIT_LOGS_PATH, label: 'Audit Logs' }),
    );
    expect(groups.flatMap((g) => g.items).some((i) => i.to === '/activity')).toBe(false);
  });
  it('puts each entry in its area section, in a fixed section order', () => {
    const groups = navGroups({
      menu: [
        entry('users', 'Users', '/users'),
        entry('sell', 'Sell', '/sell'),
        entry('home', 'Home', '/'),
        entry('dispatch', 'Dispatch', '/dispatch'),
        entry('items', 'Items', '/items'),
      ],
      home_links: [entry('reports', 'Reports', '/reports')],
    });
    expect(groups.map((g) => [g.label, g.items.map((i) => i.key)])).toEqual([
      ['Overview', ['home']],
      ['Stock', ['items']],
      ['Sales', ['sell']],
      ['Warehouse', ['dispatch']],
      ['Reports', ['reports']],
      ['People and settings', ['users']],
    ]);
  });
  it('shows an entry it has no section for under More, so nothing the server lists is hidden', () => {
    const groups = navGroups({ menu: [entry('odd', 'Odd', '/odd')], home_links: [] });
    expect(groups).toEqual([{ label: 'More', items: [{ key: 'odd', to: '/odd', label: 'Odd' }] }]);
  });
  it('keeps every entry the server lists, once, whatever the sections', () => {
    const groups = navGroups({
      menu: [entry('home', 'Home', '/'), entry('sell', 'Sell', '/sell')],
      home_links: [entry('sell', 'Sell', '/sell'), entry('find', 'Find', '/find')],
    });
    expect(groups.flatMap((g) => g.items.map((i) => i.to)).sort()).toEqual(['/', '/find', '/sell']);
  });
  it('shows no Audit Logs and no empty group when the server offers no activity entry (Front Staff)', () => {
    const groups = navGroups({ menu: [entry('sell', 'Sell', '/sell')], home_links: [] });
    expect(groups.map((g) => g.label)).toEqual(['Sales']);
  });
  it('finds the activity entry in the menu as well as in the home links', () => {
    const groups = navGroups({
      menu: [entry('activity', 'Activity', '/activity')],
      home_links: [],
    });
    expect(groups.flatMap((g) => g.items).map((i) => i.label)).toEqual(['Audit Logs']);
  });
});
