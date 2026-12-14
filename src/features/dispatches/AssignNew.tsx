import { useState } from 'react';
import Box from '@mui/material/Box';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, ArrowLeft, Send, Trash2 } from 'components/icons';
import { api, ApiError, rowsOf } from '../../api';
import type { components } from '../../api';
import { useIdempotencyKey, useSingleFlight } from '../../api/idempotency';
import { ApiProblem } from '../../components/ApiProblem';
import { CheckField } from '../../components/ui';
import { ConfirmPanel } from '../../components/ConfirmPanel';
import { ResultCard } from '../../components/focus';
import { ItemPicker } from '../../components/ItemPicker';
import type { Candidate } from '../../components/ItemPicker';
import { QueryGate } from '../../components/QueryGate';
import { useWarehouses } from '../branches/useWarehouses';
import { Button, Card, PageHeader, SelectField, TextField } from '../../components/ui';

type S = components['schemas'];
type Sent = { branchId: number; itemId: number }[][];

const whole = /^[1-9]\d*$/;
const cell = (branchId: number, itemId: number) => `${branchId}:${itemId}`;

const backLink = (
  <Box
    component={Link}
    to="/dispatches"
    sx={{
      display: 'inline-flex',
      minHeight: 44,
      alignItems: 'center',
      gap: 1,
      typography: 'subtitle1',
      color: 'primary.main',
      textDecoration: 'underline',
    }}
  >
    <ArrowLeft aria-hidden="true" size={20} />
    <span>Back to dispatches</span>
  </Box>
);

/**
 * Assign warehouse stock to one or more branches in one action (CR7, F14.11): pick items, tick the branches,
 * give a quantity for each branch and item. The stock stays with the warehouse until each branch decides.
 * Whether it is available is the server's call (409 names the branch and item); the screen only warns.
 */
