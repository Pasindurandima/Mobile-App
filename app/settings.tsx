import React, { useEffect, useState } from 'react';
import { Switch, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { z } from 'zod';
import { supabase, unwrap } from '../src/lib/supabase';
import { useAuth } from '../src/context/AuthContext';
import { useBusiness } from '../src/context/BusinessContext';
import { remindersEnabled, remindersSupported, setRemindersEnabled } from '../src/lib/notifications';
import { appLockEnabled, authenticate, biometricsSupported, setAppLockEnabled } from '../src/lib/biometrics';
import { canManage } from '../src/lib/types';
import { scanSoundOn, setScanSound } from '../src/lib/scanSound';
import { beep, prepareBeep } from '../src/lib/beep';
import { confirmAction } from '../src/lib/confirm';
import { showAlert } from '../src/lib/alert';
import { useToast } from '../src/components/toast';
import { LogoField } from '../src/components/LogoField';
import { PageHero, SectionCard } from '../src/components/heroes';
import { Avatar, Button, Card, Field, H, IconBubble, ListItem, Muted, Row, Screen, T } from '../src/components/ui';

const bizSchema = z.object({
  business_name: z.string().trim().min(2, 'Enter the business name'),
  currency_code: z.string().trim().length(3, 'Use a 3-letter currency code'),
});

export default function Settings() {
  const qc = useQueryClient();
  const router = useRouter();
  const toast = useToast();
  const { session, signOut } = useAuth();
  const { business, role, refresh } = useBusiness();
  const [fullName, setFullName] = useState('');
  const [name, setName] = useState(business?.business_name ?? '');
  const [currency, setCurrency] = useState(business?.currency_code ?? 'LKR');
  const [phone, setPhone] = useState(business?.phone ?? '');
  const [address, setAddress] = useState(business?.address ?? '');
  const [reminders, setReminders] = useState(true);
  const [lockSupported, setLockSupported] = useState(false);
  const [beepOn, setBeepOn] = useState(scanSoundOn());
  const [lockOn, setLockOn] = useState(appLockEnabled());
  const [errors, setErrors] = useState<Record<string, string>>({});

  const profile = useQuery({
    queryKey: ['profile', session?.user.id],
    queryFn: async () => unwrap(await supabase.from('profiles').select('full_name').eq('id', session!.user.id).single()) as unknown as { full_name: string },
  });
  useEffect(() => { if (profile.data) setFullName(profile.data.full_name); }, [profile.data]);
  useEffect(() => { remindersEnabled().then(setReminders); }, []);
  useEffect(() => { biometricsSupported().then(setLockSupported); }, []);

  async function toggleLock(on: boolean) {
    // Turning it on needs a successful check first, so nobody locks themselves out.
    if (on && !(await authenticate('Confirm to turn on app lock'))) {
      toast.show('App lock was not turned on', 'info');
      return;
    }
    try {
      await setAppLockEnabled(on);
      setLockOn(on);
    } catch {
      toast.show('Could not save this setting', 'error');
    }
  }

  const saveProfile = useMutation({
    mutationFn: async () => {
      if (fullName.trim().length < 2) { setErrors({ fullName: 'Enter your name' }); throw new Error('validation'); }
      setErrors({});
      return unwrap(await supabase.from('profiles').update({ full_name: fullName.trim() }).eq('id', session!.user.id).select().single());
    },
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['profile'] }); toast.show('Profile updated'); },
    onError: (e: Error) => { if (e.message !== 'validation') showAlert('Error', e.message); },
  });
  const saveBiz = useMutation({
    mutationFn: async () => {
      const r = bizSchema.safeParse({ business_name: name, currency_code: currency });
      if (!r.success) { setErrors(Object.fromEntries(r.error.issues.map((i) => [String(i.path[0]), i.message]))); throw new Error('validation'); }
      setErrors({});
      return unwrap(await supabase.from('businesses').update({ business_name: r.data.business_name, currency_code: r.data.currency_code.toUpperCase(), phone: phone.trim() || null, address: address.trim() || null }).eq('id', business!.id).select().single());
    },
    onSuccess: () => { refresh(); qc.invalidateQueries({ queryKey: ['logos'] }); toast.show('Business profile updated'); },
    onError: (e: Error) => { if (e.message !== 'validation') showAlert('Error', e.message); },
  });

  return (
    <Screen hero={<PageHero left={<Avatar name={profile.data?.full_name ?? ''} size={52} />} title={profile.data?.full_name ?? 'My account'} text={session?.user.email ?? ''} />}>
      <SectionCard icon="person-outline" title="My profile">
        <Field label="Full name" icon="person-outline" value={fullName} onChangeText={setFullName} error={errors.fullName} />
        <Button title="Save profile" onPress={() => saveProfile.mutate()} loading={saveProfile.isPending} style={{ marginBottom: 0 }} />
      </SectionCard>

      <SectionCard icon="business-outline" tone="accent" title="Business profile" text={canManage(role) ? 'Shown on your quotations' : 'Only an owner or admin can edit this'}>
        {canManage(role) ? (
          <>
            {business ? <LogoField businessId={business.id} /> : null}
            <Field label="Business name" icon="storefront-outline" value={name} onChangeText={setName} error={errors.business_name} />
            <Field label="Currency code" icon="cash-outline" value={currency} onChangeText={setCurrency} autoCapitalize="characters" maxLength={3} error={errors.currency_code} />
            <Field label="Phone" icon="call-outline" placeholder="077 123 4567" value={phone} onChangeText={setPhone} keyboardType="phone-pad" />
            <Field label="Address" icon="location-outline" placeholder="Street and city" value={address} onChangeText={setAddress} multiline />
            <Button title="Save business" onPress={() => saveBiz.mutate()} loading={saveBiz.isPending} style={{ marginBottom: 0 }} />
          </>
        ) : <Muted>{business?.business_name}</Muted>}
      </SectionCard>

      {canManage(role) ? (
        <>
          <H>Quotations and invoices</H>
          <ListItem title="Document design" subtitle="Layout, colour, logo, terms and more" left={<IconBubble icon="color-palette-outline" tone="accent" />}
            onPress={() => router.push('/quotation-settings')} />
        </>
      ) : null}

      <H>Notifications</H>
      <Card>
        {remindersSupported ? <Row>
          <T style={{ flex: 1 }}>Payment due-date reminders (09:00 on the due date)</T>
          <Switch value={reminders} onValueChange={async (v) => { setReminders(v); await setRemindersEnabled(v); }} accessibilityLabel="Payment reminders" />
        </Row> : <Muted>Phone reminders are not available in the web app. Check Alerts and the Payment calendar for upcoming due dates.</Muted>}
      </Card>

      <H>Scanner</H>
      <Card>
        <Row>
          <View style={{ flex: 1, marginRight: 12 }}>
            <T>Beep when a code is scanned</T>
            <Muted>A short beep when found, a low one when not.</Muted>
          </View>
          <Switch value={beepOn} onValueChange={(v) => { setBeepOn(v); setScanSound(v); }} accessibilityLabel="Beep when a code is scanned" />
        </Row>
        <Button title="Test the beep" icon="volume-high-outline" kind="ghost" compact onPress={() => { prepareBeep(); setTimeout(() => beep('ok'), 60); }} style={{ alignSelf: 'flex-start', marginBottom: 0 }} />
      </Card>

      <H>Security</H>
      {lockSupported ? (
        <Card>
          <Row>
            <View style={{ flex: 1, marginRight: 12 }}>
              <T>Unlock with Face ID / fingerprint</T>
              <Muted>Asks when the app opens, or after 30 seconds away.</Muted>
            </View>
            <Switch value={lockOn} onValueChange={toggleLock} accessibilityLabel="Unlock with Face ID or fingerprint" />
          </Row>
        </Card>
      ) : null}
      {role === 'owner' ? (
        <ListItem title="Clear data" subtitle="Delete test data or old records. Asks for your password." left={<IconBubble icon="trash-outline" tone="danger" />}
          onPress={() => router.push('/clear-data')} />
      ) : null}
      <Muted style={{ marginBottom: 8 }}>Your session is stored on this device. Sign out on shared phones.</Muted>
      <Button title="Sign out" icon="log-out-outline" kind="danger" onPress={() => confirmAction('Sign out?', 'You will need your email and password to sign in again.', 'Sign out', signOut)} />
    </Screen>
  );
}
