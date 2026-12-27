import React, { useRef, useState } from 'react';
import { Pressable, TextInput, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useRouter } from 'expo-router';
import { useQueryClient } from '@tanstack/react-query';
import { supabase } from '../../src/lib/supabase';
import { useBusiness } from '../../src/context/BusinessContext';
import { showAlert } from '../../src/lib/alert';
import { confirmAction } from '../../src/lib/confirm';
import { todayISO } from '../../src/lib/dates';
import { formatQty, inventoryError } from '../../src/lib/inventory';
import { productByBarcode } from '../../src/lib/scan';
import { canWrite } from '../../src/lib/types';
import { useProducts } from '../../src/lib/useProducts';
import { useStock } from '../../src/lib/useStock';
import { PageHero, SectionCard } from '../../src/components/heroes';
import { Scanner, useScanner } from '../../src/components/Scanner';
import { useToast } from '../../src/components/toast';
import { Button, Card, Empty, Muted, Row, Screen, T } from '../../src/components/ui';
import { colors, fonts, radii } from '../../src/theme';

/** Count the shelf by scanning: each scan adds one. Then save the counts as the stock. */
export default function StockCount() {
  const router = useRouter();
  const qc = useQueryClient();
  const toast = useToast();
  const { business, role } = useBusiness();
  const bid = business?.id ?? '';
  const products = useProducts(bid).data ?? [];
  const stock = useStock(bid).data ?? [];
  const scanner = useScanner();
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [order, setOrder] = useState<string[]>([]);
  const [unknown, setUnknown] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  const latest = useRef(counts);
  latest.current = counts;

  function onCode(code: string) {
    const p = productByBarcode(products, code);
    if (!p) {
      setUnknown((u) => (u.includes(code) ? u : [...u, code]));
      return { tone: 'unknown' as const, message: 'Not in your products', detail: `${code}. Add this barcode to a product, then scan again.` };
    }
    const n = (latest.current[p.id] ?? 0) + 1;
    latest.current = { ...latest.current, [p.id]: n };
    setCounts(latest.current);
    setOrder((o) => (o.includes(p.id) ? o : [p.id, ...o]));
    return { tone: 'ok' as const, message: p.product_name, detail: `Counted ${n}` };
  }
  const set = (id: string, n: number) => { latest.current = { ...latest.current, [id]: Math.max(0, n) }; setCounts(latest.current); };

  async function save() {
    setSaving(true);
    let done = 0;
    try {
      for (const id of order) {
        const { error } = await supabase.rpc('adjust_stock', { p_product: id, p_mode: 'count', p_quantity: counts[id] ?? 0, p_reason: 'count', p_note: 'Scanned count', p_date: todayISO() });
        if (error) throw new Error(inventoryError(error.message));
        done++;
      }
      toast.show(`${done} product${done === 1 ? '' : 's'} counted`);
      await qc.invalidateQueries();
      router.back();
    } catch (e) {
      showAlert('Could not save all counts', `${done} saved. ${(e as Error).message}`);
    } finally {
      setSaving(false);
    }
  }

  if (!canWrite(role)) return <Screen><Empty icon="lock-closed-outline" title="View only" text="Your role cannot change stock." /></Screen>;
  const withBarcode = products.filter((p) => p.barcode).length;
  return (
    <Screen hero={<PageHero icon="scan-outline" title="Count by scanning" text="Scan every item on the shelf. Each scan adds one." />}>
      <Button title={order.length ? 'Scan more' : 'Start scanning'} icon="scan-outline" kind="accent" onPress={scanner.open} style={{ minHeight: 54, borderRadius: radii.lg }} />
      <Scanner visible={scanner.visible} onClose={scanner.close} continuous title="Stock count" hint="Scan each item once. The same barcode again adds one more." manualLabel="Type a barcode" onCode={onCode} />
      {!withBarcode ? <Muted style={{ textAlign: 'center', marginBottom: 12 }}>None of your products has a barcode yet. Add them in More &gt; Products, or scan items on a purchase.</Muted> : null}

      {order.length ? (
        <SectionCard icon="layers-outline" title="Counted" text="Check the numbers, then save">
          {order.map((id, i) => {
            const p = products.find((x) => x.id === id);
            const now = Number(stock.find((s) => s.product_id === id)?.in_stock ?? 0);
            const n = counts[id] ?? 0;
            const diff = n - now;
            return (
              <View key={id} style={{ paddingVertical: 12, borderTopWidth: i ? 1 : 0, borderTopColor: colors.border }}>
                <Row>
                  <View style={{ flex: 1, minWidth: 0, marginRight: 8 }}>
                    <T v="bodyStrong" numberOfLines={1}>{p?.product_name}</T>
                    <Muted>System {formatQty(now)} · {diff === 0 ? 'matches' : `${diff > 0 ? '+' : ''}${formatQty(diff)}`}</Muted>
                  </View>
                  <Pressable onPress={() => set(id, n - 1)} accessibilityRole="button" accessibilityLabel={`One less ${p?.product_name}`} style={stepper}><Ionicons name="remove" size={18} color={colors.primary} /></Pressable>
                  <TextInput value={String(n)} onChangeText={(v) => set(id, Number(v.replace(/\D/g, '')) || 0)} keyboardType="number-pad" accessibilityLabel={`Count of ${p?.product_name}`}
                    style={{ width: 56, height: 40, textAlign: 'center', fontFamily: fonts.bold, fontSize: 18, color: colors.text }} />
                  <Pressable onPress={() => set(id, n + 1)} accessibilityRole="button" accessibilityLabel={`One more ${p?.product_name}`} style={stepper}><Ionicons name="add" size={18} color={colors.primary} /></Pressable>
                </Row>
              </View>
            );
          })}
        </SectionCard>
      ) : <Empty icon="scan-outline" title="Nothing counted yet" text="Products you scan appear here with what the app expects." />}

      {unknown.length ? (
        <Card style={{ borderRadius: 18, backgroundColor: colors.warnBg, borderColor: '#FDE68A' }}>
          <T v="bodyStrong">Barcodes not in your products</T>
          <Muted>{unknown.join(', ')}</Muted>
          <Muted style={{ marginTop: 4 }}>Open the product in More &gt; Products and scan its barcode, then count again.</Muted>
        </Card>
      ) : null}

      {order.length ? (
        <Button title={`Save ${order.length} count${order.length === 1 ? '' : 's'}`} icon="checkmark" kind="primary" loading={saving}
          onPress={() => confirmAction('Save the counts?', 'The stock of each counted product is set to the number you counted.', 'Save', save, false)} style={{ minHeight: 54, borderRadius: radii.lg }} />
      ) : null}
    </Screen>
  );
}

const stepper = { width: 40, height: 40, borderRadius: 12, backgroundColor: colors.primarySoft, alignItems: 'center' as const, justifyContent: 'center' as const };
