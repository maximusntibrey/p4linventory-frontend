import Box from '@mui/material/Box';
import Typography from '@mui/material/Typography';
import { useQuery } from '@tanstack/react-query';
import { useParams } from 'react-router-dom';
import { api, ApiError } from '../api';
import { EReceipt } from '../features/sales/EReceipt';
import { readReceipt } from '../features/sales/receiptSnapshot';
import { formatAccra } from '../lib/time';

/**
 * The receipt a customer opens from a shared link: no login, no navigation, nothing but the receipt. An unknown,
 * expired or revoked link gets one message (the server answers all three alike). The customer sees their name only.
 */
export function PublicReceiptPage() {
  const { token = '' } = useParams();
  const q = useQuery({
    queryKey: ['public-receipt', token],
    retry: false,
    queryFn: () => api('get', '/api/v1/public/receipts/{token}/', { path: { token } }),
  });
  const gone = q.error instanceof ApiError && q.error.status === 404;
  const busy = q.error instanceof ApiError && q.error.status === 429;
  return (
    <Box
      component="main"
      sx={{ minHeight: '100dvh', bgcolor: 'background.default', p: { xs: 1.5, sm: 3 } }}
    >
      {q.isPending && <Typography role="status">Loading your receipt…</Typography>}
      {q.isError && (
        <Box role="alert" sx={{ maxWidth: 560, mx: 'auto', display: 'grid', gap: 1, p: 2 }}>
          <Typography variant="h1" component="h1">
            {gone
              ? 'This link has expired or is not valid'
              : busy
                ? 'Please wait a moment'
                : 'The receipt could not be loaded'}
          </Typography>
          <Typography>
            {gone
              ? 'Ask the shop that sold you the item to send a new link.'
              : 'Try again in a minute.'}
          </Typography>
        </Box>
      )}
      {q.data && (
        <Box sx={{ display: 'grid', gap: 2 }}>
          <Typography
            variant="h1"
            component="h1"
            sx={{
              position: 'absolute',
              left: 0,
              top: 0,
              width: 1,
              height: 1,
              overflow: 'hidden',
              clip: 'rect(0 0 0 0)',
            }}
          >
            Your receipt {q.data.number}
          </Typography>
          <EReceipt
            receipt={readReceipt(q.data)}
            canDownload={false}
            publicToken={token}
            titleAs="h2"
          />
          <Typography variant="body2" sx={{ textAlign: 'center', color: 'text.secondary' }}>
            This link works until {formatAccra(q.data.expires_at)}.
          </Typography>
        </Box>
      )}
    </Box>
  );
}
