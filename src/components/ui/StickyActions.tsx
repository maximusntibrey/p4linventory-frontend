import type { ReactNode } from 'react';
import Box from '@mui/material/Box';

/**
 * The action row of a step or form. On a phone it sticks to the bottom of the screen so the next action stays in
 * thumb reach while the page scrolls; from tablet width it is an ordinary row. `summary` (for example a running
 * total) sits beside the buttons.
 */
export function StickyActions({ children, summary }: { children: ReactNode; summary?: ReactNode }) {
  return (
    <Box
      sx={{
        display: 'flex',
        flexWrap: 'wrap',
        alignItems: 'center',
        gap: 1,
        position: { xs: 'sticky', sm: 'static' },
        bottom: 0,
        zIndex: 2,
        bgcolor: { xs: 'background.paper', sm: 'transparent' },
        borderTop: { xs: 1, sm: 0 },
        borderColor: 'divider',
        mx: { xs: -2, sm: 0 },
        px: { xs: 2, sm: 0 },
        py: { xs: 1.5, sm: 0 },
        '& > .MuiButton-root': { flex: { xs: '1 1 auto', sm: '0 0 auto' } },
      }}
    >
      {summary}
      {children}
    </Box>
  );
}
