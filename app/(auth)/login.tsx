import React, { useState } from 'react';
import { Link } from 'expo-router';
import { z } from 'zod';
import { supabase } from '../../src/lib/supabase';
import { Button, ErrorText, Field, T } from '../../src/components/ui';
import { AuthShell } from '../../src/components/AuthShell';
import { colors, radii } from '../../src/theme';

const schema = z.object({
  email: z.string().trim().email('Enter a valid email address'),
  password: z.string().min(1, 'Enter your password'),
});

export default function Login() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit() {
    setFormError(null);
    const r = schema.safeParse({ email, password });
    if (!r.success) {
      setErrors(Object.fromEntries(r.error.issues.map((i) => [String(i.path[0]), i.message])));
      return;
    }
    setErrors({});
    setBusy(true);
    const { error } = await supabase.auth.signInWithPassword({ email: r.data.email, password: r.data.password });
    setBusy(false);
    if (error) setFormError(error.message === 'Invalid login credentials' ? 'That email or password is not correct. Please try again.' : error.message);
  }

  return (
    <AuthShell
      title="Welcome back" subtitle="Know what you owe and when it is due."
      footer={<>
        <T color={colors.muted}>New to CredTrack? </T>
        <Link href="/register" style={{ paddingVertical: 10 }}><T v="bodyStrong" color={colors.accentDark}>Create an account</T></Link>
      </>}
    >
      <Field label="Email" icon="mail-outline" placeholder="you@example.com" value={email} onChangeText={setEmail} autoCapitalize="none" autoCorrect={false} keyboardType="email-address" autoComplete="email" error={errors.email} />
      <Field label="Password" icon="lock-closed-outline" placeholder="Your password" value={password} onChangeText={setPassword} secureTextEntry autoCapitalize="none" autoComplete="current-password" error={errors.password} onSubmitEditing={submit} />
      <ErrorText>{formError}</ErrorText>
      <Button title="Sign in" kind="accent" onPress={submit} loading={busy} style={{ marginTop: 8, marginBottom: 0, minHeight: 54, borderRadius: radii.lg }} />
    </AuthShell>
  );
}
