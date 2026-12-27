import { useQuery } from '@tanstack/react-query';
import type { ProductStock } from './inventory';
import { supabase } from './supabase';

const PAGE = 1000; // Supabase returns at most 1000 rows per request

/** Stock of every product of the business. Fails quietly to an error until migration 009 has been run. */
export function useStock(businessId: string) {
  return useQuery({
    queryKey: ['stock', businessId], enabled: !!businessId,
    queryFn: async () => {
      const all: ProductStock[] = [];
      for (let from = 0; ; from += PAGE) {
        const { data, error } = await supabase.from('product_stock').select('*').eq('business_id', businessId).order('product_name').order('product_id').range(from, from + PAGE - 1);
        if (error) throw new Error(error.message);
        all.push(...(data as ProductStock[]));
        if (data.length < PAGE) return all;
      }
    },
  });
}
