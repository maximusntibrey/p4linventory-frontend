import { useState } from 'react';
import Box from '@mui/material/Box';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Send, Trash2 } from 'components/icons';
import { api, ApiError, rowsOf } from '../../api';
import type { components } from '../../api';
import { useIdempotencyKey, useSingleFlight } from '../../api/idempotency';
import { useCurrentMe } from '../../auth/guards';
import { ApiProblem } from '../../components/ApiProblem';
import { ConfirmPanel } from '../../components/ConfirmPanel';
import { describeError } from '../../components/ErrorSummary';
import { SuccessNotice } from '../../components/focus';
import { ItemPicker } from '../../components/ItemPicker';
import type { Candidate } from '../../components/ItemPicker';
import {
  Button,
  Card,
  DataTable,
  EmptyState,
  PageHeader,
  SegmentedControl,
  SelectField,
  StatusWord,
  TextField,
  Toolbar,
} from '../../components/ui';
import type { Column } from '../../components/ui';
import { formatAccra } from '../../lib/time';
import { Forbidden } from '../../pages/Forbidden';

type S = components['schemas'];
type Req = S['BranchAdjustmentRequest'];
type Status = Req['status'];
type FileReason = Exclude<Req['reason_type'], 'reversal'>;

const statusWords: Record<
  Status,
  { status: 'in-transit' | 'completed' | 'rejected'; label: string }
> = {
  pending: { status: 'in-transit', label: 'Pending approval' },
  approved: { status: 'completed', label: 'Approved' },
  rejected: { status: 'rejected', label: 'Rejected' },
};
const reasons: { value: FileReason; label: string; description: string }[] = [
  { value: 'damage', label: 'Damage', description: 'Units are damaged: on hand goes down.' },
  { value: 'loss', label: 'Loss', description: 'Units are missing: on hand goes down.' },
  { value: 'found', label: 'Found', description: 'Units were found: on hand goes up.' },
  {
    value: 'count_correction',
    label: 'Count',
    description: 'Enter what was physically counted: on hand becomes that number.',
  },
];
const reasonLabel = (r: Req['reason_type']) =>
  r === 'reversal' ? 'Reversal' : (reasons.find((x) => x.value === r)?.label ?? r);
const whole = /^\d+$/;

type Line = Candidate & { value: string };

