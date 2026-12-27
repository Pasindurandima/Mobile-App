import React, { useState } from 'react';
import { View } from 'react-native';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { showAlert } from '../lib/alert';
import { addDaysISO, formatDate, isValidISODate } from '../lib/dates';
import { supabase, unwrap } from '../lib/supabase';
import { useToast } from './toast';
import { Button, Chips, DateField, KV, Muted, Row, T } from './ui';

const TERMS = [7, 14, 30, 60];

/** Due date of a purchase, with a way to set or change it so it shows on the payment calendar. */
export function PurchaseDueDate({ purchaseId, purchaseDate, due, canEdit }: { purchaseId: string; purchaseDate: string; due: string | null; canEdit: boolean }) {
  const qc = useQueryClient();
  const toast = useToast();
  const [editing, setEditing] = useState<string | null>(null);
  const save = useMutation({
    mutationFn: async (value: string | null) => {
      if (value !== null && (!isValidISODate(value) || value < purchaseDate)) throw new Error('Pick a date on or after the purchase date');
      unwrap(await supabase.rpc('set_purchase_due_date', { p_purchase: purchaseId, p_due: value }));
    },
    onSuccess: async () => { setEditing(null); toast.show('Due date saved'); await qc.invalidateQueries(); },
    onError: (e: Error) => showAlert('Could not save the due date',
      /could not find the function/i.test(e.message) ? 'The database needs an update first. Run supabase/migrations/011_purchase_due_date.sql in the Supabase SQL Editor.' : e.message),
  });

  if (editing === null) {
    return (
      <Row style={{ paddingVertical: 6 }}>
        <Muted>Due date</Muted>
        <View style={{ flexDirection: 'row', alignItems: 'center' }}>
          <T v="bodyStrong">{due ? formatDate(due) : 'Not set'}</T>
          {canEdit ? <Button title={due ? 'Change' : 'Set'} kind="ghost" compact onPress={() => setEditing(due ?? addDaysISO(purchaseDate, 30))} style={{ marginTop: 0, marginBottom: 0, marginLeft: 4 }} /> : null}
        </View>
      </Row>
    );
  }
  return (
    <View style={{ marginTop: 6 }}>
      <KV label="Due date" value={<T v="bodyStrong">{due ? formatDate(due) : 'Not set'}</T>} />
      <Chips wrap value={TERMS.map(String).find((n) => editing === addDaysISO(purchaseDate, Number(n))) ?? ''} onChange={(n) => setEditing(addDaysISO(purchaseDate, Number(n)))}
        options={TERMS.map((n) => ({ value: String(n), label: `${n} days` }))} />
      <DateField label="New due date" value={editing} onChange={setEditing} minimumDate={purchaseDate} />
      <Row>
        <Button title="Cancel" kind="secondary" compact onPress={() => setEditing(null)} style={{ flex: 1, marginRight: 8, marginBottom: 0 }} />
        {due ? <Button title="Remove" kind="danger" compact onPress={() => save.mutate(null)} style={{ flex: 1, marginRight: 8, marginBottom: 0 }} /> : null}
        <Button title="Save" compact onPress={() => save.mutate(editing)} loading={save.isPending} style={{ flex: 1, marginBottom: 0 }} />
      </Row>
    </View>
  );
}
