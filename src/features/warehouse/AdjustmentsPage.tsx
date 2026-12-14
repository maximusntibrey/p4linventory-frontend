import { useState } from 'react';
import Box from '@mui/material/Box';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ClipboardCheck, Trash2 } from 'components/icons';
import { api, ApiError, rowsOf } from '../../api';
import type { components } from '../../api';
import { useIdempotencyKey, useSingleFlight } from '../../api/idempotency';
import { ApiProblem } from '../../components/ApiProblem';
import { describeError } from '../../components/ErrorSummary';
import { ResultCard } from '../../components/focus';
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
  TextField,
} from '../../components/ui';
import type { Column } from '../../components/ui';
import { formatAccra } from '../../lib/time';
import { Forbidden } from '../../pages/Forbidden';
import { useWarehouses } from '../branches/useWarehouses';
import { movementWords } from '../items/ItemSections';

type S = components['schemas'];
type Reason = S['StockAdjustmentCreate']['reason_type'];

const reasons: { value: Reason; label: string; description: string }[] = [
  { value: 'damage', label: 'Damage', description: 'Units are damaged: on hand goes down.' },
  { value: 'loss', label: 'Loss', description: 'Units are missing: on hand goes down.' },
  { value: 'found', label: 'Found', description: 'Units were found: on hand goes up.' },
  {
    value: 'count_correction',
    label: 'Count',
    description: 'Enter what was physically counted: on hand becomes that number.',
  },
];
const reasonLabel = (r: Reason | S['StockAdjustment']['reason_type']) =>
  r === 'reversal' ? 'Reversal' : (reasons.find((x) => x.value === r)?.label ?? r);
const signed = (n: number) => (n > 0 ? `+${n}` : n < 0 ? `−${Math.abs(n)}` : '0');
const whole = /^\d+$/;

type Line = Candidate & { value: string };

