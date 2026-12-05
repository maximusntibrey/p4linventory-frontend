import { EmptyState, PageHeader } from '../components/ui';
import Box from '@mui/material/Box';
import { Construction } from 'components/icons';
import { FirstRun, useFirstRun } from '../components/FirstRun';

/**
 * Stand-in for a screen that a later step builds. The route and its permission check are real.
 * On a system with no category yet it shows the first-run prompt instead of "not built yet".
 */
export function ComingSoon({ title }: { title: string }) {
  const firstRun = useFirstRun();
  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
      <PageHeader title={title} />
      {firstRun ? (
        <FirstRun />
      ) : (
        <EmptyState
          icon={Construction}
          title="Not built yet"
          description="This screen is not built yet."
        />
      )}
    </Box>
  );
}
