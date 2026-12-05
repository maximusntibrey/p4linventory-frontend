import { describe, expect, it } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { axe } from 'vitest-axe';
import { server } from '../../mocks/server';
import { renderApp } from '../../test/renderApp';

const page = (results: unknown[] = []) =>
  HttpResponse.json({ count: 0, page: 1, page_size: 25, next: null, previous: null, results });
const card = (title: string) => screen.getByText(title).closest('.MuiPaper-root') as HTMLElement;

describe('Front Staff Home with nothing to show (FIX-3)', () => {
  it('no sales today and nothing waiting: zeros and quick actions, no error, no dashboard request', async () => {
    let dashboardCalls = 0;
    server.use(
      http.get('/api/v1/sales/', () => page()),
      http.get('/api/v1/dispatches/waiting/', () => page()),
      http.get('/api/v1/dashboard/', () => {
        dashboardCalls++;
        return HttpResponse.json({}, { status: 403 });
      }),
    );
    const { container } = renderApp('/', { as: 'front_staff' });
    expect(await screen.findByRole('heading', { level: 1, name: 'Home' })).toBeTruthy();
    await screen.findByText("Today's sales");
    await waitFor(() => expect(within(card('Waiting receipts')).getByText('0')).toBeTruthy());
    await waitFor(() => expect(within(card("Today's sales")).queryByRole('status')).toBeNull());
    expect(card("Today's sales").textContent).toContain('GHS 0.00');
    expect(card("Today's sales").textContent).toContain('0 completed');
    const quick = card('Quick actions');
    expect(within(quick).getByRole('link', { name: 'Sell' })).toBeTruthy();
    expect(within(quick).getByRole('link', { name: 'Find an item' })).toBeTruthy();
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.queryByText('Not allowed for your account.')).toBeNull();
    expect(screen.queryByText('Low stock items')).toBeNull();
    expect(dashboardCalls).toBe(0);
    expect(await axe(container)).toHaveNoViolations();
  });
});
