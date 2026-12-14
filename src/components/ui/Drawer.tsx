import { useId } from 'react';
import type { ReactNode } from 'react';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import MuiDrawer from '@mui/material/Drawer';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';

/** A sheet for filters, actions and rows per page: full screen on a phone (title and Close stay in view), a bottom sheet from tablet width. MUI handles the focus trap, Escape and focus return. */
export function Drawer({
  open,
  onClose,
  title,
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
}) {
  const id = useId();
  return (
    <MuiDrawer
      anchor="bottom"
      open={open}
      onClose={onClose}
      transitionDuration={0}
      slotProps={{
        paper: {
          'aria-labelledby': id,
          role: 'dialog',
          sx: {
            borderTopLeftRadius: { xs: 0, sm: 12 },
            borderTopRightRadius: { xs: 0, sm: 12 },
            height: { xs: '100dvh', sm: 'auto' },
            maxHeight: { xs: '100dvh', sm: '85vh' },
            bgcolor: 'background.paper',
            color: 'text.primary',
          },
        },
      }}
    >
      <Stack sx={{ p: 2, gap: 2 }}>
        <Box
          sx={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 2,
            position: 'sticky',
            top: 0,
            zIndex: 1,
            bgcolor: 'background.paper',
            py: 1,
            my: -1,
          }}
        >
          <Typography id={id} variant="h4" component="h2">
            {title}
          </Typography>
          <Button variant="outlined" color="secondary" onClick={onClose}>
            Close
          </Button>
        </Box>
        {children}
      </Stack>
    </MuiDrawer>
  );
}
