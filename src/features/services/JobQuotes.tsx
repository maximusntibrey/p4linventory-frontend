import { useState } from 'react';
import type { FormEvent } from 'react';
import Box from '@mui/material/Box';
import Typography from '@mui/material/Typography';
import { useQuery } from '@tanstack/react-query';
import { Pencil, Plus, Trash2 } from 'components/icons';
import { api, rowsOf } from '../../api';
import type { components } from '../../api';
import { describeError } from '../../components/ErrorSummary';
import {
  Button,
  Card,
  CheckField,
  DataTable,
  Drawer,
  EmptyState,
  SelectField,
  TextField,
} from '../../components/ui';
import type { Column } from '../../components/ui';
import { StatusBadge } from '../../components/ui/StatusBadge';
import { ActionProblem, fieldError } from './ActionProblem';
import {
  approvalMethodWords,
  dayOnly,
  ghs,
  lineTypeWords,
  quoteStateTone,
  quoteStateWords,
  when,
} from './labels';
import { useServicesSettings } from './useServices';
import { jobKey, useJobAction } from './useJobAction';

type S = components['schemas'];
type Job = S['ServiceJobDetail'];
type Quote = S['ServiceQuote'];
type Line = S['ServiceQuoteLine'];
type LineInput = S['ServiceQuoteLineInput'];

const lineColumns: Column<Line>[] = [
  { id: 'type', header: 'Type', cell: (l) => lineTypeWords[l.line_type] },
  {
    id: 'description',
    header: 'Description',
    cell: (l) => (
      <Box component="span" sx={{ display: 'flex', flexDirection: 'column' }}>
        <Box component="span" sx={{ overflowWrap: 'anywhere' }}>
          {l.description}
        </Box>
        {l.is_discount && (
          <Box component="span" sx={{ typography: 'body2', color: 'text.secondary' }}>
            {`Discount: ${l.discount_reason}`}
          </Box>
        )}
      </Box>
    ),
  },
  { id: 'qty', header: 'Qty', align: 'right', cell: (l) => String(l.quantity) },
  { id: 'price', header: 'Unit price', align: 'right', cell: (l) => ghs(l.unit_price) },
  { id: 'total', header: 'Line total', align: 'right', cell: (l) => ghs(l.line_total) },
];

/** One line as the form holds it: text everywhere, so what is typed is what is sent. */
type Row = {
  key: number;
  line_type: Line['line_type'];
  description: string;
  quantity: string;
  unit_price: string;
  taxable: boolean;
  is_discount: boolean;
  discount_reason: string;
  item_id: number | null;
};
let rowKey = 0;
const blankRow = (): Row => ({
  key: ++rowKey,
  line_type: 'labour',
  description: '',
  quantity: '1',
  unit_price: '',
  taxable: true,
  is_discount: false,
  discount_reason: '',
  item_id: null,
});
const rowOf = (l: Line): Row => ({
  key: ++rowKey,
  line_type: l.line_type,
  description: l.description,
  quantity: String(l.quantity),
  unit_price: l.unit_price,
  taxable: l.taxable,
  is_discount: l.is_discount,
  discount_reason: l.discount_reason,
  item_id: l.item_id,
});
const inputOf = (r: Row): LineInput => ({
  line_type: r.line_type,
  description: r.description.trim(),
  quantity: Number(r.quantity),
  unit_price: r.unit_price.trim(),
  taxable: r.taxable,
  is_discount: r.is_discount,
  ...(r.is_discount && { discount_reason: r.discount_reason.trim() }),
  ...(r.item_id !== null && { item_id: r.item_id }),
});

