import { describe, expect, it } from 'vitest';
import { fireEvent, screen } from '@testing-library/react';
import { axe } from 'vitest-axe';
import { renderApp } from '../../test/renderApp';

const h1 = (name = 'Assignments') => screen.findByRole('heading', { level: 1, name });

describe('assignments list (F15.3)', () => {
  it('Super Admin sees every assignment with its status in words; axe clean', async () => {
    const { container } = renderApp('/assignments', { as: 'super_admin' });
    await h1();
    const table = await screen.findByRole('table', { name: 'Assignments' });
    expect(table.textContent).toMatch(/Pending approval/);
    expect(screen.getAllByRole('link', { name: 'Assign to branches' }).length).toBeGreaterThan(0);
    expect(await axe(container)).toHaveNoViolations();
  });

  it('filters by status through the API', async () => {
    renderApp('/assignments', { as: 'super_admin' });
    await h1();
    await screen.findByRole('table', { name: 'Assignments' });
    fireEvent.change(screen.getByLabelText('Status'), { target: { value: 'approved' } });
    await screen.findByRole('table', { name: 'Assignments' });
    await screen.findAllByText(/Approved|No assignments match/);
    expect(screen.queryByText('Pending approval', { selector: 'span' })).toBeNull();
  });

  it('Branch Admin sees only own-branch incoming ones and can open the approve or reject screen for a pending one', async () => {
    renderApp('/assignments', { as: 'branch_admin' });
    await h1();
    const link = await screen.findByRole('link', { name: /Approve or reject assignment/ });
    expect(link.getAttribute('href')).toMatch(/^\/receive\/\d+$/);
    expect(screen.queryAllByRole('link', { name: 'Assign to branches' })).toHaveLength(0);
    expect(screen.queryByText(/Kumasi Branch/)).toBeNull();
  });

  it('Front Staff get the 403 page and the entry is in the menu for Super Admin only of the two', async () => {
    const fs = renderApp('/assignments', { as: 'front_staff' });
    expect(await h1('403: Not allowed')).toBeTruthy();
    fs.unmount();
    renderApp('/', { as: 'super_admin' });
    expect(await screen.findByRole('link', { name: 'Assignments' })).toBeTruthy();
  });
});
