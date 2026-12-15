import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useIdempotencyKey, useSingleFlight } from '../../api/idempotency';

/** Every job screen section reads under this key, so one write refreshes the job, its sections and the list. */
export const jobKey = (id: number) => ['services', 'job', id] as const;

/**
 * One state-changing call on a job: one Idempotency-Key per action (a retry of the same body resends it), one request
 * at a time, and every section of the job reloads afterwards. The server decides; its refusal comes back as `error`.
 */
export function useJobAction<B, R>(
  jobId: number,
  run: (body: B, idempotencyKey: string) => Promise<R>,
  onDone?: (result: R) => void,
) {
  const keys = useIdempotencyKey();
  const flight = useSingleFlight();
  const qc = useQueryClient();
  const mutation = useMutation({
    mutationFn: (body: B) => run(body, keys.forAction(JSON.stringify(body ?? null))),
    onSuccess: async (result) => {
      keys.done();
      await Promise.all([
        qc.invalidateQueries({ queryKey: jobKey(jobId) }),
        qc.invalidateQueries({ queryKey: ['services', 'jobs'] }),
      ]);
      onDone?.(result);
    },
    onSettled: () => flight.end(),
  });
  return {
    mutation,
    error: mutation.error,
    at: mutation.submittedAt,
    pending: mutation.isPending,
    submit: (body: B) => {
      if (flight.start()) mutation.mutate(body);
    },
    reset: () => mutation.reset(),
  };
}
