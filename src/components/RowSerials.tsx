import React from 'react';
import { Pressable, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { ItemDraft } from '../lib/items';
import { addSerial, barcodesOf, removeSerial, serialGap } from '../lib/scan';
import { supabase } from '../lib/supabase';
import type { Product } from '../lib/types';
import { colors, radii } from '../theme';
import { Scanner, useScanner } from './Scanner';
import { Button, Muted, T } from './ui';

/** Serial numbers of one product row: scan them, see them as chips, remove a wrong one. */
export function RowSerials({ item, product, kind, businessId, docId, onChange, refuse }: {
  item: ItemDraft; product: Product | undefined; kind: 'sale' | 'purchase'; businessId: string; docId: string | null;
  /** Codes that are not serials of this row: a product barcode, or a serial on another row. */
  refuse?: (code: string) => { message: string; detail?: string } | null;
  onChange: (item: ItemDraft) => void;
}) {
  const scanner = useScanner();
  // Keep the newest row value while scanning several codes in a row.
  const latest = React.useRef(item);
  latest.current = item;
  const serials = item.serials ?? [];
  const needed = !!product?.track_serials;
  if (!needed && !serials.length) return null;
  const gap = serialGap(item, needed);

  async function onCode(code: string) {
    if (product && barcodesOf(product).includes(code)) return { tone: 'error' as const, message: 'That is the product barcode', detail: 'Scan the serial number (S/N) label instead.' };
    const refused = refuse?.(code);
    if (refused) return { tone: 'error' as const, ...refused };
    const next = addSerial(latest.current, code);
    if (!next) return { tone: 'error' as const, message: `${code} is already in this list` };
    // Ask the database whether this serial was sold or received before.
    const { data } = await supabase.rpc('check_serials', {
      p_business: businessId, p_kind: kind, p_doc: docId, p_items: [{ product_name: item.name.trim(), serials: [code] }],
    });
    const problem = Array.isArray(data) ? (data as { reason: string }[])[0] : undefined;
    if (problem) return { tone: 'error' as const, message: `${code}: ${problem.reason}`, detail: 'Not added. Check the unit.' };
    latest.current = next;
    onChange(next);
    return { tone: 'ok' as const, message: code, detail: `${next.serials!.length} serial${next.serials!.length === 1 ? '' : 's'} for ${item.name.trim() || 'this product'}` };
  }

  return (
    <View style={{ marginTop: 4, marginBottom: 10, padding: 12, borderRadius: radii.md, backgroundColor: colors.surfaceAlt }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        <T v="smallStrong">Serial numbers{product?.warranty_months ? ` · ${product.warranty_months} months warranty` : ''}</T>
        <Button title="Scan" icon="scan-outline" kind="secondary" compact onPress={scanner.open} disabled={!item.name.trim()}
          accessibilityLabel={`Scan serial numbers for ${item.name.trim() || 'this product'}`} style={{ marginTop: 0, marginBottom: 0 }} />
      </View>
      {serials.length ? (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 8 }}>
          {serials.map((s) => (
            <View key={s} style={{ flexDirection: 'row', alignItems: 'center', backgroundColor: colors.card, borderRadius: radii.pill, borderWidth: 1, borderColor: colors.border, paddingLeft: 10 }}>
              <T v="small">{s}</T>
              <Pressable onPress={() => onChange(removeSerial(item, s))} accessibilityRole="button" accessibilityLabel={`Remove serial ${s}`} hitSlop={8}
                style={{ width: 30, height: 30, alignItems: 'center', justifyContent: 'center' }}>
                <Ionicons name="close" size={15} color={colors.muted} />
              </Pressable>
            </View>
          ))}
        </View>
      ) : <Muted style={{ marginTop: 4 }}>{item.name.trim() ? 'Scan the S/N label on each unit.' : 'Choose the product first.'}</Muted>}
      {gap ? <T v="small" color={colors.warn} style={{ marginTop: 6 }}>{gap}. You can still save.</T> : null}
      <Scanner visible={scanner.visible} onClose={scanner.close} continuous title={`Serials: ${item.name.trim()}`}
        hint="Scan the serial number (S/N) of each unit" manualLabel="Type a serial number" onCode={onCode} />
    </View>
  );
}
