import { useState } from 'react';
import Box from '@mui/material/Box';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Save, Trash2 } from 'components/icons';
import { api, ApiError, rowsOf } from '../../api';
import type { components } from '../../api';
import { useIdempotencyKey } from '../../api/idempotency';
import { useCurrentMe } from '../../auth/guards';
import { ApiProblem } from '../../components/ApiProblem';
import { QueryGate } from '../../components/QueryGate';
import { Button, Card, CheckField, DataTable, TextField } from '../../components/ui';
import type { Column } from '../../components/ui';
import { amountPattern, twoDecimals } from '../../lib/money';
import { formatAccra } from '../../lib/time';
import { ghs, listPriceText } from './labels';

type S = components['schemas'];

const heading = (text: string) => (
  <Box component="h2" sx={{ typography: 'h4' }}>
    {text}
  </Box>
);

/** Movement types as words (contract 0.10.0 MovementType). */
export const movementWords: Record<S['MovementType'], string> = {
  supplier_receipt: 'Supplier receipt',
  opening_balance: 'Opening balance',
  dispatch: 'Dispatch',
  dispatch_receipt: 'Delivery received',
  resolution_return: 'Shortfall returned',
  resolution_loss: 'Shortfall loss',
  resolution_damage: 'Shortfall damage',
  sale: 'Sale',
  sale_cancellation: 'Sale cancelled',
  dispatch_return: 'Rejected delivery returned',
  adjustment_damage: 'Adjustment: damage',
  adjustment_loss: 'Adjustment: loss',
  adjustment_found: 'Adjustment: found',
  adjustment_count: 'Adjustment: count',
  adjustment_reversal: 'Adjustment: reversed',
  service_job_issue: 'Part issued to a service job',
  service_job_return: 'Part returned from a service job',
};

/** Stock of this item in the places the caller may see, and what other locations have available. */
export function StockSection({ item }: { item: S['Item'] }) {
  const me = useCurrentMe();
  const own = useQuery({
    enabled: me.permissions.includes('stock.view'),
    queryKey: ['stock', 'item', item.id],
    queryFn: async () =>
      rowsOf(await api('get', '/api/v1/stock/', { query: { item_id: item.id, page_size: 100 } })),
  });
  const others = useQuery({
    enabled: me.permissions.includes('stock.lookup_other_branches'),
    queryKey: ['stock', 'availability', item.id],
    queryFn: () => api('get', '/api/v1/items/{id}/branch-availability/', { path: { id: item.id } }),
  });
  const columns: Column<S['StockBalance']>[] = [
    { id: 'where', header: 'Location', cell: (r) => r.location_name },
    { id: 'on_hand', header: 'On hand', align: 'right', cell: (r) => r.on_hand },
    { id: 'reserved', header: 'Reserved', align: 'right', cell: (r) => r.reserved },
    { id: 'available', header: 'Available', align: 'right', cell: (r) => r.available },
  ];
  return (
    <Card sx={{ display: 'flex', flexDirection: 'column', gap: 1.5 }}>
      {heading('Stock by location')}
      {me.permissions.includes('stock.view') && (
        <QueryGate query={own} inline>
          {(rows) => (
            <DataTable
              caption="Stock of this item"
              columns={columns}
              rows={rows}
              rowKey={(r) => String(r.location_id)}
              stickyHeader={false}
              empty={<p>No stock of this item in the places you can see.</p>}
            />
          )}
        </QueryGate>
      )}
      {me.permissions.includes('stock.lookup_other_branches') && (
        <QueryGate query={others} inline>
          {(rows) => (
            <Box component="section" aria-label="Other locations">
              <Box component="h3" sx={{ typography: 'subtitle1', m: 0 }}>
                Available at other locations
              </Box>
              {rows.length === 0 ? (
                <Box component="p" sx={{ m: 0, color: 'text.secondary' }}>
                  No other locations.
                </Box>
              ) : (
                <Box component="ul" sx={{ m: 0, pl: 2 }}>
                  {rows.map((r) => (
                    <li key={r.location_id}>
                      {r.location_name}
                      {r.kind === 'warehouse' ? ' (warehouse)' : ''}: {r.quantity} available.{' '}
                      {listPriceText(r.max_price)}
                    </li>
                  ))}
                </Box>
              )}
            </Box>
          )}
        </QueryGate>
      )}
    </Card>
  );
}

