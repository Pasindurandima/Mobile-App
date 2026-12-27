import React from 'react';
import { Linking, Platform, Share, View } from 'react-native';
import { useAuth } from '../context/AuthContext';
import { useBusiness } from '../context/BusinessContext';
import { inviteText, mailtoUrl, whatsAppShareUrl } from '../lib/invite';
import { showAlert } from '../lib/alert';
import { useQuery } from '@tanstack/react-query';
import { supabase } from '../lib/supabase';
import { Button, Muted } from './ui';

/** Where the app opens: the web address the app runs on, or EXPO_PUBLIC_APP_URL in the phone app. */
export const appUrl = (): string | null =>
  process.env.EXPO_PUBLIC_APP_URL || (Platform.OS === 'web' && typeof window !== 'undefined' ? window.location.origin : null);

/** Buttons that send an invitation from the user's own email, WhatsApp or share sheet. CredTrack itself sends no email. */
export function SendInvite({ email, role, expires, compact }: { email: string; role: string; expires: string; compact?: boolean }) {
  const { session } = useAuth();
  const { business } = useBusiness();
  const me = useQuery({
    queryKey: ['profile', session?.user.id], enabled: !!session,
    queryFn: async () => (await supabase.from('profiles').select('full_name').eq('id', session!.user.id).single()).data as { full_name: string } | null,
  });
  const text = inviteText({ business: business?.business_name ?? 'our business', inviter: me.data?.full_name || null, email, role, expires, appUrl: appUrl() });
  const open = (url: string) => {
    // In the iPhone home-screen app a mailto link opened in a new window (what Linking does on the web) is often
    // ignored, so the mail app never opens. Opened in the same window, iOS hands it to the mail app straight away.
    if (Platform.OS === 'web' && url.startsWith('mailto:')) { window.location.href = url; return; }
    Linking.openURL(url).catch(() => showAlert('Could not open the app', 'Copy the message with Share instead.'));
  };
  async function share() {
    try { await Share.share({ title: text.subject, message: text.body }); } catch { /* closed */ }
  }
  return (
    <View>
      {!compact ? <Muted style={{ marginBottom: 8 }}>Not sent yet: CredTrack does not send email itself. Tap Email, then press Send in your mail app, or send it on WhatsApp. They can also just sign up with {email}: the invitation shows up when they log in.</Muted> : null}
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        <Button title="Email" icon="mail-outline" kind="secondary" compact onPress={() => open(mailtoUrl(email, text))} accessibilityLabel={`Email the invitation to ${email}`} style={{ marginTop: 0, marginBottom: 0 }} />
        <Button title="WhatsApp" icon="logo-whatsapp" kind="secondary" compact onPress={() => open(whatsAppShareUrl(text))} accessibilityLabel="Send the invitation on WhatsApp" style={{ marginTop: 0, marginBottom: 0 }} />
        <Button title="Share" icon="share-social-outline" kind="secondary" compact onPress={share} accessibilityLabel="Share the invitation" style={{ marginTop: 0, marginBottom: 0 }} />
      </View>
    </View>
  );
}
