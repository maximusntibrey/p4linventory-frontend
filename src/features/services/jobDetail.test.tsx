import { beforeAll, describe, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { axe } from 'vitest-axe';
import { http, HttpResponse } from 'msw';
import { server } from '../../mocks/server';
import { mockStore } from '../../mocks/handlers';
import { apiError, capture, click, type } from '../../test/helpers';
import { renderApp } from '../../test/renderApp';

// The screens load lazily; compile them once before the first test's timers start.
beforeAll(async () => {
  await Promise.all([import('./JobDetail'), import('./ServicesOverview')]);
}, 90_000);

const h1 = (name: string | RegExp) => screen.findByRole('heading', { level: 1, name });
/** The card of one section of the job screen, found by its heading. */
const inSection = async (name: string) => {
  const heading = await screen.findByRole('heading', { level: 2, name });
  return within(heading.closest('section')!);
};
const open = async (path: string, as: Parameters<typeof renderApp>[1] = { as: 'super_admin' }) => {
  const view = renderApp(path, as);
  await h1(/^SJ-/);
  return view;
};
const recordPayment = (kind: string, amount: string, extra: Record<string, string> = {}) => {
  fireEvent.change(screen.getByLabelText('What is this'), { target: { value: kind } });
  fireEvent.change(screen.getByLabelText('Amount (GHS)'), { target: { value: amount } });
  for (const [label, v] of Object.entries(extra))
    fireEvent.change(screen.getByLabelText(label), { target: { value: v } });
  fireEvent.click(
    screen.getByRole('button', { name: kind === 'refund' ? 'Record refund' : 'Record payment' }),
  );
  if (kind === 'refund') fireEvent.click(screen.getByRole('button', { name: 'Confirm refund' }));
};

describe('job detail (FSV1.2): summary and access', () => {
  it('shows the job, its status in words, money and the timeline; axe clean', async () => {
    const { container } = await open('/services/jobs/2');
    expect(screen.getByRole('heading', { level: 1, name: 'SJ-0002' })).toBeTruthy();
    const summary = await inSection('Summary');
    expect(summary.getByText('Quoted')).toBeTruthy();
    expect(summary.getByText('Kojo Annan, +233201112223')).toBeTruthy();
    expect(summary.getByText('Charge')).toBeTruthy();
    expect(screen.getByRole('table', { name: 'Timeline of this job' })).toBeTruthy();
    expect(await axe(container)).toHaveNoViolations();
  });

  it('is reached from the overview list by a real link', async () => {
    renderApp('/services', { as: 'super_admin' });
    const link = await screen.findByRole('link', { name: 'Open job SJ-0002' });
    expect(link.getAttribute('href')).toBe('/services/jobs/2');
  });

  it('a job of another branch is the not-found page', async () => {
    renderApp('/services/jobs/3', { as: 'front_staff' });
    expect(await h1('Page not found')).toBeTruthy();
  });

  it('flag off: not-found for the job screen', async () => {
    mockStore.services.enabled = false;
    renderApp('/services/jobs/2', { as: 'super_admin' });
    expect(await h1('Page not found')).toBeTruthy();
  });

  it('shows a retry when the job cannot be loaded', async () => {
    server.use(http.get('/api/v1/service-jobs/2/', () => apiError(500, 'server_error', 'Broken.')));
    renderApp('/services/jobs/2', { as: 'super_admin' });
    expect(await screen.findByRole('button', { name: 'Try again' })).toBeTruthy();
  });

  it('cost and margin show when the API sends them', async () => {
    await open('/services/jobs/2', { as: 'super_admin' });
    expect(await screen.findByRole('heading', { name: 'Cost and margin' })).toBeTruthy();
  });

  it('Front Staff: no cost block and no audit trail', async () => {
    await open('/services/jobs/2', { as: 'front_staff' });
    await screen.findByRole('heading', { level: 2, name: 'Quote' });
    expect(screen.queryByRole('heading', { name: 'Cost and margin' })).toBeNull();
    expect(screen.queryByRole('heading', { name: 'Audit trail' })).toBeNull();
  });

  it('a user with the audit right sees the audit trail of the job', async () => {
    await open('/services/jobs/2', { as: 'branch_admin' });
    const trail = await inSection('Audit trail');
    expect(await trail.findByRole('table', { name: 'Audit trail of this job' })).toBeTruthy();
  });
});

describe('job detail: moves', () => {
  it('offers the moves the API lists and sends the version and the decisions of the move', async () => {
    await open('/services/jobs/1');
    const moves = await inSection('Move this job');
    expect(moves.getByRole('button', { name: 'Move to Diagnosing' })).toBeTruthy();
    expect(moves.getByRole('button', { name: 'Move to Cancelled' })).toBeTruthy();
    expect(moves.queryByRole('button', { name: 'Move to Collected' })).toBeNull();
    const sent = capture('post', '/api/v1/service-jobs/:id/transition/', () =>
      HttpResponse.json({ ...mockStore.services.jobs[0], status: 'cancelled', version: 2 }),
    );
    server.use(sent.handler);
    fireEvent.click(moves.getByRole('button', { name: 'Move to Cancelled' }));
    const dialog = await screen.findByRole('dialog', { name: 'Move to Cancelled' });
    fireEvent.change(within(dialog).getByLabelText('What happens to the deposit'), {
      target: { value: 'refunded' },
    });
    fireEvent.change(within(dialog).getByLabelText('Reason (required)'), {
      target: { value: 'Customer left' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Move to Cancelled' }));
    await waitFor(() => expect(sent.seen).toHaveLength(1));
    expect(sent.seen[0].body).toEqual({
      target: 'cancelled',
      version: 1,
      reason: 'Customer left',
      payload: { deposit_decision: 'refunded' },
    });
    expect(sent.seen[0].key).toBeTruthy();
  });

  it('moves a job and shows the new status', async () => {
    await open('/services/jobs/1');
    fireEvent.click(await screen.findByRole('button', { name: 'Move to Diagnosing' }));
    const dialog = await screen.findByRole('dialog', { name: 'Move to Diagnosing' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Move to Diagnosing' }));
    const summary = await inSection('Summary');
    expect(await summary.findByText('Diagnosing')).toBeTruthy();
  });

  it('shows what the server refused (a guard) and keeps the sheet open', async () => {
    await open('/services/jobs/2');
    fireEvent.click(await screen.findByRole('button', { name: 'Move to Approved' }));
    const dialog = await screen.findByRole('dialog', { name: 'Move to Approved' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Move to Approved' }));
    expect(
      await within(dialog).findByText('Record the customer approval on the current quote first.'),
    ).toBeTruthy();
    expect(screen.getByRole('dialog', { name: 'Move to Approved' })).toBeTruthy();
  });

  it('a stale version offers a reload', async () => {
    await open('/services/jobs/1');
    server.use(
      http.post('/api/v1/service-jobs/1/transition/', () =>
        apiError(409, 'version_conflict', 'Someone changed this job. Reload it and try again.'),
      ),
    );
    fireEvent.click(await screen.findByRole('button', { name: 'Move to Diagnosing' }));
    const dialog = await screen.findByRole('dialog', { name: 'Move to Diagnosing' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Move to Diagnosing' }));
    expect(await within(dialog).findByRole('button', { name: 'Reload the job' })).toBeTruthy();
  });

  it('keyboard: Escape closes the sheet and focus returns to the button that opened it', async () => {
    await open('/services/jobs/1');
    const opener = await screen.findByRole('button', { name: 'Move to Diagnosing' });
    opener.focus();
    fireEvent.click(opener);
    const dialog = await screen.findByRole('dialog', { name: 'Move to Diagnosing' });
    fireEvent.keyDown(dialog, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await waitFor(() => expect(document.activeElement).toBe(opener));
  });

  it('edits the details and sends the job version', async () => {
    await open('/services/jobs/1');
    const sent = capture('patch', '/api/v1/service-jobs/:id/', () =>
      HttpResponse.json({ ...mockStore.services.jobs[0], diagnosis: 'Dead board', version: 2 }),
    );
    server.use(sent.handler);
    fireEvent.click(await screen.findByRole('button', { name: 'Edit job details' }));
    type('Diagnosis', 'Dead board');
    click('Save changes');
    await waitFor(() => expect(sent.seen).toHaveLength(1));
    expect(sent.seen[0].body).toMatchObject({ version: 1, diagnosis: 'Dead board' });
  });

  it('assigns an in-house technician', async () => {
    await open('/services/jobs/1');
    const sent = capture('patch', '/api/v1/service-jobs/:id/', () =>
      HttpResponse.json({ ...mockStore.services.jobs[0], version: 2 }),
    );
    server.use(sent.handler);
    fireEvent.click(await screen.findByRole('button', { name: 'Assign provider' }));
    const select = await screen.findByLabelText('In-house technician');
    await waitFor(() => expect(within(select).getAllByRole('option').length).toBeGreaterThan(1));
    const first = within(select).getAllByRole('option')[1].getAttribute('value')!;
    fireEvent.change(select, { target: { value: first } });
    click('Assign');
    await waitFor(() => expect(sent.seen).toHaveLength(1));
    expect(sent.seen[0].body).toMatchObject({
      version: 1,
      provider_type: 'in_house',
      technician_id: Number(first),
    });
  });
});

describe('job detail: quote', () => {
  it('shows the issued revision with lines, totals and the approval buttons', async () => {
    await open('/services/jobs/2');
    const quote = await inSection('Quote');
    expect(await quote.findByText('Revision 1 (SQ-0002-1)')).toBeTruthy();
    expect(quote.getByText('Issued, waiting for the customer')).toBeTruthy();
    expect(quote.getByText('Current')).toBeTruthy();
    expect(quote.getByRole('table', { name: 'Lines of SQ-0002-1' })).toBeTruthy();
    expect(quote.getByText('Clean fans and repaste')).toBeTruthy();
    expect(quote.getAllByText('GHS 400.00', { selector: 'dd' }).length).toBe(2);
    expect(quote.getByRole('button', { name: 'Record customer approval' })).toBeTruthy();
  });

  it('records the customer approval; the charge follows and the revision shows who approved', async () => {
    await open('/services/jobs/2');
    fireEvent.click(await screen.findByRole('button', { name: 'Record customer approval' }));
    const dialog = await screen.findByRole('dialog', { name: 'Approve SQ-0002-1' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Record approval' }));
    expect(await within(dialog).findAllByText('Enter who approved.')).toBeTruthy();
    fireEvent.change(within(dialog).getByLabelText('Name of the person who approved'), {
      target: { value: 'Kojo Annan' },
    });
    fireEvent.change(within(dialog).getByLabelText('How it was approved'), {
      target: { value: 'phone' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Record approval' }));
    const quote = await inSection('Quote');
    expect(await quote.findByText('Approved by the customer')).toBeTruthy();
    expect(quote.getByText(/Kojo Annan, By phone/)).toBeTruthy();
    const summary = await inSection('Summary');
    await waitFor(() => expect(summary.getAllByText('GHS 400.00').length).toBeGreaterThan(0));
  });

  it('shows why an approval was refused', async () => {
    mockStore.services.quotes[0].valid_until = '2020-01-01';
    await open('/services/jobs/2');
    expect(await screen.findByText('Expired')).toBeTruthy();
    fireEvent.click(await screen.findByRole('button', { name: 'Record customer approval' }));
    const dialog = await screen.findByRole('dialog', { name: 'Approve SQ-0002-1' });
    fireEvent.change(within(dialog).getByLabelText('Name of the person who approved'), {
      target: { value: 'Kojo' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Record approval' }));
    expect(await within(dialog).findByText(/This quote has expired/)).toBeTruthy();
  });

  it('records a decline with a reason', async () => {
    await open('/services/jobs/2');
    fireEvent.click(await screen.findByRole('button', { name: 'Record customer decline' }));
    const dialog = await screen.findByRole('dialog', { name: 'Decline SQ-0002-1' });
    fireEvent.change(within(dialog).getByLabelText('Why the customer declined'), {
      target: { value: 'Too dear' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Record decline' }));
    const quote = await inSection('Quote');
    expect(await quote.findByText('Declined by the customer')).toBeTruthy();
    expect(quote.getByText('Too dear')).toBeTruthy();
  });

  it('writes a first quote: edit lines, save, see the server totals, issue', async () => {
    mockStore.services.quotes = [];
    await open('/services/jobs/2');
    fireEvent.click(await screen.findByRole('button', { name: 'Start the first quote' }));
    const editor = await screen.findByRole('form', { name: 'Edit quote revision 1' });
    const e = within(editor);
    expect(await e.findByText(/Catalogue guide for Repair: GHS 50.00 to GHS 300.00/)).toBeTruthy();
    expect(await e.findByText(/up to 10.00 percent/)).toBeTruthy();
    fireEvent.change(e.getByLabelText('Description of line 1'), {
      target: { value: 'New screen' },
    });
    fireEvent.change(e.getByLabelText('Unit price of line 1 (GHS)'), { target: { value: '12' } });
    fireEvent.click(e.getByRole('button', { name: 'Save draft' }));
    expect((await e.findAllByText('Enter the price with two decimals.')).length).toBeGreaterThan(0);
    fireEvent.change(e.getByLabelText('Unit price of line 1 (GHS)'), {
      target: { value: '300.00' },
    });
    fireEvent.click(e.getByRole('button', { name: 'Save draft' }));
    expect(await e.findByText(/Draft saved/)).toBeTruthy();
    const quote = await inSection('Quote');
    expect(await quote.findByText('Revision 1 (SQ-0002-1)')).toBeTruthy();
    expect(quote.getByText('Draft')).toBeTruthy();
    fireEvent.click(quote.getByRole('button', { name: 'Issue revision 1' }));
    expect(await quote.findByText('Issued, waiting for the customer')).toBeTruthy();
    expect(quote.getAllByText('GHS 300.00', { selector: 'dd' }).length).toBe(2);
  });

  it('a discount line asks for its reason, and a line can be added and removed', async () => {
    mockStore.services.quotes = [];
    await open('/services/jobs/2');
    fireEvent.click(await screen.findByRole('button', { name: 'Start the first quote' }));
    const e = within(await screen.findByRole('form', { name: 'Edit quote revision 1' }));
    fireEvent.click(e.getByRole('button', { name: 'Add a line' }));
    expect(e.getByLabelText('Description of line 2')).toBeTruthy();
    fireEvent.click(e.getByRole('checkbox', { name: 'Line 2 is a discount' }));
    expect(e.getByLabelText('Reason for the discount on line 2')).toBeTruthy();
    fireEvent.click(e.getByRole('button', { name: 'Remove line 2' }));
    expect(e.queryByLabelText('Description of line 2')).toBeNull();
  });

  it('a new revision needs a reason and starts from the latest lines', async () => {
    await open('/services/jobs/2');
    fireEvent.click(await screen.findByRole('button', { name: 'New revision' }));
    const dialog = await screen.findByRole('dialog', { name: 'New quote revision' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Create the draft' }));
    expect(
      (await within(dialog).findAllByText('Say why the quote changes.')).length,
    ).toBeGreaterThan(0);
    fireEvent.change(within(dialog).getByLabelText('Why does the quote change'), {
      target: { value: 'Part is dearer' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Create the draft' }));
    const editor = await screen.findByRole('form', { name: 'Edit quote revision 2' });
    expect(within(editor).getByDisplayValue('Clean fans and repaste')).toBeTruthy();
  });

  it('keyboard: the editor is a real form of native fields and buttons, and submitting it saves', async () => {
    mockStore.services.quotes = [];
    await open('/services/jobs/2');
    const start = await screen.findByRole('button', { name: 'Start the first quote' });
    start.focus();
    expect(document.activeElement).toBe(start);
    fireEvent.click(start);
    const editor = await screen.findByRole('form', { name: 'Edit quote revision 1' });
    const controls = editor.querySelectorAll('input, select, textarea, button');
    expect(controls.length).toBeGreaterThan(8);
    for (const c of controls) expect((c as HTMLElement).tabIndex).toBeGreaterThanOrEqual(0);
    fireEvent.change(within(editor).getByLabelText('Description of line 1'), {
      target: { value: 'x' },
    });
    fireEvent.change(within(editor).getByLabelText('Unit price of line 1 (GHS)'), {
      target: { value: '5.00' },
    });
    fireEvent.submit(editor);
    expect(await within(editor).findByText(/Draft saved/)).toBeTruthy();
  });
});

describe('job detail: parts', () => {
  const issue = async (name: string, qty: string) => {
    const parts = await inSection('Parts');
    fireEvent.change(parts.getByLabelText("Find a part in this branch's stock"), {
      target: { value: 'Item' },
    });
    fireEvent.click(parts.getByRole('button', { name: 'Search' }));
    fireEvent.click(await parts.findByRole('button', { name: `Add ${name}` }));
    fireEvent.change(parts.getByLabelText('Quantity'), { target: { value: qty } });
    fireEvent.click(parts.getByRole('button', { name: 'Issue part' }));
    return parts;
  };

  it('issues a part from stock; the table shows cost for a role the API gives cost to', async () => {
    await open('/services/jobs/2', { as: 'branch_admin' });
    const parts = await issue('Item One', '2');
    const table = await parts.findByRole('table', { name: 'Parts on this job' });
    expect(await within(table).findByText(/2 issued, 0 returned, 2 on the job/)).toBeTruthy();
    expect(within(table).getByText('Item One')).toBeTruthy();
    expect(within(table).getAllByText('GHS 900.00').length).toBeGreaterThan(0);
    expect(within(table).getAllByText('Unit cost').length).toBeGreaterThan(0);
  });

  it('role-aware: Front Staff gets no cost columns because the API sends no cost', async () => {
    await open('/services/jobs/2', { as: 'front_staff' });
    const parts = await issue('Item One', '1');
    const table = await parts.findByRole('table', { name: 'Parts on this job' });
    expect(await within(table).findByText(/1 issued, 0 returned, 1 on the job/)).toBeTruthy();
    expect(within(table).queryByText('Unit cost')).toBeNull();
    expect(within(table).queryByText('Cost on the job')).toBeNull();
    expect(screen.queryByText(/GHS 900/)).toBeNull();
  });

  it('shows the short-stock answer and writes nothing', async () => {
    await open('/services/jobs/2', { as: 'front_staff' });
    const parts = await issue('Item One', '9');
    expect(await parts.findByText(/Only 3 in stock/)).toBeTruthy();
    expect(mockStore.services.parts).toHaveLength(0);
  });

  it('returns part of a part, then writes off the rest with a reason', async () => {
    await open('/services/jobs/2', { as: 'branch_admin' });
    await issue('Item One', '3');
    fireEvent.click(await screen.findByRole('button', { name: 'Return Item One to stock' }));
    let dialog = await screen.findByRole('dialog', { name: 'Return Item One' });
    fireEvent.change(within(dialog).getByLabelText('Quantity to return'), {
      target: { value: '9' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Return to stock' }));
    expect(await within(dialog).findByText(/Only 3 is still on the job/)).toBeTruthy();
    fireEvent.change(within(dialog).getByLabelText('Quantity to return'), {
      target: { value: '1' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Return to stock' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(await screen.findByText(/3 issued, 1 returned, 2 on the job/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Write off Item One' }));
    dialog = await screen.findByRole('dialog', { name: 'Write off Item One' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Write off' }));
    expect((await within(dialog).findAllByText('Give a reason.')).length).toBeGreaterThan(0);
    fireEvent.change(within(dialog).getByLabelText('Reason'), { target: { value: 'Damaged' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Write off' }));
    expect(await screen.findByText(/\(written off\)/)).toBeTruthy();
  });
});

describe('job detail: payments', () => {
  it('records a deposit, shows the receipt number and the new figures', async () => {
    await open('/services/jobs/2');
    const pay = await inSection('Payments');
    await pay.findByText('No payments yet');
    recordPayment('deposit', '100.00', { 'Reference (optional)': 'MM-123' });
    expect(await pay.findByText('SR-0001 recorded: GHS 100.00.')).toBeTruthy();
    const table = await pay.findByRole('table', { name: 'Payment ledger' });
    expect(within(table).getByText('Deposit (Payment)')).toBeTruthy();
    expect(within(table).getByText('Cash')).toBeTruthy();
    expect(pay.getByText('GHS 100.00', { selector: 'dd' })).toBeTruthy();
  });

  it('sends one Idempotency-Key and the typed amount as text', async () => {
    await open('/services/jobs/2');
    const sent = capture('post', '/api/v1/service-jobs/:id/payments/', () =>
      HttpResponse.json(
        {
          id: 1,
          job_id: 2,
          receipt_number: 'SR-0001',
          kind: 'deposit',
          entry: 'payment',
          payment_method: 'cash',
          amount: '50.00',
          signed_amount: '50.00',
          reference: '',
          reason: '',
          received_by_name: 'A',
          received_at: '2026-11-23T14:05:00Z',
          reverses_receipt_number: null,
          reversed: false,
          summary: {
            charge: '0.00',
            paid_total: '50.00',
            balance: '0.00',
            deposit_required: '0.00',
          },
        },
        { status: 201 },
      ),
    );
    server.use(sent.handler);
    await screen.findByLabelText('Amount (GHS)');
    recordPayment('deposit', '50.00');
    await waitFor(() => expect(sent.seen).toHaveLength(1));
    expect(sent.seen[0].body).toEqual({
      kind: 'deposit',
      payment_method: 'cash',
      amount: '50.00',
    });
    expect(sent.seen[0].key).toBeTruthy();
  });

  it('a refund is only sent after a confirm step that shows the amount and method', async () => {
    const sent = capture('post', '/api/v1/service-jobs/2/payments/', () =>
      HttpResponse.json({ detail: 'x' }, { status: 400 }),
    );
    server.use(sent.handler);
    await open('/services/jobs/2');
    await screen.findByLabelText('Amount (GHS)');
    fireEvent.change(screen.getByLabelText('What is this'), { target: { value: 'refund' } });
    fireEvent.change(screen.getByLabelText('Amount (GHS)'), { target: { value: '10.00' } });
    fireEvent.click(screen.getByRole('button', { name: 'Record refund' }));
    const panel = await screen.findByRole('group', { name: /Refund GHS 10\.00 by Cash/ });
    expect(sent.seen).toHaveLength(0);
    fireEvent.click(within(panel).getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('group', { name: /Refund GHS/ })).toBeNull();
    expect(sent.seen).toHaveLength(0);
    fireEvent.click(screen.getByRole('button', { name: 'Record refund' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Confirm refund' }));
    await waitFor(() => expect(sent.seen).toHaveLength(1));
  });

  it('shows what the server refused: overpayment, and a refund with no reason', async () => {
    await open('/services/jobs/2');
    await screen.findByLabelText('Amount (GHS)');
    recordPayment('deposit', '900.00');
    expect(
      (await screen.findAllByText('That would take the total paid above the quote.')).length,
    ).toBeGreaterThan(0);
    recordPayment('refund', '10.00');
    expect((await screen.findAllByText('Give a reason for the refund.')).length).toBeGreaterThan(0);
  });

  it('reverses an entry with a reason and shows both rows, the original marked Reversed', async () => {
    await open('/services/jobs/2', { as: 'branch_admin' });
    await screen.findByLabelText('Amount (GHS)');
    recordPayment('deposit', '100.00');
    fireEvent.click(await screen.findByRole('button', { name: 'Reverse SR-0001' }));
    const dialog = await screen.findByRole('dialog', { name: 'Reverse SR-0001' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Reverse this entry' }));
    expect((await within(dialog).findAllByText('Give a reason.')).length).toBeGreaterThan(0);
    fireEvent.change(within(dialog).getByLabelText('Reason'), { target: { value: 'Typed wrong' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Reverse this entry' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    const table = await screen.findByRole('table', { name: 'Payment ledger' });
    expect(await within(table).findByText('Reversed')).toBeTruthy();
    expect(within(table).getByText('Reverses SR-0001')).toBeTruthy();
    expect(within(table).getByText('GHS -100.00')).toBeTruthy();
    expect(within(table).queryByRole('button', { name: 'Reverse SR-0002' })).toBeNull();
  });

  it('downloads a receipt and the intake receipt as PDF files', async () => {
    const create = vi.fn(() => 'blob:x');
    Object.assign(URL, { createObjectURL: create, revokeObjectURL: vi.fn() });
    const seen: string[] = [];
    server.events.on('request:start', ({ request }) => seen.push(new URL(request.url).pathname));
    await open('/services/jobs/2');
    await screen.findByLabelText('Amount (GHS)');
    recordPayment('deposit', '100.00');
    fireEvent.click(await screen.findByRole('button', { name: 'Download receipt SR-0001 (PDF)' }));
    await waitFor(() => expect(create).toHaveBeenCalledTimes(1));
    expect(seen).toContain('/api/v1/service-jobs/2/payments/1/receipt/');
    fireEvent.click(screen.getByRole('button', { name: 'Intake receipt (PDF)' }));
    await waitFor(() => expect(create).toHaveBeenCalledTimes(2));
    expect(seen).toContain('/api/v1/service-jobs/2/intake-receipt/');
    server.events.removeAllListeners();
  });

  it('a failed receipt download says so', async () => {
    server.use(
      http.get('/api/v1/service-jobs/2/intake-receipt/', () =>
        apiError(500, 'server_error', 'The receipt could not be drawn.'),
      ),
    );
    await open('/services/jobs/2');
    fireEvent.click(await screen.findByRole('button', { name: 'Intake receipt (PDF)' }));
    expect(await screen.findByText('The receipt could not be drawn.')).toBeTruthy();
  });
});

describe('job detail: a whole job in the mock, and a clean tree', () => {
  it('approve, move on, collect only once paid; axe clean at the end', async () => {
    const { container } = await open('/services/jobs/2');
    fireEvent.click(await screen.findByRole('button', { name: 'Record customer approval' }));
    const dialog = await screen.findByRole('dialog', { name: 'Approve SQ-0002-1' });
    fireEvent.change(within(dialog).getByLabelText('Name of the person who approved'), {
      target: { value: 'Kojo' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Record approval' }));
    await screen.findByText('Approved by the customer');
    const step = async (label: string, fill?: (d: ReturnType<typeof within>) => void) => {
      fireEvent.click(await screen.findByRole('button', { name: label }));
      const sheet = await screen.findByRole('dialog', { name: label });
      const s = within(sheet);
      fill?.(s);
      fireEvent.click(s.getByRole('button', { name: label }));
      return sheet;
    };
    await step('Move to Approved');
    await step('Move to In progress');
    await step('Move to Ready for collection', (s) =>
      fireEvent.change(s.getByLabelText('Warranty in days'), { target: { value: '30' } }),
    );
    const refused = await step('Move to Collected', (s) =>
      fireEvent.change(s.getByLabelText('Collected by (name)'), { target: { value: 'Kojo' } }),
    );
    expect(await within(refused).findByText('The balance is not paid.')).toBeTruthy();
    fireEvent.click(within(refused).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    recordPayment('final_payment', '400.00');
    expect(await screen.findByText('SR-0001 recorded: GHS 400.00.')).toBeTruthy();
    await step('Move to Collected', (s) =>
      fireEvent.change(s.getByLabelText('Collected by (name)'), { target: { value: 'Kojo' } }),
    );
    const summary = await inSection('Summary');
    expect(await summary.findByText('Collected')).toBeTruthy();
    expect(await axe(container)).toHaveNoViolations();
  });
});
