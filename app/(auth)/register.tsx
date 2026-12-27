import React, { useState } from 'react';
import { View } from 'react-native';
import { Link } from 'expo-router';
import Ionicons from '@expo/vector-icons/Ionicons';
import { z } from 'zod';
import { supabase } from '../../src/lib/supabase';
import { Button, ErrorText, Field, T } from '../../src/components/ui';
import { AuthShell } from '../../src/components/AuthShell';
import { colors, radii, space } from '../../src/theme';

const schema = z.object({
  fullName: z.string().trim().min(2, 'Enter your full name'),
  email: z.string().trim().email('Enter a valid email address'),
  password: z.string().min(8, 'Password must be at least 8 characters'),
});

export default function Register() {
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit() {
    setFormError(null); setNotice(null);
    const r = schema.safeParse({ fullName, email, password });
    if (!r.success) {
      setErrors(Object.fromEntries(r.error.issues.map((i) => [String(i.path[0]), i.message])));
      return;
    }
    setErrors({});
    setBusy(true);
    const { data, error } = await supabase.auth.signUp({
      email: r.data.email, password: r.data.password, options: { data: { full_name: r.data.fullName } },
    });
    setBusy(false);
    if (error) return setFormError(error.message);
    // When "Confirm email" is enabled in Supabase there is no session until the link is opened.
    if (!data.session) setNotice('Account created. Check your email to confirm your address, then sign in.');
  }

  return (
    <AuthShell
      title="Create your account" subtitle="Keep every supplier, invoice and payment in one place."
      footer={<>
        <T color={colors.muted}>Already have an account? </T>
        <Link href="/login" style={{ paddingVertical: 10 }}><T v="bodyStrong" color={colors.accentDark}>Sign in</T></Link>
      </>}
    >
      <Field label="Full name" icon="person-outline" placeholder="Your name" value={fullName} onChangeText={setFullName} autoComplete="name" autoCapitalize="words" error={errors.fullName} />
      <Field label="Email" icon="mail-outline" placeholder="you@example.com" value={email} onChangeText={setEmail} autoCapitalize="none" autoCorrect={false} keyboardType="email-address" autoComplete="email" error={errors.email} />
      <Field label="Password" icon="lock-closed-outline" placeholder="At least 8 characters" value={password} onChangeText={setPassword} secureTextEntry autoCapitalize="none" autoComplete="new-password" error={errors.password} onSubmitEditing={submit} />
      <PasswordStrength password={password} />
      <ErrorText>{formError}</ErrorText>
      {notice ? (
        <View style={{ flexDirection: 'row', backgroundColor: colors.okBg, borderRadius: radii.md, padding: 12, marginBottom: 12 }}>
          <Ionicons name="mail-open-outline" size={18} color={colors.ok} style={{ marginRight: 8 }} />
          <T v="small" style={{ flex: 1 }}>{notice}</T>
        </View>
      ) : null}
      <Button title="Create account" kind="accent" onPress={submit} loading={busy} style={{ marginTop: 8, marginBottom: 0, minHeight: 54, borderRadius: radii.lg }} />
    </AuthShell>
  );
}

/** Simple guide while typing a new password. It never blocks the form; the only rule is 8 characters. */
function PasswordStrength({ password }: { password: string }) {
  if (!password) return null;
  const mixed = [/[a-z]/, /[A-Z]/, /\d/, /[^A-Za-z0-9]/].filter((r) => r.test(password)).length;
  const level = password.length < 8 ? 1 : password.length >= 12 && mixed >= 3 ? 3 : 2;
  const { label, color } = [
    { label: `${8 - password.length} more character${password.length === 7 ? '' : 's'} needed`, color: colors.danger },
    { label: 'Good password', color: colors.warnFill },
    { label: 'Strong password', color: colors.ok },
  ][level - 1];
  return (
    <View style={{ marginTop: -4, marginBottom: space.md }} accessibilityLiveRegion="polite">
      <View style={{ flexDirection: 'row', gap: 6 }}>
        {[1, 2, 3].map((n) => <View key={n} style={{ flex: 1, height: 4, borderRadius: 2, backgroundColor: n <= level ? color : colors.border }} />)}
      </View>
      <T v="small" color={colors.muted} style={{ marginTop: 6 }}>{label}</T>
    </View>
  );
}
