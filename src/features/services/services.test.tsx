import { describe, expect, it, vi } from 'vitest';
import * as menuModule from '../../menu-items';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { axe } from 'vitest-axe';
import { http, HttpResponse } from 'msw';
import { server } from '../../mocks/server';
import { meByRole } from '../../mocks/data';
import { mockSession, mockStore } from '../../mocks/handlers';
import { apiError, capture, click, openProfile, type, where } from '../../test/helpers';
import { renderApp } from '../../test/renderApp';

const h1 = (name: string) => screen.findByRole('heading', { level: 1, name });

/** A signed-in user who may look at Services but not change anything (no services.manage). */
const viewOnly = () =>
  server.use(
    http.get('/api/v1/auth/me/', () =>
      HttpResponse.json({
        ...meByRole.branch_admin,
        permissions: meByRole.branch_admin.permissions.filter(
          (p) => p !== 'services.manage' && p !== 'services.assign',
        ),
      }),
    ),
  );

describe('services feature flag (FSV1.1)', () => {
  it('flag off: no Services menu link and the route is a not-found page', async () => {
    mockStore.services.enabled = false;
    renderApp('/services', { as: 'super_admin' });
    expect(await h1('Page not found')).toBeTruthy();
    expect(screen.queryByRole('link', { name: 'Services' })).toBeNull();
  });

  it('flag off hides every services route', async () => {
    mockStore.services.enabled = false;
    for (const path of ['/services/customers', '/services/jobs/new']) {
      const view = renderApp(path, { as: 'branch_admin' });
      expect(await h1('Page not found')).toBeTruthy();
      view.unmount();
    }
  });

  it('flag on: the menu offers Services to a holder of services.view, by permission and not by role', async () => {
    renderApp('/', { as: 'front_staff' });
    const links = await screen.findAllByRole('link', { name: 'Services' });
    expect(links[0].getAttribute('href')).toBe('/services');
  });

  it('a user without services.view sees no menu link and gets the 403 page', async () => {
    renderApp('/services', { as: 'central_warehouse' });
    expect(await h1('403: Not allowed')).toBeTruthy();
    expect(screen.queryByRole('link', { name: 'Services' })).toBeNull();
  });
});

describe('shell menu follows the flag answer (FIX-3)', () => {
  it('has no Services entry until /service-settings/ answers, then gains it without a reload', async () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    server.use(
      http.get('/api/v1/service-settings/', async () => {
        await gate;
        return HttpResponse.json({ ...mockStore.services.settings, enabled: true });
      }),
    );
    renderApp('/', { as: 'front_staff' });
    await screen.findAllByRole('link', { name: 'Home' });
    expect(screen.queryByRole('link', { name: 'Services' })).toBeNull();
    release();
    const links = await screen.findAllByRole('link', { name: 'Services' });
    expect(links[0].getAttribute('href')).toBe('/services');
  });

  it('rebuilds the shared menu only when its inputs change, not on every render', async () => {
    const spy = vi.spyOn(menuModule, 'setMenu');
    renderApp('/', { as: 'front_staff' });
    await screen.findAllByRole('link', { name: 'Services' });
    const before = spy.mock.calls.length;
    await openProfile(); // an unrelated state change re-renders the shell
    expect(spy.mock.calls.length).toBe(before);
    spy.mockRestore();
  });

  it('drops the entry again when the answer says the module is off', async () => {
    mockStore.services.enabled = false;
    renderApp('/', { as: 'super_admin' });
    await screen.findAllByRole('link', { name: 'Home' });
    await waitFor(() => expect(screen.queryByRole('link', { name: 'Services' })).toBeNull());
  });
});

