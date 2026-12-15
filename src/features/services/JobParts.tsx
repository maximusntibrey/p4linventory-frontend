import { useState } from 'react';
import type { FormEvent } from 'react';
import Box from '@mui/material/Box';
import Typography from '@mui/material/Typography';
import { useQuery } from '@tanstack/react-query';
import { Boxes } from 'components/icons';
import { api, rowsOf } from '../../api';
import type { components } from '../../api';
import { describeError } from '../../components/ErrorSummary';
import { ItemPicker } from '../../components/ItemPicker';
import type { Candidate } from '../../components/ItemPicker';
import { Button, Card, DataTable, Drawer, EmptyState, TextField } from '../../components/ui';
import type { Column } from '../../components/ui';
import { ActionProblem, fieldError } from './ActionProblem';
import { ghs, when } from './labels';
import { jobKey, useJobAction } from './useJobAction';

type S = components['schemas'];
type Job = S['ServiceJobDetail'];
type Part = S['ServiceJobPart'];

function IssueForm({ job }: { job: Job }) {
  const [chosen, setChosen] = useState<Candidate | null>(null);
  const [quantity, setQuantity] = useState('1');
  const find = async (q: string): Promise<Candidate[]> =>
    rowsOf(
      await api('get', '/api/v1/stock/', {
        query: { location_id: job.location_id, q: q || undefined, page_size: 20 },
      }),
    ).map((r) => ({
      item_id: r.item_id,
      sku: r.sku,
      name: r.item_name,
      note: `Available here: ${r.available}`,
      available: r.available,
    }));
  const issue = useJobAction(
    job.id,
    (body: S['ServiceJobPartIssue'], idempotencyKey) =>
      api('post', '/api/v1/service-jobs/{id}/parts/', {
        path: { id: job.id },
        body,
        idempotencyKey,
      }),
    () => {
      setChosen(null);
      setQuantity('1');
    },
  );
  return (
    <Box sx={{ display: 'grid', gap: 1.5 }}>
      <Typography variant="h3" component="h3">
        Issue a part from stock
      </Typography>
      {chosen ? (
        <Box
          component="form"
          noValidate
          onSubmit={(e: FormEvent) => {
            e.preventDefault();
            issue.submit({ item_id: chosen.item_id, quantity: Number(quantity) });
          }}
          sx={{ display: 'grid', gap: 1.5 }}
        >
          <ActionProblem error={issue.error} at={issue.at} jobId={job.id} />
          <Typography component="p" sx={{ m: 0, overflowWrap: 'anywhere' }}>
            {`${chosen.name} (${chosen.sku}). ${chosen.note ?? ''}`}
          </Typography>
          <TextField
            label="Quantity"
            type="number"
            inputMode="numeric"
            min={1}
            value={quantity}
            onChange={(e) => setQuantity(e.target.value)}
            error={fieldError(issue.error, 'quantity')}
          />
          <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1 }}>
            <Button type="submit" loading={issue.pending}>
              Issue part
            </Button>
            <Button variant="secondary" onClick={() => setChosen(null)}>
              Choose another part
            </Button>
          </Box>
        </Box>
      ) : (
        <ItemPicker
          label="Find a part in this branch's stock"
          queryKey={['services', 'job', job.id, 'find-part', job.location_id]}
          find={find}
          added={[]}
          onAdd={(c) => {
            issue.reset();
            setChosen(c);
          }}
        />
      )}
    </Box>
  );
}

function ReturnForm({ job, part, onClose }: { job: Job; part: Part; onClose: () => void }) {
  const [quantity, setQuantity] = useState(String(part.outstanding_quantity));
  const [reason, setReason] = useState('');
  const ret = useJobAction(
    job.id,
    (body: S['ServiceJobPartReturnInput'], idempotencyKey) =>
      api('post', '/api/v1/service-jobs/{id}/parts/{part_id}/return/', {
        path: { id: job.id, part_id: part.id },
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
        ret.submit({ quantity: Number(quantity), ...(reason.trim() && { reason: reason.trim() }) });
      }}
      sx={{ display: 'grid', gap: 2 }}
    >
      <ActionProblem error={ret.error} at={ret.at} jobId={job.id} />
      <TextField
        label="Quantity to return"
        type="number"
        inputMode="numeric"
        min={1}
        value={quantity}
        onChange={(e) => setQuantity(e.target.value)}
        hint={`${part.outstanding_quantity} still on the job`}
        error={fieldError(ret.error, 'quantity')}
      />
      <TextField
        label="Reason (optional)"
        value={reason}
        onChange={(e) => setReason(e.target.value)}
        maxLength={200}
      />
      <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1 }}>
        <Button type="submit" loading={ret.pending}>
          Return to stock
        </Button>
        <Button variant="secondary" onClick={onClose}>
          Cancel
        </Button>
      </Box>
    </Box>
  );
}