function Editor({ job, quote, onClose }: { job: Job; quote: Quote; onClose: () => void }) {
  const [rows, setRows] = useState<Row[]>(() =>
    quote.lines.length ? quote.lines.map(rowOf) : [blankRow()],
  );
  const [reason, setReason] = useState(quote.reason);
  const [validUntil, setValidUntil] = useState(quote.valid_until ?? '');
  const [noCharge, setNoCharge] = useState(quote.no_charge);
  const [saved, setSaved] = useState(false);
  const settings = useServicesSettings(true).data;
  const types = useQuery({
    queryKey: ['services', 'types'],
    queryFn: () => api('get', '/api/v1/service-types/'),
  });
  const type = (types.data ? rowsOf(types.data) : []).find((t) => t.id === job.service_type_id);
  const save = useJobAction(
    job.id,
    (body: S['ServiceQuoteUpdate'], idempotencyKey) =>
      api('patch', '/api/v1/service-jobs/{id}/quotes/{revision}/', {
        path: { id: job.id, revision: quote.revision },
        body,
        idempotencyKey,
      }),
    () => setSaved(true),
  );
  const patch = (key: number, change: Partial<Row>) => {
    setSaved(false);
    setRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...change } : r)));
  };
  const err = (i: number, f: string) => fieldError(save.error, `lines[${i}].${f}`);
  return (
    <Box
      component="form"
      noValidate
      aria-label={`Edit quote revision ${quote.revision}`}
      onSubmit={(e: FormEvent) => {
        e.preventDefault();
        setSaved(false);
        save.submit({
          reason: reason.trim(),
          valid_until: validUntil || null,
          no_charge: noCharge,
          lines: rows.map(inputOf),
        });
      }}
      sx={{ display: 'grid', gap: 2 }}
    >
      <Typography variant="h3" component="h3">
        {`Edit ${quote.number}`}
      </Typography>
      <Box component="ul" sx={{ m: 0, p: 0, listStyle: 'none', display: 'grid', gap: 0.5 }}>
        {type?.suggested_min && type.suggested_max && (
          <li>{`Catalogue guide for ${type.name}: ${ghs(type.suggested_min)} to ${ghs(type.suggested_max)}. It is a guide only; you set the price.`}</li>
        )}
        {settings && (
          <li>{`At collection, the final charge may differ from the approved total by up to ${settings.tolerance_percent} percent without extra approval.`}</li>
        )}
      </Box>
      <ActionProblem error={save.error} at={save.at} jobId={job.id} />
      {saved && (
        <Typography role="status" sx={{ m: 0, typography: 'subtitle1' }}>
          Draft saved. Totals below are the server's.
        </Typography>
      )}
      {rows.map((r, i) => (
        <Box
          component="fieldset"
          key={r.key}
          sx={{
            m: 0,
            display: 'grid',
            gap: 1.5,
            border: 1,
            borderColor: 'divider',
            borderRadius: 1,
            p: 1.5,
            minWidth: 0,
          }}
        >
          <Typography component="legend" sx={{ typography: 'subtitle1', px: 0.5 }}>
            {`Line ${i + 1}`}
          </Typography>
          <SelectField
            label={`Type of line ${i + 1}`}
            value={r.line_type}
            onChange={(e) => patch(r.key, { line_type: e.target.value as Line['line_type'] })}
            error={err(i, 'line_type')}
          >
            {(Object.keys(lineTypeWords) as Line['line_type'][]).map((t) => (
              <option key={t} value={t}>
                {lineTypeWords[t]}
              </option>
            ))}
          </SelectField>
          <TextField
            label={`Description of line ${i + 1}`}
            value={r.description}
            onChange={(e) => patch(r.key, { description: e.target.value })}
            error={err(i, 'description')}
            maxLength={300}
          />
          <TextField
            label={`Quantity of line ${i + 1}`}
            type="number"
            inputMode="numeric"
            min={1}
            value={r.quantity}
            onChange={(e) => patch(r.key, { quantity: e.target.value })}
            error={err(i, 'quantity')}
          />
          <TextField
            label={`Unit price of line ${i + 1} (GHS)`}
            inputMode="decimal"
            placeholder="0.00"
            value={r.unit_price}
            onChange={(e) => patch(r.key, { unit_price: e.target.value })}
            error={err(i, 'unit_price')}
          />
          <CheckField
            label={`Line ${i + 1} is taxable`}
            checked={r.taxable}
            onChange={(e) => patch(r.key, { taxable: e.target.checked })}
          />
          <CheckField
            label={`Line ${i + 1} is a discount`}
            checked={r.is_discount}
            onChange={(e) => patch(r.key, { is_discount: e.target.checked })}
          />
          {r.is_discount && (
            <TextField
              label={`Reason for the discount on line ${i + 1}`}
              value={r.discount_reason}
              onChange={(e) => patch(r.key, { discount_reason: e.target.value })}
              error={err(i, 'discount_reason')}
              maxLength={200}
            />
          )}
          <Box>
            <Button
              variant="secondary"
              icon={Trash2}
              aria-label={`Remove line ${i + 1}`}
              onClick={() => {
                setSaved(false);
                setRows((rs) => rs.filter((x) => x.key !== r.key));
              }}
            >
              Remove line
            </Button>
          </Box>
        </Box>
      ))}
      <Box>
        <Button
          variant="secondary"
          icon={Plus}
          onClick={() => {
            setSaved(false);
            setRows((rs) => [...rs, blankRow()]);
          }}
        >
          Add a line
        </Button>
      </Box>
      <TextField
        label="Reason for this revision"
        hint="Needed from the second revision on, and for a no-charge quote"
        value={reason}
        onChange={(e) => setReason(e.target.value)}
        error={fieldError(save.error, 'reason')}
        maxLength={300}
      />
      <CheckField
        label="No charge (warranty or goodwill)"
        checked={noCharge}
        onChange={(e) => setNoCharge(e.target.checked)}
      />
      <TextField
        label="Valid until (optional)"
        type="date"
        value={validUntil}
        onChange={(e) => setValidUntil(e.target.value)}
        error={fieldError(save.error, 'valid_until')}
      />
      <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1 }}>
        <Button type="submit" loading={save.pending}>
          Save draft
        </Button>
        <Button variant="secondary" onClick={onClose}>
          Close the editor
        </Button>
      </Box>
    </Box>
  );
}

