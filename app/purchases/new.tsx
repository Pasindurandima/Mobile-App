import React, { useEffect, useRef, useState } from 'react';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase, unwrap } from '../../src/lib/supabase';
import { useBusiness } from '../../src/context/BusinessContext';
import { addDaysISO, isValidISODate, todayISO } from '../../src/lib/dates';
import { ItemDraft, newItem, nextPurchaseNumber, parseItems } from '../../src/lib/items';
import { formatMoney } from '../../src/lib/money';
import { canWrite, Shop } from '../../src/lib/types';
import { rememberProducts } from '../../src/lib/useProducts';
import { saveBarcodes, saveSerials, serialProblems } from '../../src/lib/serialSave';
import { showAlert } from '../../src/lib/alert';
import { ItemsEditor } from '../../src/components/ItemsEditor';
import { useToast } from '../../src/components/toast';
import { BrandHero, onHero } from '../../src/components/BrandHero';
import { PageHero, SectionCard } from '../../src/components/heroes';
import { Button, Chips, DateField, Empty, Field, Money, Picker, Row, Screen, SectionHeader, T } from '../../src/components/ui';
import { radii } from '../../src/theme';

const TERMS = [
  { value: '', label: 'No due date' }, { value: '7', label: '7 days' }, { value: '14', label: '14 days' },
  { value: '30', label: '30 days' }, { value: '60', label: '60 days' },
] as const;

