import { useMutation } from '@tanstack/react-query';
import { apiFile, apiReceiptPdf } from '../../api/client';
import { ApiProblem } from '../../components/ApiProblem';
import { Download } from 'components/icons';
import { Button } from '../../components/ui';

/** Save the receipt (or credit note) PDF. The file is drawn by the server from the frozen receipt; nothing is rebuilt here. */
export function ReceiptDownload({
  number,
  label,
  variant = 'secondary',
  publicToken,
}: {
  number: string;
  /** The public page downloads through its share token, with no login. */
  publicToken?: string;
  label?: string;
  variant?: 'primary' | 'secondary';
}) {
  const download = useMutation({
    mutationFn: async () =>
      publicToken
        ? (
            await apiFile(
              `/api/v1/public/receipts/${encodeURIComponent(publicToken)}/pdf/`,
              `${number}.pdf`,
            )
          ).blob
        : apiReceiptPdf(number),
    onSuccess: (blob) => {
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${number}.pdf`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    },
  });
  return (
    <>
      <Button
        variant={variant}
        icon={Download}
        disabled={download.isPending}
        onClick={() => download.mutate()}
      >
        {download.isPending ? 'Preparing…' : (label ?? `Download ${number} (PDF)`)}
      </Button>
      <ApiProblem error={download.error} at={download.submittedAt} />
    </>
  );
}
