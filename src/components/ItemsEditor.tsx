import React from 'react';
import { Pressable, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { ItemDraft, newItem } from '../lib/items';
import { formatMoney, fromCents, lineCents, parseMoneyOrZero, parseQty, toCents } from '../lib/money';
import { priceFor, priceInput, ProductKind } from '../lib/products';
import { CHARGES } from '../lib/invoices';
import { shortage, stockByName } from '../lib/inventory';
import { useStock } from '../lib/useStock';
import { useProducts } from '../lib/useProducts';
import { useBusiness } from '../context/BusinessContext';
import { ProductNameField } from './ProductNameField';
import { RowSerials } from './RowSerials';
import { Scanner, ScanResult, useScanner } from './Scanner';
import { addScannedProduct, addSoldSerial, barcodesOf, pickSaleUnit, productByBarcode, rowWithSerial } from '../lib/scan';
import { findSerials } from '../lib/serialLookup';
import type { Product } from '../lib/types';
import { Button, Card, ErrorText, Field, Muted, Row, T } from './ui';
import { colors } from '../theme';

/** Says how the typed price compares with the usual selling price of the product. */
function PriceNote({ mode, usual, price, qty, currency, onReset }: { mode: 'discount' | 'note'; usual: number | null; price: number | null; qty: number | null; currency: string; onReset: (v: number) => void }) {
  if (!usual || !price || toCents(price) === toCents(usual)) return null;
  const lower = toCents(price) < toCents(usual);
  const each = fromCents(toCents(usual) - toCents(price));
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', backgroundColor: lower ? colors.okBg : colors.surfaceAlt, borderRadius: 10, padding: 10, marginTop: -4, marginBottom: 12 }}>
      <Ionicons name={lower ? 'pricetag' : 'information-circle-outline'} size={15} color={lower ? '#15803D' : colors.muted} />
      <T v="small" color={lower ? '#15803D' : colors.muted} style={{ marginLeft: 6, flex: 1 }}>
        {lower && mode === 'note'
          ? `Lower than the usual price ${formatMoney(usual, currency)}.`
          : lower
          ? `Usual price ${formatMoney(usual, currency)}. The bill shows ${formatMoney(price, currency)} with a discount of ${formatMoney(qty && qty !== 1 ? fromCents(lineCents(qty, usual) - lineCents(qty, price)) : each, currency)}.`
          : `Higher than the usual price ${formatMoney(usual, currency)}.`}
      </T>
      <Pressable onPress={() => onReset(usual)} accessibilityRole="button" accessibilityLabel="Use the usual price" hitSlop={8}>
        <T v="smallStrong" color={colors.primary}>Use usual</T>
      </Pressable>
    </View>
  );
}