describe('services overview', () => {
  it('lists the open jobs with the status in words and a count; axe clean', async () => {
    const { container } = renderApp('/services', { as: 'super_admin' });
    await h1('Services');
    expect(await screen.findByText('SJ-0001')).toBeTruthy();
    expect(screen.getByText('SJ-0002')).toBeTruthy();
    expect(screen.getByText('SJ-0003')).toBeTruthy();
    expect(screen.getByText('3 open jobs')).toBeTruthy();
    const table = within(screen.getByRole('table', { name: 'Service jobs' }));
    expect(table.getByText('Received')).toBeTruthy();
    expect(table.getByText('Quoted')).toBeTruthy();
    expect(table.getByText('Diagnosing')).toBeTruthy();
    expect(table.getByText('HP ProBook 450')).toBeTruthy();
    expect(await axe(container)).toHaveNoViolations();
  });

  it('shows a branch user only the jobs the API returns for their branch', async () => {
    renderApp('/services', { as: 'branch_admin' });
    expect(await screen.findByText('SJ-0001')).toBeTruthy();
    expect(screen.queryByText('SJ-0003')).toBeNull();
    expect(screen.getByText('2 open jobs')).toBeTruthy();
  });

  it('offers New job and the section links to a holder of services.manage', async () => {
    renderApp('/services', { as: 'front_staff' });
    await h1('Services');
    const nav = screen.getByRole('navigation', { name: 'Services sections' });
    expect(within(nav).getByRole('link', { name: 'Overview' })).toBeTruthy();
    expect(within(nav).getByRole('link', { name: 'Customers' })).toBeTruthy();
    expect(within(nav).getByRole('link', { name: 'New job' }).getAttribute('href')).toBe(
      '/services/jobs/new',
    );
  });

  it('hides New job from a user who may only view', async () => {
    viewOnly();
    renderApp('/services', { as: 'branch_admin' });
    await h1('Services');
    expect(await screen.findByText('SJ-0001')).toBeTruthy();
    expect(screen.queryByRole('link', { name: 'New job' })).toBeNull();
  });

  it('searches and filters by status, and says so when nothing matches', async () => {
    renderApp('/services', { as: 'super_admin' });
    await screen.findByText('SJ-0001');
    type('Search jobs', 'kojo');
    click('Search');
    await waitFor(() => expect(screen.queryByText('SJ-0001')).toBeNull());
    expect(screen.getByText('SJ-0002')).toBeTruthy();
    type('Search jobs', '');
    type('Status', 'diagnosing');
    click('Search');
    expect(await screen.findByText('SJ-0003')).toBeTruthy();
    expect(screen.queryByText('SJ-0002')).toBeNull();
    type('Search jobs', 'zzz');
    click('Search');
    expect(await screen.findByText('No jobs match')).toBeTruthy();
  });

  it('shows the empty state of a fresh system with the next step', async () => {
    mockStore.services.jobs = [];
    renderApp('/services', { as: 'super_admin' });
    expect(await screen.findByText('No jobs match')).toBeTruthy();
    expect(screen.getByText(/Receive a device with New job/)).toBeTruthy();
    expect(screen.getByText('0 open jobs')).toBeTruthy();
  });

  it('shows the error state with a retry', async () => {
    server.use(http.get('/api/v1/service-jobs/', () => apiError(500, 'server_error', 'Broken.')));
    renderApp('/services', { as: 'super_admin' });
    expect(await screen.findByRole('button', { name: /try again|retry/i })).toBeTruthy();
  });
});

