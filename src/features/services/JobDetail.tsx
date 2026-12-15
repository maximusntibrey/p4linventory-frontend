import { useState } from 'react';
import type { FormEvent } from 'react';
import Box from '@mui/material/Box';
import Typography from '@mui/material/Typography';
import { useQuery } from '@tanstack/react-query';
import { useParams } from 'react-router-dom';
import { ArrowLeft, Pencil, Users } from 'components/icons';
import { api, ApiError, rowsOf } from '../../api';
import type { components } from '../../api';
import { useCurrentMe } from '../../auth/guards';
import { describeError } from '../../components/ErrorSummary';
import {
  Button,
  Card,
  CheckField,
  DataTable,
  Drawer,
  EmptyState,
  LinkButton,
  PageHeader,
  SelectField,
  TextField,
} from '../../components/ui';
import type { Column } from '../../components/ui';
import { StatusBadge } from '../../components/ui/StatusBadge';
import { NotFound } from '../../pages/NotFound';
import { ActionProblem, fieldError } from './ActionProblem';
import { JobParts } from './JobParts';
import { JobPayments, PdfButton } from './JobPayments';
import { JobQuotes } from './JobQuotes';
import { JobTransition } from './JobTransition';
import {
  dayOnly,
  ghs,
  priorityWords,
  SERVICES_PATH,
  statusTone,
  statusWords,
  when,
} from './labels';
import { ServicesNav } from './ServicesNav';
import { jobKey, useJobAction } from './useJobAction';

type S = components['schemas'];
type Job = S['ServiceJobDetail'];

function Facts({ items }: { items: [string, string][] }) {
  return (
    <Box
      component="dl"
      sx={{
        m: 0,
        display: 'grid',
        gap: 1.5,
        gridTemplateColumns: { xs: '1fr', sm: 'repeat(2, 1fr)' },
      }}
    >
      {items.map(([k, v]) => (
        <Box key={k} sx={{ minWidth: 0 }}>
          <Typography component="dt" sx={{ typography: 'body2', color: 'text.secondary' }}>
            {k}
          </Typography>
          <Typography component="dd" sx={{ m: 0, overflowWrap: 'anywhere' }}>
            {v || 'None'}
          </Typography>
        </Box>
      ))}
    </Box>
  );
}

function providerText(j: Job) {
  if (j.provider_type === 'in_house') return `In house: ${j.technician_name ?? 'technician'}`;
  if (j.provider_type === 'vendor') return `Vendor: ${j.vendor_name ?? 'vendor'}`;
  return 'Not assigned yet';
}

function EditForm({ job, onClose }: { job: Job; onClose: () => void }) {
  const [f, setF] = useState({
    device_description: job.device_description,
    device_brand: job.device_brand,
    device_model: job.device_model,
    accessories: job.accessories,
    intake_condition: job.intake_condition,
    fault_reported: job.fault_reported,
    diagnosis: job.diagnosis,
    priority: job.priority,
    expected_ready_date: job.expected_ready_date ?? '',
    password_held: job.password_held,
  });
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((o) => ({ ...o, [k]: v }));
  const save = useJobAction(
    job.id,
    (body: S['ServiceJobUpdate'], idempotencyKey) =>
      api('patch', '/api/v1/service-jobs/{id}/', { path: { id: job.id }, body, idempotencyKey }),
    onClose,
  );
  const err = (k: string) => fieldError(save.error, k);
  const text = (k: keyof typeof f, label: string, multiline = false) => (
    <TextField
      label={label}
      multiline={multiline}
      value={String(f[k])}
      onChange={(e) => set(k, e.target.value as never)}
      error={err(k)}
    />
  );
  return (
    <Box
      component="form"
      noValidate
      onSubmit={(e: FormEvent) => {
        e.preventDefault();
        save.submit({
          version: job.version,
          ...f,
          expected_ready_date: f.expected_ready_date || null,
        });
      }}
      sx={{ display: 'grid', gap: 2 }}
    >
      <ActionProblem error={save.error} at={save.at} jobId={job.id} />
      {text('diagnosis', 'Diagnosis', true)}
      {text('device_description', 'Device')}
      {text('device_brand', 'Brand')}
      {text('device_model', 'Model')}
      {text('accessories', 'Accessories received', true)}
      {text('intake_condition', 'Condition on intake', true)}
      {text('fault_reported', 'Fault reported', true)}
      <SelectField
        label="Priority"
        value={f.priority}
        onChange={(e) => set('priority', e.target.value as S['ServicePriority'])}
      >
        <option value="normal">{priorityWords.normal}</option>
        <option value="urgent">{priorityWords.urgent}</option>
      </SelectField>
      <TextField
        label="Expected ready date"
        type="date"
        value={f.expected_ready_date}
        onChange={(e) => set('expected_ready_date', e.target.value)}
        error={err('expected_ready_date')}
      />
      <CheckField
        label="The customer is keeping the password or PIN (it is never stored here)"
        checked={f.password_held}
        onChange={(e) => set('password_held', e.target.checked)}
      />
      <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1 }}>
        <Button type="submit" loading={save.pending}>
          Save changes
        </Button>
        <Button variant="secondary" onClick={onClose}>
          Cancel
        </Button>
      </Box>
    </Box>
  );
}