export default function NewPurchase() {
  const { shopId: presetShop } = useLocalSearchParams<{ shopId?: string }>();
  const router = useRouter();
  const qc = useQueryClient();
  const toast = useToast();
  const { business, role, currency } = useBusiness();
  const bid = business?.id ?? '';
  const [shopId, setShopId] = useState<string | null>(presetShop ?? null);
  const [invoice, setInvoice] = useState('');
  const [date, setDate] = useState(todayISO());
  const [due, setDue] = useState('');
  const [notes, setNotes] = useState('');
  const [items, setItems] = useState<ItemDraft[]>([newItem()]);
  const [errors, setErrors] = useState<Record<string, string>>({});

  // The next PUR-0001 style number, filled in once. It can still be changed to the supplier's bill number.
  const used = useQuery({
    queryKey: ['purchase-numbers', bid], enabled: !!bid,
    queryFn: async () => (unwrap(await supabase.from('purchases').select('invoice_number').eq('business_id', bid).ilike('invoice_number', 'PUR-%')
      .order('created_at', { ascending: false }).limit(1000)) as unknown as { invoice_number: string }[]).map((r) => r.invoice_number),
  });
  const numbered = useRef(false);
  useEffect(() => {
    if (!used.data || numbered.current) return;
    numbered.current = true;
    setInvoice((now) => now || nextPurchaseNumber(used.data));
  }, [used.data]);

  const shops = useQuery({
    queryKey: ['shops-active', bid],
    queryFn: async () => unwrap(await supabase.from('shops').select('*').eq('business_id', bid).eq('is_active', true).order('shop_name')) as unknown as Shop[],
  });
  const parsed = parseItems(items);
  // The "terms" chips are a shortcut that fills the due date; the date can still be picked freely.
  const term = TERMS.find((t) => t.value && isValidISODate(date) && due === addDaysISO(date, Number(t.value)))?.value ?? (due ? 'custom' : '');

  const save = useMutation({
    mutationFn: async () => {
      const e: Record<string, string> = {};
      if (!shopId) e.shop = 'Select a supplier';
      if (invoice.trim().length === 0) e.invoice = 'Enter the purchase or bill number';
      if (!isValidISODate(date)) e.date = 'Pick the purchase date';
      if (due && !isValidISODate(due)) e.due = 'Pick a valid due date';
      else if (due && isValidISODate(date) && due < date) e.due = 'Due date cannot be before the purchase date';
      const p = parseItems(items);
      Object.assign(e, p.errors);
      setErrors(e);
      if (Object.keys(e).length) throw new Error('validation');
      const problem = await serialProblems(bid, 'purchase', null, items);
      if (problem) { showAlert('Check the serial numbers', problem); throw new Error('validation'); }
      const id = unwrap(await supabase.rpc('create_purchase', {
        p_business: bid, p_shop: shopId, p_invoice: invoice.trim(), p_date: date, p_due: due || null, p_notes: notes.trim() || null,
        p_items: p.items.map(({ product_name, quantity, unit_price }) => ({ product_name, quantity, unit_price })),
      })) as string;
      await rememberProducts(bid, p.items, 'purchase');
      await saveBarcodes(bid, items);
      try {
        await saveSerials(bid, 'purchase', id, items, false);
      } catch (err) {
        // The purchase itself is saved. Say so, so it is not entered twice.
        showAlert('Purchase saved, serials not saved', `${(err as Error).message}\n\nOpen the purchase from the list to check it.`);
      }
      return id;
    },
    onSuccess: async (id) => {
      await qc.invalidateQueries();
      toast.show('Purchase saved');
      router.replace({ pathname: '/purchases/[id]', params: { id } });
    },
    onError: (e: Error) => {
      if (e.message === 'validation') { toast.show('Please fix the highlighted fields', 'error'); return; }
      const taken = e.message.includes('purchases_invoice_unique');
      // Someone else used our number at the same moment: take the next one. A number the user typed is left alone.
      const ours = taken && /^PUR-\d+$/i.test(invoice.trim());
      if (ours) setInvoice(nextPurchaseNumber([...(used.data ?? []), invoice]));
      showAlert('Could not save purchase', !taken ? e.message : ours ? 'That number was just used. The next number was filled in; please save again.' : 'This invoice number already exists for this supplier.');
    },
  });

  if (!canWrite(role)) return <Screen><Empty icon="lock-closed-outline" title="View only" text="Your role cannot record purchases." /></Screen>;
  return (
    <Screen hero={<PageHero icon="receipt-outline" title="Credit purchase" text="What you bought and when you will pay" />}>
      <SectionCard icon="document-text-outline" title="Invoice" text="Copy these from the supplier's bill">
        <Picker label="Supplier" icon="storefront-outline" value={shopId} onChange={setShopId} error={errors.shop} options={(shops.data ?? []).map((s) => ({ value: s.id, label: s.shop_name }))} />
        <Field label="Purchase / bill number" icon="barcode-outline" placeholder="For example PUR-0012" value={invoice} onChangeText={setInvoice} error={errors.invoice} autoCapitalize="characters"
          hint="Made for you. You can type the supplier's bill number instead." />
        <DateField label="Purchase date" value={date} onChange={setDate} error={errors.date} maximumDate={todayISO()} />
        <T v="smallStrong" style={{ marginBottom: 6 }}>Credit terms</T>
        <Chips wrap value={term} onChange={(v) => setDue(v && v !== 'custom' && isValidISODate(date) ? addDaysISO(date, Number(v)) : '')}
          options={[...TERMS, ...(term === 'custom' ? [{ value: 'custom' as const, label: 'Custom' }] : [])]} />
        <DateField label="Due date (optional)" value={due} onChange={setDue} error={errors.due} optional minimumDate={isValidISODate(date) ? date : undefined} />
      </SectionCard>

      <SectionHeader title="Products" />
      <ItemsEditor kind="purchase" scan="purchase" items={items} onChange={setItems} errors={errors} currency={currency} />

      <Field label="Notes (optional)" icon="create-outline" placeholder="Anything to remember" value={notes} onChangeText={setNotes} multiline />
      <BrandHero style={{ borderRadius: 20, borderBottomLeftRadius: 20, borderBottomRightRadius: 20, padding: 18, marginBottom: 12 }}>
        <Row><T v="bodyStrong" color={onHero.soft}>Purchase total</T><Money big color={onHero.text}>{formatMoney(parsed.subtotal, currency)}</Money></Row>
      </BrandHero>
      <Button title="Save purchase" icon="checkmark" kind="accent" onPress={() => save.mutate()} loading={save.isPending} style={{ minHeight: 54, borderRadius: radii.lg }} />
    </Screen>
  );
}