function ApproveForm({ job, quote, onClose }: { job: Job; quote: Quote; onClose: () => void }) {
  const [name, setName] = useState('');
  const [method, setMethod] = useState<string>('in_person');
  const [note, setNote] = useState('');
  const approve = useJobAction(
    job.id,
    (body: S['ServiceQuoteApprove'], idempotencyKey) =>
      api('post', '/api/v1/service-jobs/{id}/quotes/{revision}/approve/', {
        path: { id: job.id, revision: quote.revision },
        body,
        idempotencyKey,
      }),
    onClose,
  );
  return (
    <Box
      component="form"
      noValidate
      onSubmit={(e: FormEvent) => {
        e.preventDefault();
        approve.submit({
          approved_by_name: name.trim(),
          method: method as S['ServiceQuoteApprove']['method'],
          ...(note.trim() && { note: note.trim() }),
        });
      }}
      sx={{ display: 'grid', gap: 2 }}
    >
      <Typography component="p" sx={{ m: 0 }}>
        {`You record the customer's approval of ${quote.number}, total ${ghs(quote.total)}. The record names you as the person who entered it.`}
      </Typography>
      <ActionProblem error={approve.error} at={approve.at} jobId={job.id} />
      <TextField
        label="Name of the person who approved"
        value={name}
        onChange={(e) => setName(e.target.value)}
        error={fieldError(approve.error, 'approved_by_name')}
        maxLength={120}
      />
      <SelectField
        label="How it was approved"
        value={method}
        onChange={(e) => setMethod(e.target.value)}
        error={fieldError(approve.error, 'method')}
      >
        {Object.entries(approvalMethodWords).map(([v, w]) => (
          <option key={v} value={v}>
            {w}
          </option>
        ))}
      </SelectField>
      <TextField
        label="Note (needed for a verbal approval)"
        value={note}
        onChange={(e) => setNote(e.target.value)}
        error={fieldError(approve.error, 'note')}
        maxLength={300}
      />
      <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1 }}>
        <Button type="submit" loading={approve.pending}>
          Record approval
        </Button>
        <Button variant="secondary" onClick={onClose}>
          Cancel
        </Button>
      </Box>
    </Box>
  );
}

function DeclineForm({ job, quote, onClose }: { job: Job; quote: Quote; onClose: () => void }) {
  const [reason, setReason] = useState('');
  const decline = useJobAction(
    job.id,
    (body: S['ServiceQuoteDecline'], idempotencyKey) =>
      api('post', '/api/v1/service-jobs/{id}/quotes/{revision}/decline/', {
        path: { id: job.id, revision: quote.revision },
        body,
        idempotencyKey,
      }),
    onClose,
  );
  return (
    <Box
      component="form"
      noValidate
      onSubmit={(e: FormEvent) => {
        e.preventDefault();
        decline.submit({ reason: reason.trim() });
      }}
      sx={{ display: 'grid', gap: 2 }}
    >
      <ActionProblem error={decline.error} at={decline.at} jobId={job.id} />
      <TextField
        label="Why the customer declined"
        value={reason}
        onChange={(e) => setReason(e.target.value)}
        error={fieldError(decline.error, 'reason')}
        maxLength={300}
      />
      <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1 }}>
        <Button type="submit" variant="danger" loading={decline.pending}>
          Record decline
        </Button>
        <Button variant="secondary" onClick={onClose}>
          Cancel
        </Button>
      </Box>
    </Box>
  );
}

