import Box from '@mui/material/Box';
import GlobalStyles from '@mui/material/GlobalStyles';
import Typography from '@mui/material/Typography';
import { Button } from '../../components/ui';
import { Printer } from 'components/icons';
import logo from 'assets/logo-wordmark.png';
import { formatAccra } from '../../lib/time';
import { ghs } from '../items/labels';
import { paymentLabel } from './labels';
import { ReceiptDownload } from './ReceiptDownload';
import { ReceiptShare } from './ReceiptShare';
import { servedBy } from './receiptSnapshot';
import type { ReceiptData } from './receiptSnapshot';

/** Printing keeps only the receipt: the shell chrome and the page actions are hidden, the colours are kept. */
const printRules = {
  '@page': { margin: '12mm' },
  '@media print': {
    'header, nav, aside, footer, .MuiDrawer-root, [data-no-print]': { display: 'none !important' },
    main: { width: '100% !important', padding: '0 !important', margin: '0 !important' },
    body: {
      background: 'none !important',
      printColorAdjust: 'exact',
      WebkitPrintColorAdjust: 'exact',
    },
    '[data-receipt]': {
      boxShadow: 'none !important',
      border: 'none !important',
      breakInside: 'avoid',
    },
  },
};

const Label = ({ children }: { children: React.ReactNode }) => (
  <Typography
    variant="caption"
    component="dt"
    sx={{ color: 'text.secondary', textTransform: 'uppercase', letterSpacing: '0.06em' }}
  >
    {children}
  </Typography>
);

/**
 * The on-screen e-receipt, laid out from the frozen snapshot the server issued (the PDF is drawn by the server).
 * One column on a phone, a paper-style sheet from tablet width, print-ready. Never shows the minimum, cost or a discount.
 */
