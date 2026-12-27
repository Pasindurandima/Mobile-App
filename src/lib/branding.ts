import { useQuery } from '@tanstack/react-query';
import { supabase } from './supabase';
import { parseQuoteSettings, QuoteSettings } from './quoteSettings';
import type { Branding } from './quotationHtml';
import { partnerError, PartnerLogo } from './partners';

/** `available` is false until migration 005 has been run. Quotations then use the standard design. */
export interface LoadedBranding extends Branding { available: boolean }

const isMissingTable = (code?: string) => code === 'PGRST205' || code === '42P01';

async function fetchBranding(businessId: string): Promise<LoadedBranding> {
  const { data, error } = await supabase.from('business_branding').select('logo, quotation_settings').eq('business_id', businessId).maybeSingle();
  if (error && !isMissingTable(error.code)) throw new Error(error.message);
  return { logo: (data?.logo as string | null | undefined) ?? null, settings: parseQuoteSettings(data?.quotation_settings), available: !error };
}

/** Logo and quotation design of a business. */
export function useBranding(businessId: string) {
  return useQuery({ queryKey: ['branding', businessId], enabled: !!businessId, queryFn: () => fetchBranding(businessId) });
}

/** Saves only the parts that are given. Owners and admins only (checked by the database). */
export async function saveBranding(businessId: string, change: { logo?: string | null; quotation_settings?: QuoteSettings }): Promise<void> {
  const { error } = await supabase.from('business_branding').upsert({ business_id: businessId, ...change });
  if (error) throw new Error(isMissingTable(error.code) ? 'The database needs an update first. Run supabase/migrations/005_branding.sql in the Supabase SQL Editor.' : error.message);
}

/** Partner brand logos, in their order. Empty until migration 014 has been run. Loaded only where needed (PDFs and settings). */
export function usePartnerLogos(businessId: string) {
  return useQuery({
    queryKey: ['partner-logos', businessId], enabled: !!businessId,
    queryFn: async (): Promise<PartnerLogo[]> => {
      const { data, error } = await supabase.from('partner_logos').select('*').eq('business_id', businessId).order('position').order('created_at');
      if (error) { if (isMissingTable(error.code)) return []; throw new Error(partnerError(error.message)); }
      return data as PartnerLogo[];
    },
  });
}
