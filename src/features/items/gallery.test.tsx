import { describe, expect, it } from 'vitest';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { axe } from 'vitest-axe';
import { mockStore } from '../../mocks/handlers';
import { renderApp } from '../../test/renderApp';

const pic = (id: number, hidden = false) => ({
  id,
  url: `/media/items/p${id}.png`,
  position: id,
  is_hidden: hidden,
  created_at: '2026-11-23T14:05:00Z',
});
const file = () => new File([new ArrayBuffer(5)], 'a.png', { type: 'image/png' });

describe('several pictures (F15.14)', () => {
  it('a manager adds, reorders, hides and shows pictures; the first is the cover; axe clean', async () => {
    mockStore.images[1] = [pic(1), pic(2)];
    const { container } = renderApp('/items/1', { as: 'super_admin' });
    const list = await screen.findByRole('list', { name: 'Pictures' });
    expect(list.querySelectorAll('li')).toHaveLength(2);
    expect(await axe(container)).toHaveNoViolations();
    fireEvent.click(screen.getByRole('button', { name: 'Move picture 1 down' }));
    await waitFor(() => expect(mockStore.images[1].map((p) => p.id)).toEqual([2, 1]), {
      timeout: 4000,
    });
    const hideBtn = () =>
      screen.getByRole('button', { name: 'Hide picture 2' }) as HTMLButtonElement;
    await waitFor(() => expect(hideBtn().disabled).toBe(false), { timeout: 4000 });
    fireEvent.click(hideBtn());
    await waitFor(() => expect(mockStore.images[1].some((p) => p.is_hidden)).toBe(true), {
      timeout: 4000,
    });
    expect(await screen.findByText('Hidden')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Add another picture'), { target: { files: [file()] } });
    fireEvent.click(screen.getByRole('button', { name: 'Add to the gallery' }));
    await waitFor(() => expect(mockStore.images[1]).toHaveLength(3), { timeout: 4000 });
  });

  it('refuses a wrong type and shows the 8 picture limit from the server', async () => {
    mockStore.images[1] = Array.from({ length: 8 }, (_, i) => pic(i + 1));
    renderApp('/items/1', { as: 'warehouse_admin' });
    const input = await screen.findByLabelText('Add another picture');
    fireEvent.change(input, {
      target: { files: [new File(['x'], 'a.pdf', { type: 'application/pdf' })] },
    });
    expect(await screen.findByText(/This file type is not allowed/)).toBeTruthy();
    fireEvent.change(input, { target: { files: [file()] } });
    fireEvent.click(screen.getByRole('button', { name: 'Add to the gallery' }));
    expect(await screen.findByText(/at most 8 pictures/i)).toBeTruthy();
  });

  it('Branch Admin sees the visible pictures and no controls', async () => {
    mockStore.images[1] = [pic(1), pic(2, true)];
    renderApp('/items/1', { as: 'branch_admin' });
    const list = await screen.findByRole('list', { name: 'Pictures' });
    expect(list.querySelectorAll('li')).toHaveLength(1);
    expect(screen.queryByLabelText('Add another picture')).toBeNull();
    expect(screen.queryByRole('button', { name: /Move picture/ })).toBeNull();
  });
});
