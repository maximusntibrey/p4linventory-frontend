import { useState } from 'react';
import Box from '@mui/material/Box';
import Popover from '@mui/material/Popover';
import Typography from '@mui/material/Typography';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { Bell, Check } from 'components/icons';
import { api, rowsOf } from '../../api';
import { newIdempotencyKey } from '../../api/client';
import { Button } from '../../components/ui';
import { formatAccra } from '../../lib/time';
import { badgeCount, describeNotification } from './notificationWords';

export { describeNotification };

/**
 * The header bell on the single notification system: a badge with the unread count, a list of the caller's own
 * notifications, mark one or all as read. The badge is text as well as colour ("3 unread").
 */
export default function NotificationBell() {
  const qc = useQueryClient();
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const unread = useQuery({
    queryKey: ['notifications', 'unread-count'],
    refetchInterval: 60_000,
    retry: false,
    queryFn: () => api('get', '/api/v1/notifications/', { query: { unread: true, page_size: 1 } }),
  });
  const open = Boolean(anchor);
  const list = useQuery({
    enabled: open,
    queryKey: ['notifications', 'list'],
    queryFn: () => api('get', '/api/v1/notifications/', { query: { page_size: 10 } }),
  });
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
  const count = unread.data?.count ?? 0;
  const rows = list.data ? rowsOf(list.data) : [];
  return (
    <Box sx={{ flexShrink: 0, ml: 0.75 }}>
      <Button
        variant="secondary"
        aria-label={`Notifications, ${badgeCount(count)} unread`}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={(e) => setAnchor(e.currentTarget)}
        icon={Bell}
        sx={{ minWidth: 44 }}
      >
        {`${badgeCount(count)} unread`}
      </Button>
      <Popover
        open={open}
        anchorEl={anchor}
        onClose={() => setAnchor(null)}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }}
        transformOrigin={{ vertical: 'top', horizontal: 'right' }}
        slotProps={{
          paper: {
            role: 'dialog',
            'aria-label': 'Notifications',
            sx: { width: 'min(380px, 100vw - 16px)', maxHeight: '80vh' },
          },
        }}
      >
        <Box sx={{ p: 2, display: 'grid', gap: 1.5 }}>
          <Box
            sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 1 }}
          >
            <Typography variant="h4" component="h2" sx={{ m: 0 }}>
              Notifications
            </Typography>
            <Button
              variant="secondary"
              icon={Check}
              disabled={count === 0 || markAll.isPending}
              onClick={() => markAll.mutate()}
            >
              Mark all as read
            </Button>
          </Box>
          <Box
            component={Link}
            to="/notifications"
            onClick={() => setAnchor(null)}
            sx={{
              display: 'inline-flex',
              alignItems: 'center',
              minHeight: 44,
              color: 'primary.main',
              textDecoration: 'underline',
            }}
          >
            See all notifications
          </Box>
          {list.isPending && <Typography role="status">Loading…</Typography>}
          {list.isError && (
            <Typography role="alert">Notifications could not be loaded. Try again.</Typography>
          )}
          {markOne.isError && (
            <Typography role="alert">That notification could not be marked as read.</Typography>
          )}
          {list.data && rows.length === 0 && <Typography>No notifications yet.</Typography>}
          <Box component="ul" sx={{ m: 0, p: 0, listStyle: 'none', display: 'grid', gap: 1 }}>
            {rows.map((n) => {
              const d = describeNotification(n);
              return (
                <Box
                  component="li"
                  key={n.id}
                  sx={{
                    border: 1,
                    borderColor: 'divider',
                    borderRadius: 1,
                    p: 1.5,
                    display: 'grid',
                    gap: 0.5,
                  }}
                >
                  <Typography component="p" variant="subtitle1" sx={{ m: 0 }}>
                    {n.is_read ? '' : 'Unread: '}
                    {d.title}
                  </Typography>
                  {d.detail && (
                    <Typography sx={{ overflowWrap: 'anywhere' }}>{d.detail}</Typography>
                  )}
                  <Typography variant="caption" sx={{ color: 'text.secondary' }}>
                    {formatAccra(n.created_at)}
                  </Typography>
                  <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1 }}>
                    {d.to && (
                      <Box
                        component={Link}
                        to={d.to}
                        onClick={() => {
                          setAnchor(null);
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
        </Box>
      </Popover>
    </Box>
  );
}
