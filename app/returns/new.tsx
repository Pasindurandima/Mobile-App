import React, { useMemo, useRef, useState } from 'react';
import { Pressable, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase, unwrap } from '../../src/lib/supabase';
import { useBusiness } from '../../src/context/BusinessContext';
import { showAlert } from '../../src/lib/alert';
import { formatDate, isValidISODate, todayISO } from '../../src/lib/dates';
import { PAYMENT_METHODS } from '../../src/lib/labels';
import { formatMoney, fromCents, parseMoneyOrZero, parseQty, toCents } from '../../src/lib/money';
import { InvoiceLine, returnError, returnLines, returnSplit, SalesReturn } from '../../src/lib/returns';
import { cleanCode } from '../../src/lib/scan';
import { canWrite, Invoice, InvoicePayment, PaymentMethod, SerialDetail } from '../../src/lib/types';
import { randomId } from '../../src/lib/uuid';
import { ListHero, SectionCard } from '../../src/components/heroes';
import { Scanner, useScanner } from '../../src/components/Scanner';
import { useToast } from '../../src/components/toast';
import { Button, Card, Chips, DateField, Empty, Field, KV, Muted, QueryState, Row, Screen, Segmented, T } from '../../src/components/ui';
import { colors, radii } from '../../src/theme';

interface LinePick { qty: string; restock: boolean; serials: string[] }
const EMPTY: LinePick = { qty: '', restock: true, serials: [] };

