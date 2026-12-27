import React, { useState } from 'react';
import { View } from 'react-native';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { z } from 'zod';
import { supabase, unwrap } from '../src/lib/supabase';
import { useAuth } from '../src/context/AuthContext';
import { useBusiness } from '../src/context/BusinessContext';
import { formatDate, localDateOf } from '../src/lib/dates';
import { confirmAction } from '../src/lib/confirm';
import { canManage, Invitation, Member, Role } from '../src/lib/types';
import { showAlert } from '../src/lib/alert';
import { roleLabel } from '../src/lib/labels';
import { PageHero, SectionCard } from '../src/components/heroes';
import { SendInvite } from '../src/components/SendInvite';
import { Avatar, Badge, Button, Card, ErrorText, Field, Muted, QueryState, Row, Screen, Segmented, T, Tone } from '../src/components/ui';
import { colors, radii } from '../src/theme';

const emailSchema = z.string().trim().email('Enter a valid email address');
const ROLE_HELP: Record<string, string> = {
  owner: 'Full access', admin: 'Manage business operations', staff: 'Record purchases, payments and quotations', viewer: 'Read-only access',
};
const ROLE_TONE: Record<Role, Tone> = { owner: 'ok', admin: 'accent', staff: 'info', viewer: 'muted' };

