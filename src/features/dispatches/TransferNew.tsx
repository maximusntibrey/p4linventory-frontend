import { useBranchFilter } from '../workingBranch/BranchFilter';
import { useState } from 'react';
import Box from '@mui/material/Box';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Send, Trash2 } from 'components/icons';
import { api, ApiError, rowsOf } from '../../api';
import type { components } from '../../api';
import { useIdempotencyKey, useSingleFlight } from '../../api/idempotency';
import { useCurrentMe } from '../../auth/guards';
import { ApiProblem } from '../../components/ApiProblem';
import { ConfirmPanel } from '../../components/ConfirmPanel';
import { ResultCard } from '../../components/focus';
import { ItemPicker } from '../../components/ItemPicker';
import type { Candidate } from '../../components/ItemPicker';
import { QueryGate } from '../../components/QueryGate';
import { Button, Card, PageHeader, SelectField, TextField } from '../../components/ui';

type S = components['schemas'];
type Line = Candidate & { quantity: string };

const whole = /^[1-9]\d*$/;

/**
 * Move stock from one location to another of the same kind (branch to branch, or warehouse to warehouse),
 * F14.4. The sender's stock stays reserved until the receiver decides, and a rejection returns it. Who may send
 * from where is the server's call; a user who works in one branch has it as the fixed origin.
 */
