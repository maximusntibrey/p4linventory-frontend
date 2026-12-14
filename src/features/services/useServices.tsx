import type { ReactNode } from 'react';
import Box from '@mui/material/Box';
import { useQuery } from '@tanstack/react-query';
import { api, ApiError } from '../../api';
import { useCurrentMe } from '../../auth/guards';
import { describeError } from '../../components/ErrorSummary';
import { Button } from '../../components/ui';
import { Forbidden } from '../../pages/Forbidden';
import { NotFound } from '../../pages/NotFound';

export const servicesSettingsKey = ['services', 'settings'] as const;

/**
 * The Services settings, read from the API; `enabled` is the SERVICES_ENABLED flag. Only asked for a user who holds
 * services.view (the API answers 403 to everyone else). Off or unknown means the module is hidden.
 */
export function useServicesSettings(allowed: boolean) {
  return useQuery({
    enabled: allowed,
    queryKey: servicesSettingsKey,
    retry: false,
    staleTime: 60_000,
    queryFn: () => api('get', '/api/v1/service-settings/'),
  });
}

/** True only when the API says the module is switched on. */
export function useServicesEnabled(allowed: boolean) {
  return useServicesSettings(allowed).data?.enabled === true;
}

/**
 * Route guard for the /services area. Flag off: the same not-found page as any address that does not exist. Flag on:
 * services.view (and `permission` for a screen that changes things) must be in /me's permission list, never a role name.
 */
export function ServicesRoute({
  permission = 'services.view',
  children,
}: {
  permission?: 'services.view' | 'services.manage';
  children: ReactNode;
}) {
  const have = useCurrentMe().permissions;
  const settings = useServicesSettings(have.includes('services.view'));
  if (!have.includes('services.view')) return <Forbidden />;
  if (settings.isPending)
    return (
      <Box component="p" role="status" sx={{ p: 2, color: 'text.secondary' }}>
        Loading…
      </Box>
    );
  // A server that does not know the module answers 404: it is off.
  if (settings.error instanceof ApiError && settings.error.kind === 'not_found')
    return <NotFound />;
  if (settings.isError)
    return (
      <Box role="alert" sx={{ display: 'grid', gap: 1.5, justifyItems: 'start', p: 2 }}>
        <Box component="p" sx={{ m: 0, typography: 'subtitle1', color: 'error.main' }}>
          {describeError(settings.error).title}
        </Box>
        <Button onClick={() => void settings.refetch()}>Try again</Button>
      </Box>
    );
  if (!settings.data.enabled) return <NotFound />;
  if (!have.includes(permission)) return <Forbidden />;
  return children;
}
