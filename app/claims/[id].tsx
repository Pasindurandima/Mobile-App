import React, { useState } from 'react';
import { Switch, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase, unwrap } from '../../src/lib/supabase';
import { useBusiness } from '../../src/context/BusinessContext';
import { showAlert } from '../../src/lib/alert';
import { confirmAction } from '../../src/lib/confirm';
import { CLAIM_STATUS, claimDays, claimError, ClaimEvent, claimMessage, ClaimOutcome, EVENT, OUTCOME, WarrantyClaim } from '../../src/lib/claims';
import { formatDate, isValidISODate, todayISO } from '../../src/lib/dates';
import { formatMoney, parseMoneyOrZero } from '../../src/lib/money';
import { canManage, canWrite, SerialDetail, Shop } from '../../src/lib/types';
import { useContact } from '../../src/lib/useContact';
import { ListHero, SectionCard } from '../../src/components/heroes';
import { ScanField } from '../../src/components/ScanField';
import { useToast } from '../../src/components/toast';
import { Badge, Button, Card, DateField, Empty, Field, IconBubble, IconName, KV, Muted, Picker, QueryState, Row, Screen, Segmented, T, toneColors } from '../../src/components/ui';
import { colors, radii } from '../../src/theme';

type Step = 'send' | 'back' | 'close';