/** Record a warehouse adjustment. Append-only: a mistake is corrected by a new adjustment, and a reason is always required. */
function AdjustForm() {
  const qc = useQueryClient();
  const keys = useIdempotencyKey();
  const flight = useSingleFlight();
  const warehouses = useWarehouses();
  const [warehouse, setWarehouse] = useState('');
  const [reasonType, setReasonType] = useState<Reason>('damage');
  const [reason, setReason] = useState('');
  const [lines, setLines] = useState<Line[]>([]);
  const [tried, setTried] = useState(false);
  const [done, setDone] = useState<S['StockAdjustment'] | null>(null);
  const count = reasonType === 'count_correction';
  const origin = warehouses.choose
    ? warehouses.list.find((w) => String(w.id) === warehouse)
    : warehouses.only;

  const create = useMutation({
    mutationFn: (b: S['StockAdjustmentCreate']) =>
      api('post', '/api/v1/stock-adjustments/', {
        body: b,
        idempotencyKey: keys.forAction(JSON.stringify(b)),
      }),
    onSuccess: async (adj) => {
      keys.done();
      setDone(adj);
      setLines([]);
      setReason('');
      setTried(false);
      await qc.invalidateQueries({ queryKey: ['stock'] });
      await qc.invalidateQueries({ queryKey: ['warehouse'] });
      await qc.invalidateQueries({ queryKey: ['adjustments'] });
      await qc.invalidateQueries({ queryKey: ['movements'] });
    },
  });
  const server = create.error instanceof ApiError ? create.error : undefined;
  const find = async (q: string): Promise<Candidate[]> =>
    rowsOf(
      await api('get', '/api/v1/stock/', {
        query: { location_id: origin?.id, q: q || undefined, page_size: 20 },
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
  const needsWarehouse = warehouses.choose && !warehouse;
  const invalid =
    !reason.trim() || lines.length === 0 || lines.some((l) => lineProblem(l)) || needsWarehouse;
  const submit = () => {
    setTried(true);
    if (invalid || !flight.start()) return;
    setDone(null);
    create.mutate(
      {
        ...(warehouses.choose && { warehouse_id: Number(warehouse) }),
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
    <Box
      component="form"
      aria-label="Adjust stock"
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
      sx={{ display: 'grid', gap: 2 }}
    >
      <ApiProblem error={create.error} at={create.submittedAt} />
      {done && (
        <ResultCard>
          <Box component="p" sx={{ m: 0, typography: 'subtitle1' }}>
            Adjustment {done.reference} is recorded ({reasonLabel(done.reason_type)}).
          </Box>
          <Box component="ul" sx={{ m: 0, pl: 2 }}>
            {done.lines.map((l) => (
              <li key={l.id}>
                {l.item_name} ({l.sku}): {signed(l.quantity_delta)}, now {l.on_hand_after} on hand
              </li>
            ))}
          </Box>
        </ResultCard>
      )}
      {warehouses.choose && (
        <SelectField
          label="Warehouse"
          value={warehouse}
          onChange={(e) => {
            setWarehouse(e.target.value);
            setLines([]);
          }}
          error={
            (tried && needsWarehouse ? 'Choose a warehouse.' : undefined) ??
            server?.fieldError('warehouse_id')
          }
        >
          <option value="">Choose a warehouse…</option>
          {warehouses.list.map((w) => (
            <option key={w.id} value={w.id}>
              {w.name}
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
        hint="Required. Say what happened, so the history explains itself."
        value={reason}
        maxLength={1000}
        autoComplete="off"
        onChange={(e) => setReason(e.target.value)}
        error={
          (tried && !reason.trim() ? 'Give a reason.' : undefined) ?? server?.fieldError('reason')
        }
      />
      <Card>
        <Box component="h2" sx={{ typography: 'h4', m: 0 }}>
          Items
        </Box>
        <ItemPicker
          label="Find an item in the warehouse"
          queryKey={['adjust', 'find', origin?.id]}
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
      </Card>
      <Box>
        <Button type="submit" disabled={create.isPending}>
          {create.isPending ? 'Recording…' : 'Record adjustment'}
        </Button>
      </Box>
    </Box>
  );
}

function AdjustmentList() {
  const [page, setPage] = useState(1);
  const list = useQuery({
    placeholderData: (prev) => prev,
    queryKey: ['adjustments', page],
    queryFn: () => api('get', '/api/v1/stock-adjustments/', { query: { page } }),
  });
  const data = list.data;
  const columns: Column<S['StockAdjustment']>[] = [
    {
      id: 'ref',
      header: 'Reference',
      cell: (a) => (
        <Box component="span" sx={{ typography: 'subtitle1' }}>
          {a.reference}
        </Box>
      ),
    },
    { id: 'type', header: 'Type', cell: (a) => reasonLabel(a.reason_type) },
    {
      id: 'lines',
      header: 'Items',
      cell: (a) => (
        <Box component="span" sx={{ display: 'flex', flexDirection: 'column' }}>
          {a.lines.map((l) => (
            <span key={l.id}>
              {l.item_name}: {signed(l.quantity_delta)} (now {l.on_hand_after})
            </span>
          ))}
        </Box>
      ),
    },
    { id: 'reason', header: 'Reason', cell: (a) => a.reason },
    {
      id: 'who',
      header: 'Recorded',
      cell: (a) => `${a.created_by}, ${formatAccra(a.created_at)}`,
    },
  ];
  return (
    <DataTable
      caption="Adjustments"
      columns={columns}
      rows={data ? rowsOf(data) : []}
      rowKey={(a) => String(a.id)}
      state={list.isPending ? 'loading' : list.isError && !data ? 'error' : 'ready'}
      errorMessage={list.isError ? describeError(list.error).title : undefined}
      onRetry={() => void list.refetch()}
      empty={
        <EmptyState
          icon={ClipboardCheck}
          title="No adjustments yet"
          description="Recorded adjustments appear here and cannot be edited."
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
  );
}

function MovementHistory() {
  const [type, setType] = useState('');
  const [page, setPage] = useState(1);
  const list = useQuery({
    placeholderData: (prev) => prev,
    queryKey: ['movements', type, page],
    queryFn: () =>
      api('get', '/api/v1/stock/movements/', {
        query: { page, movement_type: (type || undefined) as S['MovementType'] | undefined },
      }),
  });
  const data = list.data;
  const columns: Column<S['StockMovement']>[] = [
    { id: 'when', header: 'When', cell: (m) => formatAccra(m.created_at) },
    { id: 'where', header: 'Location', cell: (m) => m.location_name },
    { id: 'item', header: 'Item', cell: (m) => `${m.item_name} (${m.sku})` },
    { id: 'type', header: 'Movement', cell: (m) => movementWords[m.movement_type] },
    {
      id: 'delta',
      header: 'Change',
      align: 'right',
      cell: (m) => `${signed(m.quantity_delta)} ${m.bucket.replace('_', ' ')}`,
    },
    { id: 'after', header: 'Balance after', align: 'right', cell: (m) => m.balance_after },
    {
      id: 'ref',
      header: 'Reference and note',
      cell: (m) => [m.source_ref, m.actor_login_id, m.note].filter(Boolean).join(' · ') || '—',
    },
  ];
  return (
    <Box sx={{ display: 'grid', gap: 2 }}>
      <Box sx={{ maxWidth: 320 }}>
        <SelectField
          label="Movement type"
          value={type}
          onChange={(e) => {
            setType(e.target.value);
            setPage(1);
          }}
        >
          <option value="">All movements</option>
          {(Object.keys(movementWords) as S['MovementType'][]).map((t) => (
            <option key={t} value={t}>
              {movementWords[t]}
            </option>
          ))}
        </SelectField>
      </Box>
      <DataTable
        caption="Stock movements"
        columns={columns}
        rows={data ? rowsOf(data) : []}
        rowKey={(m) => String(m.id)}
        state={list.isPending ? 'loading' : list.isError && !data ? 'error' : 'ready'}
        errorMessage={list.isError ? describeError(list.error).title : undefined}
        onRetry={() => void list.refetch()}
        empty={
          <EmptyState
            title="No movements"
            description="Nothing matches. Change the movement type."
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

type View = 'adjust' | 'adjustments' | 'movements';

/** Warehouse stock adjustments and the append-only movement history (F15.4). Who may adjust is the API's call (warehouse.adjust). */
export function AdjustmentsPage() {
  const [view, setView] = useState<View>('adjust');
  const probe = useQuery({
    queryKey: ['adjustments', 'probe'],
    queryFn: () => api('get', '/api/v1/stock-adjustments/', { query: { page_size: 1 } }),
    retry: false,
  });
  if (probe.error instanceof ApiError && probe.error.kind === 'forbidden') return <Forbidden />;
  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
      <PageHeader
        title="Adjust stock"
        subtitle="Damage, loss, found stock and counts for warehouse stock. Every entry stays in the history."
      />
      <SegmentedControl
        label="Show"
        value={view}
        onValueChange={setView}
        options={[
          { value: 'adjust', label: 'New adjustment' },
          { value: 'adjustments', label: 'Adjustments' },
          { value: 'movements', label: 'Movement history' },
        ]}
      />
      {view === 'adjust' && <AdjustForm />}
      {view === 'adjustments' && <AdjustmentList />}
      {view === 'movements' && <MovementHistory />}
    </Box>
  );
}
