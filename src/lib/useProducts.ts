import { useQuery } from '@tanstack/react-query';
import { supabase } from './supabase';
import type { ParsedItem } from './items';
import type { ProductKind } from './products';
import type { Product } from './types';

const PAGE = 1000; // Supabase returns at most 1000 rows per request

async function fetchProducts(businessId: string): Promise<Product[]> {
  const all: Product[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await supabase.from('products').select('*').eq('business_id', businessId)
      .order('product_name').order('id').range(from, from + PAGE - 1);
    if (error) throw new Error(productError(error));
    all.push(...(data as Product[]));
    if (data.length < PAGE) return all;
  }
}

/** The whole catalog of a business (active and inactive), kept in memory so suggestions appear while typing. */
export function useProducts(businessId: string) {
  return useQuery({ queryKey: ['products', businessId], enabled: !!businessId, staleTime: 5 * 60_000, queryFn: () => fetchProducts(businessId) });
}

/**
 * Adds the items of a saved purchase or quotation to the catalog. The record is already saved at this point,
 * so a problem here is ignored on purpose: it must never look as if the purchase or quotation failed.
 */
export async function rememberProducts(businessId: string, items: ParsedItem[], kind: ProductKind): Promise<void> {
  try {
    await supabase.rpc('upsert_products', {
      p_business: businessId, p_kind: kind, p_items: items.map(({ product_name, unit_price }) => ({ product_name, unit_price })),
    });
  } catch { /* see above */ }
}

/** Turns database errors into plain messages. */
export function productError(e: { code?: string; message: string }): string {
  if (e.code === 'PGRST205' || e.code === '42P01') return 'The database needs an update first. Run supabase/migrations/006_products.sql in the Supabase SQL Editor.';
  if (e.code === '23505' && /^Barcode .* is already on /.test(e.message)) return `${e.message}.`;
  if (e.code === '23505' && /barcode/.test(e.message)) return 'This barcode is already on another product.';
  if (e.code === '23505') return 'A product with this name already exists. If you cannot see it, look under Inactive.';
  if (/column .*(barcode|alt_barcodes|warranty_months|track_serials)/i.test(e.message) || e.code === 'PGRST204') return 'Barcodes and warranty need a database update. Run supabase/migrations/012_barcodes_serials.sql in the Supabase SQL Editor.';
  return e.message;
}