/** The movement history of this item (read only, newest first). */
export function HistorySection({ item }: { item: S['Item'] }) {
  const me = useCurrentMe();
  const moves = useQuery({
    enabled: me.permissions.includes('stock.view'),
    queryKey: ['stock', 'movements', item.id],
    queryFn: async () =>
      rowsOf(
        await api('get', '/api/v1/stock/movements/', {
          query: { item_id: item.id, page_size: 20 },
        }),
      ),
  });
  if (!me.permissions.includes('stock.view')) return null;
  const columns: Column<S['StockMovement']>[] = [
    {
      id: 'when',
      header: 'When',
      cell: (r) => formatAccra(r.created_at),
    },
    { id: 'where', header: 'Location', cell: (r) => r.location_name },
    { id: 'type', header: 'What', cell: (r) => movementWords[r.movement_type] ?? r.movement_type },
    {
      id: 'change',
      header: 'Change',
      align: 'right',
      cell: (r) =>
        `${r.quantity_delta > 0 ? '+' : ''}${r.quantity_delta} (${r.bucket.replace('_', ' ')})`,
    },
    { id: 'ref', header: 'Reference', cell: (r) => r.source_ref || '—' },
  ];
  return (
    <Card sx={{ display: 'flex', flexDirection: 'column', gap: 1.5 }}>
      {heading('History')}
      <QueryGate query={moves} inline>
        {(rows) => (
          <DataTable
            caption="Stock history of this item"
            columns={columns}
            rows={rows}
            rowKey={(r) => String(r.id)}
            stickyHeader={false}
            empty={<p>No stock movements yet.</p>}
          />
        )}
      </QueryGate>
    </Card>
  );
}

type OverrideBody = {
  branch_ids: number[];
  min_price?: string;
  max_price?: string;
  reason: string;
};
type Form = { branches: number[]; min: string; max: string; reason: string };
type Problems = Partial<Record<'branches' | 'min' | 'max' | 'reason', string>>;

/** Format and consistency checks only; whether a range is acceptable is the server's call. */
function checkForm(f: Form): Problems {
  const p: Problems = {};
  if (f.branches.length === 0) p.branches = 'Choose at least one branch.';
  const min = f.min.trim();
  const max = f.max.trim();
  if ((min === '') !== (max === '')) {
    p[min === '' ? 'min' : 'max'] =
      `Enter the ${min === '' ? 'minimum' : 'maximum'} too, or leave both empty to copy the base range.`;
  }
  if (min !== '' && (!amountPattern.test(min) || Number(min) <= 0))
    p.min = 'Enter a price above 0 such as 1000.00.';
  if (max !== '' && (!amountPattern.test(max) || Number(max) <= 0))
    p.max = 'Enter a price above 0 such as 1250.00.';
  if (!p.min && !p.max && min !== '' && Number(min) > Number(max))
    p.min = 'The minimum cannot be above the maximum.';
  if (f.reason.trim() === '') p.reason = 'Give a reason for the different price.';
  return p;
}

/**
 * Price by branch (CR6, CR8): the base range sits on the item; a branch may have its own. Shown to a user whose
 * /me lists prices.view_all_ranges; the form to change it needs prices.manage.
 */
