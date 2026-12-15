import { useState } from 'react';
import type { FormEvent } from 'react';
import Box from '@mui/material/Box';
import Typography from '@mui/material/Typography';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useSearchParams } from 'react-router-dom';
import { ArrowLeft, ArrowRight, Check, Search } from 'components/icons';
import { api, ApiError, rowsOf } from '../../api';
import type { components } from '../../api';
import { useIdempotencyKey, useSingleFlight } from '../../api/idempotency';
import { useCurrentMe } from '../../auth/guards';
import { ApiProblem } from '../../components/ApiProblem';
import { ResultCard } from '../../components/focus';
import {
  Button,
  Card,
  CheckField,
  LinkButton,
  PageHeader,
  SegmentedControl,
  SelectField,
  StickyActions,
  TextField,
} from '../../components/ui';
import { useFilterBranches } from '../workingBranch/BranchFilter';
import { jobPath, priorityWords, SERVICES_PATH, statusWords } from './labels';
import { RegisterCustomerForm } from './ServiceCustomersPage';
import { ServicesNav } from './ServicesNav';

type S = components['schemas'];
type Step = 'customer' | 'device' | 'review';
const steps: Step[] = ['customer', 'device', 'review'];
const stepTitle: Record<Step, string> = {
  customer: 'Customer',
  device: 'Device and fault',
  review: 'Review',
};
/** Request fields that belong to the device step, so a server refusal sends the user back there. */
const deviceFields = new Set([
  'service_type_id',
  'device_description',
  'device_brand',
  'device_model',
  'accessories',
  'intake_condition',
  'password_held',
  'fault_reported',
  'priority',
  'expected_ready_date',
]);

type Device = {
  service_type_id: string;
  device_description: string;
  device_brand: string;
  device_model: string;
  accessories: string;
  intake_condition: string;
  password_held: boolean;
  fault_reported: string;
  priority: S['ServicePriority'];
  expected_ready_date: string;
};
const emptyDevice: Device = {
  service_type_id: '',
  device_description: '',
  device_brand: '',
  device_model: '',
  accessories: '',
  intake_condition: '',
  password_held: false,
  fault_reported: '',
  priority: 'normal',
  expected_ready_date: '',
};

/** Step 1: find a customer or register one. The customer chosen here is the only thing this step hands on. */
const REGISTER_FORM = 'register-service-customer';
function CustomerStep({
  customer,
  mode,
  setMode,
  onChoose,
  error,
}: {
  customer: S['ServiceCustomer'] | null;
  mode: 'existing' | 'new';
  setMode: (m: 'existing' | 'new') => void;
  /** `advance` is true when a new customer was just saved, so the wizard moves on. */
  onChoose: (c: S['ServiceCustomer'] | null, advance?: boolean) => void;
  error?: string;
}) {
  const [draft, setDraft] = useState('');
  const [term, setTerm] = useState('');
  const found = useQuery({
    enabled: mode === 'existing' && customer === null,
    queryKey: ['services', 'customers', 'pick', term],
    queryFn: () =>
      api('get', '/api/v1/service-customers/', {
        query: { page_size: 10, ...(term && { search: term }) },
      }),
  });
  if (customer)
    return (
      <Card sx={{ display: 'grid', gap: 1 }}>
        <Typography variant="h3" component="h3">
          Customer
        </Typography>
        <Typography component="p" sx={{ m: 0, typography: 'subtitle1', overflowWrap: 'anywhere' }}>
          {customer.name}
        </Typography>
        <Typography component="p" sx={{ m: 0, color: 'text.secondary' }}>
          {`${customer.reference}, ${customer.phone}`}
        </Typography>
        <Box>
          <Button variant="secondary" onClick={() => onChoose(null)}>
            Change customer
          </Button>
        </Box>
      </Card>
    );
  const rows = found.data ? rowsOf(found.data) : [];
  return (
    <Card sx={{ display: 'grid', gap: 1.5 }}>
      <SegmentedControl
        label="Customer type"
        value={mode}
        onValueChange={setMode}
        options={[
          { value: 'existing', label: 'Existing customer' },
          { value: 'new', label: 'New customer' },
        ]}
      />
      {error && (
        <Typography
          role="alert"
          component="p"
          sx={{ m: 0, color: 'error.main', typography: 'subtitle1' }}
        >
          {error}
        </Typography>
      )}
      {mode === 'new' ? (
        <RegisterCustomerForm id={REGISTER_FORM} hideActions onDone={(c) => onChoose(c, true)} />
      ) : (
        <>
          <Box
            component="form"
            role="search"
            onSubmit={(e: FormEvent) => {
              e.preventDefault();
              setTerm(draft.trim());
            }}
            sx={{ display: 'flex', gap: 1, alignItems: 'flex-end' }}
          >
            <Box sx={{ flex: 1, minWidth: 0 }}>
              <TextField
                label="Search by name or phone"
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
              />
            </Box>
            <Button type="submit" variant="secondary" icon={Search}>
              Search
            </Button>
          </Box>
          {found.isPending && (
            <Typography role="status" sx={{ color: 'text.secondary' }}>
              Loading…
            </Typography>
          )}
          {found.isError && <ApiProblem error={found.error} />}
          {found.data && rows.length === 0 && (
            <Typography sx={{ color: 'text.secondary' }}>
              No customer matches. Register a new customer instead.
            </Typography>
          )}
          <Box component="ul" sx={{ m: 0, p: 0, listStyle: 'none', display: 'grid', gap: 1 }}>
            {rows.map((c) => (
              <Box
                component="li"
                key={c.id}
                sx={{
                  border: 1,
                  borderColor: 'divider',
                  borderRadius: 1,
                  p: 1.5,
                  display: 'flex',
                  flexWrap: 'wrap',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 1,
                }}
              >
                <Box sx={{ minWidth: 0 }}>
                  <Typography
                    component="p"
                    sx={{ m: 0, typography: 'subtitle1', overflowWrap: 'anywhere' }}
                  >
                    {c.name}
                  </Typography>
                  <Typography variant="body2" component="p" sx={{ m: 0, color: 'text.secondary' }}>
                    {`${c.reference}, ${c.phone}`}
                  </Typography>
                </Box>
                <Button
                  variant="secondary"
                  aria-label={`Choose ${c.name}`}
                  onClick={() => onChoose(c)}
                >
                  Choose
                </Button>
              </Box>
            ))}
          </Box>
        </>
      )}
    </Card>
  );
}