function NewRevision({
  job,
  first,
  onCreated,
}: {
  job: Job;
  first: boolean;
  onCreated: (q: Quote) => void;
}) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState('');
  const create = useJobAction(
    job.id,
    (body: S['ServiceQuoteCreate'], idempotencyKey) =>
      api('post', '/api/v1/service-jobs/{id}/quotes/', {
        path: { id: job.id },
        // The contract's body is optional, which the typed client reads as no body; the shape is checked above.
        body: body as never,
        idempotencyKey,
      }),
    (q) => {
      setOpen(false);
      setReason('');
      onCreated(q);
    },
  );
  return (
    <Box sx={{ display: 'grid', gap: 1, justifyItems: 'start' }}>
      {first && <ActionProblem error={create.error} at={create.at} jobId={job.id} />}
      <Button
        icon={Plus}
        loading={first && create.pending}
        onClick={() => (first ? create.submit({}) : setOpen(true))}
      >
        {first ? 'Start the first quote' : 'New revision'}
      </Button>
      <Drawer open={open} onClose={() => setOpen(false)} title="New quote revision">
        <Box
          component="form"
          noValidate
          onSubmit={(e: FormEvent) => {
            e.preventDefault();
            create.submit({ reason: reason.trim() });
          }}
          sx={{ display: 'grid', gap: 2 }}
        >
          <Typography component="p" sx={{ m: 0 }}>
            The new draft starts with the lines of the latest revision.
          </Typography>
          <ActionProblem error={create.error} at={create.at} jobId={job.id} />
          <TextField
            label="Why does the quote change"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            error={fieldError(create.error, 'reason')}
            maxLength={300}
          />
          <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1 }}>
            <Button type="submit" loading={create.pending}>
              Create the draft
            </Button>
            <Button variant="secondary" onClick={() => setOpen(false)}>
              Cancel
            </Button>
          </Box>
        </Box>
      </Drawer>
    </Box>
  );
}

