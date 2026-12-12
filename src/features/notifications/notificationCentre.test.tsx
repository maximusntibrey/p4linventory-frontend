import { describe, expect, it } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { axe } from 'vitest-axe';
import { http } from 'msw';
import { server } from '../../mocks/server';
import { mockStore } from '../../mocks/handlers';
import { apiError, click, type, where } from '../../test/helpers';
import { renderApp } from '../../test/renderApp';

const note = (id: number, type: string, payload: Record<string, unknown> = {}, read = false) => ({
  id,
  type,
  payload,
  created_at: '2026-12-01T10:00:00Z',
  read_at: read ? '2026-12-01T11:00:00Z' : null,
  is_read: read,
});
const h1 = () => screen.findByRole('heading', { level: 1, name: 'Notifications' });
const seed = () =>
  mockStore.notifications.push(
    note(1, 'dispatch_incoming', { reference: 'DSP-000009' }),
    note(2, 'assignment_rejected', { reference: 'DSP-000008', reason: 'Wrong model' }, true),
    note(3, 'something_new', { message: 'Hello there' }),
  );

describe('notification centre (F19.1)', () => {
  it('lists the caller notifications, newest first, with unread in words; axe clean', async () => {
    seed();
    const { container } = renderApp('/notifications', { as: 'branch_admin' });
    await h1();
    const list = await screen.findByRole('list', { name: 'Notifications list' });
    const rows = within(list).getAllByRole('listitem');
    expect(rows).toHaveLength(3);
    expect(within(rows[0]).getByText('Something new')).toBeTruthy();
    expect(within(rows[0]).getByText('Unread')).toBeTruthy();
    expect(within(rows[1]).getByText('A branch rejected an assignment')).toBeTruthy();
    expect(within(rows[1]).queryByText('Unread')).toBeNull();
    expect(within(rows[1]).getByText('DSP-000008: Wrong model')).toBeTruthy();
    expect(await screen.findByText('2 unread of 3')).toBeTruthy();
    expect(await axe(container)).toHaveNoViolations();
  });

  it('filters to unread or read and by kind, asking the API', async () => {
    seed();
    renderApp('/notifications', { as: 'front_staff' });
    await screen.findByText('Something new', { selector: 'p' });
    type('Show', 'true');
    await waitFor(() =>
      expect(screen.queryByText('A branch rejected an assignment', { selector: 'p' })).toBeNull(),
    );
    expect(screen.getByText('Something new', { selector: 'p' })).toBeTruthy();
    type('Show', 'false');
    expect(
      await screen.findByText('A branch rejected an assignment', { selector: 'p' }),
    ).toBeTruthy();
    expect(screen.queryByText('Something new', { selector: 'p' })).toBeNull();
    type('Show', '');
    await screen.findByText('Something new', { selector: 'p' });
    type('Kind', 'dispatch_incoming');
    await waitFor(() => expect(screen.queryByText('Something new', { selector: 'p' })).toBeNull());
    expect(
      screen.getByText('A delivery is on its way to your branch', { selector: 'p' }),
    ).toBeTruthy();
  });

  it('lists a kind the app has no words for in the kind filter, so it can be found', async () => {
    seed();
    renderApp('/notifications', { as: 'branch_admin' });
    await screen.findByText('Something new', { selector: 'p' });
    const kind = screen.getByLabelText('Kind');
    expect(within(kind).getByRole('option', { name: 'Something new' })).toBeTruthy();
    expect(within(kind).getByRole('option', { name: 'All kinds' })).toBeTruthy();
  });

  it('marks one notification as read and updates the bell count', async () => {
    seed();
    renderApp('/notifications', { as: 'branch_admin' });
    await screen.findByText('Something new', { selector: 'p' });
    await screen.findByRole('button', { name: 'Notifications, 2 unread' });
    click('Mark as read: Something new');
    await waitFor(() => expect(mockStore.notifications[2].is_read).toBe(true));
    await screen.findByRole('button', { name: 'Notifications, 1 unread' });
    expect(screen.queryByRole('button', { name: 'Mark as read: Something new' })).toBeNull();
    expect(screen.getByText('1 unread of 3')).toBeTruthy();
  });

  it('marks all as read, disabled when none are unread', async () => {
    seed();
    renderApp('/notifications', { as: 'branch_admin' });
    await screen.findByText('Something new', { selector: 'p' });
    click('Mark all as read');
    await screen.findByRole('button', { name: 'Notifications, 0 unread' });
    expect(mockStore.notifications.every((n) => n.is_read)).toBe(true);
    await waitFor(() =>
      expect(
        (screen.getByRole('button', { name: 'Mark all as read' }) as HTMLButtonElement).disabled,
      ).toBe(true),
    );
  });

  it('opens the screen a notification points to and marks it read', async () => {
    seed();
    renderApp('/notifications', { as: 'branch_admin' });
    await screen.findByText('A delivery is on its way to your branch', { selector: 'p' });
    fireEvent.click(
      screen.getByRole('link', { name: 'Open: A delivery is on its way to your branch' }),
    );
    await waitFor(() => expect(where()).toBe('/receive'));
    await waitFor(() => expect(mockStore.notifications[0].is_read).toBe(true));
  });

  it('shows a friendly empty state and one that says a filter matched nothing', async () => {
    renderApp('/notifications', { as: 'branch_admin' });
    expect(await screen.findByText('No notifications yet')).toBeTruthy();
    type('Show', 'true');
    expect(await screen.findByText('No notifications match')).toBeTruthy();
  });

  it('shows an error with a retry, and a failed mark as read', async () => {
    seed();
    server.use(http.get('/api/v1/notifications/', () => apiError(500, 'server_error', 'Broken.')));
    renderApp('/notifications', { as: 'branch_admin' });
    expect(await screen.findByRole('button', { name: /try again|retry/i })).toBeTruthy();
  });

  it('reports a failed mark as read and keeps the notification unread', async () => {
    seed();
    server.use(
      http.post('/api/v1/notifications/:id/read/', () => apiError(500, 'server_error', 'Broken.')),
    );
    renderApp('/notifications', { as: 'branch_admin' });
    await screen.findByText('Something new', { selector: 'p' });
    click('Mark as read: Something new');
    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(mockStore.notifications[2].is_read).toBe(false);
  });

  it('pages the list', async () => {
    for (let i = 1; i <= 25; i++)
      mockStore.notifications.push(note(i, 'dispatch_incoming', { reference: `DSP-${i}` }));
    renderApp('/notifications', { as: 'branch_admin' });
    await screen.findByText('DSP-25');
    expect(
      screen
        .getAllByRole('listitem')
        .filter((li) => li.closest('[aria-label="Notifications list"]')),
    ).toHaveLength(20);
    expect(screen.queryByText('DSP-1')).toBeNull();
    click(/^Next/);
    expect(await screen.findByText('DSP-1')).toBeTruthy();
  });

  it('is reachable from the menu and from the bell, by keyboard focus', async () => {
    renderApp('/', { as: 'front_staff' });
    const links = await screen.findAllByRole('link', { name: 'Notifications' });
    expect(links[0].getAttribute('href')).toBe('/notifications');
    const bell = await screen.findByRole('button', { name: /^Notifications, \d+ unread$/ });
    bell.focus();
    expect(document.activeElement).toBe(bell);
    fireEvent.click(bell);
    const dialog = await screen.findByRole('dialog', { name: 'Notifications' });
    const all = within(dialog).getByRole('link', { name: 'See all notifications' });
    expect(all.getAttribute('href')).toBe('/notifications');
    fireEvent.click(all);
    await waitFor(() => expect(where()).toBe('/notifications'));
  });

  it('caps a very long badge at 99+ in the text and in the name, so the name holds the visible words', async () => {
    for (let i = 1; i <= 120; i++) mockStore.notifications.push(note(i, 'dispatch_incoming'));
    renderApp('/', { as: 'branch_admin' });
    const bell = await screen.findByRole('button', { name: 'Notifications, 99+ unread' });
    expect(bell.textContent).toContain('99+ unread');
  });
});
