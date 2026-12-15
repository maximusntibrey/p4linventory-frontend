import { useState } from 'react';
import type { FormEvent } from 'react';
import Box from '@mui/material/Box';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Ban, KeyRound, Plus } from 'components/icons';
import { api, ApiError } from '../../api';
import { rowsOf } from '../../api/page';
import { newIdempotencyKey } from '../../api/client';
import { ApiProblem } from '../../components/ApiProblem';
import { ConfirmPanel } from '../../components/ConfirmPanel';
import { describeError } from '../../components/ErrorSummary';
import {
  Button,
  Card,
  DataTable,
  EmptyState,
  PageHeader,
  StatusBadge,
  TextField,
} from '../../components/ui';
import type { Column } from '../../components/ui';
import { when } from './labels';
import type { ApiKey } from './labels';

const PAGE = 20;
const keysKey = ['shop', 'api-keys'] as const;

/** API keys for the storefront. The secret is in the answer once; the list never shows it. */
export function ApiKeysPage() {
  const qc = useQueryClient();
  const [page, setPage] = useState(1);
  const [revoking, setRevoking] = useState<ApiKey>();
  const list = useQuery({
    placeholderData: (prev) => prev,
    queryKey: [...keysKey, page],
    queryFn: () => api('get', '/api/v1/api-keys/', { query: { page, page_size: PAGE } }),
  });
  const revoke = useMutation({
    mutationFn: (k: ApiKey) =>
      api('post', '/api/v1/api-keys/{id}/revoke/', {
        path: { id: k.id },
        idempotencyKey: newIdempotencyKey(),
      }),
    onSuccess: () => {
      setRevoking(undefined);
      void qc.invalidateQueries({ queryKey: keysKey });
    },
    onError: () => setRevoking(undefined),
  });
  const columns: Column<ApiKey>[] = [
    {
      id: 'name',
      header: 'Name',
      cell: (k) => (
        <Box component="span" sx={{ display: 'flex', flexDirection: 'column' }}>
          <Box component="span" sx={{ typography: 'subtitle1', overflowWrap: 'anywhere' }}>
            {k.name}
          </Box>
          <Box component="span" sx={{ typography: 'body2', color: 'text.secondary' }}>
            {`Starts with ${k.prefix}`}
          </Box>
        </Box>
      ),
    },
    {
      id: 'state',
      header: 'State',
      cell: (k) => (
        <StatusBadge
          tone={k.revoked_at ? 'danger' : 'success'}
          variant={k.revoked_at ? 'outline' : 'soft'}
        >
          {k.revoked_at ? 'Revoked' : 'Active'}
        </StatusBadge>
      ),
    },
    { id: 'rate', header: 'Rate limit', cell: (k) => k.rate_limit || 'Default' },
    { id: 'used', header: 'Last used', cell: (k) => when(k.last_used_at) },
    {
      id: 'act',
      header: 'Action',
      cell: (k) =>
        k.revoked_at ? (
          `Revoked ${when(k.revoked_at)}`
        ) : (
          <Button
            variant="danger"
            icon={Ban}
            aria-label={`Revoke ${k.name}`}
            onClick={() => {
              revoke.reset();
              setRevoking(k);
            }}
          >
            Revoke
          </Button>
        ),
    },
  ];
  const data = list.data;
  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
      <PageHeader
        title="API keys"
        subtitle="Keys the website sends in the X-Api-Key header. A key is shown once, when it is made."
      />
      <NewKey />
      {revoking && (
        <ConfirmPanel
          title={`Revoke "${revoking.name}"? The website stops working with this key at once.`}
          confirmLabel="Revoke key"
          pending={revoke.isPending}
          onConfirm={() => revoke.mutate(revoking)}
          onCancel={() => setRevoking(undefined)}
        />
      )}
      <ApiProblem error={revoke.error} at={revoke.submittedAt} />
      <DataTable
        caption="API keys"
        columns={columns}
        rows={data ? rowsOf(data) : []}
        rowKey={(k) => String(k.id)}
        state={list.isPending ? 'loading' : list.isError && !data ? 'error' : 'ready'}
        errorMessage={list.isError ? describeError(list.error).title : undefined}
        onRetry={() => void list.refetch()}
        empty={<EmptyState icon={KeyRound} title="No API keys" description="Make one above." />}
        pagination={
          data && data.count > PAGE
            ? { page, pageCount: Math.ceil(data.count / PAGE), onPageChange: setPage }
            : undefined
        }
      />
    </Box>
  );
}

function NewKey() {
  const qc = useQueryClient();
  const [name, setName] = useState('');
  const [rate, setRate] = useState('');
  const [tried, setTried] = useState(false);
  const [secret, setSecret] = useState<{ name: string; key: string }>();
  const create = useMutation({
    // The secret must not outlive its dismissal: no cache time, and reset() on dismiss.
    gcTime: 0,
    mutationFn: () =>
      api('post', '/api/v1/api-keys/', {
        body: { name: name.trim(), ...(rate.trim() && { rate_limit: rate.trim() }) },
        idempotencyKey: newIdempotencyKey(),
      }),
    onSuccess: (made) => {
      setSecret({ name: made.name, key: made.key });
      setName('');
      setRate('');
      setTried(false);
      void qc.invalidateQueries({ queryKey: keysKey });
    },
  });
  const server = create.error instanceof ApiError ? create.error : undefined;
  const nameProblem =
    tried && !name.trim()
      ? 'Give the key a name.'
      : tried && name.trim().length > 80
        ? 'Use 80 characters or fewer.'
        : server?.fieldError('name');
  const submit = (e: FormEvent) => {
    e.preventDefault();
    setTried(true);
    setSecret(undefined);
    create.reset();
    if (!name.trim() || name.trim().length > 80) return;
    create.mutate();
  };
  return (
    <Card>
      <Box
        component="form"
        noValidate
        aria-label="New API key"
        onSubmit={submit}
        sx={{ display: 'grid', gap: 1.5 }}
      >
        <Box component="h2" sx={{ m: 0, typography: 'h4' }}>
          New API key
        </Box>
        <TextField
          label="Name"
          hint="Say where it is used, such as Website production."
          value={name}
          onChange={(e) => setName(e.target.value)}
          error={nameProblem}
        />
        <TextField
          label="Rate limit (optional)"
          hint="For example 600/min. Use sec, min, hour or day. Empty uses the default."
          value={rate}
          onChange={(e) => setRate(e.target.value)}
          error={server?.fieldError('rate_limit')}
        />
        <ApiProblem error={create.error} at={create.submittedAt} />
        {secret && (
          <Box
            role="status"
            sx={{
              display: 'grid',
              gap: 1,
              border: '1px solid',
              borderColor: 'success.main',
              borderRadius: 1,
              p: 1.5,
            }}
          >
            <Box component="p" sx={{ m: 0, typography: 'subtitle1' }}>
              {`Key for "${secret.name}". Copy it now. It will not be shown again.`}
            </Box>
            <Box component="code" sx={{ overflowWrap: 'anywhere', userSelect: 'all' }}>
              {secret.key}
            </Box>
            <Box>
              <Button
                variant="secondary"
                onClick={() => {
                  setSecret(undefined);
                  create.reset();
                }}
              >
                I have copied it
              </Button>
            </Box>
          </Box>
        )}
        <Box>
          <Button type="submit" icon={Plus} loading={create.isPending}>
            Create key
          </Button>
        </Box>
      </Box>
    </Card>
  );
}
