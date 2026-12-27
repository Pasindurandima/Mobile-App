import { useMutation } from '@tanstack/react-query';
import { useToast } from '../components/toast';
import { useBusiness } from '../context/BusinessContext';
import { showAlert } from './alert';
import { useBranding, usePartnerLogos } from './branding';
import { sharePdf } from './pdf';
import type { Branding } from './quotationHtml';
import type { Business } from './types';

/** "Share as PDF" for quotations and invoices. `build` makes the page in the design of the business. */
export function useSharePdf({ build, onShared }: {
  build: (business: Business, design: Branding) => { html: string; name: string }; onShared: () => void;
}) {
  const toast = useToast();
  const { business } = useBusiness();
  const branding = useBranding(business?.id ?? '');
  const partners = usePartnerLogos(business?.id ?? '');
  return useMutation({
    mutationFn: async () => {
      if (!business) throw new Error('Still loading. Please try again.');
      const design = branding.data ?? (await branding.refetch()).data;
      if (!design) throw new Error('Could not load your logo and design. Check your internet connection and try again.');
      // The PDF is still made without the partner logos if they cannot be loaded.
      const logos = partners.data ?? (await partners.refetch()).data ?? [];
      const { html, name } = build(business, { ...design, partners: logos });
      return sharePdf(html, name);
    },
    onSuccess: (result) => {
      if (result === 'retry') toast.show('The PDF is ready. Tap "Share as PDF" again to send it.', 'info');
      else if (result === 'shared') onShared();
    },
    onError: (e: Error) => showAlert('Could not create PDF', e.message),
  });
}
