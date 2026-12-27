import React, { useState } from 'react';
import { Image, Pressable, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { usePartnerLogos } from '../lib/branding';
import { confirmAction } from '../lib/confirm';
import { showAlert } from '../lib/alert';
import { MAX_PARTNERS, nameFromFile, partnerError, PartnerLogo } from '../lib/partners';
import { PickedImage, pickImage } from '../lib/pickLogo';
import { supabase } from '../lib/supabase';
import { colors, radii } from '../theme';
import { useToast } from './toast';
import { Button, Card, Field, Muted, QueryState, Row, T } from './ui';

const fail = (e: { message: string } | null) => { if (e) throw new Error(partnerError(e.message)); };

/** Add, name, order and remove the brand logos shown at the bottom of quotations and invoices. Saved straight away. */
export function PartnerLogosField({ businessId }: { businessId: string }) {
  const qc = useQueryClient();
  const toast = useToast();
  const logos = usePartnerLogos(businessId);
  const list = logos.data ?? [];
  const [pending, setPending] = useState<PickedImage | null>(null);
  const [name, setName] = useState('');
  const refresh = () => qc.invalidateQueries({ queryKey: ['partner-logos', businessId] });

  const pick = useMutation({
    mutationFn: () => pickImage([360, 280, 200], 140_000),
    onSuccess: (img) => { if (img) { setPending(img); setName(nameFromFile(img.fileName)); } },
    onError: (e: Error) => showAlert('Could not read the picture', e.message),
  });
  const add = useMutation({
    mutationFn: async () => {
      const img = pending!;
      const next = list.reduce((n, l) => Math.max(n, l.position + 1), 0);
      const { error } = await supabase.from('partner_logos').insert({ business_id: businessId, name: name.trim(), logo: img.dataUrl, width: img.width, height: img.height, position: next });
      fail(error);
      await refresh();
    },
    onSuccess: () => { toast.show(`${name.trim()} added`); setPending(null); setName(''); },
    onError: (e: Error) => showAlert('Could not save the logo', e.message),
  });
  const remove = useMutation({
    mutationFn: async (l: PartnerLogo) => { fail((await supabase.from('partner_logos').delete().eq('id', l.id)).error); await refresh(); return l.name; },
    onSuccess: (n) => toast.show(`${n} removed`),
    onError: (e: Error) => showAlert('Could not remove', e.message),
  });
  // Moves a logo one place by giving every logo its new position.
  const move = useMutation({
    mutationFn: async ({ from, to }: { from: number; to: number }) => {
      const order = [...list];
      const [l] = order.splice(from, 1);
      order.splice(to, 0, l);
      const changed = order.map((x, i) => ({ x, i })).filter(({ x, i }) => x.position !== i);
      for (const { x, i } of changed) fail((await supabase.from('partner_logos').update({ position: i }).eq('id', x.id)).error);
      await refresh();
    },
    onError: (e: Error) => showAlert('Could not move', e.message),
  });
  const busy = add.isPending || remove.isPending || move.isPending;

  return (
    <Card>
      <Row style={{ marginBottom: 4 }}>
        <View style={{ flex: 1, marginRight: 8 }}>
          <T v="bodyStrong">Partner brand logos</T>
          <Muted>{list.length} of {MAX_PARTNERS}. Shown in this order at the bottom of every quotation and invoice.</Muted>
        </View>
      </Row>
      <QueryState isLoading={logos.isLoading} error={logos.error} onRetry={() => logos.refetch()}>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginTop: 10 }}>
          {list.map((l, i) => (
            <View key={l.id} style={{ width: '47%', borderWidth: 1, borderColor: colors.border, borderRadius: radii.md, backgroundColor: '#fff', padding: 8 }}>
              <View style={{ height: 54, alignItems: 'center', justifyContent: 'center' }}>
                <Image source={{ uri: l.logo }} style={{ width: '100%', height: 44 }} resizeMode="contain" accessibilityLabel={`${l.name} logo`} />
              </View>
              <T v="small" numberOfLines={1} style={{ textAlign: 'center', marginTop: 4, color: colors.muted }}>{l.name}</T>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginTop: 4 }}>
                <Tool icon="chevron-back" label={`Move ${l.name} earlier`} disabled={busy || i === 0} onPress={() => move.mutate({ from: i, to: i - 1 })} />
                <Tool icon="trash-outline" label={`Remove ${l.name}`} danger disabled={busy}
                  onPress={() => confirmAction(`Remove ${l.name}?`, 'It will no longer be shown on your quotations and invoices.', 'Remove', () => remove.mutate(l))} />
                <Tool icon="chevron-forward" label={`Move ${l.name} later`} disabled={busy || i === list.length - 1} onPress={() => move.mutate({ from: i, to: i + 1 })} />
              </View>
            </View>
          ))}
          {list.length < MAX_PARTNERS && !pending ? (
            <Pressable onPress={() => pick.mutate()} disabled={pick.isPending} accessibilityRole="button" accessibilityLabel="Add a partner logo"
              style={({ pressed }) => ({ width: '47%', minHeight: 104, borderWidth: 1, borderStyle: 'dashed', borderColor: colors.borderStrong, borderRadius: radii.md,
                alignItems: 'center', justifyContent: 'center', backgroundColor: pressed ? colors.surfaceAlt : colors.card })}>
              <Ionicons name="add-circle-outline" size={28} color={colors.primary} />
              <T v="smallStrong" color={colors.primary} style={{ marginTop: 4 }}>{pick.isPending ? 'Opening...' : 'Add logo'}</T>
            </Pressable>
          ) : null}
        </View>
      </QueryState>

      {pending ? (
        <View style={{ marginTop: 14, padding: 12, borderRadius: radii.md, backgroundColor: colors.surfaceAlt }}>
          <View style={{ height: 70, borderRadius: radii.sm, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center', marginBottom: 10, padding: 8 }}>
            <Image source={{ uri: pending.dataUrl }} style={{ width: '100%', height: 54 }} resizeMode="contain" accessibilityLabel="New logo" />
          </View>
          <Field label="Brand name" icon="pricetag-outline" value={name} onChangeText={setName} maxLength={40} placeholder="For example Hikvision" />
          <Row>
            <Button title="Cancel" kind="secondary" compact onPress={() => { setPending(null); setName(''); }} style={{ flex: 1, marginRight: 8, marginBottom: 0 }} />
            <Button title="Add to PDFs" icon="checkmark" kind="accent" compact disabled={!name.trim()} loading={add.isPending} onPress={() => add.mutate()} style={{ flex: 1, marginBottom: 0 }} />
          </Row>
        </View>
      ) : null}
      <Muted style={{ marginTop: 12 }}>Tip: use the official logo as a PNG with a transparent or white background. Wide logos look best.</Muted>
    </Card>
  );
}

function Tool({ icon, label, onPress, disabled, danger }: { icon: React.ComponentProps<typeof Ionicons>['name']; label: string; onPress: () => void; disabled?: boolean; danger?: boolean }) {
  return (
    <Pressable onPress={onPress} disabled={disabled} accessibilityRole="button" accessibilityLabel={label} hitSlop={6}
      style={{ width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center', opacity: disabled ? 0.3 : 1 }}>
      <Ionicons name={icon} size={18} color={danger ? colors.danger : colors.text} />
    </Pressable>
  );
}
