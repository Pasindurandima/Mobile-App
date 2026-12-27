import type { ItemDraft } from './items';
import { barcodePayload, serialPayload } from './scan';
import { supabase } from './supabase';

const missing = (m: string) => /could not find the function/i.test(m);
const NEEDS_UPDATE = 'Serial numbers need a database update. Run supabase/migrations/012_barcodes_serials.sql in the Supabase SQL Editor.';

/** Before saving: a plain message listing serials that are sold or received elsewhere, or null when all is well. */
export async function serialProblems(businessId: string, kind: 'sale' | 'purchase', docId: string | null, items: ItemDraft[]): Promise<string | null> {
  const payload = serialPayload(items);
  if (!payload.length) return null;
  const { data, error } = await supabase.rpc('check_serials', { p_business: businessId, p_kind: kind, p_doc: docId, p_items: payload });
  if (error) return missing(error.message) ? NEEDS_UPDATE : error.message;
  const list = (data ?? []) as { serial: string; product_name: string; reason: string }[];
  return list.length ? list.map((p) => `${p.serial} (${p.product_name}): ${p.reason}`).join('\n') : null;
}

/**
 * After saving: puts the rows' serials on the record, replacing what it had before.
 * When editing a record, it is called even with no serials, so removed ones are let go.
 */
export async function saveSerials(businessId: string, kind: 'invoice' | 'order' | 'purchase', docId: string, items: ItemDraft[], editing: boolean): Promise<void> {
  const payload = serialPayload(items);
  if (!payload.length && !editing) return;
  const { error } = await supabase.rpc('assign_serials', { p_business: businessId, p_kind: kind, p_doc: docId, p_items: payload });
  if (error && !(missing(error.message) && !payload.length)) throw new Error(missing(error.message) ? NEEDS_UPDATE : error.message);
}

/** After saving: barcodes scanned for products that had none. A problem here never stops the save. */
export async function saveBarcodes(businessId: string, items: ItemDraft[]): Promise<void> {
  const payload = barcodePayload(items);
  if (!payload.length) return;
  try { await supabase.rpc('set_product_barcodes', { p_business: businessId, p_items: payload }); } catch { /* optional */ }
}

/** Serials already on a record, to show when it is opened for editing. Empty when serials are not set up. */
export async function loadSerials(column: 'invoice_id' | 'order_id' | 'purchase_id', docId: string): Promise<Map<string, string[]>> {
  const { data, error } = await supabase.from('serial_numbers').select('serial, products(product_name)').eq(column, docId).order('created_at');
  const map = new Map<string, string[]>();
  if (error) return map;
  for (const r of (data ?? []) as unknown as { serial: string; products: { product_name: string } | null }[]) {
    const key = (r.products?.product_name ?? '').trim().toLowerCase();
    map.set(key, [...(map.get(key) ?? []), r.serial]);
  }
  return map;
}

/** Puts loaded serials on the first row of each product. */
export function withLoadedSerials(items: ItemDraft[], serials: Map<string, string[]>): ItemDraft[] {
  const used = new Set<string>();
  return items.map((i) => {
    const key = i.name.trim().toLowerCase();
    if (used.has(key) || !serials.has(key)) return i;
    used.add(key);
    return { ...i, serials: serials.get(key) };
  });
}
