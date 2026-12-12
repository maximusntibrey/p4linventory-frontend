import { useState } from 'react';
import type { FormEvent } from 'react';
import Box from '@mui/material/Box';
import Typography from '@mui/material/Typography';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { Pencil, Plus, Users } from 'components/icons';
import { api, ApiError } from '../../api';
import type { components } from '../../api';
import { useIdempotencyKey, useSingleFlight } from '../../api/idempotency';
import { useCurrentMe } from '../../auth/guards';
import { ApiProblem } from '../../components/ApiProblem';
import { describeError } from '../../components/ErrorSummary';
import { SuccessNotice } from '../../components/focus';
import {
  Button,
  Card,
  CheckField,
  DataTable,
  EmptyState,
  FilterForm,
  PageHeader,
  SelectField,
  StatusBadge,
  TextField,
} from '../../components/ui';
import type { Column } from '../../components/ui';
import { CONSENT_TEXT } from '../sales/labels';
import { SERVICES_NEW_JOB_PATH } from './labels';
import { ServicesNav } from './ServicesNav';

type Customer = components['schemas']['ServiceCustomer'];
const PAGE = 20;

/** Register a customer. Shared with the new job wizard. A known phone is offered back, never merged without a yes. */
export function RegisterCustomerForm({
  id,
  submitLabel = 'Save customer',
  hideActions = false,
  onDone,
  onCancel,
}: {
  id?: string;
  submitLabel?: string;
  /** The caller supplies the submit button (the wizard's sticky bar), through the form id. */
  hideActions?: boolean;
  onDone: (c: Customer) => void;
  onCancel?: () => void;
}) {
  const qc = useQueryClient();
  const keys = useIdempotencyKey();
  const flight = useSingleFlight();
  const [f, setF] = useState({ name: '', phone: '', email: '', address: '', notes: '' });
  const [local, setLocal] = useState<{ name?: string; phone?: string }>({});
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) =>
    setF((x) => ({ ...x, [k]: e.target.value }));
  const body = (use_existing: boolean): components['schemas']['ServiceCustomerCreate'] => ({
    name: f.name.trim(),
    phone: f.phone.trim(),
    ...(f.email.trim() && { email: f.email.trim() }),
    ...(f.address.trim() && { address: f.address.trim() }),
    ...(f.notes.trim() && { notes: f.notes.trim() }),
    // The wording is stored with a new customer; a customer already on record keeps theirs.
    consent_text: CONSENT_TEXT,
    use_existing,
  });
  const save = useMutation({
    mutationFn: (b: components['schemas']['ServiceCustomerCreate']) =>
      api('post', '/api/v1/service-customers/', {
        body: b,
        idempotencyKey: keys.forAction(JSON.stringify(b)),
      }),
    onSuccess: async (c) => {
      keys.done();
      await qc.invalidateQueries({ queryKey: ['services', 'customers'] });
      onDone(c);
    },
    onSettled: () => flight.end(),
  });
  const submit = (use_existing: boolean) => {
    const errors = {
      ...(f.name.trim() === '' && { name: 'Enter the customer name.' }),
      ...(f.phone.trim() === '' && { phone: 'Enter the phone number.' }),
    };
    setLocal(errors);
    if (Object.keys(errors).length > 0 || !flight.start()) return;
    save.mutate(body(use_existing));
  };
  const server = save.error instanceof ApiError ? save.error : undefined;
  const duplicate = server?.code === 'duplicate_phone';
  return (
    <Box
      component="form"
      id={id}
      noValidate
      aria-label="Register a customer"
      onSubmit={(e: FormEvent) => {
        e.preventDefault();
        submit(false);
      }}
      sx={{ display: 'grid', gap: 1.5 }}
    >
      <ApiProblem error={save.error} at={save.submittedAt} />
      {duplicate && (
        <Box sx={{ display: 'grid', gap: 1, justifyItems: 'start' }}>
          <Typography component="p" sx={{ m: 0 }}>
            Use the customer already on record, or change the phone number.
          </Typography>
          <Button variant="secondary" loading={save.isPending} onClick={() => submit(true)}>
            Use the existing customer
          </Button>
        </Box>
      )}
      <TextField
        label="Name"
        autoComplete="off"
        value={f.name}
        onChange={set('name')}
        error={local.name ?? server?.fieldError('name')}
      />
      <TextField
        label="Phone"
        type="tel"
        autoComplete="off"
        hint="The phone number is how a customer is found again."
        value={f.phone}
        onChange={set('phone')}
        error={local.phone ?? server?.fieldError('phone')}
      />
      <TextField
        label="Email (optional)"
        type="email"
        autoComplete="off"
        value={f.email}
        onChange={set('email')}
        error={server?.fieldError('email')}
      />
      <TextField
        label="Address (optional)"
        autoComplete="off"
        value={f.address}
        onChange={set('address')}
        error={server?.fieldError('address')}
      />
      <TextField
        label="Notes (optional)"
        multiline
        value={f.notes}
        onChange={set('notes')}
        error={server?.fieldError('notes')}
      />
      <Typography variant="body2" component="p" sx={{ m: 0 }}>
        <strong>Customer consent.</strong> {CONSENT_TEXT}
      </Typography>
      {!hideActions && (
        <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1 }}>
          <Button type="submit" loading={save.isPending && !duplicate}>
            {submitLabel}
          </Button>
          {onCancel && (
            <Button variant="secondary" onClick={onCancel}>
              Cancel
            </Button>
          )}
        </Box>
      )}
    </Box>
  );
}