describe('service customers', () => {
  it('lists customers with their phone and reference; axe clean', async () => {
    const { container } = renderApp('/services/customers', { as: 'super_admin' });
    await h1('Service customers');
    expect(await screen.findByText('Akua Serwaa')).toBeTruthy();
    expect(screen.getByText('+233241234567')).toBeTruthy();
    expect(screen.getByText('CUS-000001')).toBeTruthy();
    expect(screen.getByText('Ama Boateng')).toBeTruthy();
    expect(await axe(container)).toHaveNoViolations();
  });

  it('shows a branch user only their branch customers', async () => {
    renderApp('/services/customers', { as: 'front_staff' });
    expect(await screen.findByText('Akua Serwaa')).toBeTruthy();
    expect(screen.queryByText('Ama Boateng')).toBeNull();
  });

  it('searches by name or phone', async () => {
    renderApp('/services/customers', { as: 'warehouse_admin' });
    await screen.findByText('Akua Serwaa');
    type('Search by name or phone', '0551230000'.slice(1));
    click('Search');
    await waitFor(() => expect(screen.queryByText('Akua Serwaa')).toBeNull());
    expect(screen.getByText('Ama Boateng')).toBeTruthy();
  });

  it('registers a customer with the consent wording and an idempotency key', async () => {
    const created = capture('post', '/api/v1/service-customers/', () =>
      HttpResponse.json(
        {
          id: 9,
          reference: 'CUS-000009',
          name: 'Efua Mensah',
          phone: '+233244000111',
          email: '',
          address: '',
          notes: '',
          archived: false,
          created_at: '2026-12-11T10:00:00Z',
          updated_at: '2026-12-11T10:00:00Z',
        },
        { status: 201 },
      ),
    );
    server.use(created.handler);
    renderApp('/services/customers', { as: 'front_staff' });
    await screen.findByText('Akua Serwaa');
    click('Register customer');
    expect(screen.getByText(/Customer consent/)).toBeTruthy();
    type('Name', 'Efua Mensah');
    type('Phone', '+233244000111');
    click('Save customer');
    expect(await screen.findByText('Customer saved.')).toBeTruthy();
    expect(created.seen).toHaveLength(1);
    expect(created.seen[0].key).toBeTruthy();
    expect(created.seen[0].body).toMatchObject({ name: 'Efua Mensah', phone: '+233244000111' });
    expect((created.seen[0].body as Record<string, unknown>).consent_text).toBeTruthy();
    expect((created.seen[0].body as Record<string, unknown>).use_existing).toBe(false);
  });

  it('names the existing customer on a duplicate phone and links them only after the user agrees', async () => {
    renderApp('/services/customers', { as: 'front_staff' });
    await screen.findByText('Akua Serwaa');
    click('Register customer');
    type('Name', 'Akua S');
    type('Phone', '+233241234567');
    click('Save customer');
    expect(within(await screen.findByRole('alert')).getByText(/CUS-000001/)).toBeTruthy();
    click('Use the existing customer');
    expect(await screen.findByText('Customer saved.')).toBeTruthy();
    expect(mockStore.services.customers.filter((c) => c.phone === '+233241234567')).toHaveLength(1);
  });

  it('shows the server message under the field it names', async () => {
    renderApp('/services/customers', { as: 'super_admin' });
    await screen.findByText('Akua Serwaa');
    click('Register customer');
    type('Name', 'Someone');
    type('Phone', 'abc');
    click('Save customer');
    expect((await screen.findAllByText('Enter a valid phone number.')).length).toBeGreaterThan(0);
    expect(screen.getByLabelText('Phone').getAttribute('aria-invalid')).toBe('true');
  });

  it('edits the address; name and archive appear only with customers.edit', async () => {
    const { unmount } = renderApp('/services/customers', { as: 'branch_admin' });
    await screen.findByText('Akua Serwaa');
    click('Edit Akua Serwaa');
    expect(screen.getByLabelText('Address (optional)')).toBeTruthy();
    expect(screen.queryByLabelText('Name')).toBeNull();
    expect(screen.queryByLabelText('Archived')).toBeNull();
    type('Address (optional)', 'Osu, Accra');
    click('Save changes');
    expect(await screen.findByText('Changes saved.')).toBeTruthy();
    expect(mockStore.services.customers[0].address).toBe('Osu, Accra');
    unmount();
    mockSession.role = 'super_admin';
    renderApp('/services/customers', { as: 'super_admin' });
    await screen.findByText('Akua Serwaa');
    click('Edit Akua Serwaa');
    expect(screen.getByLabelText('Name')).toBeTruthy();
    expect(screen.getByLabelText('Archived')).toBeTruthy();
  });

  it('keeps archived customers out of the default list and shows them on request', async () => {
    mockStore.services.customers[1].archived = true;
    renderApp('/services/customers', { as: 'super_admin' });
    await screen.findByText('Akua Serwaa');
    expect(screen.queryByText('Kojo Annan')).toBeNull();
    type('Show', 'true');
    click('Search');
    expect(await screen.findByText('Kojo Annan')).toBeTruthy();
    expect(screen.getByText('Archived')).toBeTruthy();
  });

  it('hides the register and edit controls from a user who may only view', async () => {
    viewOnly();
    renderApp('/services/customers', { as: 'branch_admin' });
    await screen.findByText('Akua Serwaa');
    expect(screen.queryByRole('button', { name: 'Register customer' })).toBeNull();
    expect(screen.queryByRole('button', { name: /^Edit / })).toBeNull();
  });
});

