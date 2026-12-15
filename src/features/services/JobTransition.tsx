import { useState } from 'react';
import type { FormEvent } from 'react';
import Box from '@mui/material/Box';
import Typography from '@mui/material/Typography';
import { ArrowRight } from 'components/icons';
import { api } from '../../api';
import type { components } from '../../api';
import { Button, Card, CheckField, Drawer, SelectField, TextField } from '../../components/ui';
import { ActionProblem, fieldError } from './ActionProblem';
import { statusWords } from './labels';
import { useJobAction } from './useJobAction';

type S = components['schemas'];
type Job = S['ServiceJobDetail'];
type Status = S['ServiceJobStatus'];

/** The four moves the plan says need a reason (section 4). The server still checks; this only labels the box. */
const reasonFirst: Status[] = ['declined', 'cancelled', 'unrepairable', 'abandoned'];

type Form = {
  reason: string;
  diagnostic_fee: string;
  waiver_reason: string;
  override_deposit: boolean;
  expected_back_on: string;
  warranty_days: string;
  collector_name: string;
  override_balance: boolean;
  deposit_decision: string;
  contact_notes: string;
};
const blank: Form = {
  reason: '',
  diagnostic_fee: '',
  waiver_reason: '',
  override_deposit: false,
  expected_back_on: '',
  warranty_days: '',
  collector_name: '',
  override_balance: false,
  deposit_decision: '',
  contact_notes: '',
};

/** The decisions that go with one move (contract: payload keys by move). Empty ones are left out. */
function payloadFor(target: Status, f: Form): Record<string, unknown> {
  const p: Record<string, unknown> = {};
  const put = (k: string, v: unknown) => {
    if (v !== '' && v !== false) p[k] = v;
  };
  if (target === 'declined') {
    put('diagnostic_fee', f.diagnostic_fee);
    put('waiver_reason', f.waiver_reason.trim());
  }
  if (target === 'in_progress' || target === 'at_vendor')
    put('override_deposit', f.override_deposit);
  if (target === 'at_vendor') put('expected_back_on', f.expected_back_on);
  if (target === 'ready' && f.warranty_days !== '') p.warranty_days = Number(f.warranty_days);
  if (target === 'collected') {
    put('collector_name', f.collector_name.trim());
    put('override_balance', f.override_balance);
  }
  if (target === 'cancelled') put('deposit_decision', f.deposit_decision);
  if (target === 'abandoned') put('contact_notes', f.contact_notes.trim());
  return p;
}