/** The new job wizard: customer, device and fault, review. The action bar sticks to the bottom on a phone. */
export function NewJobWizard() {
  const me = useCurrentMe();
  const qc = useQueryClient();
  const keys = useIdempotencyKey();
  const flight = useSingleFlight();
  const [params] = useSearchParams();
  const [stepState, setStep] = useState<Step>('customer');
  const [customerState, setCustomer] = useState<S['ServiceCustomer'] | null>(null);
  const [device, setDevice] = useState<Device>(emptyDevice);
  const [branch, setBranch] = useState('');
  const [problem, setProblem] = useState<Record<string, string | undefined>>({});
  const [created, setCreated] = useState<S['ServiceJobDetail'] | null>(null);
  const [mode, setMode] = useState<'existing' | 'new'>('existing');

  // The customer named in the address (from the customers list) skips the first step.
  const wanted = Number(params.get('customer')) || undefined;
  const preset = useQuery({
    enabled: wanted !== undefined,
    queryKey: ['services', 'customers', 'one', wanted],
    retry: false,
    queryFn: () =>
      api('get', '/api/v1/service-customers/{id}/', { path: { id: wanted as number } }),
  });
  // Until the user touches the first step, the customer named in the address counts as chosen and the wizard starts at step 2.
  const [touched, setTouched] = useState(false);
  const customer = customerState ?? (touched ? null : (preset.data ?? null));
  const step: Step = stepState === 'customer' && !touched && preset.data ? 'device' : stepState;
  const go = (s: Step) => {
    setTouched(true);
    setCustomer(customer);
    setStep(s);
  };
  const pick = (c: S['ServiceCustomer'] | null) => {
    setTouched(true);
    setCustomer(c);
  };

  const types = useQuery({
    queryKey: ['services', 'types', 'active'],
    queryFn: () =>
      api('get', '/api/v1/service-types/', { query: { active: 'true', page_size: 100 } }),
  });
  const where = me.working_branch;
  const branches = useFilterBranches(step === 'review' && !where);

  const body = (): S['ServiceJobCreate'] => ({
    customer_id: customer!.id,
    service_type_id: Number(device.service_type_id),
    location_id: where?.id ?? Number(branch),
    device_description: device.device_description.trim(),
    fault_reported: device.fault_reported.trim(),
    priority: device.priority,
    password_held: device.password_held,
    ...(device.device_brand.trim() && { device_brand: device.device_brand.trim() }),
    ...(device.device_model.trim() && { device_model: device.device_model.trim() }),
    ...(device.accessories.trim() && { accessories: device.accessories.trim() }),
    ...(device.intake_condition.trim() && { intake_condition: device.intake_condition.trim() }),
    ...(device.expected_ready_date && { expected_ready_date: device.expected_ready_date }),
  });
  const create = useMutation({
    mutationFn: (b: S['ServiceJobCreate']) =>
      api('post', '/api/v1/service-jobs/', {
        body: b,
        idempotencyKey: keys.forAction(JSON.stringify(b)),
      }),
    onSuccess: async (job) => {
      keys.done();
      setCreated(job);
      await qc.invalidateQueries({ queryKey: ['services', 'jobs'] });
    },
    onError: (e) => {
      if (!(e instanceof ApiError)) return;
      if (e.errors.some((x) => x.field === 'customer_id')) go('customer');
      else if (e.errors.some((x) => x.field && deviceFields.has(x.field))) go('device');
    },
    onSettled: () => flight.end(),
  });
  const server = create.error instanceof ApiError ? create.error : undefined;

  const setD = <K extends keyof Device>(k: K, v: Device[K]) => setDevice((d) => ({ ...d, [k]: v }));
  const fieldError = (k: keyof Device) => problem[k] ?? server?.fieldError(k);

  const next = () => {
    if (step === 'customer') {
      if (!customer) {
        setProblem({ customer: 'Choose or register a customer to continue.' });
        return;
      }
      setProblem({});
      go('device');
      return;
    }
    if (step === 'device') {
      const errors: Record<string, string> = {
        ...(device.service_type_id === '' && { service_type_id: 'Choose a service type.' }),
        ...(device.device_description.trim() === '' && { device_description: 'Enter the device.' }),
        ...(device.fault_reported.trim() === '' && { fault_reported: 'Describe the fault.' }),
      };
      setProblem(errors);
      if (Object.keys(errors).length === 0) go('review');
    }
  };
  const back = () => {
    setProblem({});
    go(step === 'review' ? 'device' : 'customer');
  };
  const submit = () => {
    if (!where && !branch) {
      setProblem({ branch: 'Choose a branch.' });
      return;
    }
    setProblem({});
    if (!flight.start()) return;
    create.reset();
    create.mutate(body());
  };
  const reset = () => {
    setCreated(null);
    pick(null);
    setDevice(emptyDevice);
    setBranch('');
    setProblem({});
    setStep('customer');
    create.reset();
  };

  const typeName = (types.data ? rowsOf(types.data) : []).find(
    (t) => String(t.id) === device.service_type_id,
  )?.name;
  const branchName =
    where?.name ??
    (branches.data ? rowsOf(branches.data) : []).find((b) => String(b.id) === branch)?.name;

  if (created)
    return (
      <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
        <PageHeader title="New job" />
        <ResultCard>
          <Typography component="p" variant="subtitle1" sx={{ m: 0 }}>
            {`Job ${created.reference} is created.`}
          </Typography>
          <Typography component="p" sx={{ m: 0 }}>
            {`Status: ${statusWords[created.status]}. ${created.customer.name}, ${created.device_description}.`}
          </Typography>
        </ResultCard>
        <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1 }}>
          <LinkButton to={jobPath(created.id)}>{`Open job ${created.reference}`}</LinkButton>
          <LinkButton to={SERVICES_PATH} variant="secondary">
            Back to Services
          </LinkButton>
          <Button icon={ArrowRight} onClick={reset}>
            Start another job
          </Button>
        </Box>
      </Box>
    );

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
      <PageHeader title="New job" subtitle="Receive a device in three short steps." />
      <ServicesNav />
      <Box
        component="ol"
        aria-label="Steps"
        sx={{ m: 0, display: 'flex', listStyle: 'none', flexWrap: 'wrap', gap: 1, p: 0 }}
      >
        {steps.map((s, i) => (
          <Box
            component="li"
            key={s}
            sx={{
              borderRadius: '999px',
              border: '1px solid',
              px: 1.5,
              py: 0.5,
              ...(s === step
                ? {
                    borderColor: 'primary.main',
                    bgcolor: 'primary.main',
                    color: 'primary.contrastText',
                  }
                : { borderColor: 'divider', color: 'text.secondary' }),
            }}
          >
            <Typography variant="body2" aria-current={s === step ? 'step' : undefined}>
              {`${i + 1}. ${stepTitle[s]}`}
            </Typography>
          </Box>
        ))}
      </Box>
      <Typography variant="h2" component="h2">
        {`Step ${steps.indexOf(step) + 1} of ${steps.length}: ${stepTitle[step]}`}
      </Typography>
      <ApiProblem error={create.error} at={create.submittedAt} />

      {step === 'customer' && (
        <CustomerStep
          customer={customer}
          mode={mode}
          setMode={setMode}
          error={problem.customer}
          onChoose={(c, advance) => {
            setProblem({});
            pick(c);
            if (advance) setStep('device');
          }}
        />
      )}

      {step === 'device' && (
        <Card sx={{ display: 'grid', gap: 1.5 }}>
          <Box sx={{ display: 'grid', gap: 0.25 }}>
            <Typography component="p" sx={{ m: 0, color: 'text.secondary' }}>
              Customer
            </Typography>
            <Typography
              component="p"
              sx={{ m: 0, typography: 'subtitle1', overflowWrap: 'anywhere' }}
            >
              {customer?.name}
            </Typography>
          </Box>
          <SelectField
            label="Service type"
            value={device.service_type_id}
            onChange={(e) => setD('service_type_id', e.target.value)}
            error={fieldError('service_type_id')}
          >
            <option value="">Choose a type</option>
            {(types.data ? rowsOf(types.data) : []).map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </SelectField>
          <TextField
            label="Device"
            hint="For example: HP ProBook 450 laptop"
            value={device.device_description}
            onChange={(e) => setD('device_description', e.target.value)}
            error={fieldError('device_description')}
          />
          <TextField
            label="Brand (optional)"
            value={device.device_brand}
            onChange={(e) => setD('device_brand', e.target.value)}
            error={fieldError('device_brand')}
          />
          <TextField
            label="Model (optional)"
            value={device.device_model}
            onChange={(e) => setD('device_model', e.target.value)}
            error={fieldError('device_model')}
          />
          <TextField
            label="Fault reported"
            multiline
            value={device.fault_reported}
            onChange={(e) => setD('fault_reported', e.target.value)}
            error={fieldError('fault_reported')}
          />
          <TextField
            label="Accessories received (optional)"
            hint="Charger, bag, mouse and so on"
            value={device.accessories}
            onChange={(e) => setD('accessories', e.target.value)}
            error={fieldError('accessories')}
          />
          <TextField
            label="Condition on arrival (optional)"
            multiline
            value={device.intake_condition}
            onChange={(e) => setD('intake_condition', e.target.value)}
            error={fieldError('intake_condition')}
          />
          <CheckField
            label="The customer gave us a password or PIN (we never store it)"
            checked={device.password_held}
            onChange={(e) => setD('password_held', e.target.checked)}
          />
          <SelectField
            label="Priority"
            value={device.priority}
            onChange={(e) => setD('priority', e.target.value as S['ServicePriority'])}
            error={fieldError('priority')}
          >
            <option value="normal">{priorityWords.normal}</option>
            <option value="urgent">{priorityWords.urgent}</option>
          </SelectField>
          <TextField
            label="Expected ready date (optional)"
            type="date"
            value={device.expected_ready_date}
            onChange={(e) => setD('expected_ready_date', e.target.value)}
            error={fieldError('expected_ready_date')}
          />
        </Card>
      )}

      {step === 'review' && (
        <Card sx={{ display: 'grid', gap: 1.5 }}>
          <Box component="dl" sx={{ m: 0, display: 'grid', gap: 1 }}>
            {(
              [
                ['Customer', customer?.name],
                ['Service type', typeName],
                ['Device', device.device_description.trim()],
                ['Fault', device.fault_reported.trim()],
                ['Priority', priorityWords[device.priority]],
                ...(device.expected_ready_date
                  ? [['Expected ready', device.expected_ready_date]]
                  : []),
                ...(where ? [['Branch', where.name]] : []),
              ] as [string, string | undefined][]
            ).map(([k, v]) => (
              <Box key={k}>
                <Typography component="dt" variant="body2" sx={{ color: 'text.secondary' }}>
                  {k}
                </Typography>
                <Typography component="dd" sx={{ m: 0, overflowWrap: 'anywhere' }}>
                  {v}
                </Typography>
              </Box>
            ))}
          </Box>
          {!where && (
            <SelectField
              label="Branch"
              value={branch}
              onChange={(e) => setBranch(e.target.value)}
              error={problem.branch ?? server?.fieldError('location_id')}
            >
              <option value="">Choose a branch</option>
              {(branches.data ? rowsOf(branches.data) : []).map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </SelectField>
          )}
          {!where && branchName && (
            <Typography variant="body2" sx={{ color: 'text.secondary' }}>
              {`The device is received at ${branchName}.`}
            </Typography>
          )}
        </Card>
      )}

      <StickyActions>
        {step !== 'customer' && (
          <Button variant="secondary" icon={ArrowLeft} onClick={back}>
            Back
          </Button>
        )}
        {step === 'customer' && !customer && mode === 'new' ? (
          // The new customer is saved by the form above; this button is its submit button.
          <Button type="submit" form={REGISTER_FORM} icon={ArrowRight}>
            Next
          </Button>
        ) : step !== 'review' ? (
          <Button icon={ArrowRight} onClick={next}>
            Next
          </Button>
        ) : (
          <Button icon={Check} loading={create.isPending} onClick={submit}>
            Create job
          </Button>
        )}
      </StickyActions>
    </Box>
  );
}