function ProviderForm({ job, onClose }: { job: Job; onClose: () => void }) {
  const [tech, setTech] = useState(job.technician_id ? String(job.technician_id) : '');
  const [reason, setReason] = useState('');
  const people = useQuery({
    queryKey: ['services', 'technicians', job.location_id],
    queryFn: () =>
      api('get', '/api/v1/users/', {
        query: { branch: job.location_id, status: 'active', page_size: 100 },
      }),
  });
  const save = useJobAction(
    job.id,
    (body: S['ServiceJobUpdate'], idempotencyKey) =>
      api('patch', '/api/v1/service-jobs/{id}/', { path: { id: job.id }, body, idempotencyKey }),
    onClose,
  );
  return (
    <Box
      component="form"
      noValidate
      onSubmit={(e: FormEvent) => {
        e.preventDefault();
        save.submit({
          version: job.version,
          provider_type: 'in_house',
          technician_id: tech ? Number(tech) : null,
          ...(reason.trim() && { provider_reason: reason.trim() }),
        });
      }}
      sx={{ display: 'grid', gap: 2 }}
    >
      <ActionProblem error={save.error} at={save.at} jobId={job.id} />
      {people.isError && (
        <Typography role="alert" sx={{ m: 0, color: 'error.main' }}>
          {describeError(people.error).title}
        </Typography>
      )}
      <SelectField
        label="In-house technician"
        value={tech}
        onChange={(e) => setTech(e.target.value)}
        hint="Vendors can be chosen once the Vendors screens exist."
        error={fieldError(save.error, 'technician_id')}
      >
        <option value="">Choose a technician</option>
        {(people.data ? rowsOf(people.data) : []).map((u) => (
          <option key={u.id} value={u.id}>
            {`${u.full_name} (${u.login_id})`}
          </option>
        ))}
      </SelectField>
      <TextField
        label={job.provider_type ? 'Why the provider changes' : 'Reason (optional)'}
        value={reason}
        onChange={(e) => setReason(e.target.value)}
        error={fieldError(save.error, 'provider_reason')}
        maxLength={300}
      />
      <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1 }}>
        <Button type="submit" loading={save.pending}>
          Assign
        </Button>
        <Button variant="secondary" onClick={onClose}>
          Cancel
        </Button>
      </Box>
    </Box>
  );
}

const timelineColumns: Column<Job['timeline'][number]>[] = [
  { id: 'when', header: 'When', cell: (e) => when(e.created_at) },
  { id: 'who', header: 'Who', cell: (e) => e.actor_name },
  {
    id: 'what',
    header: 'What happened',
    cell: (e) => {
      const move =
        e.kind === 'status' || e.kind === 'created'
          ? `Status: ${e.from_status ? `${e.from_status.replace('_', ' ')} to ` : ''}${e.to_status.replace('_', ' ')}`
          : `${e.kind[0].toUpperCase()}${e.kind.slice(1)} change`;
      return e.reason ? `${move}. ${e.reason}` : move;
    },
  },
];