/** Edit what the caller may change: address and notes (services.manage); name, email and archive only with customers.edit. */
function EditCustomer({ customer, onDone }: { customer: Customer; onDone: () => void }) {
  const qc = useQueryClient();
  const canEditCore = useCurrentMe().permissions.includes('customers.edit');
  const keys = useIdempotencyKey();
  const [f, setF] = useState({
    name: customer.name,
    email: customer.email,
    address: customer.address,
    notes: customer.notes,
    archived: customer.archived,
  });
  const body: components['schemas']['ServiceCustomerUpdate'] = {
    address: f.address.trim(),
    notes: f.notes.trim(),
    ...(canEditCore && { name: f.name.trim(), email: f.email.trim(), archived: f.archived }),
  };
  const save = useMutation({
    mutationFn: () =>
      api('patch', '/api/v1/service-customers/{id}/', {
        path: { id: customer.id },
        body,
        idempotencyKey: keys.forAction(JSON.stringify(body)),
      }),
    onSuccess: async () => {
      keys.done();
      await qc.invalidateQueries({ queryKey: ['services', 'customers'] });
      onDone();
    },
  });
  const server = save.error instanceof ApiError ? save.error : undefined;
  return (
    <Card sx={{ display: 'grid', gap: 1.5 }}>
      <Typography variant="h2" component="h2">{`Edit ${customer.name}`}</Typography>
      <ApiProblem error={save.error} at={save.submittedAt} />
      <Box
        component="form"
        noValidate
        aria-label={`Edit ${customer.name}`}
        onSubmit={(e: FormEvent) => {
          e.preventDefault();
          save.mutate();
        }}
        sx={{ display: 'grid', gap: 1.5 }}
      >
        {canEditCore && (
          <>
            <TextField
              label="Name"
              value={f.name}
              onChange={(e) => setF({ ...f, name: e.target.value })}
              error={server?.fieldError('name')}
            />
            <TextField
              label="Email"
              type="email"
              value={f.email}
              onChange={(e) => setF({ ...f, email: e.target.value })}
              error={server?.fieldError('email')}
            />
          </>
        )}
        <TextField
          label="Address (optional)"
          value={f.address}
          onChange={(e) => setF({ ...f, address: e.target.value })}
          error={server?.fieldError('address')}
        />
        <TextField
          label="Notes (optional)"
          multiline
          value={f.notes}
          onChange={(e) => setF({ ...f, notes: e.target.value })}
          error={server?.fieldError('notes')}
        />
        {canEditCore && (
          <CheckField
            label="Archived"
            checked={f.archived}
            onChange={(e) => setF({ ...f, archived: e.target.checked })}
          />
        )}
        <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1 }}>
          <Button type="submit" loading={save.isPending}>
            Save changes
          </Button>
          <Button variant="secondary" onClick={onDone}>
            Cancel
          </Button>
        </Box>
      </Box>
    </Card>
  );
}