export function ItemsEditor({ kind, items, onChange, errors, withDiscount, currency = 'LKR', stockCheck, usualPrice, scan, docId = null }: {
  /** Barcode scanning. 'sale' and 'purchase' also take serial numbers; 'quote' only adds items. */
  scan?: 'sale' | 'purchase' | 'quote';
  /** The invoice, order or purchase being edited, so its own serials are not reported as taken. */
  docId?: string | null;
  /** Compare the price with the usual selling price. 'discount': a lower price is saved as a discount (quotations, invoices). 'note': only a note (orders). */
  usualPrice?: 'discount' | 'note';
  /** Warn when a row asks for more than is in stock (invoices and online orders). */
  stockCheck?: boolean;
  kind: ProductKind; items: ItemDraft[]; onChange: (items: ItemDraft[]) => void; errors: Record<string, string>; withDiscount?: boolean; currency?: string;
}) {
  const bid = useBusiness().business?.id ?? '';
  const products = useProducts(bid).data ?? [];
  const stockList = useStock(bid).data;
  const stock = React.useMemo(() => stockByName(stockList ?? []), [stockList]);
  const usual = React.useMemo(() => new Map(products.map((p) => [p.product_name.trim().toLowerCase(), p.selling_price])), [products]);
  const byName = React.useMemo(() => new Map(products.map((p) => [p.product_name.trim().toLowerCase(), p])), [products]);
  const scanner = useScanner();
  // The newest rows, so several scans in a row each build on the last one.
  const latest = React.useRef(items);
  latest.current = items;
  const set = (next: ItemDraft[]) => { latest.current = next; onChange(next); };
  async function onScanItem(code: string): Promise<ScanResult> {
    const p = productByBarcode(products, code);
    if (!p && scan !== 'quote') {
      const row = rowWithSerial(latest.current, code);
      if (row) return { tone: 'error', message: `${code} is already on ${row.name.trim() || 'a row'}`, detail: 'Each unit is scanned once.' };
    }
    // On a sale, the S/N label alone is enough when the unit was received on a purchase (or sold before and returned).
    if (!p && scan === 'sale') {
      const units = await findSerials(bid, code).catch(() => []);
      const pick = pickSaleUnit(units, docId);
      if (pick && 'problem' in pick) return { tone: 'error', message: `${code}: ${pick.problem}`, detail: 'Not added. Check the unit.' };
      if (pick) {
        const prod = products.find((x) => x.id === pick.unit.product_id) ?? ({ id: pick.unit.product_id, product_name: pick.unit.product_name } as Product);
        const r = addSoldSerial(latest.current, prod, code, kind);
        set(r.items);
        const row = r.items.find((i) => i.key === r.key)!;
        return { tone: 'ok', message: prod.product_name, detail: `S/N ${code} · quantity ${row.qty}` };
      }
    }
    if (!p) {
      const known = latest.current.find((i) => i.barcode === code);
      if (known) return { tone: 'unknown', message: 'New barcode, already added', detail: 'Type the product name in its row.' };
      const row = { ...newItem(), barcode: code };
      const blank = latest.current.find((i) => !i.name.trim() && !i.price.trim() && !i.barcode);
      const next = blank ? latest.current.map((i) => (i === blank ? { ...row, key: i.key } : i)) : [...latest.current, row];
      set(next);
      return { tone: 'unknown', message: 'Not in your products yet', detail: `A new row was added for ${code}. Type its name; the barcode is saved with it.` };
    }
    const r = addScannedProduct(latest.current, p, kind);
    set(r.items);
    const row = r.items.find((i) => i.key === r.key)!;
    return { tone: 'ok', message: p.product_name, detail: `Quantity ${row.qty}${p.track_serials && scan !== 'quote' ? ' · scan its serials in the row' : ''}` };
  }
  const update = (key: string, patch: Partial<ItemDraft>) => onChange(items.map((i) => (i.key === key ? { ...i, ...patch } : i)));
  // An empty row is used first, so it does not stop the form from saving.
  const addCharge = (name: string) => onChange([...items.filter((i) => i.name.trim() || i.price.trim()), { ...newItem(), name }]);
  return (
    <View>
      {scan ? (
        <Button title="Scan items" icon="scan-outline" kind="primary" onPress={scanner.open} accessibilityLabel="Scan product barcodes" style={{ marginTop: 0, marginBottom: 14 }} />
      ) : null}
      {scan ? <Scanner visible={scanner.visible} onClose={scanner.close} continuous title="Scan items" hint={scan === 'sale' ? 'Scan the product barcode, or the S/N of a unit you received' : 'Scan each product. The same one again adds one more.'} manualLabel="Type a barcode" onCode={onScanItem} /> : null}
      {items.map((it, idx) => {
        const q = parseQty(it.qty);
        const p = parseMoneyOrZero(it.price);
        const d = withDiscount ? parseMoneyOrZero(it.discount) ?? 0 : 0;
        const line = q && p ? fromCents(lineCents(q, p) - toCents(d)) : null;
        return (
          <Card key={it.key} style={{ borderRadius: 22, padding: 18 }}>
            <Row style={{ marginBottom: 8 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                <View style={{ width: 28, height: 28, borderRadius: 10, backgroundColor: colors.accentLight, alignItems: 'center', justifyContent: 'center', marginRight: 8 }}>
                  <T v="smallStrong" color={colors.accentDark}>{idx + 1}</T>
                </View>
                <T v="bodyStrong">Product {idx + 1}</T>
              </View>
              {items.length > 1 ? (
                <Pressable onPress={() => onChange(items.filter((i) => i.key !== it.key))} accessibilityRole="button" accessibilityLabel={`Remove product ${idx + 1}`} hitSlop={10}
                  style={{ flexDirection: 'row', alignItems: 'center' }}>
                  <Ionicons name="trash-outline" size={16} color={colors.danger} />
                  <T v="smallStrong" color={colors.danger} style={{ marginLeft: 4 }}>Remove</T>
                </Pressable>
              ) : null}
            </Row>
            <ProductNameField value={it.name} products={products} stock={stock} kind={kind} currency={currency} onChangeText={(v) => update(it.key, { name: v })}
              onSelect={(p) => update(it.key, { name: p.product_name, price: priceInput(priceFor(p, kind)) })} />
            <Row style={{ alignItems: 'flex-start' }}>
              <View style={{ flex: 1, marginRight: 8 }}><Field label="Quantity" value={it.qty} onChangeText={(v) => update(it.key, { qty: v })} keyboardType="decimal-pad" /></View>
              <View style={{ flex: 1 }}><Field label="Unit price" value={it.price} onChangeText={(v) => update(it.key, { price: v })} keyboardType="decimal-pad" /></View>
            </Row>
            {usualPrice ? <PriceNote mode={usualPrice} usual={usual.get(it.name.trim().toLowerCase()) ?? null} price={p} qty={q} currency={currency}
              onReset={(v) => update(it.key, { price: priceInput(v) })} /> : null}
            {it.barcode && !barcodesOf(byName.get(it.name.trim().toLowerCase()) ?? {}).includes(it.barcode) && !productByBarcode(products, it.barcode) ? <Muted style={{ marginTop: -6, marginBottom: 10 }}>Barcode {it.barcode} will be saved with this product.</Muted> : null}
            {scan && scan !== 'quote' ? <RowSerials item={it} product={byName.get(it.name.trim().toLowerCase())} kind={scan} businessId={bid} docId={docId}
              refuse={(code) => {
                const other = productByBarcode(products, code);
                if (other) return { message: other.product_name.trim().toLowerCase() === it.name.trim().toLowerCase() ? 'That is the product barcode' : `That is the barcode of ${other.product_name}`, detail: 'Scan the serial number (S/N) label instead.' };
                const row = rowWithSerial(latest.current, code);
                return row && row.key !== it.key ? { message: `${code} is already on ${row.name.trim() || 'another row'}` } : null;
              }}
              onChange={(next) => onChange(latest.current.map((i) => (i.key === next.key ? next : i)))} /> : null}
            {withDiscount ? <Field label="Line discount (optional)" value={it.discount} onChangeText={(v) => update(it.key, { discount: v })} keyboardType="decimal-pad" /> : null}
            {line !== null ? <Row><Muted>Line total</Muted><T v="bodyStrong">{formatMoney(line, currency)}</T></Row> : null}
            {stockCheck && shortage(stock, it.name, q) ? (
              <View style={{ flexDirection: 'row', alignItems: 'center', backgroundColor: colors.warnBg, borderRadius: 10, padding: 10, marginTop: 8 }}>
                <Ionicons name="warning-outline" size={16} color={colors.warn} />
                <T v="small" color={colors.warn} style={{ marginLeft: 6, flex: 1 }}>{shortage(stock, it.name, q)}. You can still save.</T>
              </View>
            ) : null}
            <ErrorText>{errors[it.key]}</ErrorText>
          </Card>
        );
      })}
      <ErrorText>{errors._}</ErrorText>
      <Button title="Add another product" icon="add" kind="secondary" onPress={() => onChange([...items, newItem()])} />
      {kind === 'quotation' ? (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 4, marginBottom: 16 }}>
          {CHARGES.map((c) => (
            <Pressable key={c} onPress={() => addCharge(c)} accessibilityRole="button" accessibilityLabel={`Add ${c}`}
              style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', minHeight: 44, paddingHorizontal: 14, borderRadius: 22, backgroundColor: colors.accentLight, opacity: pressed ? 0.7 : 1 })}>
              <Ionicons name="add" size={16} color={colors.accentDark} />
              <T v="smallStrong" color={colors.accentDark} style={{ marginLeft: 4 }}>{c.replace(' charge', '')}</T>
            </Pressable>
          ))}
        </View>
      ) : null}
    </View>
  );
}