/** Who did what to this job, newest first. Needs the audit right; a user without it never sees the section. */
function AuditTrail({ job }: { job: Job }) {
  const list = useQuery({
    queryKey: [...jobKey(job.id), 'events'],
    retry: false,
    queryFn: () =>
      api('get', '/api/v1/service-jobs/{id}/events/', {
        path: { id: job.id },
        query: { page_size: 50 },
      }),
  });
  const columns: Column<S['ActivityEvent']>[] = [
    { id: 'when', header: 'When', cell: (e) => when(e.occurred_at) },
    { id: 'who', header: 'Who', cell: (e) => `${e.user_login_id} (${e.user_role})` },
    { id: 'action', header: 'Action', cell: (e) => e.action.replaceAll('_', ' ') },
  ];
  return (
    <Card component="section" aria-labelledby="job-audit">
      <Typography variant="h2" component="h2" id="job-audit">
        Audit trail
      </Typography>
      <DataTable
        caption="Audit trail of this job"
        columns={columns}
        rows={list.data ? rowsOf(list.data) : []}
        rowKey={(e) => String(e.id)}
        stickyHeader={false}
        state={list.isPending ? 'loading' : list.isError ? 'error' : 'ready'}
        errorMessage={list.isError ? describeError(list.error).title : undefined}
        onRetry={() => void list.refetch()}
        empty={
          <EmptyState
            icon={Pencil}
            title="No events yet"
            description="Events appear as the job moves."
          />
        }
      />
    </Card>
  );
}