/** Customers of the Services area: the shared sales record plus address and notes. Nothing is ever deleted, only archived. */
export function ServiceCustomersPage() {
  const canManage = useCurrentMe().permissions.includes('services.manage');
  const [draft, setDraft] = useState('');
  const [draftShow, setDraftShow] = useState('false');
  const [applied, setApplied] = useState({ search: '', archived: 'false' });
  const [page, setPage] = useState(1);
  const [registering, setRegistering] = useState(false);
  const [editing, setEditing] = useState<Customer | null>(null);
  const [saved, setSaved] = useState('');
  const list = useQuery({
    placeholderData: (prev) => prev,
    queryKey: ['services', 'customers', 'list', applied, page],
    queryFn: () =>
      api('get', '/api/v1/service-customers/', {
        query: {
          page,
          page_size: PAGE,
          ...(applied.search && { search: applied.search }),
          archived: applied.archived as 'false' | 'true' | 'all',
        },
      }),
  });
  const data = list.data;
  const columns: Column<Customer>[] = [
    {
      id: 'name',
      header: 'Customer',
      cell: (c) => (
        <Box component="span" sx={{ display: 'flex', flexDirection: 'column', gap: 0.5 }}>
          <Box component="span" sx={{ typography: 'subtitle1', overflowWrap: 'anywhere' }}>
            {c.name}
          </Box>
          <Box component="span" sx={{ typography: 'body2', color: 'text.secondary' }}>
            {c.reference}
          </Box>
          {c.archived && (
            <StatusBadge tone="neutral" variant="outline">
              Archived
            </StatusBadge>
          )}
        </Box>
      ),
    },
    { id: 'phone', header: 'Phone', cell: (c) => c.phone },
    { id: 'email', header: 'Email', cell: (c) => c.email || '—' },
    { id: 'address', header: 'Address', cell: (c) => c.address || '—' },
    ...(canManage
      ? [
          {
            id: 'actions',
            header: 'Actions',
            cell: (c: Customer) => (
              <Box component="span" sx={{ display: 'flex', flexWrap: 'wrap', gap: 1 }}>
                <Button
                  variant="secondary"
                  icon={Pencil}
                  aria-label={`Edit ${c.name}`}
                  onClick={() => {
                    setSaved('');
                    setEditing(c);
                  }}
                >
                  Edit
                </Button>
                {!c.archived && (
                  <Box
                    component={Link}
                    to={`${SERVICES_NEW_JOB_PATH}?customer=${c.id}`}
                    aria-label={`New job for ${c.name}`}
                    sx={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      minHeight: 44,
                      color: 'primary.main',
                      textDecoration: 'underline',
                    }}
                  >
                    New job
                  </Box>
                )}
              </Box>
            ),
          } satisfies Column<Customer>,
        ]
      : []),
  ];
  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
      <PageHeader
        title="Service customers"
        subtitle="People who bring devices in. A customer is the same person in sales and in services."
        actions={
          canManage ? (
            <Button
              icon={Plus}
              onClick={() => {
                setSaved('');
                setEditing(null);
                setRegistering(true);
              }}
            >
              Register customer
            </Button>
          ) : undefined
        }
      />
      <ServicesNav />
      {saved && <SuccessNotice>{saved}</SuccessNotice>}
      {registering && (
        <Card sx={{ display: 'grid', gap: 1.5 }}>
          <Typography variant="h2" component="h2">
            Register a customer
          </Typography>
          <RegisterCustomerForm
            submitLabel="Save customer"
            onCancel={() => setRegistering(false)}
            onDone={() => {
              setRegistering(false);
              setSaved('Customer saved.');
            }}
          />
        </Card>
      )}
      {editing && (
        <EditCustomer
          key={editing.id}
          customer={editing}
          onDone={() => {
            setEditing(null);
            setSaved('Changes saved.');
          }}
        />
      )}
      <FilterForm
        onSubmit={() => {
          setApplied({ search: draft.trim(), archived: draftShow });
          setPage(1);
        }}
        search={
          <TextField
            label="Search by name or phone"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
          />
        }
      >
        <SelectField label="Show" value={draftShow} onChange={(e) => setDraftShow(e.target.value)}>
          <option value="false">Active customers</option>
          <option value="true">Archived customers</option>
          <option value="all">All customers</option>
        </SelectField>
      </FilterForm>
      <DataTable
        caption="Service customers"
        columns={columns}
        rows={data?.results ?? []}
        rowKey={(c) => String(c.id)}
        state={list.isPending ? 'loading' : list.isError && !data ? 'error' : 'ready'}
        errorMessage={list.isError ? describeError(list.error).title : undefined}
        onRetry={() => void list.refetch()}
        empty={
          <EmptyState
            icon={Users}
            title="No customers match"
            description={
              applied.search ? 'Change the search.' : 'Register the first customer to start a job.'
            }
          />
        }
        pagination={
          data && data.count > PAGE
            ? { page, pageCount: Math.ceil(data.count / PAGE), onPageChange: setPage }
            : undefined
        }
      />
    </Box>
  );
}
