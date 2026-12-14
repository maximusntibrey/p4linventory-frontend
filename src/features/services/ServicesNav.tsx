import Box from '@mui/material/Box';
import { Link, useLocation } from 'react-router-dom';
import { useCurrentMe } from '../../auth/guards';
import { SERVICES_CUSTOMERS_PATH, SERVICES_NEW_JOB_PATH, SERVICES_PATH } from './labels';

/** The sections of the Services area, as plain links above each screen. New job shows only to a holder of services.manage. */
export function ServicesNav() {
  const here = useLocation().pathname;
  const canManage = useCurrentMe().permissions.includes('services.manage');
  const links = [
    { to: SERVICES_PATH, label: 'Overview' },
    { to: SERVICES_CUSTOMERS_PATH, label: 'Customers' },
    ...(canManage ? [{ to: SERVICES_NEW_JOB_PATH, label: 'New job' }] : []),
  ];
  return (
    <Box
      component="nav"
      aria-label="Services sections"
      sx={{ display: 'flex', flexWrap: 'wrap', gap: 1 }}
    >
      {links.map((l) => {
        const current = here === l.to;
        return (
          <Box
            key={l.to}
            component={Link}
            to={l.to}
            aria-current={current ? 'page' : undefined}
            sx={{
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              minHeight: 44,
              minWidth: 44,
              px: 2,
              borderRadius: 1,
              border: 1,
              borderColor: current ? 'primary.main' : 'divider',
              bgcolor: current ? 'primary.main' : 'transparent',
              color: current ? 'primary.contrastText' : 'text.primary',
              fontWeight: current ? 700 : 500,
              textDecoration: 'none',
              '&:focus-visible': {
                outline: '3px solid',
                outlineColor: 'primary.light',
                outlineOffset: 2,
              },
            }}
          >
            {l.label}
          </Box>
        );
      })}
    </Box>
  );
}
