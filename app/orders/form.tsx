import React, { useEffect, useState } from 'react';
import { View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase, unwrap } from '../../src/lib/supabase';
import { useBusiness } from '../../src/context/BusinessContext';
import { showAlert } from '../../src/lib/alert';
import { isValidISODate, todayISO } from '../../src/lib/dates';
import { CHANNELS, COURIERS, defaultPaymentType, inventoryError, OnlineOrder, PAYMENT_TYPES, PaymentType, PAYOUT_TEXT } from '../../src/lib/inventory';
import { isCharge } from '../../src/lib/invoices';
import { ItemDraft, newItem, parseItems } from '../../src/lib/items';
import { formatMoney, fromCents, parseMoneyOrZero, toCents } from '../../src/lib/money';
import { canWrite } from '../../src/lib/types';
import { rememberProducts } from '../../src/lib/useProducts';
import { loadSerials, saveBarcodes, saveSerials, serialProblems, withLoadedSerials } from '../../src/lib/serialSave';
import { ScanField } from '../../src/components/ScanField';
import { BrandHero, onHero } from '../../src/components/BrandHero';
import { PageHero, SectionCard } from '../../src/components/heroes';
import { ItemsEditor } from '../../src/components/ItemsEditor';
import { Button, Chips, DateField, Empty, ErrorText, Field, Money, Muted, QueryState, Row, Screen, SectionHeader, T } from '../../src/components/ui';
import { colors, radii } from '../../src/theme';

type Line = { product_name: string; quantity: number; unit_price: number };

