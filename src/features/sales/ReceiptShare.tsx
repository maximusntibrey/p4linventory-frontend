import { useState } from 'react';
import Box from '@mui/material/Box';
import Typography from '@mui/material/Typography';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Copy, Send } from 'components/icons';
import { api } from '../../api';
import type { components } from '../../api';
import { useIdempotencyKey, useSingleFlight } from '../../api/idempotency';
import { ApiProblem } from '../../components/ApiProblem';
import { SuccessNotice } from '../../components/focus';
import { QueryGate } from '../../components/QueryGate';
import { Button, SelectField, StatusBadge, TextField } from '../../components/ui';
import { formatAccra } from '../../lib/time';

type Share = components['schemas']['ReceiptShare'];
type Created = components['schemas']['ReceiptShareCreated'];

const emailWords: Record<Share['email_status'], string> = {
  '': '',
  sent: 'The e-mail was sent.',
  failed: 'The e-mail could not be sent. The link still works: give it to the customer yourself.',
  not_configured: 'E-mail is not set up yet. Give the customer the link yourself.',
};
const statusWords = { active: 'Active', expired: 'Expired', revoked: 'Revoked' } as const;

/**
 * Share a receipt by secure link or e-mail (B15.2). The secret link is shown once, in the answer to the share;
 * afterwards only the share's status, expiry and views are listed, with a way to revoke it. Nothing is stored here.
 */
