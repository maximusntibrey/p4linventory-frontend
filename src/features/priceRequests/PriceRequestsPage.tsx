import { useState } from 'react';
import Box from '@mui/material/Box';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Send } from 'components/icons';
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
  SelectField,
  StatusWord,
  TextField,
  Toolbar,
} from '../../components/ui';
import type { Column } from '../../components/ui';
import { formatAccra } from '../../lib/time';
import { Forbidden } from '../../pages/Forbidden';
import { ghs } from '../items/labels';

type Req = components['schemas']['PriceRequest'];
type Status = Req['status'];

const words: Record<
  Status,
  { status: 'in-transit' | 'completed' | 'rejected' | 'cancelled'; label: string }
> = {
  pending: { status: 'in-transit', label: 'Pending' },
  approved: { status: 'completed', label: 'Approved' },
  rejected: { status: 'rejected', label: 'Rejected' },
  withdrawn: { status: 'cancelled', label: 'Withdrawn' },
};
const money = /^\d+\.\d{2}$/;

/** Branch Admin: ask for a new price range at the own branch. One pending request per item (the server says 409 otherwise). */
function RequestForm() {
  const qc = useQueryClient();
  const keys = useIdempotencyKey();
  const flight = useSingleFlight();
  const [item, setItem] = useState<Candidate | null>(null);
  const [max, setMax] = useState('');
  const [min, setMin] = useState('');
  const [reason, setReason] = useState('');
  const [tried, setTried] = useState(false);
  const [done, setDone] = useState<Req | null>(null);
  const create = useMutation({
    mutationFn: (b: components['schemas']['PriceRequestCreate']) =>
      api('post', '/api/v1/price-requests/', {
        body: b,
        idempotencyKey: keys.forAction(JSON.stringify(b)),
      }),
    onSuccess: async (r) => {
      keys.done();
      setDone(r);
      setItem(null);
      setMax('');
      setMin('');
      setReason('');
      setTried(false);
      await qc.invalidateQueries({ queryKey: ['price-requests'] });
    },
  });
  const server = create.error instanceof ApiError ? create.error : undefined;
  const find = async (q: string): Promise<Candidate[]> =>
    rowsOf(await api('get', '/api/v1/items/', { query: { q: q || undefined, page_size: 20 } })).map(
      (i) => ({
        item_id: i.id,
        sku: i.sku,
        name: i.name,
        note: i.max_price ? `List price now ${ghs(i.max_price)}` : 'No price yet',
      }),
    );
  const maxErr = !money.test(max.trim()) ? 'Enter a price such as 1250.00.' : undefined;
  const minErr =
    min.trim() && !money.test(min.trim())
      ? 'Enter a price such as 1000.00, or leave it empty.'
      : undefined;
  const rangeErr =
    !maxErr && !minErr && min.trim() && Number(min) > Number(max)
      ? 'The minimum cannot be above the maximum.'
      : undefined;
  const itemErr = item ? undefined : 'Choose an item.';
  const reasonErr = reason.trim() ? undefined : 'Give a reason.';
  const submit = () => {
    setTried(true);
    if (itemErr || maxErr || minErr || rangeErr || reasonErr || !item || !flight.start()) return;
    setDone(null);
    create.mutate(
      {
        item_id: item.item_id,
        proposed_max: max.trim(),
        reason: reason.trim(),
        ...(min.trim() && { proposed_min: min.trim() }),
      },
      { onSettled: flight.end },
    );
  };
  return (
    <Card>
      <Box component="h2" sx={{ typography: 'h3', m: 0 }}>
        Ask for a price change
      </Box>
      <Box
        component="form"
        aria-label="Request a price change"
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
        sx={{ display: 'grid', gap: 1.5 }}
      >
        <ApiProblem error={create.error} at={create.submittedAt} />
        {done && (
          <SuccessNotice>{`Request for ${done.item_name} is sent. The Super Admin and Warehouse Admin are told.`}</SuccessNotice>
        )}
        {item ? (
          <Box
            sx={{
              display: 'flex',
              flexWrap: 'wrap',
              gap: 1,
              alignItems: 'center',
              justifyContent: 'space-between',
            }}
          >
            <span>
              <strong>{item.name}</strong> ({item.sku}). {item.note}
            </span>
            <Button variant="secondary" onClick={() => setItem(null)}>
              Change item
            </Button>
          </Box>
        ) : (
          <>
            <ItemPicker
              label="Find the item"
              queryKey={['price-requests', 'find']}
              find={find}
              added={[]}
              onAdd={setItem}
            />
            {(tried && itemErr) || server?.fieldError('item_id') ? (
              <Box role="alert" sx={{ color: 'error.main', typography: 'subtitle1' }}>
                {server?.fieldError('item_id') ?? itemErr}
              </Box>
            ) : null}
          </>
        )}
        <Box
          sx={{
            display: 'grid',
            gap: 1.5,
            gridTemplateColumns: { xs: '1fr', sm: 'repeat(2, minmax(0, 1fr))' },
          }}
        >
          <TextField
            label="New maximum price (GHS)"
            inputMode="decimal"
            autoComplete="off"
            value={max}
            onChange={(e) => setMax(e.target.value)}
            error={(tried ? maxErr : undefined) ?? server?.fieldError('proposed_max')}
          />
          <TextField
            label="New minimum price (GHS, optional)"
            hint="Left empty, the branch's current minimum stays."
            inputMode="decimal"
            autoComplete="off"
            value={min}
            onChange={(e) => setMin(e.target.value)}
            error={(tried ? (minErr ?? rangeErr) : undefined) ?? server?.fieldError('proposed_min')}
          />
        </Box>
        <TextField
          label="Reason"
          value={reason}
          maxLength={200}
          autoComplete="off"
          onChange={(e) => setReason(e.target.value)}
          error={(tried ? reasonErr : undefined) ?? server?.fieldError('reason')}
        />
        <Box>
          <Button type="submit" icon={Send} disabled={create.isPending}>
            {create.isPending ? 'Sending…' : 'Send request'}
          </Button>
        </Box>
      </Box>
    </Card>
  );
}