function RevisionCard({ job, quote, onEdit }: { job: Job; quote: Quote; onEdit: () => void }) {
  const [panel, setPanel] = useState<'approve' | 'decline' | null>(null);
  const issue = useJobAction(job.id, (_: null, idempotencyKey) =>
    api('post', '/api/v1/service-jobs/{id}/quotes/{revision}/issue/', {
      path: { id: job.id, revision: quote.revision },
      idempotencyKey,
    }),
  );
  const heading = `Revision ${quote.revision} (${quote.number})`;
  return (
    <Box
      component="article"
      aria-label={heading}
      sx={{ border: 1, borderColor: 'divider', borderRadius: 1, p: 1.5, display: 'grid', gap: 1.5 }}
    >
      <Box sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 1 }}>
        <Typography variant="h3" component="h3" sx={{ mr: 'auto' }}>
          {heading}
        </Typography>
        <StatusBadge
          tone={quoteStateTone[quote.state]}
          variant={quoteStateTone[quote.state] === 'neutral' ? 'outline' : 'soft'}
        >
          {quoteStateWords[quote.state]}
        </StatusBadge>
        {quote.is_current && <StatusBadge tone="info">Current</StatusBadge>}
        {quote.expired && <StatusBadge tone="warning">Expired</StatusBadge>}
        {quote.no_charge && (
          <StatusBadge tone="neutral" variant="outline">
            No charge
          </StatusBadge>
        )}
      </Box>
      <DataTable
        caption={`Lines of ${quote.number}`}
        columns={lineColumns}
        rows={quote.lines}
        rowKey={(l) => String(l.id)}
        stickyHeader={false}
        empty={
          <EmptyState
            icon={Pencil}
            title="No lines yet"
            description="Edit the draft to add lines."
          />
        }
      />
      <Box component="dl" sx={{ m: 0, display: 'grid', gap: 0.5 }}>
        {[
          ['Subtotal', ghs(quote.subtotal)],
          ['Tax', ghs(quote.tax)],
          ['Total', ghs(quote.total)],
          ['Valid until', dayOnly(quote.valid_until)],
          ...(quote.reason ? [['Reason', quote.reason]] : []),
          ...(quote.approval_method
            ? [
                [
                  'Approval',
                  `${quote.approved_by_name}, ${approvalMethodWords[quote.approval_method]}, ${when(quote.approved_at)}, recorded by ${quote.approval_recorded_by_name ?? 'staff'}${quote.approval_note ? `. ${quote.approval_note}` : ''}`,
                ],
              ]
            : quote.state === 'declined' && quote.approval_note
              ? [['Declined because', quote.approval_note]]
              : []),
        ].map(([k, v]) => (
          <Box key={k} sx={{ display: 'flex', flexWrap: 'wrap', gap: 1 }}>
            <Typography component="dt" sx={{ typography: 'subtitle1' }}>
              {k}
            </Typography>
            <Typography component="dd" sx={{ m: 0, overflowWrap: 'anywhere' }}>
              {v}
            </Typography>
          </Box>
        ))}
      </Box>
      <ActionProblem error={issue.error} at={issue.at} jobId={job.id} />
      <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1 }}>
        {quote.state === 'draft' && (
          <>
            <Button variant="secondary" icon={Pencil} onClick={onEdit}>
              {`Edit lines of revision ${quote.revision}`}
            </Button>
            <Button loading={issue.pending} onClick={() => issue.submit(null)}>
              {`Issue revision ${quote.revision}`}
            </Button>
          </>
        )}
        {quote.state === 'issued' && quote.is_current && (
          <>
            <Button onClick={() => setPanel('approve')}>Record customer approval</Button>
            <Button variant="secondary" onClick={() => setPanel('decline')}>
              Record customer decline
            </Button>
          </>
        )}
      </Box>
      <Drawer
        open={panel !== null}
        onClose={() => setPanel(null)}
        title={panel === 'approve' ? `Approve ${quote.number}` : `Decline ${quote.number}`}
      >
        {panel === 'approve' && (
          <ApproveForm job={job} quote={quote} onClose={() => setPanel(null)} />
        )}
        {panel === 'decline' && (
          <DeclineForm job={job} quote={quote} onClose={() => setPanel(null)} />
        )}
      </Drawer>
    </Box>
  );
}

/** Quote revisions of the job: read them, edit the draft, issue, and record the customer's answer. Issued revisions are frozen by the server. */
export function JobQuotes({ job }: { job: Job }) {
  const [editing, setEditing] = useState<number | null>(null);
  const list = useQuery({
    queryKey: [...jobKey(job.id), 'quotes'],
    queryFn: () =>
      api('get', '/api/v1/service-jobs/{id}/quotes/', {
        path: { id: job.id },
        query: { page_size: 100 },
      }),
  });
  const quotes = list.data ? rowsOf(list.data) : [];
  const editor = quotes.find((q) => q.revision === editing && q.state === 'draft');
  return (
    <Card component="section" aria-labelledby="job-quotes">
      <Typography variant="h2" component="h2" id="job-quotes">
        Quote
      </Typography>
      {list.isPending && (
        <Typography role="status" sx={{ m: 0, color: 'text.secondary' }}>
          Loading the quote…
        </Typography>
      )}
      {list.isError && (
        <Box role="alert" sx={{ display: 'grid', gap: 1, justifyItems: 'start' }}>
          <Typography sx={{ m: 0, color: 'error.main' }}>
            {describeError(list.error).title}
          </Typography>
          <Button onClick={() => void list.refetch()}>Try again</Button>
        </Box>
      )}
      {list.data && quotes.length === 0 && (
        <Typography sx={{ m: 0, color: 'text.secondary' }}>
          No quote has been written for this job yet.
        </Typography>
      )}
      {list.data && !quotes.some((q) => q.state === 'draft') && (
        <NewRevision
          job={job}
          first={quotes.length === 0}
          onCreated={(q) => setEditing(q.revision)}
        />
      )}
      {editor && (
        <Editor key={editor.id} job={job} quote={editor} onClose={() => setEditing(null)} />
      )}
      {quotes.map((q) => (
        <RevisionCard key={q.id} job={job} quote={q} onEdit={() => setEditing(q.revision)} />
      ))}
    </Card>
  );
}