function MoveForm({ job, target, onClose }: { job: Job; target: Status; onClose: () => void }) {
  const [f, setF] = useState<Form>(blank);
  const set = <K extends keyof Form>(k: K, v: Form[K]) => setF((o) => ({ ...o, [k]: v }));
  const move = useJobAction(
    job.id,
    (body: S['ServiceTransition'], idempotencyKey) =>
      api('post', '/api/v1/service-jobs/{id}/transition/', {
        path: { id: job.id },
        body,
        idempotencyKey,
      }),
    onClose,
  );
  const err = (k: string) => fieldError(move.error, k);
  return (
    <Box
      component="form"
      noValidate
      onSubmit={(e: FormEvent) => {
        e.preventDefault();
        const payload = payloadFor(target, f);
        move.submit({
          target,
          version: job.version,
          ...(f.reason.trim() && { reason: f.reason.trim() }),
          ...(Object.keys(payload).length > 0 && { payload }),
        });
      }}
      sx={{ display: 'grid', gap: 2 }}
    >
      <ActionProblem error={move.error} at={move.at} jobId={job.id} />
      <TextField
        label={reasonFirst.includes(target) ? 'Reason (required)' : 'Reason (optional)'}
        value={f.reason}
        onChange={(e) => set('reason', e.target.value)}
        error={err('reason')}
        maxLength={300}
      />
      {target === 'declined' && (
        <>
          <SelectField
            label="Diagnostic fee"
            value={f.diagnostic_fee}
            onChange={(e) => set('diagnostic_fee', e.target.value)}
            error={err('payload.diagnostic_fee')}
          >
            <option value="">Choose</option>
            <option value="none_due">None due</option>
            <option value="charged">Charged</option>
            <option value="waived">Waived</option>
          </SelectField>
          {f.diagnostic_fee === 'waived' && (
            <TextField
              label="Why the fee is waived"
              value={f.waiver_reason}
              onChange={(e) => set('waiver_reason', e.target.value)}
              error={err('payload.waiver_reason')}
            />
          )}
        </>
      )}
      {(target === 'in_progress' || target === 'at_vendor') && (
        <CheckField
          label="Start without the minimum deposit (admin override, give a reason above)"
          checked={f.override_deposit}
          onChange={(e) => set('override_deposit', e.target.checked)}
        />
      )}
      {target === 'at_vendor' && (
        <TextField
          label="Expected back on"
          type="date"
          value={f.expected_back_on}
          onChange={(e) => set('expected_back_on', e.target.value)}
          error={err('payload.expected_back_on')}
        />
      )}
      {target === 'ready' && (
        <TextField
          label="Warranty in days"
          type="number"
          inputMode="numeric"
          min={0}
          value={f.warranty_days}
          onChange={(e) => set('warranty_days', e.target.value)}
          error={err('payload.warranty_days')}
        />
      )}
      {target === 'collected' && (
        <>
          <TextField
            label="Collected by (name)"
            value={f.collector_name}
            onChange={(e) => set('collector_name', e.target.value)}
            error={err('payload.collector_name')}
          />
          <CheckField
            label="Hand over with a balance still due (admin override, give a reason above)"
            checked={f.override_balance}
            onChange={(e) => set('override_balance', e.target.checked)}
          />
        </>
      )}
      {target === 'cancelled' && (
        <SelectField
          label="What happens to the deposit"
          value={f.deposit_decision}
          onChange={(e) => set('deposit_decision', e.target.value)}
          error={err('payload.deposit_decision')}
        >
          <option value="">Choose</option>
          <option value="refunded">Refunded</option>
          <option value="retained">Retained</option>
        </SelectField>
      )}
      {target === 'abandoned' && (
        <TextField
          label="Attempts to contact the customer"
          multiline
          value={f.contact_notes}
          onChange={(e) => set('contact_notes', e.target.value)}
          error={err('payload.contact_notes')}
        />
      )}
      <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1 }}>
        <Button type="submit" icon={ArrowRight} loading={move.pending}>
          {`Move to ${statusWords[target]}`}
        </Button>
        <Button variant="secondary" onClick={onClose}>
          Cancel
        </Button>
      </Box>
    </Box>
  );
}

/** The moves the API offers this user for this job. Whether a move goes through is the server's call; a refusal is shown. */
export function JobTransition({ job }: { job: Job }) {
  const [target, setTarget] = useState<Status | null>(null);
  return (
    <Card component="section" aria-labelledby="job-moves">
      <Typography variant="h2" component="h2" id="job-moves">
        Move this job
      </Typography>
      {job.allowed_transitions.length === 0 ? (
        <Typography sx={{ m: 0, color: 'text.secondary' }}>
          No further moves are available for this job.
        </Typography>
      ) : (
        <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1 }}>
          {job.allowed_transitions.map((s) => (
            <Button key={s} variant="secondary" onClick={() => setTarget(s)}>
              {`Move to ${statusWords[s]}`}
            </Button>
          ))}
        </Box>
      )}
      <Drawer
        open={target !== null}
        onClose={() => setTarget(null)}
        title={target ? `Move to ${statusWords[target]}` : 'Move'}
      >
        {target && <MoveForm job={job} target={target} onClose={() => setTarget(null)} />}
      </Drawer>
    </Card>
  );
}