export default function Members() {
  const qc = useQueryClient();
  const { session } = useAuth();
  const { business, role } = useBusiness();
  const bid = business?.id ?? '';
  const [email, setEmail] = useState('');
  const [inviteRole, setInviteRole] = useState<'admin' | 'staff' | 'viewer'>('staff');
  const [emailError, setEmailError] = useState<string | null>(null);
  const [justInvited, setJustInvited] = useState<{ email: string; role: string } | null>(null);

  const members = useQuery({
    queryKey: ['members', bid],
    queryFn: async () => unwrap(await supabase.from('business_members').select('*, profiles(full_name, email)').eq('business_id', bid).eq('status', 'active').order('joined_at')) as unknown as Member[],
  });
  const invites = useQuery({
    queryKey: ['invitations', bid], enabled: canManage(role),
    queryFn: async () => unwrap(await supabase.from('invitations').select('*').eq('business_id', bid).eq('status', 'pending').order('created_at', { ascending: false })) as unknown as Invitation[],
  });

  const done = () => qc.invalidateQueries({ predicate: (q) => ['members', 'invitations'].includes(String(q.queryKey[0])) });
  const invite = useMutation({
    mutationFn: async () => {
      const r = emailSchema.safeParse(email);
      if (!r.success) { setEmailError(r.error.issues[0].message); throw new Error('validation'); }
      setEmailError(null);
      return unwrap(await supabase.rpc('create_invitation', { p_business: bid, p_email: r.data, p_role: inviteRole }));
    },
    onSuccess: () => { setJustInvited({ email: email.trim().toLowerCase(), role: inviteRole }); setEmail(''); done(); },
    onError: (e: Error) => { if (e.message !== 'validation') showAlert('Could not invite', e.message); },
  });
  const revoke = useMutation({
    mutationFn: async (id: string) => unwrap(await supabase.rpc('revoke_invitation', { p_invitation: id })),
    onSuccess: done, onError: (e: Error) => showAlert('Error', e.message),
  });
  const setRole = useMutation({
    mutationFn: async ({ user, r }: { user: string; r: string }) => unwrap(await supabase.rpc('set_member_role', { p_business: bid, p_user: user, p_role: r })),
    onSuccess: done, onError: (e: Error) => showAlert('Error', e.message),
  });
  const remove = useMutation({
    mutationFn: async (user: string) => unwrap(await supabase.rpc('remove_member', { p_business: bid, p_user: user })),
    onSuccess: done, onError: (e: Error) => showAlert('Error', e.message),
  });

  return (
    <Screen hero={<PageHero icon="people-outline" title="Your team" text={members.data ? `${members.data.length} ${members.data.length === 1 ? 'person' : 'people'} in ${business?.business_name ?? ''}` : ' '} />}>
      <QueryState isLoading={members.isLoading} error={members.error} skeleton>
        {(members.data ?? []).map((m) => {
          const name = m.profiles?.full_name || m.profiles?.email || 'Member';
          const canRemove = (role === 'owner' && m.role !== 'owner') || (role === 'admin' && (m.role === 'staff' || m.role === 'viewer'));
          return (
            <Card key={m.id} style={{ borderRadius: 20, padding: 18 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                <Avatar name={name} size={46} />
                <View style={{ flex: 1, minWidth: 0, marginHorizontal: 12 }}>
                  <T v="bodyStrong" numberOfLines={1}>{name}{m.user_id === session?.user.id ? ' (you)' : ''}</T>
                  <Muted numberOfLines={1}>{m.profiles?.email}</Muted>
                </View>
                <Badge text={roleLabel(m.role)} tone={ROLE_TONE[m.role]} />
              </View>
              <Muted style={{ marginTop: 10 }}>{ROLE_HELP[m.role]}</Muted>
              {role === 'owner' && m.role !== 'owner' ? (
                <View style={{ marginTop: 12 }}>
                  <T v="smallStrong" style={{ marginBottom: 6 }}>Role</T>
                  <Segmented<Role> value={m.role} options={[{ value: 'admin', label: 'Admin' }, { value: 'staff', label: 'Staff' }, { value: 'viewer', label: 'Viewer' }]}
                    onChange={(r) => { if (r !== m.role) confirmAction('Change role?', `${name} will be ${roleLabel(r)}: ${ROLE_HELP[r]}.`, 'Change role', () => setRole.mutate({ user: m.user_id, r }), false); }} />
                </View>
              ) : null}
              {canRemove ? (
                <Button title="Remove from team" icon="person-remove-outline" kind="danger" compact style={{ marginTop: role === 'owner' ? 0 : 12, marginBottom: 0 }}
                  onPress={() => confirmAction('Remove member?', `${name} will lose access to this business.`, 'Remove', () => remove.mutate(m.user_id))} />
              ) : null}
            </Card>
          );
        })}
      </QueryState>

      {canManage(role) ? (
        <View style={{ marginTop: 8 }}>
          <SectionCard icon="person-add-outline" tone="accent" title="Invite someone" text="Then send it to them by email or WhatsApp">
            <Field label="Email address" icon="mail-outline" placeholder="name@example.com" value={email} onChangeText={setEmail} autoCapitalize="none" autoCorrect={false} keyboardType="email-address" error={emailError} />
            <T v="smallStrong" style={{ marginBottom: 6 }}>Role</T>
            <Segmented value={inviteRole} onChange={setInviteRole} options={[...(role === 'owner' ? [{ value: 'admin' as const, label: 'Admin' }] : []), { value: 'staff' as const, label: 'Staff' }, { value: 'viewer' as const, label: 'Viewer' }]} />
            <Muted style={{ marginBottom: 12 }}>{ROLE_HELP[inviteRole]}</Muted>
            <Button title="Create invitation" icon="person-add-outline" kind="accent" onPress={() => invite.mutate()} loading={invite.isPending} style={{ marginBottom: 0, minHeight: 54, borderRadius: radii.lg }} />
          </SectionCard>
          {justInvited ? (
            <SectionCard icon="paper-plane-outline" tone="ok" title="Now send it" text={`Invitation for ${justInvited.email} is ready`}>
              <SendInvite email={justInvited.email} role={justInvited.role} expires={(invites.data ?? []).find((i) => i.email === justInvited.email)?.expires_at ?? new Date(Date.now() + 7 * 864e5).toISOString()} />
              <Button title="Done" kind="ghost" compact onPress={() => setJustInvited(null)} style={{ alignSelf: 'flex-start', marginBottom: 0 }} />
            </SectionCard>
          ) : null}
          <ErrorText>{invites.error ? (invites.error as Error).message : null}</ErrorText>
          {(invites.data ?? []).length ? (
            <SectionCard icon="time-outline" tone="warn" title="Waiting to join">
              {(invites.data ?? []).map((i, n) => (
                <View key={i.id} style={{ paddingVertical: 12, borderTopWidth: n ? 1 : 0, borderTopColor: colors.border }}>
                  <Row style={{ marginBottom: 8 }}>
                    <View style={{ flex: 1, minWidth: 0, marginRight: 8 }}><T v="bodyStrong" numberOfLines={1}>{i.email}</T><Muted>{roleLabel(i.role)} · until {formatDate(localDateOf(i.expires_at))}</Muted></View>
                    <Button title="Cancel" accessibilityLabel={`Cancel invitation for ${i.email}`} kind="danger" compact style={{ marginTop: 0, marginBottom: 0 }}
                      onPress={() => confirmAction('Cancel invitation?', `${i.email} will no longer be able to join.`, 'Cancel invitation', () => revoke.mutate(i.id))} />
                  </Row>
                  <SendInvite compact email={i.email} role={i.role} expires={i.expires_at} />
                </View>
              ))}
            </SectionCard>
          ) : null}
        </View>
      ) : null}
    </Screen>
  );
}