/** Items a customer brings back on an invoice: back to stock or kept out as faulty, and the money settled. */
export default function NewReturn() {
  const { invoice: invoiceId } = useLocalSearchParams<{ invoice: string }>();
  const router = useRouter();
  const qc = useQueryClient();
  const toast = useToast();
  const { currency, role } = useBusiness();
  const money = (cents: number) => formatMoney(fromCents(cents), currency);

  const invoice = useQuery({
    queryKey: ['invoice', invoiceId],
    queryFn: async () => unwrap(await supabase.from('invoices').select('*, customers(customer_name, phone, email, address)').eq('id', invoiceId).single()) as unknown as Invoice,
  });
  const items = useQuery({
    queryKey: ['invoice-items', invoiceId],
    queryFn: async () => unwrap(await supabase.from('invoice_items').select('*').eq('invoice_id', invoiceId).order('line_no')) as unknown as InvoiceLine[],
  });
  const earlier = useQuery({
    queryKey: ['invoice-returns', invoiceId],
    queryFn: async () => {
      const { data, error } = await supabase.from('sales_returns').select('*, sales_return_items(*)').eq('invoice_id', invoiceId).order('created_at');
      if (error) throw new Error(returnError(error.message));
      return data as unknown as SalesReturn[];
    },
  });
  const payments = useQuery({
    queryKey: ['invoice-payments', invoiceId],
    queryFn: async () => unwrap(await supabase.from('invoice_payments').select('*').eq('invoice_id', invoiceId).order('created_at')) as unknown as InvoicePayment[],
  });
  const units = useQuery({
    queryKey: ['invoice-serials', invoiceId],
    queryFn: async () => ((await supabase.from('serial_details').select('*').eq('invoice_id', invoiceId)).data ?? []) as SerialDetail[],
  });

  const [picks, setPicks] = useState<Record<number, LinePick>>({});
  const [reason, setReason] = useState('');
  const [date, setDate] = useState(todayISO());
  const [refund, setRefund] = useState<string | null>(null);
  const [method, setMethod] = useState<PaymentMethod>('cash');
  const [tried, setTried] = useState(false);
  const requestId = useRef(randomId());
  const scanner = useScanner();
  const latest = useRef(picks);
  latest.current = picks;

  const i = invoice.data;
  const lines = useMemo(() => (i && items.data && earlier.data ? returnLines(items.data, i, earlier.data) : []), [i, items.data, earlier.data]);
  const open = lines.filter((l) => l.left > 0);
  const unitsOf = (name: string) => (units.data ?? []).filter((u) => u.product_name.trim().toLowerCase() === name.trim().toLowerCase());
  const pick = (line: number) => picks[line] ?? EMPTY;
  const setPick = (line: number, patch: Partial<LinePick>) => {
    const next = { ...latest.current, [line]: { ...(latest.current[line] ?? EMPTY), ...patch } };
    latest.current = next; setPicks(next);
  };

  // Each chosen line, checked.
  const errors: Record<number, string> = {};
  let valueCents = 0;
  const chosen = open.flatMap((l) => {
    const p = pick(l.line_no);
    if (!p.qty.trim() && !p.serials.length) return [];
    const q = parseQty(p.qty || String(p.serials.length));
    if (q === null || q <= 0) { errors[l.line_no] = 'Enter a quantity above 0'; return []; }
    if (q > l.left) { errors[l.line_no] = `Only ${l.left} can still come back`; return []; }
    if (p.serials.length > q) { errors[l.line_no] = 'More serial numbers than units'; return []; }
    valueCents += Math.round(q * l.unitCents);
    return [{ line_no: l.line_no, quantity: q, restock: p.restock, serials: p.serials }];
  });
  const realPaidCents = (payments.data ?? []).filter((p) => p.status === 'active' && p.payment_method !== 'return_credit').reduce((n, p) => n + toCents(p.amount), 0);
  const split = i ? returnSplit({ valueCents, inv: i, realPaidCents, earlier: earlier.data ?? [] }) : { valueCents: 0, creditCents: 0, refundableCents: 0 };
  const refundText = refund ?? (split.refundableCents ? fromCents(split.refundableCents).toFixed(2) : '');
  const refundValue = parseMoneyOrZero(refundText);
  const refundCents = refundValue === null ? -1 : toCents(refundValue);
  const refundError = refundCents < 0 ? 'Enter a valid amount' : refundCents > split.refundableCents ? `At most ${money(split.refundableCents)}` : null;
  const dateError = !isValidISODate(date) || date > todayISO() ? 'Pick a date that is not in the future' : i && date < i.invoice_date ? 'Pick a date on or after the invoice date' : null;

  function onScan(raw: string) {
    const code = cleanCode(raw);
    const unit = (units.data ?? []).find((u) => u.serial.toUpperCase() === code.toUpperCase());
    if (!unit) return { tone: 'error' as const, message: `${code} is not on this invoice` };
    const line = open.find((l) => l.product_name.trim().toLowerCase() === unit.product_name.trim().toLowerCase());
    if (!line) return { tone: 'error' as const, message: `${unit.product_name} cannot come back any more` };
    const p = latest.current[line.line_no] ?? EMPTY;
    if (p.serials.includes(unit.serial)) return { tone: 'unknown' as const, message: `${unit.serial} is already chosen` };
    const serials = [...p.serials, unit.serial];
    const q = parseQty(p.qty) ?? 0;
    setPick(line.line_no, { serials, qty: String(Math.min(line.left, Math.max(q, serials.length))) });
    return { tone: 'ok' as const, message: unit.product_name, detail: `S/N ${unit.serial} · ${serials.length} chosen` };
  }

  const save = useMutation({
    mutationFn: async () => {
      setTried(true);
      if (!chosen.length || Object.keys(errors).length || refundError || dateError) throw new Error('validation');
      const id = unwrap(await supabase.rpc('create_sales_return', {
        p_invoice: invoiceId, p_date: date, p_reason: reason.trim() || null, p_items: chosen,
        p_refund: fromCents(refundCents), p_refund_method: refundCents > 0 ? method : null, p_client_ref: requestId.current,
      })) as unknown as string;
      return id;
    },
    onSuccess: async (id) => {
      await qc.invalidateQueries();
      toast.show('Return saved');
      router.replace({ pathname: '/returns/[id]', params: { id } });
    },
    onError: (e: Error) => { if (e.message !== 'validation') showAlert('Could not save the return', returnError(e.message)); },
  });

  if (!canWrite(role)) return <Screen><Empty icon="lock-closed-outline" title="View only" text="Your role cannot record returns." /></Screen>;
  const loading = invoice.isLoading || items.isLoading || earlier.isLoading || payments.isLoading;
  return (
    <Screen hero={<ListHero label={i ? `Return on ${i.invoice_number}` : 'Return'} value={i?.customers?.customer_name ?? null}
      note={i ? `Invoice of ${formatDate(i.invoice_date)} · ${formatMoney(i.total_amount, currency)}` : undefined} />}>
      <QueryState isLoading={loading} error={invoice.error || items.error || earlier.error || payments.error}>
        {i && i.status !== 'sent' && i.status !== 'paid' ? <Empty icon="alert-circle-outline" title="Not possible" text="Only an invoice given to the customer can have returns." /> : i ? (
          <>
            {!open.length ? <Empty icon="checkmark-done-outline" title="Everything came back" text="All items on this invoice have already been returned." /> : (
              <>
                {(units.data ?? []).length ? (
                  <>
                    <Button title="Scan returned units" icon="scan-outline" kind="primary" onPress={scanner.open} style={{ marginTop: 0 }} />
                    <Scanner visible={scanner.visible} onClose={scanner.close} continuous title="Returned units" hint="Scan the S/N of each unit coming back" manualLabel="Type a serial number" onCode={onScan} />
                  </>
                ) : null}
                <T v="smallStrong" style={{ marginBottom: 8 }}>What came back?</T>
                {open.map((l) => {
                  const p = pick(l.line_no);
                  const lineUnits = unitsOf(l.product_name);
                  return (
                    <Card key={l.line_no} style={{ borderRadius: 22, padding: 18 }}>
                      <T v="bodyStrong">{l.product_name}</T>
                      <Muted>Sold {l.sold}{l.returned ? ` · ${l.returned} already back` : ''} · {money(l.unitCents)} each</Muted>
                      <View style={{ height: 10 }} />
                      <Field label={`Quantity coming back (up to ${l.left})`} value={p.qty} onChangeText={(v) => setPick(l.line_no, { qty: v })} keyboardType="decimal-pad"
                        placeholder="0" error={tried ? errors[l.line_no] : null} accessibilityLabel={`Quantity of ${l.product_name} coming back`} />
                      {lineUnits.length ? (
                        <View style={{ marginBottom: 12 }}>
                          <Muted style={{ marginBottom: 6 }}>Tap the units coming back</Muted>
                          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                            {lineUnits.map((u) => {
                              const on = p.serials.includes(u.serial);
                              return (
                                <Pressable key={u.id} accessibilityRole="checkbox" accessibilityState={{ checked: on }} accessibilityLabel={`Serial ${u.serial}`}
                                  onPress={() => {
                                    const serials = on ? p.serials.filter((s) => s !== u.serial) : [...p.serials, u.serial];
                                    const q = parseQty(p.qty) ?? 0;
                                    setPick(l.line_no, { serials, qty: on ? p.qty : String(Math.min(l.left, Math.max(q, serials.length))) });
                                  }}
                                  style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12, minHeight: 36, borderRadius: radii.pill, borderWidth: 1,
                                    borderColor: on ? colors.primary : colors.border, backgroundColor: on ? colors.primary : colors.card }}>
                                  <Ionicons name={on ? 'checkmark' : 'barcode-outline'} size={14} color={on ? '#fff' : colors.muted} />
                                  <T v="small" color={on ? '#fff' : colors.text} style={{ marginLeft: 4 }}>{u.serial}</T>
                                </Pressable>
                              );
                            })}
                          </View>
                        </View>
                      ) : null}
                      <Segmented<'good' | 'faulty'> value={p.restock ? 'good' : 'faulty'} onChange={(v) => setPick(l.line_no, { restock: v === 'good' })}
                        options={[{ value: 'good', label: 'Good, back to stock' }, { value: 'faulty', label: 'Faulty' }]} />
                      {!p.restock ? <Muted style={{ marginTop: -4 }}>Kept out of stock{lineUnits.length ? ', and its serial numbers are marked faulty' : ''}. You can open a warranty claim for it.</Muted> : null}
                    </Card>
                  );
                })}
                {tried && !chosen.length && !Object.keys(errors).length ? <T v="small" color={colors.danger} style={{ marginBottom: 10 }}>Enter what came back.</T> : null}

                <SectionCard icon="cash-outline" tone="ok" title="Money" text={chosen.length ? `Items worth ${money(split.valueCents)}` : 'Choose the items first'}>
                  <KV label="Taken off what the customer owes" value={money(split.creditCents)} />
                  <KV label="Can be paid back" value={money(split.refundableCents)} strong />
                  {split.refundableCents > 0 ? (
                    <>
                      <View style={{ height: 8 }} />
                      <Field label="Paid back to the customer" icon="cash-outline" value={refundText} onChangeText={setRefund} keyboardType="decimal-pad"
                        placeholder="0.00" error={tried ? refundError : null} hint="Leave 0 for an exchange, or when you keep the money as store credit." />
                      {refundCents > 0 ? (
                        <>
                          <T v="smallStrong" style={{ marginBottom: 6 }}>Paid back by</T>
                          <Chips<PaymentMethod> wrap value={method} onChange={setMethod} options={PAYMENT_METHODS} />
                        </>
                      ) : null}
                    </>
                  ) : chosen.length ? <Muted style={{ marginTop: 6 }}>Nothing to pay back: the customer had not paid this part yet.</Muted> : null}
                </SectionCard>

                <Field label="Reason (optional)" icon="chatbox-ellipses-outline" value={reason} onChangeText={setReason} placeholder="For example wrong model, not working" />
                <DateField label="Returned on" value={date} onChange={setDate} minimumDate={i.invoice_date} maximumDate={todayISO()} error={tried ? dateError : null} />
                <Row style={{ marginTop: 4 }}>
                  <Button title="Save return" icon="checkmark" kind="accent" onPress={() => save.mutate()} loading={save.isPending} style={{ flex: 1, minHeight: 54, borderRadius: radii.lg }} />
                </Row>
              </>
            )}
          </>
        ) : null}
      </QueryState>
    </Screen>
  );
}