/** One warranty claim: where the unit is, what happened, and the next step. */
export default function ClaimDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const qc = useQueryClient();
  const toast = useToast();
  const contact = useContact();
  const { business, currency, role } = useBusiness();
  const bid = business?.id ?? '';
  const today = todayISO();

  const claim = useQuery({
    queryKey: ['claim', id],
    queryFn: async () => {
      const { data, error } = await supabase.from('warranty_claims').select('*, shops(shop_name), invoices(invoice_number)').eq('id', id).single();
      if (error) throw new Error(claimError(error.message));
      return data as unknown as WarrantyClaim;
    },
  });
  const events = useQuery({
    queryKey: ['claim-events', id],
    queryFn: async () => unwrap(await supabase.from('warranty_claim_events').select('*').eq('claim_id', id).order('happened_on').order('created_at')) as unknown as ClaimEvent[],
  });
  const c = claim.data;
  const replacement = useQuery({
    queryKey: ['serial', c?.replacement_serial_id], enabled: !!c?.replacement_serial_id,
    queryFn: async () => unwrap(await supabase.from('serial_details').select('*').eq('id', c!.replacement_serial_id!).single()) as unknown as SerialDetail,
  });
  const shops = useQuery({ queryKey: ['shops', bid], queryFn: async () => unwrap(await supabase.from('shops').select('*').eq('business_id', bid).order('shop_name')) as unknown as Shop[] });

  const [step, setStep] = useState<Step | null>(null);
  const [shop, setShop] = useState<string | null>(null);
  const [outcome, setOutcome] = useState<ClaimOutcome>('repaired');
  const [newSerial, setNewSerial] = useState('');
  const [fromStock, setFromStock] = useState(false);
  const [charge, setCharge] = useState('');
  const [date, setDate] = useState(today);
  const [note, setNote] = useState('');
  const [memo, setMemo] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});

  const run = useMutation({
    mutationFn: async (args: { action: Step | 'note' | 'delete'; body?: Record<string, unknown> }) => {
      unwrap(await supabase.rpc('update_warranty_claim', { p_claim: id, p_action: args.action, p_date: date, p_note: null, ...args.body }));
      return args.action;
    },
    onSuccess: async (action) => {
      if (action === 'delete') { router.back(); await qc.invalidateQueries({ queryKey: ['claims'] }); toast.show('Claim deleted'); return; }
      setStep(null); setNote(''); setMemo(''); setNewSerial(''); setCharge(''); setErrors({});
      toast.show(action === 'note' ? 'Note added' : action === 'send' ? 'Sent to the supplier' : action === 'close' ? 'Handed over' : 'Saved');
      await qc.invalidateQueries();
    },
    onError: (e: Error) => showAlert('Could not save', claimError(e.message)),
  });

  function submit() {
    if (!c || !step) return;
    const e: Record<string, string> = {};
    if (!isValidISODate(date) || date > today) e.date = 'Pick a date that is not in the future';
    else if (date < c.received_on) e.date = 'Pick a date on or after the day it came in';
    if (step === 'send' && !shop) e.shop = 'Choose the supplier';
    const chargeValue = parseMoneyOrZero(charge);
    if (step === 'back') {
      if (outcome === 'replaced' && c.serial_id && !newSerial.trim()) e.newSerial = 'Scan the S/N of the new unit';
      if (chargeValue === null) e.charge = 'Enter a valid amount';
    }
    setErrors(e);
    if (Object.keys(e).length) return;
    const body: Record<string, unknown> = { p_note: note.trim() || null };
    if (step === 'send') body.p_shop = shop;
    if (step === 'back') Object.assign(body, { p_outcome: outcome, p_new_serial: outcome === 'replaced' ? newSerial.trim() || null : null,
      p_from_stock: outcome === 'replaced' && fromStock, p_charge: chargeValue || null });
    run.mutate({ action: step, body });
  }
  function openStep(s: Step) {
    setStep(s); setDate(today); setErrors({});
    if (s === 'back') { setOutcome('repaired'); setFromStock(c?.status === 'received'); }
  }

  const write = canWrite(role);
  const money = (n: number) => formatMoney(n, currency);
  const st = c ? CLAIM_STATUS[c.status] : null;
  const message = c ? claimMessage(c, business?.business_name ?? 'us', replacement.data?.serial, money) : '';
  return (
    <Screen hero={<ListHero label={c?.claim_number ?? 'Claim'} value={c?.product_name ?? null}
      note={c ? `${st!.text} · ${claimDays(c, today)} day${claimDays(c, today) === 1 ? '' : 's'} since it came in` : undefined} />}>
      <QueryState isLoading={claim.isLoading} error={claim.error}>
        {c && st ? (
          <>
            <Card style={{ borderRadius: 22, padding: 18 }}>
              <Row style={{ alignItems: 'flex-start' }}>
                <View style={{ flex: 1, marginRight: 8 }}>
                  <T v="h">{c.customer_name}</T>
                  {c.customer_phone ? <Muted>{c.customer_phone}</Muted> : null}
                </View>
                <Badge text={st.text} tone={st.tone} icon={st.icon as IconName} />
              </Row>
              <View style={{ marginTop: 12, padding: 12, borderRadius: radii.md, backgroundColor: c.in_warranty ? colors.okBg : colors.warnBg }}>
                <T v="bodyStrong" color={c.in_warranty ? '#15803D' : colors.warn}>{c.in_warranty ? 'In warranty when it came in' : 'Out of warranty, or no warranty on record'}</T>
                {c.warranty_until ? <T v="small">Warranty until {formatDate(c.warranty_until)}</T> : null}
              </View>
              <View style={{ marginTop: 12 }}>
                <KV label="Product" value={c.product_name} />
                {c.serial_text ? <KV label="S/N" value={c.serial_text} /> : null}
                <KV label="Problem" value={c.problem} />
                <KV label="Received" value={formatDate(c.received_on)} />
                {c.shops?.shop_name ? <KV label="Supplier" value={`${c.shops.shop_name}${c.sent_on ? ` · sent ${formatDate(c.sent_on)}` : ''}`} /> : null}
                {c.outcome ? <KV label="Result" value={`${OUTCOME[c.outcome]}${c.back_on ? ` · ${formatDate(c.back_on)}` : ''}`} /> : null}
                {replacement.data ? <KV label="New unit" value={`S/N ${replacement.data.serial}${replacement.data.warranty_until ? ` · warranty until ${formatDate(replacement.data.warranty_until)}` : ''}`} /> : null}
                {c.replaced_from_stock ? <KV label="Taken from" value="Your stock (1 less)" /> : null}
                {c.charge ? <KV label="Charge" value={money(c.charge)} strong /> : null}
                {c.closed_on ? <KV label="Handed over" value={formatDate(c.closed_on)} /> : null}
              </View>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 10 }}>
                {c.customer_phone ? <Button title="Call" icon="call-outline" kind="secondary" compact onPress={() => contact.call(c.customer_phone)} style={{ marginTop: 0, marginBottom: 0 }} /> : null}
                {c.customer_phone ? <Button title="Send update" icon="logo-whatsapp" kind="secondary" compact accessibilityLabel="Send the customer an update on WhatsApp"
                  onPress={() => contact.whatsApp(c.customer_phone, message)} style={{ marginTop: 0, marginBottom: 0 }} /> : null}
                {c.serial_text && c.serial_id ? <Button title="Unit" icon="barcode-outline" kind="secondary" compact onPress={() => router.push({ pathname: '/warranty', params: { serial: c.serial_text! } })} style={{ marginTop: 0, marginBottom: 0 }} /> : null}
                {c.invoice_id ? <Button title={c.invoices?.invoice_number ?? 'Invoice'} icon="document-outline" kind="secondary" compact onPress={() => router.push({ pathname: '/invoices/[id]', params: { id: c.invoice_id! } })} style={{ marginTop: 0, marginBottom: 0 }} /> : null}
                {c.customer_id ? <Button title="Customer" icon="person-outline" kind="secondary" compact onPress={() => router.push({ pathname: '/customers/[id]', params: { id: c.customer_id! } })} style={{ marginTop: 0, marginBottom: 0 }} /> : null}
              </View>
            </Card>

            {/* Next step */}
            {write && c.status !== 'closed' ? (
              step ? (
                <SectionCard icon={step === 'send' ? 'paper-plane-outline' : step === 'back' ? 'construct-outline' : 'hand-left-outline'} tone="primary"
                  title={step === 'send' ? 'Send to the supplier' : step === 'back' ? (c.status === 'at_supplier' ? 'Back from the supplier' : 'Done in the shop') : 'Hand over to the customer'}>
                  {step === 'send' ? (
                    <>
                      <Picker<string> label="Supplier" icon="storefront-outline" value={shop} onChange={setShop} error={errors.shop}
                        options={(shops.data ?? []).filter((s) => s.is_active).map((s) => ({ value: s.id, label: s.shop_name }))} />
                      {!(shops.data ?? []).length ? <Muted style={{ marginBottom: 8 }}>Add the supplier first in the Suppliers tab.</Muted> : null}
                    </>
                  ) : null}
                  {step === 'back' ? (
                    <>
                      <Segmented<ClaimOutcome> value={outcome} onChange={setOutcome}
                        options={[{ value: 'repaired', label: 'Repaired' }, { value: 'replaced', label: 'Replaced' }, { value: 'rejected', label: 'Rejected' }]} />
                      {outcome === 'replaced' ? (
                        <>
                          {c.serial_id ? <ScanField label="S/N of the new unit" icon="barcode-outline" value={newSerial} onChangeText={setNewSerial} scanTitle="Scan the new unit"
                            placeholder="Scan the new unit" error={errors.newSerial} hint="It takes the old unit's place on the sale, so the warranty ends on the same day." /> : null}
                          <Row style={{ minHeight: 52, marginBottom: 12 }}>
                            <View style={{ flex: 1, marginRight: 12 }}>
                              <T v="bodyStrong">Taken from my stock</T>
                              <Muted>On: stock goes down by one. Off: the supplier gave the new unit.</Muted>
                            </View>
                            <Switch value={fromStock} onValueChange={setFromStock} accessibilityLabel="Taken from my stock" />
                          </Row>
                        </>
                      ) : null}
                      {outcome === 'rejected' ? <Muted style={{ marginBottom: 10 }}>Not covered: the customer gets the same unit back.</Muted> : null}
                      <Field label={`Charge to the customer (${currency}, optional)`} icon="cash-outline" value={charge} onChangeText={setCharge} keyboardType="decimal-pad"
                        placeholder="0.00" error={errors.charge} hint={c.in_warranty ? 'Usually nothing under warranty.' : 'For a repair out of warranty.'} />
                    </>
                  ) : null}
                  {step === 'close' ? <Muted style={{ marginBottom: 10 }}>The customer collected the unit. The claim is closed.</Muted> : null}
                  <DateField label="Date" value={date} onChange={setDate} minimumDate={c.received_on} maximumDate={today} error={errors.date} />
                  <Field label="Note (optional)" icon="chatbox-ellipses-outline" value={note} onChangeText={setNote} placeholder={step === 'send' ? 'For example courier or RMA number' : 'Anything to remember'} />
                  <Row>
                    <Button title="Back" kind="secondary" onPress={() => setStep(null)} style={{ flex: 1, marginRight: 8, marginBottom: 0 }} />
                    <Button title="Save" icon="checkmark" kind="accent" loading={run.isPending} onPress={submit} style={{ flex: 1, marginBottom: 0 }} />
                  </Row>
                </SectionCard>
              ) : (
                <View style={{ marginBottom: 6 }}>
                  {c.status === 'received' ? <Button title="Send to the supplier" icon="paper-plane-outline" kind="primary" onPress={() => openStep('send')} /> : null}
                  {c.status === 'received' ? <Button title="Done in the shop" icon="construct-outline" kind="secondary" onPress={() => openStep('back')} /> : null}
                  {c.status === 'at_supplier' ? <Button title="Back from the supplier" icon="return-down-back-outline" kind="primary" onPress={() => openStep('back')} /> : null}
                  {c.status === 'ready' ? <Button title="Hand over to the customer" icon="hand-left-outline" kind="accent" onPress={() => openStep('close')} /> : null}
                </View>
              )
            ) : null}

            <SectionCard icon="time-outline" tone="info" title="History">
              <QueryState isLoading={events.isLoading} error={events.error}>
                {(events.data ?? []).map((ev, n, all) => {
                  const e = EVENT[ev.action];
                  return (
                    <View key={ev.id} style={{ flexDirection: 'row' }}>
                      <View style={{ alignItems: 'center', marginRight: 12 }}>
                        <IconBubble icon={e.icon as IconName} tone={e.tone} size={34} />
                        {n < all.length - 1 ? <View style={{ width: 2, flex: 1, minHeight: 14, backgroundColor: colors.border }} /> : null}
                      </View>
                      <View style={{ flex: 1, paddingBottom: 14 }}>
                        <T v="bodyStrong">{e.text}</T>
                        <Muted>{formatDate(ev.happened_on)}</Muted>
                        {ev.note ? <T v="small" style={{ marginTop: 2 }}>{ev.note}</T> : null}
                      </View>
                    </View>
                  );
                })}
              </QueryState>
              {write ? (
                <Row style={{ alignItems: 'flex-start', marginTop: 4 }}>
                  <View style={{ flex: 1, marginRight: 8 }}><Field label="Add a note" value={memo} onChangeText={setMemo} placeholder="For example called the supplier" /></View>
                  <Button title="Add" icon="add" kind="secondary" compact disabled={!memo.trim()} loading={run.isPending && !step}
                    onPress={() => { setDate(today); run.mutate({ action: 'note', body: { p_note: memo.trim(), p_date: today } }); }} style={{ marginTop: 27 }} />
                </Row>
              ) : null}
            </SectionCard>

            {canManage(role) && c.status === 'received' ? (
              <Button title="Delete claim" icon="trash-outline" kind="danger"
                onPress={() => confirmAction('Delete this claim?', 'Use this only for a claim opened by mistake.', 'Delete', () => run.mutate({ action: 'delete', body: { p_date: today } }))} />
            ) : null}
            <View style={{ flexDirection: 'row', alignItems: 'center', marginTop: 6 }}>
              <Ionicons name="information-circle-outline" size={14} color={toneColors('muted').fg} />
              <Muted style={{ marginLeft: 6, flex: 1 }}>Give the customer the claim number {c.claim_number}.</Muted>
            </View>
          </>
        ) : <Empty icon="construct-outline" text="Claim not found." />}
      </QueryState>
    </Screen>
  );
}