function WriteOffForm({ job, part, onClose }: { job: Job; part: Part; onClose: () => void }) {
  const [reason, setReason] = useState('');
  const off = useJobAction(
    job.id,
    (body: S['ServiceJobPartWriteOff'], idempotencyKey) =>
      api('post', '/api/v1/service-jobs/{id}/parts/{part_id}/write-off/', {
        path: { id: job.id, part_id: part.id },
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
        off.submit({ reason: reason.trim() });
      }}
      sx={{ display: 'grid', gap: 2 }}
    >
      <ActionProblem error={off.error} at={off.at} jobId={job.id} />
      <Typography component="p" sx={{ m: 0 }}>
        {`The ${part.outstanding_quantity} left of ${part.item_name} will not come back to stock. The cost stays on the job.`}
      </Typography>
      <TextField
        label="Reason"
        value={reason}
        onChange={(e) => setReason(e.target.value)}
        error={fieldError(off.error, 'reason')}
        maxLength={200}
      />
      <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1 }}>
        <Button type="submit" variant="danger" loading={off.pending}>
          Write off
        </Button>
        <Button variant="secondary" onClick={onClose}>
          Cancel
        </Button>
      </Box>
    </Box>
  );
}

/** Parts taken from this branch's stock for the job. Cost columns appear only when the API sends cost (it does not for every role). */
export function JobParts({ job }: { job: Job }) {
  const [action, setAction] = useState<{ kind: 'return' | 'writeoff'; part: Part } | null>(null);
  const list = useQuery({
    queryKey: [...jobKey(job.id), 'parts'],
    queryFn: () =>
      api('get', '/api/v1/service-jobs/{id}/parts/', {
        path: { id: job.id },
        query: { page_size: 100 },
      }),
  });
  const rows = list.data ? rowsOf(list.data) : [];
  const hasCost = rows.some((p) => p.unit_cost !== undefined);
  const columns: Column<Part>[] = [
    {
      id: 'part',
      header: 'Part',
      cell: (p) => (
        <Box component="span" sx={{ display: 'flex', flexDirection: 'column' }}>
          <Box component="span" sx={{ overflowWrap: 'anywhere' }}>
            {p.item_name}
          </Box>
          <Box component="span" sx={{ typography: 'body2', color: 'text.secondary' }}>
            {p.sku}
          </Box>
        </Box>
      ),
    },
    {
      id: 'qty',
      header: 'Quantity',
      cell: (p) =>
        `${p.quantity} issued, ${p.returned_quantity} returned, ${p.outstanding_quantity} on the job${p.written_off ? ' (written off)' : ''}`,
    },
    {
      id: 'issued',
      header: 'Issued',
      cell: (p) => `${p.issued_by_name}, ${when(p.issued_at)}`,
    },
    ...(hasCost
      ? [
          {
            id: 'unit_cost',
            header: 'Unit cost',
            align: 'right' as const,
            cell: (p: Part) =>
              p.unit_cost === undefined
                ? ''
                : p.cost_known === false
                  ? `${ghs(p.unit_cost)} (no cost recorded yet)`
                  : ghs(p.unit_cost),
          },
          {
            id: 'line_cost',
            header: 'Cost on the job',
            align: 'right' as const,
            cell: (p: Part) => (p.line_cost === undefined ? '' : ghs(p.line_cost)),
          },
        ]
      : []),
    {
      id: 'actions',
      header: 'Actions',
      cell: (p) => (
        <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1 }}>
          <Button
            variant="secondary"
            aria-label={`Return ${p.item_name} to stock`}
            onClick={() => setAction({ kind: 'return', part: p })}
          >
            Return
          </Button>
          <Button
            variant="secondary"
            aria-label={`Write off ${p.item_name}`}
            onClick={() => setAction({ kind: 'writeoff', part: p })}
          >
            Write off
          </Button>
        </Box>
      ),
    },
  ];
  return (
    <Card component="section" aria-labelledby="job-parts">
      <Typography variant="h2" component="h2" id="job-parts">
        Parts
      </Typography>
      <DataTable
        caption="Parts on this job"
        columns={columns}
        rows={rows}
        rowKey={(p) => String(p.id)}
        stickyHeader={false}
        state={list.isPending ? 'loading' : list.isError ? 'error' : 'ready'}
        errorMessage={list.isError ? describeError(list.error).title : undefined}
        onRetry={() => void list.refetch()}
        empty={
          <EmptyState
            icon={Boxes}
            title="No parts issued"
            description="Parts taken from stock for this job appear here."
          />
        }
      />
      <IssueForm job={job} />
      <Drawer
        open={action !== null}
        onClose={() => setAction(null)}
        title={
          action?.kind === 'return'
            ? `Return ${action.part.item_name}`
            : `Write off ${action?.part.item_name ?? ''}`
        }
      >
        {action?.kind === 'return' && (
          <ReturnForm job={job} part={action.part} onClose={() => setAction(null)} />
        )}
        {action?.kind === 'writeoff' && (
          <WriteOffForm job={job} part={action.part} onClose={() => setAction(null)} />
        )}
      </Drawer>
    </Card>
  );
}