/** File a branch adjustment for approval. Changes no stock until it is approved. */
function FileForm() {
  const me = useCurrentMe();
  const qc = useQueryClient();
  const keys = useIdempotencyKey();
  const flight = useSingleFlight();
  // Who must name the branch comes from /me (all_branches), never from a role name.
  const chooseBranch = me.all_branches;
  const branches = useQuery({
    enabled: chooseBranch,
    queryKey: ['branches', 'branch-kind'],
    queryFn: async () =>
      rowsOf(
        await api('get', '/api/v1/locations/', {
          query: { kind: 'branch', is_active: true, page_size: 100 },
        }),
      ).filter((b) => b.kind === 'branch' && b.is_active),
  });
  const [branch, setBranch] = useState('');
  const [reasonType, setReasonType] = useState<FileReason>('damage');
  const [reason, setReason] = useState('');
  const [lines, setLines] = useState<Line[]>([]);
  const [tried, setTried] = useState(false);
  const [done, setDone] = useState<Req | null>(null);
  const count = reasonType === 'count_correction';
  const locationId = chooseBranch ? Number(branch) || undefined : me.working_branch?.id;

  const create = useMutation({
    mutationFn: (b: S['BranchAdjustmentCreate']) =>
      api('post', '/api/v1/branch-adjustments/', {
        body: b,
        idempotencyKey: keys.forAction(JSON.stringify(b)),
      }),
    onSuccess: async (row) => {
      keys.done();
      setDone(row);
      setLines([]);
      setReason('');
      setTried(false);
      await qc.invalidateQueries({ queryKey: ['branch-adjustments'] });
    },
  });
  const server = create.error instanceof ApiError ? create.error : undefined;
  const find = async (q: string): Promise<Candidate[]> =>
    rowsOf(
      await api('get', '/api/v1/stock/', {
        query: { location_id: locationId, q: q || undefined, page_size: 20 },
      }),
    ).map((r) => ({
      item_id: r.item_id,
      sku: r.sku,
      name: r.item_name,
      note: `On hand ${r.on_hand}, reserved ${r.reserved}`,
    }));

  const lineProblem = (l: Line) =>
    whole.test(l.value.trim()) && (count || Number(l.value) >= 1)
      ? undefined
      : count
        ? 'Enter the counted number, 0 or more.'
        : 'Enter a whole number, 1 or more.';
  const needsBranch = chooseBranch && !branch;
  const invalid =
    !reason.trim() || lines.length === 0 || lines.some((l) => lineProblem(l)) || needsBranch;
  const submit = () => {
    setTried(true);
    if (invalid || !flight.start()) return;
    setDone(null);
    create.mutate(
      {
        ...(chooseBranch && { branch_id: Number(branch) }),
        reason_type: reasonType,
        reason: reason.trim(),
        lines: lines.map((l) =>
          count
            ? { item_id: l.item_id, counted_quantity: Number(l.value) }
            : { item_id: l.item_id, quantity: Number(l.value) },
        ),
      },
      { onSettled: flight.end },
    );
  };
  const lineError = (i: number, l: Line) =>
    (tried ? lineProblem(l) : undefined) ??
    server?.fieldError(`lines.${i}.${count ? 'counted_quantity' : 'quantity'}`) ??
    server?.fieldError(`lines.${i}.item_id`);

  return (
    <Card>
      <Box component="h2" sx={{ typography: 'h3', m: 0 }}>
        Ask for a stock adjustment
      </Box>
      <Box
        component="form"
        aria-label="Ask for a stock adjustment"
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
        sx={{ display: 'grid', gap: 2 }}
      >
        <ApiProblem error={create.error} at={create.submittedAt} />
        {done && (
          <SuccessNotice>{`Request ${done.reference} is sent. Stock changes only when it is approved.`}</SuccessNotice>
        )}
        {chooseBranch && (
          <SelectField
            label="Branch"
            value={branch}
            onChange={(e) => {
              setBranch(e.target.value);
              setLines([]);
            }}
            error={
              (tried && needsBranch ? 'Choose a branch.' : undefined) ??
              server?.fieldError('branch_id')
            }
          >
            <option value="">Choose a branch…</option>
            {(branches.data ?? []).map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </SelectField>
        )}
        <SegmentedControl
          label="Reason type"
          legend="What happened"
          variant="cards"
          value={reasonType}
          onValueChange={(v) => {
            setReasonType(v);
            setLines((xs) => xs.map((x) => ({ ...x, value: '' })));
          }}
          options={reasons}
          error={server?.fieldError('reason_type')}
        />
        <TextField
          label="Reason"
          hint="Required. Say what happened, so the approver and the history can follow it."
          value={reason}
          maxLength={1000}
          autoComplete="off"
          onChange={(e) => setReason(e.target.value)}
          error={
            (tried && !reason.trim() ? 'Give a reason.' : undefined) ?? server?.fieldError('reason')
          }
        />
        <ItemPicker
          label="Find an item at the branch"
          queryKey={['branch-adjust', 'find', locationId]}
          find={find}
          added={lines.map((l) => l.item_id)}
          onAdd={(c) => setLines((xs) => [...xs, { ...c, value: '' }])}
        />
        {tried && lines.length === 0 && (
          <Box role="alert" sx={{ color: 'error.main', typography: 'subtitle1' }}>
            Add at least one item.
          </Box>
        )}
        {server?.fieldError('lines') && (
          <Box role="alert" sx={{ color: 'error.main', typography: 'subtitle1' }}>
            {server.fieldError('lines')}
          </Box>
        )}
        <Box component="ul" sx={{ m: 0, p: 0, listStyle: 'none', display: 'grid', gap: 1.5 }}>
          {lines.map((l, i) => (
            <Box
              component="li"
              key={l.item_id}
              sx={{
                display: 'grid',
                gap: 1,
                gridTemplateColumns: { sm: '1fr 180px auto' },
                alignItems: 'end',
              }}
            >
              <Box>
                <Box component="strong">{l.name}</Box> ({l.sku})
                <Box sx={{ color: 'text.secondary' }}>{l.note}</Box>
              </Box>
              <TextField
                label={`${count ? 'Counted quantity' : 'Quantity'}: ${l.name}`}
                type="text"
                inputMode="numeric"
                autoComplete="off"
                value={l.value}
                onChange={(e) =>
                  setLines((xs) =>
                    xs.map((x, j) => (j === i ? { ...x, value: e.target.value } : x)),
                  )
                }
                error={lineError(i, l)}
              />
              <Button
                variant="secondary"
                icon={Trash2}
                aria-label={`Remove ${l.name}`}
                onClick={() => setLines((xs) => xs.filter((_, j) => j !== i))}
              >
                Remove
              </Button>
            </Box>
          ))}
        </Box>
        <Box>
          <Button type="submit" icon={Send} disabled={create.isPending}>
            {create.isPending ? 'Sending…' : 'Send for approval'}
          </Button>
        </Box>
      </Box>
    </Card>
  );
}

type Acting =
  | { id: number; action: 'approve' }
  | { id: number; action: 'reject' }
  | { id: number; action: 'reverse' };

/**
 * Branch stock adjustments and reversals (F18.1, B16.1). The API says who may file, approve and see which
 * requests; this screen shows the actions /me lists and reports what the server rejects.
 */
export function BranchAdjustmentsPage() {
  const me = useCurrentMe();
  const perms = me.permissions;
  const canFile = perms.includes('adjustments.request');
  const canDecide = perms.includes('adjustments.approve');
  const qc = useQueryClient();
  const keys = useIdempotencyKey();
  const [status, setStatus] = useState('');
  const [page, setPage] = useState(1);
  const [acting, setActing] = useState<Acting | null>(null);
  const [text, setText] = useState('');
  const [textError, setTextError] = useState<string>();
  const [doneNote, setDoneNote] = useState<string>();
  const list = useQuery({
    placeholderData: (prev) => prev,
    queryKey: ['branch-adjustments', status, page],
    queryFn: () =>
      api('get', '/api/v1/branch-adjustments/', {
        query: { page, status: (status || undefined) as Status | undefined },
      }),
  });
  const act = useMutation({
    mutationFn: (v: { id: number; action: Acting['action']; text: string }) => {
      const sig = keys.forAction(`${v.action}:${v.id}:${v.text}`);
      if (v.action === 'reverse')
        return api('post', '/api/v1/branch-adjustments/', {
          body: { reason_type: 'reversal', reverses_id: v.id, reason: v.text },
          idempotencyKey: sig,
        });
      return api('post', '/api/v1/branch-adjustments/{id}/decision/', {
        path: { id: v.id },
        body: {
          decision: v.action === 'approve' ? 'approved' : 'rejected',
          ...(v.text && { note: v.text }),
        },
        idempotencyKey: sig,
      });
    },
    onSuccess: async (row, v) => {
      keys.done();
      setActing(null);
      setText('');
      setDoneNote(
        v.action === 'reverse'
          ? `Reversal ${row.reference} is sent for approval.`
          : v.action === 'approve'
            ? `${row.reference} is approved and the stock is posted.`
            : `${row.reference} is rejected.`,
      );
      await qc.invalidateQueries({ queryKey: ['branch-adjustments'] });
      await qc.invalidateQueries({ queryKey: ['stock'] });
    },
  });
  if (list.error instanceof ApiError && list.error.kind === 'forbidden') return <Forbidden />;
  const data = list.data;
  const rows = data ? rowsOf(data) : [];
  const start = (id: number, action: Acting['action']) => {
    act.reset();
    setDoneNote(undefined);
    setText('');
    setTextError(undefined);
    setActing({ id, action });
  };
  const target = acting ? rows.find((r) => r.id === acting.id) : undefined;
  const needsText = acting?.action === 'reject' || acting?.action === 'reverse';

  const columns: Column<Req>[] = [
    {
      id: 'ref',
      header: 'Request',
      cell: (r) => (
        <Box component="span" sx={{ display: 'flex', flexDirection: 'column' }}>
          <Box component="span" sx={{ typography: 'subtitle1' }}>
            {r.reference}
          </Box>
          <Box component="span" sx={{ typography: 'body2', color: 'text.secondary' }}>
            {r.branch_name} · {reasonLabel(r.reason_type)}
            {r.reverses_reference ? ` of ${r.reverses_reference}` : ''}
          </Box>
        </Box>
      ),
    },
    {
      id: 'lines',
      header: 'Items',
      cell: (r) =>
        r.lines.length === 0 ? (
          r.reverses_reference ? (
            `Undoes ${r.reverses_reference}`
          ) : (
            '—'
          )
        ) : (
          <Box component="span" sx={{ display: 'flex', flexDirection: 'column' }}>
            {r.lines.map((l) => (
              <span key={l.id}>
                {l.item_name} ({l.sku}):{' '}
                {l.counted_quantity !== null ? `counted ${l.counted_quantity}` : l.quantity}
              </span>
            ))}
          </Box>
        ),
    },
    { id: 'reason', header: 'Reason', cell: (r) => r.reason },
    {
      id: 'status',
      header: 'Status',
      cell: (r) => (
        <Box
          component="span"
          sx={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: 0.5 }}
        >
          <StatusWord status={statusWords[r.status].status} label={statusWords[r.status].label} />
          <Box component="span" sx={{ typography: 'body2', color: 'text.secondary' }}>
            Asked by {r.requested_by}, {formatAccra(r.created_at)}
            {r.decision
              ? `. ${statusWords[r.status].label} by ${r.decision.decided_by}, ${formatAccra(r.decision.decided_at)}`
              : ''}
            {r.decision?.note ? `. Note: ${r.decision.note}` : ''}
            {r.decision?.adjustment_reference
              ? `. Posted as ${r.decision.adjustment_reference}`
              : ''}
          </Box>
          {r.decision?.is_self_approval && (
            <Box component="span" sx={{ typography: 'subtitle1' }}>
              Approved by the person who asked (flagged in the audit trail)
            </Box>
          )}
        </Box>
      ),
    },
    {
      id: 'actions',
      header: 'Actions',
      cell: (r) => {
        // /me says who may approve their own request (all_branches); nobody else is offered the buttons.
        const own = r.requested_by === me.user.login_id && !me.all_branches;
        const decide = canDecide && r.status === 'pending' && !own;
        const reversed = rows.some((x) => x.reverses_id === r.id && x.status !== 'rejected');
        const reverse =
          canFile && r.status === 'approved' && r.reason_type !== 'reversal' && !reversed;
        if (!decide && !reverse) return null;
        return (
          <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1 }}>
            {decide && (
              <>
                <Button
                  aria-label={`Approve ${r.reference}`}
                  disabled={act.isPending}
                  onClick={() => start(r.id, 'approve')}
                >
                  Approve
                </Button>
                <Button
                  variant="danger"
                  aria-label={`Reject ${r.reference}`}
                  onClick={() => start(r.id, 'reject')}
                >
                  Reject
                </Button>
              </>
            )}
            {reverse && (
              <Button
                variant="secondary"
                aria-label={`Reverse ${r.reference}`}
                onClick={() => start(r.id, 'reverse')}
              >
                Reverse
              </Button>
            )}
          </Box>
        );
      },
    },
  ];

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
      <PageHeader
        title="Branch adjustments"
        subtitle="Damage, loss, found stock and counts at a branch, and reversals. Stock changes only when a request is approved."
      />
      {canFile && <FileForm />}
      {doneNote && <SuccessNotice>{doneNote}</SuccessNotice>}
      <ApiProblem error={act.error} at={act.submittedAt} />
      {acting && target && (
        <ConfirmPanel
          danger={acting.action !== 'approve'}
          title={
            acting.action === 'approve'
              ? `Approve ${target.reference}? The stock at ${target.branch_name} changes now.${
                  target.requested_by === me.user.login_id
                    ? ' You asked for this yourself, so the audit trail will flag it.'
                    : ''
                }`
              : acting.action === 'reject'
                ? `Reject ${target.reference}? Nothing changes in stock.`
                : `Reverse ${target.reference}? This asks to undo it; stock changes when the reversal is approved.`
          }
          confirmLabel={
            acting.action === 'approve'
              ? 'Yes, approve'
              : acting.action === 'reject'
                ? 'Reject this request'
                : 'Send the reversal'
          }
          pending={act.isPending}
          onConfirm={() => {
            if (needsText && !text.trim()) {
              setTextError(
                acting.action === 'reject'
                  ? 'Give a reason for rejecting.'
                  : 'Give a reason for the reversal.',
              );
              return;
            }
            act.mutate({ id: target.id, action: acting.action, text: text.trim() });
          }}
          onCancel={() => setActing(null)}
        >
          {needsText && (
            <TextField
              label={
                acting.action === 'reject' ? 'Reason for rejecting' : 'Reason for the reversal'
              }
              value={text}
              maxLength={1000}
              autoComplete="off"
              onChange={(e) => setText(e.target.value)}
              error={textError}
            />
          )}
        </ConfirmPanel>
      )}
      <Toolbar>
        <Box sx={{ width: { xs: '100%', sm: 220 } }}>
          <SelectField
            label="Status"
            value={status}
            onChange={(e) => {
              setStatus(e.target.value);
              setPage(1);
            }}
          >
            <option value="">All statuses</option>
            {(Object.keys(statusWords) as Status[]).map((s) => (
              <option key={s} value={s}>
                {statusWords[s].label}
              </option>
            ))}
          </SelectField>
        </Box>
      </Toolbar>
      <DataTable
        caption="Branch adjustment requests"
        columns={columns}
        rows={rows}
        rowKey={(r) => String(r.id)}
        state={list.isPending ? 'loading' : list.isError && !data ? 'error' : 'ready'}
        errorMessage={list.isError ? describeError(list.error).title : undefined}
        onRetry={() => void list.refetch()}
        empty={
          <EmptyState
            title="No adjustment requests"
            description="Nothing matches. Change the status, or ask for an adjustment above."
          />
        }
        pagination={
          data && data.count > data.page_size
            ? {
                page: data.page,
                pageCount: Math.ceil(data.count / data.page_size),
                onPageChange: setPage,
              }
            : undefined
        }
      />
    </Box>
  );
}
