import React, { useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, View } from 'react-native';
import { useRouter } from 'expo-router';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { z } from 'zod';
import { supabase, unwrap } from '../src/lib/supabase';
import { useAuth } from '../src/context/AuthContext';
import { useBusiness } from '../src/context/BusinessContext';
import type { Invitation } from '../src/lib/types';
import { showAlert } from '../src/lib/alert';
import { confirmAction } from '../src/lib/confirm';
import { Badge, Button, Card, Chips, ErrorText, Field, IconBubble, IconButton, Muted, Row, T } from '../src/components/ui';
import { BrandHero, BrandMark, onHero, Rise } from '../src/components/BrandHero';
import { BusinessMark } from '../src/components/BusinessMark';
import { column, floatingCard } from '../src/components/AuthShell';
import { colors, radii, space } from '../src/theme';

const schema = z.object({
  name: z.string().trim().min(2, 'Enter the business name'),
  currency: z.string().trim().length(3, 'Use a 3-letter currency code, e.g. LKR'),
});

export default function SelectBusiness() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const qc = useQueryClient();
  const { session, signOut } = useAuth();
  const { memberships, selectBusiness, refresh, business } = useBusiness();
  const [name, setName] = useState('');
  const [currency, setCurrency] = useState('LKR');
  const [phone, setPhone] = useState('');
  const [address, setAddress] = useState('');
  const [creating, setCreating] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});

  const invites = useQuery({
    queryKey: ['my-invitations', session?.user.id],
    queryFn: async () =>
      unwrap(await supabase.from('invitations').select('*, businesses(business_name)').eq('status', 'pending').gt('expires_at', new Date().toISOString())) as unknown as Invitation[],
  });
  // Only show invitations addressed to me (owners/admins can also read their business invitations).
  const mine = (invites.data ?? []).filter((i) => i.email.toLowerCase() === (session?.user.email ?? '').toLowerCase());

  // Logos of all my businesses. Empty until migration 005 has been run.
  const ids = memberships.map((m) => m.business_id);
  const logos = useQuery({
    queryKey: ['logos', ids.join(',')], enabled: ids.length > 0,
    queryFn: async () => {
      const { data } = await supabase.from('business_branding').select('business_id, logo').in('business_id', ids).not('logo', 'is', null);
      return new Map((data ?? []).map((r) => [r.business_id as string, r.logo as string]));
    },
  });

  const create = useMutation({
    mutationFn: async () => {
      const r = schema.safeParse({ name, currency });
      if (!r.success) { setErrors(Object.fromEntries(r.error.issues.map((i) => [String(i.path[0]), i.message]))); throw new Error('validation'); }
      setErrors({});
      const id = unwrap(await supabase.rpc('create_business', { p_name: r.data.name, p_currency: r.data.currency.toUpperCase(), p_phone: phone || null, p_address: address || null })) as string;
      return id;
    },
    onSuccess: async (id) => {
      await qc.invalidateQueries({ queryKey: ['memberships'] });
      await selectBusiness(id);
      router.replace('/');
    },
    onError: (e: Error) => { if (e.message !== 'validation') showAlert('Could not create business', e.message); },
  });

  const respond = useMutation({
    mutationFn: async ({ id, accept }: { id: string; accept: boolean }) =>
      unwrap(await supabase.rpc('respond_invitation', { p_invitation: id, p_accept: accept })),
    onSuccess: async () => { await qc.invalidateQueries({ queryKey: ['my-invitations'] }); refresh(); },
    onError: (e: Error) => showAlert('Invitation', e.message),
  });

  async function choose(id: string) {
    await selectBusiness(id);
    router.replace('/');
  }

  const formOpen = creating || memberships.length === 0;
  const otherCurrency = !CURRENCIES.includes(currency);

  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: colors.bg }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView contentContainerStyle={{ flexGrow: 1 }} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
        <BrandHero style={{ paddingTop: insets.top + 12, paddingBottom: 84, paddingHorizontal: space.lg }}>
          <View style={column}>
            <Row style={{ minHeight: 44 }}>
              {business ? (
                <View style={glass}>
                  <IconButton icon="arrow-back" label="Back" color={onHero.text} onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))} />
                </View>
              ) : <BrandMark size={44} />}
              <Pressable onPress={() => confirmAction('Sign out?', 'You will need your email and password to sign in again.', 'Sign out', signOut)}
                accessibilityRole="button" accessibilityLabel="Sign out"
                style={({ pressed }) => [glass, { flexDirection: 'row', alignItems: 'center', height: 44, paddingHorizontal: 14, opacity: pressed ? 0.7 : 1 }]}>
                <Ionicons name="log-out-outline" size={18} color={onHero.text} />
                <T v="smallStrong" color={onHero.text} style={{ marginLeft: 6 }}>Sign out</T>
              </Pressable>
            </Row>
            <T v="display" color={onHero.text} style={{ marginTop: 24, fontSize: 32, lineHeight: 38, letterSpacing: -0.8 }}>
              {memberships.length ? 'Your businesses' : 'Set up your business'}
            </T>
            <T color={onHero.soft} style={{ marginTop: 6 }}>
              {memberships.length ? 'Choose where you want to work.' : 'Add your first business, or accept an invitation.'}
            </T>
          </View>
        </BrandHero>

        <View style={{ paddingHorizontal: space.lg, marginTop: -52, paddingBottom: insets.bottom + 32 }}>
          <View style={column}>
            {memberships.map((m, i) => {
              const current = m.business_id === business?.id;
              return (
                <Rise key={m.id} delay={Math.min(i, 5) * 60}>
                  <Card onPress={() => choose(m.business_id)} accessibilityLabel={`${m.businesses.business_name}, ${m.role}${current ? ', current business' : ''}`}
                    style={[bizCard, current && { borderColor: colors.accent, borderWidth: 2 }]}>
                    <View style={{ marginRight: 14 }}>
                      {logos.data?.get(m.business_id) ? <BusinessMark name={m.businesses.business_name} logo={logos.data.get(m.business_id)!} size={52} /> : (
                        <View style={{ width: 52, height: 52, borderRadius: 17, backgroundColor: current ? colors.primary : colors.primarySoft, alignItems: 'center', justifyContent: 'center' }}>
                          <T v="h" color={current ? colors.onPrimary : colors.primary}>{initials(m.businesses.business_name)}</T>
                        </View>
                      )}
                    </View>
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <T v="h" numberOfLines={1}>{m.businesses.business_name}</T>
                      <Muted style={{ marginTop: 2 }}>{title(m.role)}  ·  {m.businesses.currency_code}</Muted>
                    </View>
                    {current ? <View style={{ marginLeft: 8 }}><Badge text="Current" tone="accent" icon="checkmark-circle" /></View> : <Ionicons name="chevron-forward" size={20} color={colors.subtle} />}
                  </Card>
                </Rise>
              );
            })}

            {invites.error ? <ErrorText>{(invites.error as Error).message}</ErrorText> : null}
            {mine.map((i) => (
              <Card key={i.id} style={{ borderRadius: 22, padding: 18 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                  <IconBubble icon="mail-unread-outline" tone="accent" size={48} />
                  <View style={{ flex: 1, marginLeft: 14 }}>
                    <T v="h">{i.businesses?.business_name ?? 'Business'}</T>
                    <Muted>You are invited to join as {i.role}</Muted>
                  </View>
                </View>
                <Row style={{ marginTop: 14 }}>
                  <Button title="Decline" kind="secondary" disabled={respond.isPending} onPress={() => respond.mutate({ id: i.id, accept: false })} style={{ flex: 1, marginRight: 8, marginBottom: 0 }} />
                  <Button title="Accept" icon="checkmark" disabled={respond.isPending} onPress={() => respond.mutate({ id: i.id, accept: true })} style={{ flex: 1, marginBottom: 0 }} />
                </Row>
              </Card>
            ))}

            {formOpen ? (
              <Rise>
                <View style={[floatingCard, { marginTop: memberships.length || mine.length ? 4 : 0 }]}>
                  <Row style={{ marginBottom: space.lg }}>
                    <View style={{ flex: 1 }}>
                      <T v="title">New business</T>
                      <Muted style={{ marginTop: 2 }}>You can change these later in Settings.</Muted>
                    </View>
                    {memberships.length ? <IconButton icon="close" label="Cancel new business" color={colors.muted} onPress={() => { setCreating(false); setErrors({}); }} /> : null}
                  </Row>
                  <Field label="Business name" icon="storefront-outline" placeholder="Shop or company name" value={name} onChangeText={setName} error={errors.name} />
                  <T v="smallStrong" style={{ marginBottom: 6 }}>Currency</T>
                  <Chips value={otherCurrency ? 'other' : currency} onChange={(v) => setCurrency(v === 'other' ? '' : v)}
                    options={[...CURRENCIES.map((c) => ({ value: c, label: c })), { value: 'other', label: 'Other' }]} />
                  {otherCurrency ? (
                    <Field label="Currency code" icon="cash-outline" placeholder="3 letters, e.g. AED" value={currency} onChangeText={setCurrency} autoCapitalize="characters" autoCorrect={false} maxLength={3} error={errors.currency} />
                  ) : null}
                  <Field label="Phone (optional)" icon="call-outline" placeholder="077 123 4567" value={phone} onChangeText={setPhone} keyboardType="phone-pad" autoComplete="tel" />
                  <Field label="Address (optional)" icon="location-outline" placeholder="Shown on your quotations" value={address} onChangeText={setAddress} multiline />
                  <Button title="Create business" kind="accent" onPress={() => create.mutate()} loading={create.isPending} style={{ marginTop: 8, marginBottom: 0, minHeight: 54, borderRadius: radii.lg }} />
                </View>
              </Rise>
            ) : (
              <Pressable onPress={() => setCreating(true)} accessibilityRole="button" accessibilityLabel="Add a new business"
                style={({ pressed }) => ({
                  flexDirection: 'row', alignItems: 'center', padding: 18, borderRadius: 22, borderWidth: 1.5, borderStyle: 'dashed',
                  borderColor: colors.borderStrong, backgroundColor: pressed ? colors.surfaceAlt : 'transparent',
                })}>
                <IconBubble icon="add" tone="accent" size={52} />
                <View style={{ flex: 1, marginLeft: 14 }}>
                  <T v="bodyStrong">Add a new business</T>
                  <Muted>Keep its suppliers and payments separate</Muted>
                </View>
              </Pressable>
            )}

            <T v="small" color={colors.muted} style={{ textAlign: 'center', marginTop: space.xl }}>Signed in as {session?.user.email}</T>
          </View>
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const CURRENCIES = ['LKR', 'USD', 'EUR', 'INR'];
const title = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
// Array.from keeps a Sinhala or Tamil first letter whole.
const initials = (name: string) => name.trim().split(/\s+/).slice(0, 2).map((w) => Array.from(w)[0]?.toUpperCase() ?? '').join('') || '?';
const glass = { backgroundColor: onHero.glass, borderWidth: 1, borderColor: onHero.glassBorder, borderRadius: 15 };
const bizCard = { flexDirection: 'row' as const, alignItems: 'center' as const, padding: 18, borderRadius: 22 };
