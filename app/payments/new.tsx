import React, { useEffect, useMemo, useRef, useState } from 'react';
import { View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase, unwrap } from '../../src/lib/supabase';
import { useBusiness } from '../../src/context/BusinessContext';
import { Allocation as Alloc, OpenInvoice, planFifo, validateManual } from '../../src/lib/allocation';
import { formatDate, isValidISODate, todayISO } from '../../src/lib/dates';
import { formatMoney, fromCents, parseMoney, parseMoneyOrZero, toCents } from '../../src/lib/money';
import { canWrite, PaymentMethod, PurchaseBalance, Shop } from '../../src/lib/types';
import { PAYMENT_METHODS } from '../../src/lib/labels';
import { showAlert } from '../../src/lib/alert';
import { useToast } from '../../src/components/toast';
import { ListHero, PageHero, SectionCard } from '../../src/components/heroes';
import {
  Button, Chips, DateField, Empty, ErrorText, Field, Money, Muted, Picker, Row, Screen, Segmented, T,
} from '../../src/components/ui';
import { colors, radii } from '../../src/theme';

type Mode = 'auto' | 'manual' | 'none';
export default function NewPayment() {
  // shopId: open for this supplier. purchaseId: also pay this one invoice (manual allocation, pre-filled).
  const { shopId: presetShop, purchaseId } = useLocalSearchParams<{ shopId?: string; purchaseId?: string }>();
  const router = useRouter();
  const qc = useQueryClient();
  const toast = useToast();
  const { business, role, currency } = useBusiness();
  const bid = business?.id ?? '';
  const [shopId, setShopId] = useState<string | null>(presetShop ?? null);
  const [amount, setAmount] = useState('');
  const [method, setMethod] = useState<PaymentMethod>('cash');
  const [date, setDate] = useState(todayISO());
  const [reference, setReference] = useState('');
  const [notes, setNotes] = useState('');
  const [mode, setMode] = useState<Mode>(purchaseId ? 'manual' : 'auto');
  const [manual, setManual] = useState<Record<string, string>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const prefilled = useRef(false);

  const shops = useQuery({
    // Inactive suppliers are included: money may still be owed to them.
    queryKey: ['shops', bid],
    queryFn: async () => unwrap(await supabase.from('shops').select('*').eq('business_id', bid).order('shop_name')) as unknown as Shop[],
  });
  const open = useQuery({
    queryKey: ['open-invoices', shopId], enabled: !!shopId,
    queryFn: async () => unwrap(await supabase.from('purchase_balances').select('*').eq('shop_id', shopId!).gt('outstanding', 0).order('purchase_date').order('created_at')) as unknown as PurchaseBalance[],
  });
  const invoices: OpenInvoice[] = useMemo(
    () => (open.data ?? []).map((p) => ({ id: p.purchase_id, purchaseDate: p.purchase_date, createdAt: p.created_at, outstanding: Number(p.outstanding) })),
    [open.data],
  );

  // Paying a specific invoice: fill in its outstanding amount once the open invoices have loaded.
  useEffect(() => {
    if (!purchaseId || prefilled.current || !open.data) return;
    const inv = open.data.find((p) => p.purchase_id === purchaseId);
    if (inv) {
      const out = fromCents(toCents(inv.outstanding)).toFixed(2);
      setManual({ [purchaseId]: out });
      setAmount((a) => a || out);
    }
    prefilled.current = true;
  }, [purchaseId, open.data]);

  const owedCents = (open.data ?? []).reduce((sum, p) => sum + toCents(p.outstanding), 0);
  const amt = parseMoney(amount);
  const fifo = amt ? planFifo(invoices, amt) : null;
  const manualAllocs: Alloc[] = Object.entries(manual).map(([pid, v]) => ({ purchaseId: pid, amount: parseMoneyOrZero(v) ?? NaN })).filter((a) => a.amount !== 0);
  const manualUsedCents = manualAllocs.reduce((s, a) => s + (Number.isFinite(a.amount) ? toCents(a.amount) : 0), 0);

  const save = useMutation({
    mutationFn: async () => {
      const e: Record<string, string> = {};
      if (!shopId) e.shop = 'Select a supplier';
      if (!amt) e.amount = 'Enter a positive amount (max 2 decimals)';
      if (!isValidISODate(date)) e.date = 'Pick the payment date';
      if (mode === 'manual' && amt) {
        if (manualAllocs.some((a) => Number.isNaN(a.amount))) e.alloc = 'One of the allocation amounts is invalid';
        else if (manualAllocs.length === 0) e.alloc = 'Enter an amount against at least one invoice, or choose another option';
        else { const m = validateManual(invoices, manualAllocs, amt); if (m) e.alloc = m; }
      }
      setErrors(e);
      if (Object.keys(e).length) throw new Error('validation');
      const when = new Date(`${date}T${new Date().toTimeString().slice(0, 8)}`).toISOString();
      return unwrap(await supabase.rpc('record_payment', {
        p_business: bid, p_shop: shopId, p_amount: amt, p_method: method, p_date: when,
        p_reference: reference.trim() || null, p_notes: notes.trim() || null, p_mode: mode,
        p_allocations: mode === 'manual' ? manualAllocs.map((a) => ({ purchase_id: a.purchaseId, amount: a.amount })) : [],
      })) as string;
    },
    onSuccess: async (id) => {
      await qc.invalidateQueries();
      toast.show('Payment recorded');
      router.replace({ pathname: '/payments/[id]', params: { id } });
    },
    onError: (e: Error) => {
      if (e.message === 'validation') { toast.show('Please fix the highlighted fields', 'error'); return; }
      showAlert('Could not record payment', e.message);
    },
  });

  if (!canWrite(role)) return <Screen><Empty icon="lock-closed-outline" title="View only" text="Your role cannot record payments." /></Screen>;
  return (
    <Screen hero={shopId && open.data
      ? <ListHero label="You owe this supplier" value={formatMoney(fromCents(owedCents), currency)} note={open.data.length ? `${open.data.length} open invoice${open.data.length === 1 ? '' : 's'}` : 'Nothing to pay'} />
      : <PageHero icon="cash-outline" title="Record payment" text="Money you paid to a supplier" />}>
      <SectionCard icon="wallet-outline" tone="ok" title="Payment">
        <Picker label="Supplier" icon="storefront-outline" value={shopId} onChange={(v) => { setShopId(v); setManual({}); }} error={errors.shop} options={(shops.data ?? []).map((s) => ({ value: s.id, label: s.shop_name }))} />
        <Field label={`Amount (${currency})`} icon="cash-outline" value={amount} onChangeText={setAmount} keyboardType="decimal-pad" error={errors.amount} placeholder="0.00" />
        {shopId && mode !== 'manual' && owedCents > 0 && toCents(amt ?? 0) !== owedCents ? (
          <Button title={`Pay all: ${formatMoney(fromCents(owedCents), currency)}`} icon="flash-outline" kind="secondary" compact onPress={() => setAmount(fromCents(owedCents).toFixed(2))}
            style={{ alignSelf: 'flex-start', marginTop: 0, marginBottom: 14 }} />
        ) : null}
        <T v="smallStrong" style={{ marginBottom: 6 }}>Payment method</T>
        <Chips<PaymentMethod> wrap value={method} onChange={setMethod} options={PAYMENT_METHODS} />
        <DateField label="Payment date" value={date} onChange={setDate} error={errors.date} maximumDate={todayISO()} />
        <Field label="Reference number (optional)" icon="barcode-outline" value={reference} onChangeText={setReference} placeholder="Cheque or transfer number" />
        <Field label="Notes (optional)" icon="create-outline" value={notes} onChangeText={setNotes} multiline placeholder="Anything to remember" />
      </SectionCard>

      <SectionCard icon="git-branch-outline" title="Apply to invoices" text="Which invoices does this money pay?">
      <Segmented<Mode> value={mode} onChange={setMode} options={[{ value: 'auto', label: 'Oldest first' }, { value: 'manual', label: 'Choose' }, { value: 'none', label: 'Later' }]} />
      {!shopId ? <Muted>Select a supplier to see open invoices.</Muted>
        : open.isLoading ? <Muted>Loading invoices...</Muted>
        : invoices.length === 0 ? <Empty icon="checkmark-done-outline" text="This supplier has no outstanding invoices. The payment will be kept as credit." />
        : null}
      {mode === 'none' && shopId ? <Muted>The payment is saved as credit. You can apply it to invoices later from the payment screen.</Muted> : null}

      {mode === 'auto' && fifo ? (
        <View>
          <Muted style={{ marginBottom: 8 }}>The oldest invoices are settled first:</Muted>
          {fifo.allocations.map((a) => {
            const inv = open.data?.find((p) => p.purchase_id === a.purchaseId);
            return (
              <View key={a.purchaseId} style={{ paddingVertical: 10, borderTopWidth: 1, borderTopColor: colors.border }}>
                <Row>
                  <View><T v="bodyStrong">Invoice {inv?.invoice_number}</T><Muted>{formatDate(inv?.purchase_date)}</Muted></View>
                  <Money color={colors.ok}>{formatMoney(a.amount, currency)}</Money>
                </Row>
              </View>
            );
          })}
          {fifo.unallocated > 0 ? <Muted>Left as credit: {formatMoney(fifo.unallocated, currency)}</Muted> : null}
        </View>
      ) : null}

      {mode === 'manual' ? (
        <View>
          {(open.data ?? []).map((p) => (
            <View key={p.purchase_id} style={{ padding: 14, paddingBottom: 2, marginBottom: 12, borderRadius: radii.lg, borderWidth: p.purchase_id === purchaseId ? 2 : 1, borderColor: p.purchase_id === purchaseId ? colors.accent : colors.border }}>
              <Row>
                <T v="bodyStrong">Invoice {p.invoice_number}</T>
                <Muted>{formatDate(p.purchase_date)}</Muted>
              </Row>
              <Row style={{ marginBottom: 8 }}>
                <Muted>Outstanding {formatMoney(p.outstanding, currency)}</Muted>
                <Button title="Pay full" kind="ghost" compact onPress={() => setManual({ ...manual, [p.purchase_id]: fromCents(toCents(p.outstanding)).toFixed(2) })} style={{ marginTop: 0, marginBottom: 0 }} />
              </Row>
              <Field label="Amount to settle" value={manual[p.purchase_id] ?? ''} onChangeText={(v) => setManual({ ...manual, [p.purchase_id]: v })} keyboardType="decimal-pad" placeholder="0.00" />
            </View>
          ))}
          {amt ? (
            <View style={{ backgroundColor: manualUsedCents > toCents(amt) ? colors.dangerBg : colors.surfaceAlt, borderRadius: radii.md, padding: 12, marginBottom: 12 }}>
              <Row><Muted>Used</Muted><T v="smallStrong">{formatMoney(fromCents(manualUsedCents), currency)} of {formatMoney(amt, currency)}</T></Row>
            </View>
          ) : null}
          <ErrorText>{errors.alloc}</ErrorText>
        </View>
      ) : null}

      </SectionCard>

      <Button title="Record payment" icon="checkmark" kind="accent" onPress={() => save.mutate()} loading={save.isPending} style={{ minHeight: 54, borderRadius: radii.lg }} />
    </Screen>
  );
}
