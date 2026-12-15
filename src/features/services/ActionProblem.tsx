import Box from '@mui/material/Box';
import { useQueryClient } from '@tanstack/react-query';
import { ApiError } from '../../api';
import { ApiProblem } from '../../components/ApiProblem';
import { Button } from '../../components/ui';
import { jobKey } from './useJobAction';

/** The API's answer to a refused action, in words. A stale job version also offers a reload, since the answer says to reload. */
export function ActionProblem({
  error,
  at,
  jobId,
}: {
  error: unknown;
  at?: number;
  jobId: number;
}) {
  const qc = useQueryClient();
  if (!error) return null;
  const stale = error instanceof ApiError && error.code === 'version_conflict';
  return (
    <Box sx={{ display: 'grid', gap: 1, justifyItems: 'start' }}>
      <ApiProblem error={error} at={at} />
      {stale && (
        <Button
          variant="secondary"
          onClick={() => void qc.invalidateQueries({ queryKey: jobKey(jobId) })}
        >
          Reload the job
        </Button>
      )}
    </Box>
  );
}

/** The inline message the API gave for one field, if any. */
export const fieldError = (error: unknown, field: string): string | undefined =>
  error instanceof ApiError ? error.errors.find((e) => e.field === field)?.message : undefined;