export function PriceSection({ item }: { item: S['Item'] }) {
  const me = useCurrentMe();
  const qc = useQueryClient();
  const keys = useIdempotencyKey();
  const removeKeys = useIdempotencyKey();
  const canSee = me.permissions.includes('prices.view_all_ranges');
  const canManage = me.permissions.includes('prices.manage');
  const [form, setForm] = useState<Form>({ branches: [], min: '', max: '', reason: '' });
  const [problems, setProblems] = useState<Problems>({});
  const overrides = useQuery({
    enabled: canSee,
    queryKey: ['items', 'overrides', item.id],
    queryFn: () => api('get', '/api/v1/items/{id}/price-overrides/', { path: { id: item.id } }),
  });
  const branches = useQuery({
    enabled: canManage,
    queryKey: ['branches', 'price', 'active'],
    queryFn: async () =>
      rowsOf(
        await api('get', '/api/v1/locations/', {
          query: { kind: 'branch', is_active: true, page_size: 100 },
        }),
      ),
  });
  const save = useMutation({
    mutationFn: (body: OverrideBody) =>
      api('put', '/api/v1/items/{id}/price-overrides/', {
        path: { id: item.id },
        body,
        idempotencyKey: keys.forAction(JSON.stringify(body)),
      }),
    onSuccess: async () => {
      keys.done();
      setForm({ branches: [], min: '', max: '', reason: '' });
      await qc.invalidateQueries({ queryKey: ['items', 'overrides', item.id] });
    },
  });
  const remove = useMutation({
    mutationFn: (branchId: number) =>
      api('delete', '/api/v1/items/{id}/price-overrides/{branch_id}/', {
        path: { id: item.id, branch_id: branchId },
        idempotencyKey: removeKeys.forAction(String(branchId)),
      }),
    onSuccess: async () => {
      removeKeys.done();
      await qc.invalidateQueries({ queryKey: ['items', 'overrides', item.id] });
    },
  });
  const server = save.error instanceof ApiError ? save.error : undefined;

  // Everyone sees the range the API gives them for their own branch: the list price, and a minimum only if one is sent.
  const own = (
    <Box component="p" sx={{ m: 0 }}>
      {item.max_price ? `List price ${ghs(item.max_price)}` : 'No price yet'}
      {item.min_price ? ` · Minimum ${ghs(item.min_price)}` : ''}
    </Box>
  );
  if (!canSee) {
    return (
      <Card sx={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
        {heading('Price')}
        {own}
      </Card>
    );
  }
  const columns: Column<S['BranchOverride']>[] = [
    { id: 'branch', header: 'Branch', cell: (r) => r.branch_name },
    { id: 'min', header: 'Minimum', align: 'right', cell: (r) => ghs(r.min_price) },
    { id: 'max', header: 'Maximum', align: 'right', cell: (r) => ghs(r.max_price) },
    { id: 'reason', header: 'Reason', cell: (r) => r.reason },
    ...(canManage
      ? [
          {
            id: 'remove',
            header: 'Remove',
            cell: (r: S['BranchOverride']) => (
              <Button
                variant="secondary"
                icon={Trash2}
                aria-label={`Remove the price for ${r.branch_name}`}
                disabled={remove.isPending}
                onClick={() => remove.mutate(r.branch_id)}
              >
                Remove
              </Button>
            ),
          },
        ]
      : []),
  ];
  return (
    <Card sx={{ display: 'flex', flexDirection: 'column', gap: 1.5 }}>
      {heading('Price by branch')}
      <Box component="p" sx={{ m: 0 }}>
        Base range: {item.max_price ? `maximum ${ghs(item.max_price)}` : 'no maximum yet'}
        {item.min_price ? `, minimum ${ghs(item.min_price)}` : ', no minimum yet'}. It applies to
        every branch that has no price of its own.
      </Box>
      <ApiProblem error={remove.error} at={remove.submittedAt} />
      <QueryGate query={overrides} inline>
        {(rows) => (
          <DataTable
            caption="Branches with their own price"
            columns={columns}
            rows={rows}
            rowKey={(r) => String(r.branch_id)}
            stickyHeader={false}
            empty={<p>No branch has its own price.</p>}
          />
        )}
      </QueryGate>
      {canManage && (
        <Box
          component="form"
          noValidate
          aria-label="Different price for specific branches"
          sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}
          onSubmit={(e) => {
            e.preventDefault();
            const p = checkForm(form);
            setProblems(p);
            if (Object.keys(p).length > 0) return;
            const hasRange = form.min.trim() !== '';
            save.mutate({
              branch_ids: form.branches,
              ...(hasRange && {
                min_price: twoDecimals(form.min),
                max_price: twoDecimals(form.max),
              }),
              reason: form.reason.trim(),
            });
          }}
        >
          {heading('Different price for specific branches')}
          <ApiProblem error={save.error} at={save.submittedAt} />
          <Box
            component="fieldset"
            aria-invalid={problems.branches ? true : undefined}
            sx={{ m: 0, minWidth: 0, border: 0, p: 0 }}
          >
            <Box component="legend" sx={{ p: 0, typography: 'subtitle1' }}>
              Branches
            </Box>
            {(branches.data ?? []).map((b) => (
              <CheckField
                key={b.id}
                label={b.name}
                name={`branch-${b.id}`}
                checked={form.branches.includes(b.id)}
                onChange={(e) =>
                  setForm((f) => ({
                    ...f,
                    branches: (e.target as HTMLInputElement).checked
                      ? [...f.branches, b.id]
                      : f.branches.filter((x) => x !== b.id),
                  }))
                }
              />
            ))}
            {(problems.branches ?? server?.fieldError('branch_ids')) && (
              <Box
                component="p"
                role="alert"
                sx={{ m: 0, typography: 'subtitle1', color: 'error.main' }}
              >
                {problems.branches ?? server?.fieldError('branch_ids')}
              </Box>
            )}
          </Box>
          <TextField
            label="Branch maximum price (GHS)"
            hint="Leave both prices empty to start from the base range."
            inputMode="decimal"
            autoComplete="off"
            value={form.max}
            onChange={(e) => setForm((f) => ({ ...f, max: e.target.value }))}
            error={problems.max ?? server?.fieldError('max_price')}
          />
          <TextField
            label="Branch minimum price (GHS)"
            inputMode="decimal"
            autoComplete="off"
            value={form.min}
            onChange={(e) => setForm((f) => ({ ...f, min: e.target.value }))}
            error={problems.min ?? server?.fieldError('min_price')}
          />
          <TextField
            label="Reason for the different price"
            autoComplete="off"
            value={form.reason}
            onChange={(e) => setForm((f) => ({ ...f, reason: e.target.value }))}
            error={problems.reason ?? server?.fieldError('reason')}
          />
          <Button type="submit" icon={Save} disabled={save.isPending}>
            {save.isPending ? 'Saving…' : 'Save branch prices'}
          </Button>
        </Box>
      )}
    </Card>
  );
}