export function EReceipt({
  receipt,
  canDownload,
  canShare = false,
  publicToken,
  customerEmail,
  titleAs = 'h3',
}: {
  receipt: ReceiptData;
  canDownload: boolean;
  /** Offer the share panel (receipts.download holders; never on the public page). */
  canShare?: boolean;
  /** Set on the public page: the PDF comes from the token, with no login. */
  publicToken?: string;
  customerEmail?: string | null;
  titleAs?: 'h2' | 'h3';
}) {
  const credit = receipt.kind === 'credit_note';
  const title = credit ? 'Credit note' : 'Receipt';
  return (
    <Box
      component="article"
      aria-label={`${title} ${receipt.number}`}
      data-receipt
      sx={{
        bgcolor: 'background.paper',
        border: 1,
        borderColor: 'divider',
        borderTop: 6,
        borderTopColor: 'primary.main',
        borderRadius: 1,
        width: '100%',
        maxWidth: 720,
        mx: 'auto',
        overflow: 'hidden',
        position: 'relative',
      }}
    >
      <GlobalStyles styles={printRules} />
      <Box
        component="div"
        sx={{
          display: 'flex',
          flexWrap: 'wrap',
          justifyContent: 'space-between',
          alignItems: 'flex-start',
          gap: 2,
          p: { xs: 2, sm: 3 },
          bgcolor: 'primary.lighter',
          borderBottom: 1,
          borderColor: 'divider',
        }}
      >
        <Box sx={{ minWidth: 0 }}>
          <Box
            component="img"
            src={logo}
            alt={receipt.shop}
            sx={{ height: { xs: 28, sm: 36 }, width: 'auto', maxWidth: '100%', display: 'block' }}
          />
          <Typography variant="body2" sx={{ mt: 1, color: 'text.primary' }}>
            {receipt.branch}
          </Typography>
        </Box>
        <Box sx={{ textAlign: { xs: 'left', sm: 'right' }, minWidth: 0 }}>
          <Typography variant="h2" component={titleAs} sx={{ color: 'primary.main', m: 0 }}>
            {title}
          </Typography>
          <Typography variant="subtitle1" component="p" sx={{ overflowWrap: 'anywhere' }}>
            {receipt.number}
          </Typography>
          <Typography variant="body2" sx={{ color: 'text.primary' }}>
            {formatAccra(receipt.issuedAt)}
          </Typography>
        </Box>
      </Box>

      <Box sx={{ p: { xs: 2, sm: 3 }, display: 'flex', flexDirection: 'column', gap: 3 }}>
        <Box
          component="dl"
          sx={{
            m: 0,
            display: 'grid',
            gap: 2,
            gridTemplateColumns: { xs: '1fr', sm: 'repeat(2, minmax(0, 1fr))' },
          }}
        >
          <Box>
            <Label>Served by</Label>
            <Typography component="dd" variant="subtitle1" sx={{ m: 0, overflowWrap: 'anywhere' }}>
              {receipt.staff || receipt.staffName
                ? servedBy(receipt.staff, receipt.staffName)
                : 'Not recorded'}
            </Typography>
          </Box>
          <Box>
            <Label>Customer</Label>
            {receipt.customer ? (
              <Typography
                component="dd"
                variant="subtitle1"
                sx={{ m: 0, overflowWrap: 'anywhere' }}
              >
                {receipt.customer.name}
                {/* The public page shows the name only, whatever the snapshot carries. */}
                {!publicToken && receipt.customer.phone && (
                  <Typography
                    component="span"
                    variant="body2"
                    sx={{ display: 'block', color: 'text.secondary' }}
                  >
                    {receipt.customer.phone}
                  </Typography>
                )}
                {!publicToken && receipt.customer.email && (
                  <Typography
                    component="span"
                    variant="body2"
                    sx={{ display: 'block', color: 'text.secondary' }}
                  >
                    {receipt.customer.email}
                  </Typography>
                )}
              </Typography>
            ) : (
              <Typography component="dd" variant="subtitle1" sx={{ m: 0 }}>
                Not recorded
              </Typography>
            )}
          </Box>
          <Box>
            <Label>Sale</Label>
            <Typography component="dd" variant="subtitle1" sx={{ m: 0 }}>
              {receipt.saleReference}
              <Typography
                component="span"
                variant="body2"
                sx={{ display: 'block', color: 'text.secondary' }}
              >
                {formatAccra(receipt.soldAt)}
              </Typography>
            </Typography>
          </Box>
          <Box>
            <Label>Payment</Label>
            <Typography component="dd" variant="subtitle1" sx={{ m: 0 }}>
              {receipt.paymentMethod ? paymentLabel(receipt.paymentMethod) : 'Not recorded'}
            </Typography>
          </Box>
        </Box>

        {credit && receipt.originalReceipt && (
          <Typography variant="body2" sx={{ m: 0 }}>
            Credit for receipt {receipt.originalReceipt}.
          </Typography>
        )}

        <Box
          component="table"
          aria-label={`Items on ${title.toLowerCase()} ${receipt.number}`}
          sx={{ width: '100%', borderCollapse: 'collapse' }}
        >
          <Box
            component="thead"
            sx={{
              // Phones read each line as a stacked row, so the column heads are kept for screen readers only.
              position: { xs: 'absolute', sm: 'static' },
              width: { xs: 1, sm: 'auto' },
              height: { xs: 1, sm: 'auto' },
              overflow: { xs: 'hidden', sm: 'visible' },
              clip: { xs: 'rect(0 0 0 0)', sm: 'auto' },
            }}
          >
            <Box component="tr">
              {['Item', 'Qty', 'Unit price', 'Line total'].map((h, i) => (
                <Box
                  component="th"
                  scope="col"
                  key={h}
                  sx={{
                    textAlign: i === 0 ? 'left' : 'right',
                    py: 1,
                    px: 1,
                    typography: 'caption',
                    textTransform: 'uppercase',
                    letterSpacing: '0.06em',
                    color: 'text.secondary',
                    borderBottom: 2,
                    borderColor: 'primary.main',
                  }}
                >
                  {h}
                </Box>
              ))}
            </Box>
          </Box>
          <tbody>
            {receipt.lines.map((l, i) => (
              <Box
                component="tr"
                key={`${l.sku}-${i}`}
                sx={{
                  display: { xs: 'grid', sm: 'table-row' },
                  gridTemplateColumns: { xs: 'auto 1fr auto' },
                  columnGap: 2,
                  borderBottom: 1,
                  borderColor: 'divider',
                  py: { xs: 1, sm: 0 },
                }}
              >
                <Box
                  component="td"
                  sx={{ gridColumn: { xs: '1 / -1' }, px: { sm: 1 }, py: { sm: 1.5 }, minWidth: 0 }}
                >
                  <Typography variant="subtitle1" component="p" sx={{ overflowWrap: 'anywhere' }}>
                    {l.item_name}
                  </Typography>
                  <Typography
                    variant="caption"
                    sx={{ color: 'text.secondary', display: 'block', overflowWrap: 'anywhere' }}
                  >
                    {[l.sku, l.category, ...l.attributes].filter(Boolean).join(' · ')}
                  </Typography>
                </Box>
                <Box
                  component="td"
                  sx={{
                    textAlign: { xs: 'left', sm: 'right' },
                    px: { sm: 1 },
                    py: { xs: 0.5, sm: 1.5 },
                    '&::after': { content: { xs: '"\\00a0×\\00a0"', sm: 'none' } },
                  }}
                >
                  {l.quantity}
                </Box>
                <Box
                  component="td"
                  sx={{
                    textAlign: { xs: 'left', sm: 'right' },
                    px: { sm: 1 },
                    py: { xs: 0.5, sm: 1.5 },
                    whiteSpace: 'nowrap',
                  }}
                >
                  {ghs(l.unit_price)}
                </Box>
                <Box
                  component="td"
                  sx={{
                    textAlign: 'right',
                    px: { sm: 1 },
                    py: { xs: 0.5, sm: 1.5 },
                    whiteSpace: 'nowrap',
                    typography: 'subtitle1',
                  }}
                >
                  {ghs(l.line_total)}
                </Box>
              </Box>
            ))}
          </tbody>
        </Box>

        <Box
          aria-label="Total"
          role="group"
          sx={{
            ml: { sm: 'auto' },
            width: { xs: '100%', sm: 'min(100%, 320px)' },
            bgcolor: 'primary.main',
            color: 'primary.contrastText',
            borderRadius: 1,
            px: 2,
            py: 1.5,
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'baseline',
            gap: 2,
          }}
        >
          <Typography variant="h4" component="span" sx={{ color: 'inherit' }}>
            {credit ? 'Total credited' : 'Total'}
          </Typography>
          <Typography variant="h3" component="span" sx={{ color: 'inherit', whiteSpace: 'nowrap' }}>
            {ghs(receipt.total)}
          </Typography>
        </Box>

        <Typography variant="caption" sx={{ color: 'text.secondary', textAlign: 'center' }}>
          Thank you for shopping with {receipt.shop}.
        </Typography>

        <Box data-no-print sx={{ display: 'flex', flexWrap: 'wrap', gap: 1 }}>
          {publicToken && (
            <ReceiptDownload
              number={receipt.number}
              publicToken={publicToken}
              label={`Download ${title.toLowerCase()} ${receipt.number} (PDF)`}
            />
          )}
          {canDownload && !publicToken && (
            <ReceiptDownload
              number={receipt.number}
              label={`Download ${title.toLowerCase()} ${receipt.number} (PDF)`}
            />
          )}
          <Button variant="secondary" icon={Printer} onClick={() => window.print()}>
            Print {title.toLowerCase()} {receipt.number}
          </Button>
        </Box>
        {canShare && !publicToken && (
          <ReceiptShare number={receipt.number} customerEmail={customerEmail} />
        )}
      </Box>
    </Box>
  );
}