export function TransferNew() {
  const me = useCurrentMe();
  const qc = useQueryClient();
  const keys = useIdempotencyKey();
  const flight = useSingleFlight();
  const fixed = !me.all_branches ? me.working_branch : null;
  const { branch: viewed } = useBranchFilter();
  const [origin, setOrigin] = useState(fixed ? String(fixed.id) : viewed ? String(viewed) : '');
  const [destination, setDestination] = useState('');
  const [lines, setLines] = useState<Line[]>([]);
  const [problems, setProblems] = useState<{
    origin?: string;
    destination?: string;
    lines?: string;
    rows: (string | undefined)[];
  } | null>(null);
  const [reviewing, setReviewing] = useState(false);
  const [done, setDone] = useState<S['Dispatch'] | null>(null);
  const places = useQuery({
    queryKey: ['transfer', 'places'],
    queryFn: () => api('get', '/api/v1/locations/', { query: { is_active: true, page_size: 100 } }),
  });
  const create = useMutation({
    mutationFn: (b: S['TransferCreate']) =>
      api('post', '/api/v1/transfers/', {
        body: b,
        idempotencyKey: keys.forAction(JSON.stringify(b)),
      }),
    onError: () => setReviewing(false),
    onSuccess: async (made) => {
      keys.done();
      setDone(made);
      await qc.invalidateQueries({ queryKey: ['stock'] });
      await qc.invalidateQueries({ queryKey: ['dispatches'] });
    },
  });
  const server = create.error instanceof ApiError ? create.error : undefined;
  const reset = () => {
    setOrigin(fixed ? String(fixed.id) : '');
    setDestination('');
    setLines([]);
    setProblems(null);
    setReviewing(false);
    setDone(null);
    create.reset();
  };
  const back = (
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

  if (done) {
    return (
      <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
        <PageHeader title="Transfer stock" />
        <ResultCard>
          <Box component="p" sx={{ m: 0, typography: 'subtitle1' }}>
            Transfer {done.reference} to {done.destination.name} is waiting for approval.
          </Box>
          <Box component="p" sx={{ m: 0 }}>
            The stock stays reserved at {done.origin.name}. If {done.destination.name} rejects it,
            the stock returns to {done.origin.name} automatically.
          </Box>
          <Box component="ul" sx={{ m: 0, pl: 2 }}>
            {done.lines.map((l) => (
              <li key={l.id}>
                {l.qty_sent} × {l.item_name} ({l.sku})
              </li>
            ))}
          </Box>
        </ResultCard>
        <Button icon={Send} onClick={reset} sx={{ width: { xs: '100%', sm: 'auto' } }}>
          Transfer more stock
        </Button>
        {back}
      </Box>
    );
  }

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
      <PageHeader title="Transfer stock" />
      <Box component="p" sx={{ m: 0, color: 'text.secondary' }}>
        Move stock between two branches, or between two warehouses. The receiving side approves or
        rejects it; a rejection returns the stock to the sender.
      </Box>
      <ApiProblem error={create.error} at={create.submittedAt} />
      <QueryGate query={places}>
        {(page) => {
          const all = rowsOf(page);
          const from = all.find((b) => String(b.id) === origin);
          const to = all.find((b) => String(b.id) === destination);
          const find = async (q: string): Promise<Candidate[]> =>
            rowsOf(
              await api('get', '/api/v1/stock/', {
                query: { location_id: from?.id, q: q || undefined, page_size: 20 },
              }),
            ).map((r) => ({
              item_id: r.item_id,
              sku: r.sku,
              name: r.item_name,
              note: `Available: ${r.available}`,
              available: r.available,
            }));
          if (reviewing && from && to) {
            return (
              <Card sx={{ display: 'flex', flexDirection: 'column', gap: 1.5 }}>
                <Box component="h2" sx={{ typography: 'h4' }}>
                  Review
                </Box>
                <Box component="p" sx={{ m: 0 }}>
                  From <strong>{from.name}</strong> to <strong>{to.name}</strong>
                </Box>
                <Box component="ul" sx={{ m: 0, pl: 2 }}>
                  {lines.map((l) => (
                    <li key={l.item_id}>
                      {Number(l.quantity)} × {l.name} ({l.sku})
                    </li>
                  ))}
                </Box>
                <ConfirmPanel
                  danger={false}
                  title={`Confirm this transfer? The stock stays reserved at ${from.name} until ${to.name} decides.`}
                  confirmLabel="Confirm transfer"
                  pending={create.isPending}
                  onConfirm={() =>
                    flight.start() &&
                    create.mutate(
                      {
                        origin_id: from.id,
                        destination_id: to.id,
                        lines: lines.map((l) => ({
                          item_id: l.item_id,
                          quantity: Number(l.quantity),
                        })),
                      },
                      { onSettled: flight.end },
                    )
                  }
                  onCancel={() => setReviewing(false)}
                />
              </Card>
            );
          }
          return (
            <>
              <Card sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                {fixed ? (
                  <Box component="p" sx={{ m: 0 }}>
                    From: <strong>{fixed.name}</strong> (your location)
                  </Box>
                ) : (
                  <SelectField
                    label="From"
                    value={origin}
                    onChange={(e) => {
                      setOrigin(e.target.value);
                      setDestination('');
                      setLines([]);
                    }}
                    error={problems?.origin ?? server?.fieldError('origin_id')}
                  >
                    <option value="">Choose where the stock is now…</option>
                    {all.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.name}
                      </option>
                    ))}
                  </SelectField>
                )}
                <SelectField
                  label="To"
                  value={destination}
                  onChange={(e) => setDestination(e.target.value)}
                  error={problems?.destination ?? server?.fieldError('destination_id')}
                >
                  <option value="">Choose where it goes…</option>
                  {all
                    .filter((b) => b.id !== from?.id && (!from || b.kind === from.kind))
                    .map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.name}
                      </option>
                    ))}
                </SelectField>
              </Card>
              <Card sx={{ display: 'flex', flexDirection: 'column', gap: 1.5 }}>
                <Box component="h2" sx={{ typography: 'h4' }}>
                  Items
                </Box>
                <ItemPicker
                  label="Find an item at the sending location"
                  queryKey={['transfer', 'find', from?.id]}
                  find={find}
                  added={lines.map((l) => l.item_id)}
                  onAdd={(c) => setLines((ls) => [...ls, { ...c, quantity: '' }])}
                />
                {problems?.lines && (
                  <Box
                    component="p"
                    role="alert"
                    sx={{ m: 0, typography: 'subtitle1', color: 'error.main' }}
                  >
                    {problems.lines}
                  </Box>
                )}
                <Box
                  component="ul"
                  sx={{
                    m: 0,
                    display: 'flex',
                    listStyle: 'none',
                    flexDirection: 'column',
                    gap: 1.5,
                    p: 0,
                  }}
                >
                  {lines.map((l, i) => (
                    <Box
                      component="li"
                      key={l.item_id}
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
                      <Box
                        component="p"
                        sx={{ m: 0, overflowWrap: 'anywhere', typography: 'subtitle1' }}
                      >
                        {l.name} {l.sku}
                      </Box>
                      <TextField
                        label={`Quantity: ${l.name}`}
                        hint={l.note}
                        inputMode="numeric"
                        autoComplete="off"
                        value={l.quantity}
                        onChange={(e) =>
                          setLines((ls) =>
                            ls.map((x) =>
                              x.item_id === l.item_id ? { ...x, quantity: e.target.value } : x,
                            ),
                          )
                        }
                        error={problems?.rows[i] ?? server?.fieldError(`lines.${i}.quantity`)}
                      />
                      <Button
                        variant="secondary"
                        icon={Trash2}
                        aria-label={`Remove ${l.name}`}
                        sx={{ alignSelf: 'flex-start' }}
                        onClick={() => setLines((ls) => ls.filter((x) => x.item_id !== l.item_id))}
                      >
                        Remove
                      </Button>
                    </Box>
                  ))}
                </Box>
              </Card>
              <Button
                icon={Send}
                sx={{ width: { xs: '100%', sm: 'auto' }, alignSelf: { sm: 'flex-start' } }}
                onClick={() => {
                  const p = {
                    origin: origin ? undefined : 'Choose where the stock is now.',
                    destination: destination ? undefined : 'Choose where it goes.',
                    lines: lines.length === 0 ? 'Add at least one item.' : undefined,
                    rows: lines.map((l) =>
                      whole.test(l.quantity.trim())
                        ? undefined
                        : 'Enter a whole number, 1 or more.',
                    ),
                  };
                  const bad = p.origin || p.destination || p.lines || p.rows.some(Boolean);
                  setProblems(bad ? p : null);
                  if (!bad) {
                    create.reset();
                    setReviewing(true);
                  }
                }}
              >
                Review transfer
              </Button>
              {back}
            </>
          );
        }}
      </QueryGate>
    </Box>
  );
}
