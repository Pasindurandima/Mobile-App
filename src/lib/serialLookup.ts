import { supabase } from './supabase';
import type { SerialDetail } from './types';

/** "%" and "_" are wildcards in ilike; a serial that contains them must match them as plain characters. */
const literal = (s: string) => s.replace(/[\\%_]/g, (c) => `\\${c}`);

export const serialError = (message: string) =>
  /could not find the (table|relation|function).*serial/i.test(message) ? 'Serial numbers need a database update. Run supabase/migrations/012_barcodes_serials.sql in the Supabase SQL Editor.' : message;

/** Exact serial (letter case ignored) first; with `partial`, also serials that contain the text. */
export async function findSerials(businessId: string, text: string, partial = false): Promise<SerialDetail[]> {
  const q = text.trim();
  if (!q) return [];
  const { data, error } = await supabase.from('serial_details').select('*').eq('business_id', businessId)
    .ilike('serial', partial ? `%${literal(q)}%` : literal(q)).order('created_at', { ascending: false }).limit(50);
  if (error) throw new Error(serialError(error.message));
  return data as SerialDetail[];
}
