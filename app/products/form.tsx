import React, { useEffect, useRef, useState } from 'react';
import { Pressable, Switch, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { supabase } from '../../src/lib/supabase';
import { useBusiness } from '../../src/context/BusinessContext';
import { showAlert } from '../../src/lib/alert';
import { confirmAction } from '../../src/lib/confirm';
import { formatMoney, fromCents, parseMoney, toCents } from '../../src/lib/money';
import { priceInput, productExtrasSchema, productSchema } from '../../src/lib/products';
import { ScanField } from '../../src/components/ScanField';
import { Scanner, useScanner } from '../../src/components/Scanner';
import { productByBarcode } from '../../src/lib/scan';
import { canWrite } from '../../src/lib/types';
import { productError, useProducts } from '../../src/lib/useProducts';
import { useToast } from '../../src/components/toast';
import { floatingCard } from '../../src/components/AuthShell';
import { PageHero } from '../../src/components/heroes';
import { colors, radii } from '../../src/theme';
import { Button, Chips, Empty, Field, Muted, QueryState, Row, Screen, T } from '../../src/components/ui';

const UNITS = ['box', 'piece', 'kg', 'litre', 'metre', 'set'];

export default function ProductForm() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const router = useRouter();
  const qc = useQueryClient();
  const toast = useToast();
  const { business, role, currency } = useBusiness();
  const bid = business?.id ?? '';
  const products = useProducts(bid);
  const product = id ? products.data?.find((p) => p.id === id) : undefined;
  const [name, setName] = useState('');
  const [unit, setUnit] = useState('');
  const [cost, setCost] = useState('');
  const [selling, setSelling] = useState('');
  const [barcode, setBarcode] = useState('');
  const [warranty, setWarranty] = useState('');
  const [serials, setSerials] = useState(false);
  const [others, setOthers] = useState<string[]>([]);
  const otherScanner = useScanner();
  const latestOthers = useRef(others);
  latestOthers.current = others;
  /** The product that already has this barcode, other than this one. */
  const owner = (code: string) => productByBarcode(products.data ?? [], code, id);
  const [errors, setErrors] = useState<Record<string, string>>({});

  const c = parseMoney(cost), sp = parseMoney(selling);
  const profit = c !== null && sp !== null ? fromCents(toCents(sp) - toCents(c)) : null;

  // Fill the form once. A later refresh of the list must not overwrite what the user is typing.
  const filled = useRef(false);
  useEffect(() => {
    if (!product || filled.current) return;
    filled.current = true;
    setName(product.product_name); setUnit(product.unit ?? ''); setCost(priceInput(product.cost_price)); setSelling(priceInput(product.selling_price));
    setBarcode(product.barcode ?? ''); setWarranty(product.warranty_months != null ? String(product.warranty_months) : ''); setSerials(!!product.track_serials); setOthers(product.alt_barcodes ?? []);
  }, [product]);

  const done = async (message: string) => { await qc.invalidateQueries({ queryKey: ['products', bid] }); toast.show(message); router.back(); };

  const save = useMutation({
    mutationFn: async () => {
      const r = productSchema.safeParse({ product_name: name, unit, cost_price: cost, selling_price: selling });
      const x = productExtrasSchema.safeParse({ barcode, warranty_months: warranty, track_serials: serials, alt_barcodes: others.filter((o) => o !== barcode.trim()) });
      const issues = [...(r.success ? [] : r.error.issues), ...(x.success ? [] : x.error.issues)];
      if (!r.success || !x.success) { setErrors(Object.fromEntries(issues.map((i) => [String(i.path[0]), i.message]))); throw new Error('validation'); }
      setErrors({});
      // The new fields are sent only when used, or when the product already has them (the database has been updated).
      const extrasUsed = x.data.barcode !== null || x.data.warranty_months !== null || x.data.track_serials || x.data.alt_barcodes.length > 0 || (product && 'barcode' in product);
      // alt_barcodes is left out when empty on a database that has not got it yet.
      const extras = product && !('alt_barcodes' in product) && !x.data.alt_barcodes.length ? (({ alt_barcodes: _, ...rest }) => rest)(x.data) : x.data;
      const row = extrasUsed ? { ...r.data, ...extras } : r.data;
      const table = supabase.from('products');
      const { error } = await (id ? table.update(row).eq('id', id) : table.insert({ ...row, business_id: bid })).select().single();
      if (error) throw new Error(productError(error));
    },
    onSuccess: () => done(id ? 'Product updated' : 'Product added'),
    onError: (e: Error) => { if (e.message !== 'validation') showAlert('Could not save', e.message); },
  });
  const setActive = useMutation({
    mutationFn: async (is_active: boolean) => {
      const { error } = await supabase.from('products').update({ is_active }).eq('id', id!).select().single();
      if (error) throw new Error(productError(error));
      return is_active;
    },
    onSuccess: (on) => done(on ? 'Product is active again' : 'Product deactivated'),
    onError: (e: Error) => showAlert('Could not save', e.message),
  });

  if (!canWrite(role)) return <Screen><Empty icon="lock-closed-outline" title="View only" text="Your role cannot edit products." /></Screen>;
  return (
    <Screen hero={<PageHero icon="cube-outline" title={id ? 'Edit product' : 'New product'} text="Suggested while you type" />}>
      <View style={floatingCard}>
      <QueryState isLoading={!!id && products.isLoading} error={id ? products.error : null}>
        {id && !product ? <Empty icon="cube-outline" text="Product not found." /> : (
          <>
            <Field label="Product name" icon="cube-outline" placeholder="For example Rice 5kg" value={name} onChangeText={setName} error={errors.product_name} autoCorrect={false} />
            <Field label="Unit (optional)" icon="pricetag-outline" value={unit} onChangeText={setUnit} error={errors.unit} placeholder="Type or choose below" autoCapitalize="none" />
            <Chips wrap value={unit.trim().toLowerCase()} onChange={(v) => setUnit(v === unit ? '' : v)} options={UNITS.map((u) => ({ value: u, label: u }))} />
            <Row style={{ alignItems: 'flex-start' }}>
              <View style={{ flex: 1, marginRight: 8 }}><Field label={`Cost price (${currency})`} value={cost} onChangeText={setCost} error={errors.cost_price} keyboardType="decimal-pad" placeholder="Optional" /></View>
              <View style={{ flex: 1 }}><Field label={`Selling price (${currency})`} value={selling} onChangeText={setSelling} error={errors.selling_price} keyboardType="decimal-pad" placeholder="Optional" /></View>
            </Row>
            <ScanField label="Barcode (optional)" icon="barcode-outline" value={barcode} onChangeText={setBarcode} error={errors.barcode} scanTitle="Scan the product barcode"
              placeholder="Scan the box, or type it" hint="Scan it once. After that, scanning this product fills it in for you."
              onScanned={(code) => { const other = owner(code); return other ? `Already on ${other.product_name}` : null; }} />
            <View style={{ marginTop: -4, marginBottom: 14 }}>
              <Row style={{ justifyContent: 'space-between' }}>
                <View style={{ flex: 1, marginRight: 10 }}>
                  <T v="smallStrong">Other barcodes on this product</T>
                  <Muted>For example the material code and the EAN on the same box. Any of them finds this product.</Muted>
                </View>
                <Button title="Add" icon="scan-outline" kind="secondary" compact onPress={otherScanner.open} disabled={others.length >= 10}
                  accessibilityLabel="Scan another barcode for this product" style={{ marginTop: 0, marginBottom: 0 }} />
              </Row>
              {others.length ? (
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 8 }}>
                  {others.map((o) => (
                    <View key={o} style={{ flexDirection: 'row', alignItems: 'center', backgroundColor: colors.surfaceAlt, borderRadius: radii.pill, borderWidth: 1, borderColor: colors.border, paddingLeft: 10 }}>
                      <Ionicons name="barcode-outline" size={14} color={colors.muted} />
                      <T v="small" style={{ marginLeft: 4 }}>{o}</T>
                      <Pressable onPress={() => setOthers((list) => list.filter((x) => x !== o))} accessibilityRole="button" accessibilityLabel={`Remove barcode ${o}`} hitSlop={8}
                        style={{ width: 30, height: 30, alignItems: 'center', justifyContent: 'center' }}>
                        <Ionicons name="close" size={15} color={colors.muted} />
                      </Pressable>
                    </View>
                  ))}
                </View>
              ) : null}
              {errors.alt_barcodes ? <T v="small" color={colors.danger} style={{ marginTop: 6 }}>{errors.alt_barcodes}</T> : null}
            </View>
            <Scanner visible={otherScanner.visible} onClose={otherScanner.close} continuous title="Other barcodes" hint="Scan each other barcode on the box. Not the S/N."
              manualLabel="Type a barcode" onCode={(code) => {
                const list = latestOthers.current;
                if (code === barcode.trim() || list.includes(code)) return { tone: 'error', message: `${code} is already on this product` };
                const other = owner(code);
                if (other) return { tone: 'error', message: `Already on ${other.product_name}` };
                if (list.length >= 10) return { tone: 'error', message: 'Up to 10 other barcodes' };
                // No main barcode yet: the first one scanned becomes it.
                if (!barcode.trim()) { setBarcode(code); return { tone: 'ok', message: code, detail: 'Saved as the main barcode' }; }
                const next = [...list, code];
                latestOthers.current = next; setOthers(next);
                return { tone: 'ok', message: code, detail: `${next.length} other barcode${next.length === 1 ? '' : 's'}` };
              }} />
            <Field label="Warranty in months (optional)" icon="shield-checkmark-outline" value={warranty} onChangeText={setWarranty} keyboardType="number-pad" maxLength={3}
              placeholder="For example 12 or 24" error={errors.warranty_months} />
            <Row style={{ minHeight: 52, marginBottom: 12 }}>
              <View style={{ flex: 1, marginRight: 12 }}>
                <T v="bodyStrong">Track serial numbers</T>
                <Muted>Scan the S/N of each unit when you buy and sell it, for warranty.</Muted>
              </View>
              <Switch value={serials} onValueChange={setSerials} accessibilityLabel="Track serial numbers" />
            </Row>
            {profit !== null ? (
              <View style={{ flexDirection: 'row', alignItems: 'center', backgroundColor: profit >= 0 ? colors.okBg : colors.dangerBg, borderRadius: radii.md, padding: 12, marginBottom: 12 }}>
                <Ionicons name={profit >= 0 ? 'trending-up' : 'trending-down'} size={18} color={profit >= 0 ? colors.ok : colors.danger} />
                <T v="small" style={{ marginLeft: 8 }}>{profit >= 0 ? 'Profit' : 'Loss'} on each sale: <T v="smallStrong">{formatMoney(Math.abs(profit), currency)}</T></T>
              </View>
            ) : null}
            <Button title={id ? 'Save changes' : 'Add product'} icon="checkmark" kind="accent" onPress={() => save.mutate()} loading={save.isPending} disabled={setActive.isPending} style={{ marginTop: 8, minHeight: 54, borderRadius: radii.lg }} />
            {product?.is_active ? (
              <Button title="Deactivate" kind="danger" loading={setActive.isPending} disabled={save.isPending}
                onPress={() => confirmAction('Deactivate product?', 'It will no longer be suggested. Old purchases and quotations do not change.', 'Deactivate', () => setActive.mutate(false))} />
            ) : product ? (
              <Button title="Make active again" kind="secondary" onPress={() => setActive.mutate(true)} loading={setActive.isPending} disabled={save.isPending} />
            ) : null}
          </>
        )}
      </QueryState>
      </View>
    </Screen>
  );
}