/** New or still-to-send order: Daraz, cash on delivery, or paid before delivery. */
export default function OrderForm() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const router = useRouter();
  const qc = useQueryClient();
  const { business, role, currency } = useBusiness();
  const bid = business?.id ?? '';
  const [channel, setChannel] = useState('Daraz');
  const [payType, setPayType] = useState<PaymentType>('platform');
  const [number, setNumber] = useState('');
  const [date, setDate] = useState(todayISO());
  const [buyer, setBuyer] = useState('');
  const [phone, setPhone] = useState('');
  const [address, setAddress] = useState('');
  const [courier, setCourier] = useState('');
  const [tracking, setTracking] = useState('');
  const [delivery, setDelivery] = useState('');
  const [payout, setPayout] = useState('');
  const [paidNow, setPaidNow] = useState('');
  const [paidOn, setPaidOn] = useState(todayISO());
  const [notes, setNotes] = useState('');
  const [items, setItems] = useState<ItemDraft[]>([newItem()]);
  const [errors, setErrors] = useState<Record<string, string>>({});

  const existing = useQuery({
    queryKey: ['order-edit', id], enabled: !!id,
    queryFn: async () => ({
      o: unwrap(await supabase.from('online_orders').select('*').eq('id', id!).single()) as unknown as OnlineOrder,
      lines: unwrap(await supabase.from('online_order_items').select('*').eq('order_id', id!).order('line_no')) as unknown as Line[],
    }),
  });
  useEffect(() => {
    const d = existing.data;
    if (!d) return;
    const o = d.o;
    setChannel(o.channel); setPayType(o.payment_type); setNumber(o.order_number); setDate(o.order_date);
    setBuyer(o.customer_name ?? ''); setPhone(o.customer_phone ?? ''); setAddress(o.delivery_address ?? '');
    setCourier(o.courier ?? ''); setTracking(o.tracking_number ?? ''); setDelivery(Number(o.delivery_charge) ? String(Number(o.delivery_charge)) : '');
    setPayout(o.payout_amount !== null ? String(Number(o.payout_amount)) : ''); setNotes(o.notes ?? '');
    setItems(d.lines.map((l) => ({ ...newItem(), name: l.product_name, qty: String(Number(l.quantity)), price: String(Number(l.unit_price)) })));
    if (id) loadSerials('order_id', id).then((map) => { if (map.size) setItems((now) => withLoadedSerials(now, map)); });
  }, [existing.data]);

  function pickChannel(c: string) { setChannel(c); if (!id) setPayType(defaultPaymentType(c)); }

  const parsed = parseItems(items);
  const charge = parseMoneyOrZero(delivery) ?? 0;
  const totalCents = toCents(parsed.subtotal) + toCents(charge);
  const platform = payType === 'platform';
  const prepaid = payType === 'prepaid';

  const save = useMutation({
    mutationFn: async () => {
      const e: Record<string, string> = {};
      if (platform && !number.trim()) e.number = `Enter the ${channel} order number`;
      if (!isValidISODate(date) || date > todayISO()) e.date = 'Pick a date that is not in the future';
      if (!platform && !buyer.trim()) e.buyer = 'Enter the buyer name for the courier';
      if (phone.trim() && !/^[0-9+\-\s]{6,20}$/.test(phone.trim())) e.phone = 'Phone may contain digits, +, - and spaces only';
      const p = parseItems(items);
      Object.assign(e, p.errors);
      if (parseMoneyOrZero(delivery) === null) e.delivery = 'Enter an amount (max 2 decimals), or leave it empty';
      const pay = payout.trim() ? parseMoneyOrZero(payout) : null;
      if (payout.trim() && pay === null) e.payout = 'Enter an amount (max 2 decimals), or leave it empty';
      const got = prepaid && !id && paidNow.trim() ? parseMoneyOrZero(paidNow) : null;
      if (prepaid && !id && paidNow.trim() && !got) e.paidNow = 'Enter the amount the buyer paid';
      if (got && (!isValidISODate(paidOn) || paidOn > todayISO())) e.paidOn = 'Pick a date that is not in the future';
      setErrors(e);
      if (Object.keys(e).length) throw new Error('validation');
      const problem = await serialProblems(bid, 'sale', id ?? null, items);
      if (problem) { showAlert('Check the serial numbers', problem); throw new Error('validation'); }
      const saved = unwrap(await supabase.rpc('save_online_order', {
        p_id: id ?? null, p_business: bid, p_channel: channel, p_payment_type: payType, p_order_number: number.trim() || null, p_date: date,
        p_customer: buyer.trim() || null, p_phone: phone.trim() || null, p_address: address.trim() || null,
        p_courier: platform ? null : courier.trim() || null, p_tracking: tracking.trim() || null,
        p_delivery_charge: parseMoneyOrZero(delivery) ?? 0, p_payout: got ?? pay, p_notes: notes.trim() || null,
        p_items: p.items.map(({ product_name, quantity, unit_price }) => ({ product_name, quantity, unit_price })),
      })) as string;
      // Paid before delivery: the money is already here.
      if (got) unwrap(await supabase.rpc('set_online_order_payout', { p_order: saved, p_amount: got, p_date: paidOn }));
      await rememberProducts(bid, p.items.filter((i) => !isCharge(i.product_name)), 'quotation');
      await saveBarcodes(bid, items);
      await saveSerials(bid, 'order', saved, items, !!id);
      return saved;
    },
    onSuccess: async (saved) => {
      await qc.invalidateQueries();
      if (id) router.back();
      else router.replace({ pathname: '/orders/[id]', params: { id: saved } });
    },
    onError: (e: Error) => { if (e.message !== 'validation') showAlert('Could not save the order', inventoryError(e.message)); },
  });

  if (!canWrite(role)) return <Screen><Empty icon="lock-closed-outline" title="View only" text="Your role cannot add orders." /></Screen>;
  return (
    <Screen hero={<PageHero icon="cart-outline" title={id ? 'Edit order' : 'New order'} text="The items are taken from your stock" />}>
      <QueryState isLoading={!!id && existing.isLoading} error={existing.error}>
        <SectionCard icon="cart-outline" tone="accent" title="Order">
          <T v="smallStrong" style={{ marginBottom: 6 }}>Order came from</T>
          <Chips wrap value={CHANNELS.includes(channel) ? channel : 'Other'} onChange={pickChannel} options={CHANNELS.map((c) => ({ value: c, label: c }))} />
          <T v="smallStrong" style={{ marginBottom: 6 }}>How is it paid?</T>
          <Chips wrap value={payType} onChange={setPayType} options={PAYMENT_TYPES} />
          <Field label={platform ? `${channel} order number` : 'Order number (optional)'} icon="barcode-outline" value={number} onChangeText={setNumber} error={errors.number}
            autoCapitalize="characters" autoCorrect={false} placeholder={platform ? 'From the seller centre' : 'Empty: made for you, like ORD-2026-001'} editable={!(id && !platform)} />
          <DateField label="Order date" value={date} onChange={setDate} error={errors.date} maximumDate={todayISO()} />
        </SectionCard>

        <SectionCard icon="location-outline" tone="info" title="Delivery" text={platform ? 'Optional for online shop orders' : 'For the courier'}>
          <Field label={platform ? 'Buyer name (optional)' : 'Buyer name'} icon="person-outline" value={buyer} onChangeText={setBuyer} error={errors.buyer} />
          <Field label="Buyer phone (optional)" icon="call-outline" value={phone} onChangeText={setPhone} keyboardType="phone-pad" placeholder="077 123 4567" error={errors.phone} />
          <Field label="Delivery address (optional)" icon="location-outline" value={address} onChangeText={setAddress} multiline />
          {!platform ? (
            <>
              <T v="smallStrong" style={{ marginBottom: 6 }}>Courier</T>
              <Chips wrap value={COURIERS.includes(courier) ? courier : ''} onChange={(c) => setCourier(c === courier ? '' : c)} options={COURIERS.map((c) => ({ value: c, label: c }))} />
              <Field label="Courier name" icon="bicycle-outline" value={courier} onChangeText={setCourier} placeholder="Choose above or type another" />
            </>
          ) : null}
          <ScanField label="Tracking number (optional)" icon="navigate-outline" value={tracking} onChangeText={setTracking} placeholder="Scan the courier label, or add it later" scanTitle="Scan tracking number" />
        </SectionCard>

        <SectionHeader title="Items sent" />
        <ItemsEditor kind="quotation" stockCheck usualPrice="note" scan="sale" docId={id ?? null} items={items} onChange={setItems} errors={errors} currency={currency} />

        <SectionCard icon="wallet-outline" tone="ok" title="Money">
          {!platform ? <Field label="Delivery charge to the buyer (optional)" icon="bicycle-outline" value={delivery} onChangeText={setDelivery} keyboardType="decimal-pad" placeholder="0.00" error={errors.delivery} /> : null}
          {prepaid && !id ? (
            <>
              <Field label="Amount the buyer paid (optional)" icon="cash-outline" value={paidNow} onChangeText={setPaidNow} keyboardType="decimal-pad" placeholder={fromCents(totalCents).toFixed(2)} error={errors.paidNow}
                hint="Leave empty if the money has not arrived yet" />
              {paidNow.trim() ? <DateField label="Paid on" value={paidOn} onChange={setPaidOn} maximumDate={todayISO()} error={errors.paidOn} /> : null}
            </>
          ) : (
            <Field label={`Expected: ${PAYOUT_TEXT[payType].expected.toLowerCase()} (optional)`} icon="cash-outline" value={payout} onChangeText={setPayout} keyboardType="decimal-pad"
              placeholder={fromCents(totalCents).toFixed(2)} error={errors.payout} />
          )}
          <Field label="Notes (optional)" icon="create-outline" value={notes} onChangeText={setNotes} multiline placeholder="Anything to remember" />
          {payType === 'cod' ? <Muted>The courier collects {formatMoney(fromCents(totalCents), currency)} from the buyer. Record it when the courier sends you the money.</Muted> : null}
        </SectionCard>

        <BrandHero style={{ borderRadius: 20, borderBottomLeftRadius: 20, borderBottomRightRadius: 20, padding: 18, marginBottom: 12 }}>
          {charge > 0 ? <Row style={{ marginBottom: 6 }}><T v="small" color={onHero.soft}>Items {formatMoney(parsed.subtotal, currency)} + delivery {formatMoney(charge, currency)}</T></Row> : null}
          <Row><T v="bodyStrong" color={onHero.soft}>{payType === 'cod' ? 'To collect' : 'Order total'}</T><Money big color={onHero.text}>{formatMoney(fromCents(totalCents), currency)}</Money></Row>
        </BrandHero>
        <ErrorText>{errors._}</ErrorText>
        <View>
          <Button title={id ? 'Save changes' : 'Save order'} icon="checkmark" kind="accent" onPress={() => save.mutate()} loading={save.isPending} style={{ minHeight: 54, borderRadius: radii.lg }} />
        </View>
        {Object.keys(errors).length ? <T v="small" color={colors.danger} style={{ textAlign: 'center' }}>Please fix the fields marked in red.</T> : null}
      </QueryState>
    </Screen>
  );
}
