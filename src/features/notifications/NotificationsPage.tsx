import { useState } from 'react';
import Box from '@mui/material/Box';
import Typography from '@mui/material/Typography';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { Bell, Check } from 'components/icons';
import { api, rowsOf } from '../../api';
import { newIdempotencyKey } from '../../api/client';
import { ApiProblem } from '../../components/ApiProblem';
import { describeError } from '../../components/ErrorSummary';
import { Button, EmptyState, PageHeader, Pagination, SelectField } from '../../components/ui';
import { StatusBadge } from '../../components/ui/StatusBadge';
import { Skeleton } from '../../components/ui/Skeleton';
import { formatAccra } from '../../lib/time';
import { describeNotification, kindLabel, knownKinds } from './notificationWords';

const PAGE = 20;
type Show = '' | 'true' | 'false';

/**
 * The notification centre: the caller's own notifications on the single notification system, newest first, filtered by
 * read state and kind. The server returns only the caller's own rows; this screen decides nothing about who may see what.
 */
export function NotificationsPage() {
  const qc = useQueryClient();
  const [show, setShow] = useState<Show>('');
  const [kind, setKind] = useState('');
  const [page, setPage] = useState(1);
  const list = useQuery({
    placeholderData: (prev) => prev,
    queryKey: ['notifications', 'centre', show, kind, page],
    queryFn: () =>
      api('get', '/api/v1/notifications/', {
        query: {
          page,
          page_size: PAGE,
          ...(show !== '' && { unread: show === 'true' }),
          ...(kind !== '' && { type: kind }),
        },
      }),
  });
  const unread = useQuery({
    queryKey: ['notifications', 'unread-count'],
    retry: false,
    queryFn: () => api('get', '/api/v1/notifications/', { query: { unread: true, page_size: 1 } }),
  });
  const total = useQuery({
    queryKey: ['notifications', 'total'],
    retry: false,
    queryFn: () => api('get', '/api/v1/notifications/', { query: { page_size: 1 } }),
  });
  const rows = list.data ? rowsOf(list.data) : [];
  // The kind is open-ended: offer the kinds the app knows plus every kind among the caller's latest notifications.
  const all = useQuery({
    queryKey: ['notifications', 'kinds'],
    retry: false,
    queryFn: () => api('get', '/api/v1/notifications/', { query: { page_size: 100 } }),
  });
  const met = (all.data ? rowsOf(all.data) : []).map((n) => n.type);
  const kinds = [...new Set([...Object.keys(knownKinds), ...met, ...(kind ? [kind] : [])])];

  const refresh = () => qc.invalidateQueries({ queryKey: ['notifications'] });
  const markOne = useMutation({
    mutationFn: (id: number) =>
      api('post', '/api/v1/notifications/{id}/read/', {
        path: { id },
        idempotencyKey: newIdempotencyKey(),
      }),
    onSuccess: refresh,
  });
  const markAll = useMutation({
    mutationFn: () =>
      api('post', '/api/v1/notifications/read-all/', { idempotencyKey: newIdempotencyKey() }),
    onSuccess: refresh,
  });
  const unreadCount = unread.data?.count ?? 0;
  const filtered = show !== '' || kind !== '';
  const data = list.data;

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
      <PageHeader
        title="Notifications"
        subtitle="Messages for you from the stock, transfer and approval steps. Only you can see these."
        actions={
          <Button
            variant="secondary"
            icon={Check}
            disabled={unreadCount === 0}
            loading={markAll.isPending}
            onClick={() => markAll.mutate()}
          >
            Mark all as read
          </Button>
        }
      />
      {total.data && unread.data && (
        <Typography component="p" sx={{ m: 0, color: 'text.secondary' }}>
          {`${unreadCount} unread of ${total.data.count}`}
        </Typography>
      )}
      <Box
        sx={{
          display: 'grid',
          gap: 1.5,
          gridTemplateColumns: { xs: '1fr', sm: 'repeat(2, minmax(0, 240px))' },
        }}
      >
        <SelectField
          label="Show"
          value={show}
          onChange={(e) => {
            setShow(e.target.value as Show);
            setPage(1);
          }}
        >
          <option value="">All notifications</option>
          <option value="true">Unread only</option>
          <option value="false">Read only</option>
        </SelectField>
        <SelectField
          label="Kind"
          value={kind}
          onChange={(e) => {
            setKind(e.target.value);
            setPage(1);
          }}
        >
          <option value="">All kinds</option>
          {kinds.map((k) => (
            <option key={k} value={k}>
              {kindLabel(k)}
            </option>
          ))}
        </SelectField>
      </Box>
      <ApiProblem error={markOne.error ?? markAll.error} at={markOne.submittedAt} />
      {list.isPending && (
        <Box role="status" aria-busy="true" sx={{ display: 'grid', gap: 1 }}>
          <Typography
            sx={{
              position: 'absolute',
              width: 1,
              height: 1,
              overflow: 'hidden',
              clip: 'rect(0 0 0 0)',
            }}
          >
            Loading…
          </Typography>
          <Skeleton height={72} />
          <Skeleton height={72} />
        </Box>
      )}
      {list.isError && !data && (
        <Box role="alert" sx={{ display: 'grid', gap: 1, justifyItems: 'start' }}>
          <Typography sx={{ color: 'error.main', typography: 'subtitle1' }}>
            {describeError(list.error).title}
          </Typography>
          <Button onClick={() => void list.refetch()}>Try again</Button>
        </Box>
      )}
      {data && rows.length === 0 && (
        <EmptyState
          icon={Bell}
          title={filtered ? 'No notifications match' : 'No notifications yet'}
          description={
            filtered
              ? 'Change the filters to see more.'
              : 'You will see a message here when a delivery, an assignment or a decision needs your attention.'
          }
        />
      )}
      {rows.length > 0 && (
        <Box
          component="ul"
          aria-label="Notifications list"
          sx={{ m: 0, p: 0, listStyle: 'none', display: 'grid', gap: 1 }}
        >
          {rows.map((n) => {
            const d = describeNotification(n);
            return (
              <Box
                component="li"
                key={n.id}
                sx={{
                  border: 1,
                  borderColor: n.is_read ? 'divider' : 'primary.main',
                  borderRadius: 1,
                  p: 1.5,
                  display: 'grid',
                  gap: 0.5,
                  bgcolor: n.is_read ? 'transparent' : 'primary.lighter',
                }}
              >
                <Box sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 1 }}>
                  {!n.is_read && <StatusBadge tone="info">Unread</StatusBadge>}
                  <Typography
                    component="p"
                    variant="subtitle1"
                    sx={{ m: 0, overflowWrap: 'anywhere' }}
                  >
                    {d.title}
                  </Typography>
                </Box>
                {d.detail && <Typography sx={{ overflowWrap: 'anywhere' }}>{d.detail}</Typography>}
                <Typography variant="caption" sx={{ color: 'text.secondary' }}>
                  {formatAccra(n.created_at)}
                </Typography>
                <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1 }}>
                  {d.to && (
                    <Box
                      component={Link}
                      to={d.to}
                      aria-label={`Open: ${d.title}`}
                      onClick={() => {
                        if (!n.is_read) markOne.mutate(n.id);
                      }}
                      sx={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        minHeight: 44,
                        color: 'primary.main',
                        textDecoration: 'underline',
                      }}
                    >
                      Open
                    </Box>
                  )}
                  {!n.is_read && (
                    <Button
                      variant="secondary"
                      aria-label={`Mark as read: ${d.title}`}
                      loading={markOne.isPending && markOne.variables === n.id}
                      onClick={() => markOne.mutate(n.id)}
                    >
                      Mark as read
                    </Button>
                  )}
                </Box>
              </Box>
            );
          })}
        </Box>
      )}
      {data && data.count > PAGE && (
        <Pagination page={page} pageCount={Math.ceil(data.count / PAGE)} onPageChange={setPage} />
      )}
    </Box>
  );
}