describe('new job wizard', () => {
  const chooseCustomer = async (name = 'Akua Serwaa') => {
    await screen.findByRole('heading', { level: 2, name: 'Step 1 of 3: Customer' });
    click('Search');
    fireEvent.click(await screen.findByRole('button', { name: `Choose ${name}` }));
    click('Next');
  };
  const fillDevice = () => {
    type('Service type', '1');
    type('Device', 'HP ProBook 450');
    type('Fault reported', 'No power');
    click('Next');
  };

  it('walks customer, device and review, then creates the job; every step is axe clean', async () => {
    const made = capture('post', '/api/v1/service-jobs/', () =>
      HttpResponse.json(
        { ...mockStore.services.jobs[0], id: 99, reference: 'SJ-0099' },
        { status: 201 },
      ),
    );
    server.use(made.handler);
    const { container } = renderApp('/services/jobs/new', { as: 'front_staff' });
    await h1('New job');
    expect(await axe(container)).toHaveNoViolations();
    await chooseCustomer();
    expect(
      await screen.findByRole('heading', { level: 2, name: 'Step 2 of 3: Device and fault' }),
    ).toBeTruthy();
    expect(screen.getByText('Akua Serwaa')).toBeTruthy();
    expect(await axe(container)).toHaveNoViolations();
    fillDevice();
    expect(
      await screen.findByRole('heading', { level: 2, name: 'Step 3 of 3: Review' }),
    ).toBeTruthy();
    expect(screen.getByText('HP ProBook 450')).toBeTruthy();
    expect(screen.getByText('No power')).toBeTruthy();
    expect(await axe(container)).toHaveNoViolations();
    click('Create job');
    expect(await screen.findByText('Job SJ-0099 is created.')).toBeTruthy();
    expect(made.seen).toHaveLength(1);
    expect(made.seen[0].key).toBeTruthy();
    expect(made.seen[0].body).toMatchObject({
      customer_id: 1,
      service_type_id: 1,
      device_description: 'HP ProBook 450',
      fault_reported: 'No power',
      priority: 'normal',
      location_id: 2,
    });
    expect(screen.getByRole('link', { name: 'Back to Services' }).getAttribute('href')).toBe(
      '/services',
    );
  });

  it('blocks Next with a plain message until a customer is chosen, then until the required fields are filled', async () => {
    renderApp('/services/jobs/new', { as: 'front_staff' });
    await screen.findByRole('heading', { level: 2, name: 'Step 1 of 3: Customer' });
    click('Next');
    expect(await screen.findByText('Choose or register a customer to continue.')).toBeTruthy();
    await chooseCustomer();
    click('Next');
    expect(await screen.findByText('Choose a service type.')).toBeTruthy();
    expect(screen.getByText('Enter the device.')).toBeTruthy();
    expect(screen.getByText('Describe the fault.')).toBeTruthy();
    expect(
      screen.getByRole('heading', { level: 2, name: 'Step 2 of 3: Device and fault' }),
    ).toBeTruthy();
  });

  it('Back keeps what was typed', async () => {
    renderApp('/services/jobs/new', { as: 'front_staff' });
    await chooseCustomer();
    type('Device', 'Acer Aspire');
    click('Back');
    expect(await screen.findByText('Akua Serwaa')).toBeTruthy();
    click('Next');
    expect(((await screen.findByLabelText('Device')) as HTMLInputElement).value).toBe(
      'Acer Aspire',
    );
  });

  it('offers only active service types', async () => {
    renderApp('/services/jobs/new', { as: 'front_staff' });
    await chooseCustomer();
    const select = await screen.findByLabelText('Service type');
    await waitFor(() => expect(within(select).getAllByRole('option').length).toBeGreaterThan(1));
    expect(within(select).getByRole('option', { name: 'Repair' })).toBeTruthy();
    expect(within(select).queryByRole('option', { name: 'Cleaning' })).toBeNull();
  });

  it('sends one request on a double click and keeps the key for a retry after a failure', async () => {
    let calls = 0;
    const keys: (string | null)[] = [];
    server.use(
      http.post('/api/v1/service-jobs/', ({ request }) => {
        calls += 1;
        keys.push(request.headers.get('Idempotency-Key'));
        return calls === 1
          ? apiError(500, 'server_error', 'Try again.')
          : HttpResponse.json(
              { ...mockStore.services.jobs[0], reference: 'SJ-0050' },
              { status: 201 },
            );
      }),
    );
    renderApp('/services/jobs/new', { as: 'front_staff' });
    await chooseCustomer();
    fillDevice();
    await screen.findByRole('heading', { level: 2, name: 'Step 3 of 3: Review' });
    const create = screen.getByRole('button', { name: 'Create job' });
    fireEvent.click(create);
    fireEvent.click(create);
    await screen.findByRole('alert');
    expect(calls).toBe(1);
    click('Create job');
    expect(await screen.findByText('Job SJ-0050 is created.')).toBeTruthy();
    expect(keys[1]).toBe(keys[0]);
  });

  it('shows a refused field from the server on the step that owns it', async () => {
    server.use(
      http.post('/api/v1/service-jobs/', () =>
        apiError(400, 'validation_error', 'Check the highlighted fields.', [
          { field: 'fault_reported', message: 'Say what is wrong with the device.' },
        ]),
      ),
    );
    renderApp('/services/jobs/new', { as: 'front_staff' });
    await chooseCustomer();
    fillDevice();
    await screen.findByRole('heading', { level: 2, name: 'Step 3 of 3: Review' });
    click('Create job');
    expect(
      await screen.findByRole('heading', { level: 2, name: 'Step 2 of 3: Device and fault' }),
    ).toBeTruthy();
    expect(screen.getAllByText('Say what is wrong with the device.').length).toBeGreaterThan(0);
  });

  it('registers a new customer in step 1 and offers the existing one on a duplicate phone', async () => {
    renderApp('/services/jobs/new', { as: 'front_staff' });
    await screen.findByRole('heading', { level: 2, name: 'Step 1 of 3: Customer' });
    fireEvent.click(screen.getByRole('radio', { name: 'New customer' }));
    type('Name', 'Akua S');
    type('Phone', '+233241234567');
    click('Next');
    expect(await screen.findByRole('alert')).toBeTruthy();
    click('Use the existing customer');
    expect(
      await screen.findByRole('heading', { level: 2, name: 'Step 2 of 3: Device and fault' }),
    ).toBeTruthy();
    expect(screen.getByText('Akua Serwaa')).toBeTruthy();
  });

  it('preselects the customer named in the address', async () => {
    renderApp('/services/jobs/new?customer=2', { as: 'front_staff' });
    expect(
      await screen.findByRole('heading', { level: 2, name: 'Step 2 of 3: Device and fault' }),
    ).toBeTruthy();
    expect(screen.getByText('Kojo Annan')).toBeTruthy();
  });

  it('asks a user with no working branch to choose the branch and sends it', async () => {
    const made = capture('post', '/api/v1/service-jobs/', () =>
      HttpResponse.json({ ...mockStore.services.jobs[0], reference: 'SJ-0060' }, { status: 201 }),
    );
    server.use(made.handler);
    mockSession.workingBranch = null;
    renderApp('/services/jobs/new', { as: 'super_admin' });
    await chooseCustomer();
    fillDevice();
    await screen.findByRole('heading', { level: 2, name: 'Step 3 of 3: Review' });
    const branch = await screen.findByLabelText('Branch');
    await waitFor(() => expect(within(branch).getAllByRole('option').length).toBeGreaterThan(1));
    type('Branch', '3');
    click('Create job');
    expect(await screen.findByText('Job SJ-0060 is created.')).toBeTruthy();
    expect(made.seen[0].body).toMatchObject({ location_id: 3 });
  });

  it('is forbidden for a user without services.manage', async () => {
    viewOnly();
    renderApp('/services/jobs/new', { as: 'branch_admin' });
    expect(await h1('403: Not allowed')).toBeTruthy();
  });

  it('every wizard button is at least 44 px tall on each step (FIX-4)', async () => {
    const tall = () => {
      for (const b of screen.getAllByRole('button')) {
        if (b.closest('header, nav, aside, [role="presentation"]')) continue;
        expect(
          parseFloat(getComputedStyle(b).minHeight),
          b.textContent ?? '',
        ).toBeGreaterThanOrEqual(44);
      }
    };
    renderApp('/services/jobs/new', { as: 'front_staff' });
    await screen.findByRole('heading', { level: 2, name: 'Step 1 of 3: Customer' });
    click('Search');
    fireEvent.click(await screen.findByRole('button', { name: 'Choose Akua Serwaa' }));
    tall(); // Search, Choose, Next
    click('Next');
    await screen.findByRole('heading', { level: 2, name: 'Step 2 of 3: Device and fault' });
    tall(); // Back, Next
    type('Service type', '1');
    type('Device', 'HP ProBook 450');
    type('Fault reported', 'No power');
    click('Next');
    await screen.findByRole('heading', { level: 2, name: 'Step 3 of 3: Review' });
    tall(); // Back, Create job
  });

  it('keyboard only: fields and the action bar buttons take focus and Enter in the search runs it', async () => {
    renderApp('/services/jobs/new', { as: 'front_staff' });
    await screen.findByRole('heading', { level: 2, name: 'Step 1 of 3: Customer' });
    const field = screen.getByLabelText('Search by name or phone');
    field.focus();
    expect(document.activeElement).toBe(field);
    fireEvent.submit(field.closest('form')!);
    const choose = await screen.findByRole('button', { name: 'Choose Akua Serwaa' });
    choose.focus();
    expect(document.activeElement).toBe(choose);
    const next = screen.getByRole('button', { name: 'Next' });
    next.focus();
    expect(document.activeElement).toBe(next);
    expect(where()).toBe('/services/jobs/new');
  });
});