export function ReceiptShare({
  number,
  customerEmail,
}: {
  number: string;
  customerEmail?: string | null;
}) {
  const qc = useQueryClient();
  const keys = useIdempotencyKey();
  const flight = useSingleFlight();
  const [channel, setChannel] = useState<'link' | 'email'>('link');
  const [email, setEmail] = useState(customerEmail ?? '');
  const [hours, setHours] = useState('72');
  const [problem, setProblem] = useState<{ email?: string; hours?: string }>({});
  const [created, setCreated] = useState<Created | null>(null);
  const [copied, setCopied] = useState(false);
  const key = ['sales', 'shares', number];
  const shares = useQuery({
    queryKey: key,
    queryFn: () => api('get', '/api/v1/receipts/{number}/shares/', { path: { number } }),
  });
  const create = useMutation({
    mutationFn: (b: components['schemas']['ReceiptShareCreate']) =>
      api('post', '/api/v1/receipts/{number}/shares/', {
        path: { number },
        body: b,
        idempotencyKey: keys.forAction(JSON.stringify(b)),
      }),
    onSuccess: async (made) => {
      keys.done();
      setCreated(made);
      setCopied(false);
      await qc.invalidateQueries({ queryKey: key });
    },
  });
  const revoke = useMutation({
    mutationFn: (id: number) =>
      api('post', '/api/v1/receipts/{number}/shares/{id}/revoke/', {
        path: { number, id },
        idempotencyKey: keys.forAction(`revoke:${id}`),
      }),
    onSuccess: async () => {
      keys.done();
      await qc.invalidateQueries({ queryKey: key });
    },
  });
  const submit = () => {
    const next: typeof problem = {};
    if (channel === 'email' && !/^\S+@\S+\.\S+$/.test(email.trim()))
      next.email = 'Enter the customer’s e-mail address.';
    if (!/^[1-9]\d*$/.test(hours.trim()) || Number(hours) > 720)
      next.hours = 'Enter whole hours, 1 to 720.';
    setProblem(next);
    if (next.email || next.hours || !flight.start()) return;
    setCreated(null);
    create.mutate(
      {
        channel,
        expires_in_hours: Number(hours),
        ...(channel === 'email' && { email: email.trim() }),
      },
      { onSettled: flight.end },
    );
  };
  const copy = async () => {
    if (!created) return;
    try {
      await navigator.clipboard.writeText(created.link);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  };
  return (
    <Box
      component="section"
      aria-label={`Share ${number}`}
      data-no-print
      sx={{ display: 'grid', gap: 1.5, borderTop: 1, borderColor: 'divider', pt: 2 }}
    >
      <Typography variant="h4" component="h4" sx={{ m: 0 }}>
        Share this receipt
      </Typography>
      <Box
        sx={{
          display: 'grid',
          gap: 1.5,
          gridTemplateColumns: { xs: '1fr', sm: 'repeat(2, minmax(0, 1fr))' },
        }}
      >
        <SelectField
          label="How to share"
          value={channel}
          onChange={(e) => setChannel(e.target.value as 'link' | 'email')}
        >
          <option value="link">Secure link</option>
          <option value="email">E-mail the link</option>
        </SelectField>
        <TextField
          label="Link valid for (hours)"
          inputMode="numeric"
          autoComplete="off"
          value={hours}
          onChange={(e) => setHours(e.target.value)}
          error={problem.hours}
        />
        {channel === 'email' && (
          <TextField
            label="Customer e-mail"
            type="email"
            autoComplete="off"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            error={problem.email}
          />
        )}
      </Box>
      <ApiProblem error={create.error} at={create.submittedAt} />
      <Box>
        <Button icon={Send} disabled={create.isPending} onClick={submit}>
          {create.isPending
            ? 'Sharing…'
            : channel === 'email'
              ? 'Send by e-mail'
              : 'Create secure link'}
        </Button>
      </Box>
      {created && (
        <Box
          role="status"
          sx={{
            display: 'grid',
            gap: 1,
            border: 1,
            borderColor: 'divider',
            borderRadius: 1,
            p: 1.5,
          }}
        >
          <SuccessNotice>The link is ready. It is shown only now.</SuccessNotice>
          <TextField
            label="Secure link"
            readOnly
            value={created.link}
            onFocus={(e) => e.target.select()}
          />
          <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1, alignItems: 'center' }}>
            <Button variant="secondary" icon={Copy} onClick={() => void copy()}>
              Copy link
            </Button>
            {copied && <span>Copied.</span>}
          </Box>
          {emailWords[created.email_status] && (
            <Typography>{emailWords[created.email_status]}</Typography>
          )}
          <Typography variant="body2" sx={{ color: 'text.secondary' }}>
            Valid until {formatAccra(created.expires_at)}. The customer sees the receipt with their
            name only.
          </Typography>
        </Box>
      )}
      <QueryGate query={shares} inline>
        {(rows) =>
          rows.length === 0 ? null : (
            <Box
              component="ul"
              aria-label="Shares of this receipt"
              sx={{ m: 0, p: 0, listStyle: 'none', display: 'grid', gap: 1 }}
            >
              {rows.map((s) => (
                <Box
                  component="li"
                  key={s.id}
                  sx={{
                    display: 'flex',
                    flexWrap: 'wrap',
                    gap: 1,
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    border: 1,
                    borderColor: 'divider',
                    borderRadius: 1,
                    p: 1.5,
                  }}
                >
                  <Box sx={{ minWidth: 0 }}>
                    <StatusBadge tone={s.status === 'active' ? 'success' : 'warning'}>
                      {statusWords[s.status]}
                    </StatusBadge>{' '}
                    {s.channel === 'email' ? 'E-mail' : 'Link'} made {formatAccra(s.created_at)}
                    <Typography
                      variant="body2"
                      component="span"
                      sx={{ display: 'block', color: 'text.secondary' }}
                    >
                      {s.status === 'revoked' && s.revoked_at
                        ? `Revoked ${formatAccra(s.revoked_at)}`
                        : `Expires ${formatAccra(s.expires_at)}`}
                      {` · ${s.view_count} ${s.view_count === 1 ? 'view' : 'views'}`}
                    </Typography>
                  </Box>
                  {s.status === 'active' && (
                    <Button
                      variant="danger"
                      aria-label={`Revoke the link made ${formatAccra(s.created_at)}`}
                      disabled={revoke.isPending}
                      onClick={() => revoke.mutate(s.id)}
                    >
                      Revoke
                    </Button>
                  )}
                </Box>
              ))}
            </Box>
          )
        }
      </QueryGate>
      <ApiProblem error={revoke.error} at={revoke.submittedAt} />
    </Box>
  );
}
