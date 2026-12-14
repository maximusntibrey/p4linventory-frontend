import { describe, expect, it } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { axe } from 'vitest-axe';
import { mockStore } from '../../mocks/handlers';
import { renderApp } from '../../test/renderApp';
import { describeNotification } from './NotificationBell';

const note = (id: number, type: string, payload: Record<string, unknown> = {}, read = false) => ({
  id,
  type,
  payload,
  created_at: '2026-12-01T10:00:00Z',
  read_at: read ? '2026-12-01T11:00:00Z' : null,
  is_read: read,
});

describe('notification bell (F15.9)', () => {
  it('says zero unread and "No notifications yet" when there are none; axe clean', async () => {
    const { container } = renderApp('/', { as: 'branch_admin' });
    const bell = await screen.findByRole('button', { name: 'Notifications, 0 unread' });
    fireEvent.click(bell);
    expect(await screen.findByText('No notifications yet.')).toBeTruthy();
    expect(await axe(container)).toHaveNoViolations();
  });

  it('shows the unread count as text, lists words for each kind and marks one and all as read', async () => {
    mockStore.notifications.push(
      note(1, 'dispatch_incoming', { reference: 'DSP-000009' }),
      note(2, 'assignment_rejected', { reference: 'DSP-000008', reason: 'Wrong model' }),
      note(3, 'something_new', {}, true),
    );
    renderApp('/', { as: 'branch_admin' });
    const bell = await screen.findByRole('button', { name: 'Notifications, 2 unread' });
    expect(bell.textContent).toContain('2 unread');
    fireEvent.click(bell);
    const dialog = await screen.findByRole('dialog', { name: 'Notifications' });
    expect(await within(dialog).findByText(/A delivery is on its way to your branch/)).toBeTruthy();
    expect(within(dialog).getByText('DSP-000008: Wrong model')).toBeTruthy();
    expect(within(dialog).getByText('Something new')).toBeTruthy();
    fireEvent.click(
      within(dialog).getByRole('button', {
        name: 'Mark as read: A delivery is on its way to your branch',
      }),
    );
    await waitFor(() => expect(mockStore.notifications[0].is_read).toBe(true));
    await screen.findByRole('button', { name: 'Notifications, 1 unread', hidden: true });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Mark all as read' }));
    await screen.findByRole('button', { name: 'Notifications, 0 unread', hidden: true });
    expect(mockStore.notifications.every((n) => n.is_read)).toBe(true);
  });

  it('describes an unknown kind by its own name and keeps raw payload out of the text', () => {
    const d = describeNotification(
      note(9, 'price_request_decided', { cost: '9', reference: 'PR-1' }),
    );
    expect(d.title).toBe('Price request decided');
    expect(d.detail).toBe('PR-1');
  });
});
