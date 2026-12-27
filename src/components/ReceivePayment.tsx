import React, { useRef, useState } from 'react';
import { View } from 'react-native';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useBusiness } from '../context/BusinessContext';
import { showAlert } from '../lib/alert';
import { isValidISODate, todayISO } from '../lib/dates';
import { invoiceError, paidCents, PayMode, planPayment } from '../lib/invoices';
import { PAYMENT_METHODS } from '../lib/labels';
import { formatMoney, fromCents, toCents } from '../lib/money';
import { supabase, unwrap } from '../lib/supabase';
import type { Invoice, PaymentMethod } from '../lib/types';
import { randomId } from '../lib/uuid';
import { colors, radii } from '../theme';
import { SectionCard } from './heroes';
import { useToast } from './toast';
import { Button, Chips, DateField, Field, Muted, Row, Segmented, T } from './ui';

/** "How is the customer paying?" Full, part or credit for a new invoice. Later: full or part of the rest. */
export function ReceivePayment({ invoice }: { invoice: Invoice }) {
  const qc = useQueryClient();
  const toast = useToast();
  const { currency } = useBusiness();
  const isNew = invoice.status === 'draft';
  const balance = toCents(invoice.total_amount) - paidCents(invoice);
  const money = (cents: number) => formatMoney(fromCents(cents), currency);

  const [mode, setMode] = useState<PayMode>('full');
  const [given, setGiven] = useState(fromCents(balance).toFixed(2));
  const [method, setMethod] = useState<PaymentMethod>('cash');
  const [reference, setReference] = useState('');
  const [paidOn, setPaidOn] = useState(todayISO());
  const [due, setDue] = useState(invoice.due_date);
  const [tried, setTried] = useState(false);
  const requestId = useRef(randomId());

  const plan = planPayment(mode, given, balance);
  const dueError = mode !== 'full' && (!isValidISODate(due) || due < invoice.invoice_date) ? 'Pick a date on or after the invoice date' : null;
  const dateError = mode !== 'credit' && (!isValidISODate(paidOn) || paidOn > todayISO()) ? 'Pick a date that is not in the future' : null;

  function changeMode(next: PayMode) {
    setMode(next);
    setTried(false);
    setGiven(next === 'full' ? fromCents(balance).toFixed(2) : '');
  }

  const save = useMutation({
    mutationFn: async () => {
      setTried(true);
      if (plan.error || dueError || dateError) throw new Error('validation');
      if (mode === 'credit') {
        unwrap(await supabase.rpc('set_invoice_status', { p_invoice: invoice.id, p_status: 'sent', p_due: due }));
        return 'Saved as credit';
      }
      unwrap(await supabase.rpc('record_invoice_payment', {
        p_invoice: invoice.id, p_amount: fromCents(plan.receivedCents), p_method: method, p_date: paidOn,
        p_reference: method === 'cash' ? null : reference.trim() || null, p_due: mode === 'part' ? due : null, p_client_ref: requestId.current,
      }));
      requestId.current = randomId();
      return mode === 'full' ? 'Fully paid' : `Saved. Still owes ${money(plan.restCents)}`;
    },
    onSuccess: async (message) => { toast.show(message); await qc.invalidateQueries(); },
    onError: (e: Error) => { if (e.message !== 'validation') showAlert('Could not save', invoiceError(e.message)); },
  });

  const options: { value: PayMode; label: string }[] = [
    { value: 'full', label: 'Full' }, { value: 'part', label: 'Part' }, ...(isNew ? [{ value: 'credit' as const, label: 'Credit' }] : []),
  ];
  return (
    <SectionCard icon="cash-outline" tone="ok" title={isNew ? 'How is the customer paying?' : 'Receive a payment'} text={`${isNew ? 'Invoice total' : 'Still owes'} ${money(balance)}`}>
      <Segmented<PayMode> value={mode} onChange={changeMode} options={options} />
      {mode === 'credit' ? <Muted style={{ marginBottom: 12 }}>Nothing is paid now. The whole amount is added to what this customer owes.</Muted> : (
        <>
          <Field label="Amount the customer gave" icon="cash-outline" value={given} onChangeText={setGiven} keyboardType="decimal-pad" placeholder="0.00" error={tried ? plan.error : null} />
          {!plan.error && (plan.changeCents > 0 || plan.restCents > 0) ? (
            <View style={{ backgroundColor: plan.changeCents > 0 ? colors.infoBg : colors.warnBg, borderRadius: radii.md, padding: 12, marginBottom: 14 }}>
              <Row><T v="small">{plan.changeCents > 0 ? 'Change to give back' : 'Still to pay'}</T><T v="bodyStrong">{money(plan.changeCents || plan.restCents)}</T></Row>
            </View>
          ) : null}
          <T v="smallStrong" style={{ marginBottom: 6 }}>Payment method</T>
          <Chips<PaymentMethod> wrap value={method} onChange={setMethod} options={PAYMENT_METHODS} />
          {method !== 'cash' ? <Field label="Reference number (optional)" icon="barcode-outline" value={reference} onChangeText={setReference} placeholder="Cheque or transfer number" /> : null}
          <DateField label="Received on" value={paidOn} onChange={setPaidOn} maximumDate={todayISO()} error={tried ? dateError : null} />
        </>
      )}
      {mode !== 'full' ? <DateField label={mode === 'credit' ? 'Customer will pay by' : 'Rest to be paid by'} value={due} onChange={setDue} minimumDate={invoice.invoice_date} error={tried ? dueError : null} /> : null}
      <Button title={mode === 'full' ? 'Save full payment' : mode === 'part' ? 'Save part payment' : 'Save as credit'} icon="checkmark" kind="accent"
        onPress={() => save.mutate()} loading={save.isPending} style={{ marginBottom: 0, minHeight: 54, borderRadius: radii.lg }} />
    </SectionCard>
  );
}