export function AssignNew() {
  const qc = useQueryClient();
  const keys = useIdempotencyKey();
  const flight = useSingleFlight();
  const warehouses = useWarehouses();
  const [warehouse, setWarehouse] = useState('');
  const [items, setItems] = useState<Candidate[]>([]);
  const [chosen, setChosen] = useState<number[]>([]);
  const [qty, setQty] = useState<Record<string, string>>({});
  const [problems, setProblems] = useState<{ list?: string; cells: Record<string, string> } | null>(
    null,
  );
  const [sent, setSent] = useState<Sent>([]);
  const [reviewing, setReviewing] = useState(false);
  const [done, setDone] = useState<S['Dispatch'][] | null>(null);
  const places = useQuery({
    queryKey: ['assign', 'branches'],
    queryFn: () =>
      api('get', '/api/v1/locations/', {
        query: { kind: 'branch', is_active: true, page_size: 100 },
      }),
  });

  /** The branches and lines that go in the request: only cells with a quantity. */
  const groups = () =>
    chosen
      .map((branchId) => ({
        destination_id: branchId,
        lines: items
          .filter((i) => (qty[cell(branchId, i.item_id)] ?? '').trim() !== '')
          .map((i) => ({ item_id: i.item_id, quantity: Number(qty[cell(branchId, i.item_id)]) })),
      }))
      .filter((g) => g.lines.length > 0);
  const total = (itemId: number) =>
    chosen.reduce((n, b) => {
      const v = (qty[cell(b, itemId)] ?? '').trim();
      return whole.test(v) ? n + Number(v) : n;
    }, 0);

  const create = useMutation({
    mutationFn: (b: S['AssignmentCreate']) =>
      api('post', '/api/v1/assignments/', {
        body: b,
        idempotencyKey: keys.forAction(JSON.stringify(b)),
      }),
    onError: (e) => {
      // A refused quantity is fixed on the form, not on the review.
      if (e instanceof ApiError) setReviewing(false);
    },
    onSuccess: async (made) => {
      keys.done();
      setDone(made);
      await qc.invalidateQueries({ queryKey: ['stock'] });
      await qc.invalidateQueries({ queryKey: ['dispatches'] });
    },
  });
  const server = create.error instanceof ApiError ? create.error : undefined;
  const cellError = (branchId: number, itemId: number) => {
    const i = sent.findIndex((g) => g.some((c) => c.branchId === branchId));
    if (i < 0) return undefined;
    const j = sent[i].findIndex((c) => c.itemId === itemId);
    return (
      server?.fieldError(`branches.${i}.lines.${j}.quantity`) ??
      server?.fieldError(`branches.${i}.lines.${j}.item_id`)
    );
  };
  const reset = () => {
    setWarehouse('');
    setItems([]);
    setChosen([]);
    setQty({});
    setProblems(null);
    setSent([]);
    setReviewing(false);
    setDone(null);
    create.reset();
  };

  if (done) {
    return (
      <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
        <PageHeader title="Assign to branches" />
        <ResultCard>
          <Box component="p" sx={{ m: 0, typography: 'subtitle1' }}>
            {done.length === 1 ? 'The assignment is' : `${done.length} assignments are`} waiting for
            the branches to approve.
          </Box>
          <Box component="ul" sx={{ m: 0, pl: 2 }}>
            {done.map((d) => (
              <li key={d.id}>
                {d.reference} to {d.destination.name}:{' '}
                {d.lines.map((l) => `${l.qty_sent} × ${l.item_name}`).join(', ')}
              </li>
            ))}
          </Box>
        </ResultCard>
        <Button icon={Send} onClick={reset} sx={{ width: { xs: '100%', sm: 'auto' } }}>
          Assign more stock
        </Button>
        {backLink}
      </Box>
    );
  }

  const origin = warehouses.choose
    ? warehouses.list.find((w) => String(w.id) === warehouse)
    : warehouses.only;
  const find = async (q: string): Promise<Candidate[]> =>
    rowsOf(
      await api('get', '/api/v1/stock/', {
        query: { location_id: origin?.id, q: q || undefined, page_size: 20 },
      }),
    ).map((r) => ({
      item_id: r.item_id,
      sku: r.sku,
      name: r.item_name,
      note: `Available to assign: ${r.available}`,
      available: r.available,
    }));
  const branchName = (id: number) =>
    rowsOf(places.data ?? { results: [] }).find((b) => b.id === id)?.name ?? `Branch ${id}`;

  const check = () => {
    const cells: Record<string, string> = {};
    let any = false;
    for (const b of chosen)
      for (const i of items) {
        const v = (qty[cell(b, i.item_id)] ?? '').trim();
        if (v === '') continue;
        if (whole.test(v)) any = true;
        else cells[cell(b, i.item_id)] = 'Enter a whole number, 1 or more.';
      }
    const list =
      chosen.length === 0
        ? 'Choose at least one branch.'
        : items.length === 0
          ? 'Add at least one item.'
          : !any && Object.keys(cells).length === 0
            ? 'Give a quantity for at least one branch and item.'
            : warehouses.choose && !warehouse
              ? 'Choose a warehouse.'
              : undefined;
    const next = list || Object.keys(cells).length ? { list, cells } : null;
    setProblems(next);
    return !next;
  };

  if (reviewing) {
    const g = groups();
    return (
      <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
        <PageHeader title="Assign to branches" />
        <ApiProblem error={create.error} at={create.submittedAt} />
        <Card sx={{ display: 'flex', flexDirection: 'column', gap: 1.5 }}>
          <Box component="h2" sx={{ typography: 'h4' }}>
            Review
          </Box>
          {warehouses.choose && (
            <Box component="p" sx={{ m: 0 }}>
              From: <strong>{origin?.name}</strong>
            </Box>
          )}
          {g.map((x) => (
            <Box
              component="section"
              key={x.destination_id}
              aria-label={branchName(x.destination_id)}
            >
              <Box component="h3" sx={{ typography: 'subtitle1', m: 0 }}>
                {branchName(x.destination_id)}
              </Box>
              <Box component="ul" sx={{ m: 0, pl: 2 }}>
                {x.lines.map((l) => {
                  const it = items.find((i) => i.item_id === l.item_id)!;
                  return (
                    <li key={l.item_id}>
                      {l.quantity} × {it.name} ({it.sku})
                    </li>
                  );
                })}
              </Box>
            </Box>
          ))}
          <ConfirmPanel
            danger={false}
            title="Confirm this assignment? The stock stays with the warehouse until each branch approves."
            confirmLabel="Confirm assignment"
            pending={create.isPending}
            onConfirm={() => {
              if (!flight.start()) return;
              setSent(
                g.map((x) =>
                  x.lines.map((l) => ({ branchId: x.destination_id, itemId: l.item_id })),
                ),
              );
              create.mutate(
                {
                  ...(warehouses.choose && { warehouse_id: Number(warehouse) }),
                  branches: g,
                },
                { onSettled: flight.end },
              );
            }}
            onCancel={() => setReviewing(false)}
          />
        </Card>
      </Box>
    );
  }

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
      <PageHeader title="Assign to branches" />
      <Box component="p" sx={{ m: 0, color: 'text.secondary' }}>
        Give unassigned warehouse stock to one or more branches. Each branch approves or rejects its
        part; a rejection returns the stock to the warehouse.
      </Box>
      <ApiProblem error={create.error} at={create.submittedAt} />
      <QueryGate query={places}>
        {(page) => (
          <>
            {warehouses.choose && (
              <Card>
                <SelectField
                  label="Warehouse"
                  value={warehouse}
                  onChange={(e) => setWarehouse(e.target.value)}
                  error={server?.fieldError('warehouse_id')}
                >
                  <option value="">Choose a warehouse…</option>
                  {warehouses.list.map((w) => (
                    <option key={w.id} value={w.id}>
                      {w.name}
                    </option>
                  ))}
                </SelectField>
              </Card>
            )}
            <Card sx={{ display: 'flex', flexDirection: 'column', gap: 1.5 }}>
              <Box component="h2" sx={{ typography: 'h4' }}>
                Items
              </Box>
              <ItemPicker
                label="Find an item in the warehouse"
                queryKey={['assign', 'find', origin?.id]}
                find={find}
                added={items.map((i) => i.item_id)}
                onAdd={(c) => setItems((xs) => [...xs, c])}
              />
              {items.length > 0 && (
                <Box component="ul" sx={{ m: 0, listStyle: 'none', p: 0 }}>
                  {items.map((i) => {
                    const asked = total(i.item_id);
                    return (
                      <Box
                        component="li"
                        key={i.item_id}
                        sx={{ display: 'flex', flexWrap: 'wrap', gap: 1, alignItems: 'center' }}
                      >
                        <span>
                          {i.name} ({i.sku}): {asked} of {i.available} assigned
                        </span>
                        {i.available !== undefined && asked > i.available && (
                          <Box
                            component="span"
                            role="alert"
                            sx={{
                              display: 'inline-flex',
                              gap: 0.5,
                              alignItems: 'center',
                              typography: 'subtitle1',
                              color: 'warning.main',
                            }}
                          >
                            <AlertTriangle aria-hidden="true" size={16} />
                            <span>
                              More than the {i.available} available. The server will refuse it.
                            </span>
                          </Box>
                        )}
                        <Button
                          variant="secondary"
                          icon={Trash2}
                          aria-label={`Remove ${i.name}`}
                          onClick={() =>
                            setItems((xs) => xs.filter((x) => x.item_id !== i.item_id))
                          }
                        >
                          Remove
                        </Button>
                      </Box>
                    );
                  })}
                </Box>
              )}
            </Card>
            <Card sx={{ display: 'flex', flexDirection: 'column', gap: 1.5 }}>
              <Box component="fieldset" sx={{ m: 0, minWidth: 0, border: 0, p: 0 }}>
                <Box component="legend" sx={{ p: 0, typography: 'h4' }}>
                  Branches
                </Box>
                {rowsOf(page).map((b) => (
                  <CheckField
                    key={b.id}
                    label={b.name}
                    name={`branch-${b.id}`}
                    checked={chosen.includes(b.id)}
                    onChange={(e) =>
                      setChosen((xs) =>
                        (e.target as HTMLInputElement).checked
                          ? [...xs, b.id]
                          : xs.filter((x) => x !== b.id),
                      )
                    }
                  />
                ))}
              </Box>
              {chosen.map((b) => (
                <Box
                  component="section"
                  key={b}
                  aria-label={`Quantities for ${branchName(b)}`}
                  sx={{
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 1,
                    borderRadius: 1,
                    border: '1px solid',
                    borderColor: 'divider',
                    p: 1.5,
                  }}
                >
                  <Box component="h3" sx={{ typography: 'subtitle1', m: 0 }}>
                    {branchName(b)}
                  </Box>
                  {items.length === 0 && (
                    <Box component="p" sx={{ m: 0, color: 'text.secondary' }}>
                      Add items above to give quantities.
                    </Box>
                  )}
                  {items.map((i) => (
                    <TextField
                      key={i.item_id}
                      label={`${branchName(b)}: ${i.name} quantity`}
                      hint="Leave empty to give none."
                      inputMode="numeric"
                      autoComplete="off"
                      value={qty[cell(b, i.item_id)] ?? ''}
                      onChange={(e) =>
                        setQty((q) => ({ ...q, [cell(b, i.item_id)]: e.target.value }))
                      }
                      error={problems?.cells[cell(b, i.item_id)] ?? cellError(b, i.item_id)}
                    />
                  ))}
                </Box>
              ))}
            </Card>
            {problems?.list && (
              <Box
                component="p"
                role="alert"
                sx={{ m: 0, typography: 'subtitle1', color: 'error.main' }}
              >
                {problems.list}
              </Box>
            )}
            <Button
              icon={Send}
              sx={{ width: { xs: '100%', sm: 'auto' }, alignSelf: { sm: 'flex-start' } }}
              onClick={() => {
                if (check()) {
                  create.reset();
                  setReviewing(true);
                }
              }}
            >
              Review assignment
            </Button>
            {backLink}
          </>
        )}
      </QueryGate>
    </Box>
  );
}
