import Box from '@mui/material/Box';

/**
 * A polite screen-reader announcement that stays in the page, so a change that keeps focus where it is
 * (for example moving a row) is still spoken. Visually hidden; set `message` to announce.
 */
export function LiveRegion({ message }: { message?: string }) {
  return (
    <Box
      role="status"
      aria-live="polite"
      aria-atomic="true"
      sx={{
        position: 'absolute',
        width: 1,
        height: 1,
        overflow: 'hidden',
        clip: 'rect(0 0 0 0)',
        whiteSpace: 'nowrap',
      }}
    >
      {message}
    </Box>
  );
}