/** One job: where it stands, what it owes, and every action the API lets this user take on it. */
export function JobDetail() {
  const jobId = Number(useParams().id);
  const have = useCurrentMe().permissions;
  const [panel, setPanel] = useState<'edit' | 'provider' | null>(null);
  const q = useQuery({
    queryKey: [...jobKey(jobId), 'detail'],
    enabled: Number.isInteger(jobId) && jobId > 0,
    retry: false,
    queryFn: () => api('get', '/api/v1/service-jobs/{id}/', { path: { id: jobId } }),
  });
  if (!Number.isInteger(jobId) || jobId < 1) return <NotFound />;
  if (q.isPending)
    return (
      <Box component="p" role="status" sx={{ p: 2, color: 'text.secondary' }}>
        Loading the job…
      </Box>
    );
  if (q.error instanceof ApiError && q.error.kind === 'not_found') return <NotFound />;
  if (q.isError)
    return (
      <Box role="alert" sx={{ display: 'grid', gap: 1.5, justifyItems: 'start', p: 2 }}>
        <Typography sx={{ m: 0, typography: 'subtitle1', color: 'error.main' }}>
          {describeError(q.error).title}
        </Typography>
        <Button onClick={() => void q.refetch()}>Try again</Button>
      </Box>
    );
  const job = q.data;
  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
      <PageHeader
        title={job.reference}
        subtitle={`${job.device_description} for ${job.customer.name}`}
      />
      <ServicesNav />
      <Box>
        <LinkButton to={SERVICES_PATH} variant="secondary" icon={ArrowLeft}>
          All jobs
        </LinkButton>
      </Box>

      <Card component="section" aria-labelledby="job-summary">
        <Typography variant="h2" component="h2" id="job-summary">
          Summary
        </Typography>
        <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1 }}>
          <StatusBadge
            tone={statusTone[job.status]}
            variant={statusTone[job.status] === 'neutral' ? 'outline' : 'soft'}
          >
            {statusWords[job.status]}
          </StatusBadge>
          {job.priority === 'urgent' && (
            <StatusBadge tone="warning">{priorityWords.urgent}</StatusBadge>
          )}
        </Box>
        <Facts
          items={[
            ['Customer', `${job.customer.name}, ${job.customer.phone}`],
            ['Branch', job.location_name],
            ['Service', job.service_type_name],
            ['Provider', providerText(job)],
            ['Expected ready', dayOnly(job.expected_ready_date)],
            [
              'Warranty',
              job.warranty_expires_on
                ? `Until ${dayOnly(job.warranty_expires_on)}`
                : job.warranty_days
                  ? `${job.warranty_days} days from collection`
                  : 'None set',
            ],
            ['Charge', ghs(job.charge)],
            ['Paid so far', ghs(job.paid_total)],
            ['Balance', ghs(job.balance)],
          ]}
        />
        {job.cost && (
          <Box sx={{ borderTop: 1, borderColor: 'divider', pt: 1.5, display: 'grid', gap: 1 }}>
            <Typography variant="h3" component="h3">
              Cost and margin
            </Typography>
            <Facts
              items={[
                ['Parts cost', ghs(job.cost.parts_cost)],
                ['Vendor fee', ghs(job.cost.vendor_fee)],
                ...(job.cost.other_costs
                  ? ([['Other costs', ghs(job.cost.other_costs)]] as [string, string][])
                  : []),
                ['Total cost', ghs(job.cost.total_cost)],
                ['Margin', ghs(job.cost.margin)],
              ]}
            />
          </Box>
        )}
        <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1 }}>
          {have.includes('services.manage') && (
            <Button variant="secondary" icon={Pencil} onClick={() => setPanel('edit')}>
              Edit job details
            </Button>
          )}
          {have.includes('services.assign') && (
            <Button variant="secondary" icon={Users} onClick={() => setPanel('provider')}>
              {job.provider_type ? 'Change provider' : 'Assign provider'}
            </Button>
          )}
        </Box>
      </Card>

      <JobTransition job={job} />

      <Card component="section" aria-labelledby="job-device">
        <Typography variant="h2" component="h2" id="job-device">
          Device and fault
        </Typography>
        <Facts
          items={[
            ['Device', job.device_description],
            ['Brand and model', [job.device_brand, job.device_model].filter(Boolean).join(' ')],
            ['Accessories received', job.accessories],
            ['Condition on intake', job.intake_condition],
            ['Password or PIN', job.password_held ? 'Kept by the customer' : 'Not held'],
            ['Fault reported', job.fault_reported],
            ['Diagnosis', job.diagnosis],
          ]}
        />
      </Card>

      <JobQuotes job={job} />
      <JobParts job={job} />
      <JobPayments job={job} />

      <Card component="section" aria-labelledby="job-docs">
        <Typography variant="h2" component="h2" id="job-docs">
          Printing
        </Typography>
        <Typography sx={{ m: 0, color: 'text.secondary' }}>
          Documents are drawn by the server from what was recorded. Payment receipts are in the
          Payments list.
        </Typography>
        <Box>
          <PdfButton
            path={`/api/v1/service-jobs/${job.id}/intake-receipt/`}
            filename={`${job.reference}-intake.pdf`}
            label="Intake receipt (PDF)"
          />
        </Box>
      </Card>

      <Card component="section" aria-labelledby="job-timeline">
        <Typography variant="h2" component="h2" id="job-timeline">
          Timeline
        </Typography>
        <DataTable
          caption="Timeline of this job"
          columns={timelineColumns}
          rows={[...job.timeline].reverse()}
          rowKey={(e) => String(e.id)}
          stickyHeader={false}
          empty={<EmptyState icon={Pencil} title="Nothing yet" description="Steps appear here." />}
        />
      </Card>

      {have.includes('activity.view') && <AuditTrail job={job} />}

      <Drawer open={panel === 'edit'} onClose={() => setPanel(null)} title="Edit job details">
        {panel === 'edit' && <EditForm job={job} onClose={() => setPanel(null)} />}
      </Drawer>
      <Drawer
        open={panel === 'provider'}
        onClose={() => setPanel(null)}
        title={job.provider_type ? 'Change provider' : 'Assign provider'}
      >
        {panel === 'provider' && <ProviderForm job={job} onClose={() => setPanel(null)} />}
      </Drawer>
    </Box>
  );
}