/**
 * Price change requests. A Branch Admin asks and can withdraw a pending request; Super Admin and Warehouse Admin
 * approve, or reject with a reason. Who may do what comes from /me; the server enforces it and the one pending
 * request per item and branch.
 */
export function PriceRequestsPage() {
  const perms = useCurrentMe().permissions;
  const canSubmit = perms.includes('price_requests.submit');
  const canDecide = perms.includes('price_requests.decide');
  const qc = useQueryClient();
  const keys = useIdempotencyKey();
  const [status, setStatus] = useState('');
  const [page, setPage] = useState(1);
  const [rejecting, setRejecting] = useState<number | null>(null);
  const [confirming, setConfirming] = useState<{
    id: number;
    action: 'approve' | 'withdraw';
  } | null>(null);
  const [reason, setReason] = useState('');
  const [reasonError, setReasonError] = useState<string>();
  const list = useQuery({
    placeholderData: (prev) => prev,
    queryKey: ['price-requests', status, page],
    queryFn: () =>
      api('get', '/api/v1/price-requests/', {
        query: { page, status: (status || undefined) as Status | undefined },
      }),
  });
  const act = useMutation({
    mutationFn: (v: { id: number; action: 'withdraw' | 'approve' | 'reject'; reason?: string }) => {
      const sig = keys.forAction(`${v.action}:${v.id}:${v.reason ?? ''}`);
      return v.action === 'reject'
        ? api('post', '/api/v1/price-requests/{id}/reject/', {
            path: { id: v.id },
            body: { reason: v.reason ?? '' },
            idempotencyKey: sig,
          })
        : v.action === 'approve'
          ? api('post', '/api/v1/price-requests/{id}/approve/', {
              path: { id: v.id },
              idempotencyKey: sig,
            })
          : api('post', '/api/v1/price-requests/{id}/withdraw/', {
              path: { id: v.id },
              idempotencyKey: sig,
            });
    },
    onSuccess: async () => {
      keys.done();
      setRejecting(null);
      setConfirming(null);
      setReason('');
      await qc.invalidateQueries({ queryKey: ['price-requests'] });
    },
  });
  if (list.error instanceof ApiError && list.error.kind === 'forbidden') return <Forbidden />;
  const data = list.data;
  const columns: Column<Req>[] = [
    {
      id: 'item',
      header: 'Item and branch',
      cell: (r) => (
        <Box component="span" sx={{ display: 'flex', flexDirection: 'column' }}>
          <Box component="span" sx={{ typography: 'subtitle1' }}>
            {r.item_name}
          </Box>
          <Box component="span" sx={{ typography: 'body2', color: 'text.secondary' }}>
            {r.sku} · {r.branch_name}
          </Box>
        </Box>
      ),
    },
    {
      id: 'range',
      header: 'Asked for',
      cell: (r) =>
        `Maximum ${ghs(r.proposed_max)}${r.proposed_min ? `, minimum ${ghs(r.proposed_min)}` : ', minimum unchanged'}`,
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
          <StatusWord status={words[r.status].status} label={words[r.status].label} />
          <Box component="span" sx={{ typography: 'body2', color: 'text.secondary' }}>
            Asked by {r.requested_by}, {formatAccra(r.requested_at)}
            {r.decided_by && r.decided_at
              ? `. ${words[r.status].label} by ${r.decided_by}, ${formatAccra(r.decided_at)}`
              : ''}
            {r.decision_reason ? `. Reason: ${r.decision_reason}` : ''}
          </Box>
        </Box>
      ),
    },
    {
      id: 'actions',
      header: 'Actions',
      cell: (r) =>
        r.status !== 'pending' ? null : (
          <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1 }}>
            {canDecide && (
              <>
                <Button
                  aria-label={`Approve the request for ${r.item_name} at ${r.branch_name}`}
                  disabled={act.isPending}
                  onClick={() => {
                    act.reset();
                    setRejecting(null);
                    setConfirming({ id: r.id, action: 'approve' });
                  }}
                >
                  Approve
                </Button>
                <Button
                  variant="danger"
                  aria-label={`Reject the request for ${r.item_name} at ${r.branch_name}`}
                  onClick={() => {
                    act.reset();
                    setReason('');
                    setReasonError(undefined);
                    setRejecting(r.id);
                  }}
                >
                  Reject
                </Button>
              </>
            )}
            {canSubmit && (
              <Button
                variant="secondary"
                aria-label={`Withdraw the request for ${r.item_name}`}
                disabled={act.isPending}
                onClick={() => {
                  act.reset();
                  setRejecting(null);
                  setConfirming({ id: r.id, action: 'withdraw' });
                }}
              >
                Withdraw
              </Button>
            )}
          </Box>
        ),
    },
  ];
  const target =
    rejecting === null ? undefined : (data ? rowsOf(data) : []).find((r) => r.id === rejecting);
  const sure =
    confirming === null
      ? undefined
      : (data ? rowsOf(data) : []).find((r) => r.id === confirming.id);
  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
      <PageHeader
        title="Price requests"
        subtitle={
          canSubmit
            ? 'Ask for a new price range at your branch, and follow your requests.'
            : 'Branch requests for a new price range.'
        }
      />
      {canSubmit && <RequestForm />}
      <ApiProblem error={act.error} at={act.submittedAt} />
      {sure && confirming && (
        <ConfirmPanel
          danger={confirming.action === 'withdraw'}
          title={
            confirming.action === 'approve'
              ? `Approve the request for ${sure.item_name} at ${sure.branch_name}? The branch price changes from now.`
              : `Withdraw your request for ${sure.item_name}?`
          }
          confirmLabel={confirming.action === 'approve' ? 'Yes, approve' : 'Yes, withdraw'}
          pending={act.isPending}
          onConfirm={() => act.mutate({ id: sure.id, action: confirming.action })}
          onCancel={() => setConfirming(null)}
        />
      )}
      {target && (
        <ConfirmPanel
          title={`Reject the request for ${target.item_name} at ${target.branch_name}? The branch is told why.`}
          confirmLabel="Reject this request"
          pending={act.isPending}
          onConfirm={() => {
            if (!reason.trim()) {
              setReasonError('Give a reason for rejecting.');
              return;
            }
            act.mutate({ id: target.id, action: 'reject', reason: reason.trim() });
          }}
          onCancel={() => setRejecting(null)}
        >
          <TextField
            label="Reason"
            value={reason}
            maxLength={200}
            autoComplete="off"
            onChange={(e) => setReason(e.target.value)}
            error={reasonError}
          />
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
            {(Object.keys(words) as Status[]).map((s) => (
              <option key={s} value={s}>
                {words[s].label}
              </option>
            ))}
          </SelectField>
        </Box>
      </Toolbar>
      <DataTable
        caption="Price requests"
        columns={columns}
        rows={data ? rowsOf(data) : []}
        rowKey={(r) => String(r.id)}
        state={list.isPending ? 'loading' : list.isError && !data ? 'error' : 'ready'}
        errorMessage={list.isError ? describeError(list.error).title : undefined}
        onRetry={() => void list.refetch()}
        empty={
          <EmptyState title="No price requests" description="Nothing matches. Change the status." />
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
