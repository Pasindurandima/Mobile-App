import React, { useState } from 'react';
import { Pressable, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase, unwrap } from '../src/lib/supabase';
import { useAuth } from '../src/context/AuthContext';
import { useBusiness } from '../src/context/BusinessContext';
import { showAlert } from '../src/lib/alert';
import { clearError, forcedBy, recordCount, Section, SECTIONS, withNeeds } from '../src/lib/clearData';
import { todayISO } from '../src/lib/dates';
import { saveTextFile } from '../src/lib/saveFile';
import { PageHero, SectionCard } from '../src/components/heroes';
import { useToast } from '../src/components/toast';
import { Button, Empty, ErrorText, Field, IconName, Muted, QueryState, Row, Screen, T } from '../src/components/ui';
import { colors, radii } from '../src/theme';

/** Delete chosen kinds of records (for example test data). Owner only, after typing the password again. */
export default function ClearData() {
  const qc = useQueryClient();
  const toast = useToast();
  const { session } = useAuth();
  const { business, role } = useBusiness();
  const bid = business?.id ?? '';
  const [chosen, setChosen] = useState<Section[]>([]);
  const [asking, setAsking] = useState(false);
  const [password, setPassword] = useState('');
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [result, setResult] = useState<string | null>(null);

  const counts = useQuery({
    queryKey: ['data-counts', bid], enabled: role === 'owner',
    queryFn: async () => unwrap(await supabase.rpc('business_data_counts', { p_business: bid })) as Partial<Record<Section, number>>,
  });
  const available = SECTIONS.filter((s) => counts.data && s.key in counts.data);
  const all = withNeeds(chosen);
  const total = recordCount(counts.data ?? {}, all);

  function toggle(key: Section) {
    setResult(null);
    setChosen((now) => (now.includes(key) ? now.filter((k) => k !== key) : [...now, key]));
  }

  const backup = useMutation({
    mutationFn: async () => {
      const data = unwrap(await supabase.rpc('export_business_data', { p_business: bid, p_sections: all }));
      const safe = (business?.business_name ?? 'business').replace(/[^\w-]+/g, '-').slice(0, 40);
      await saveTextFile(`CredTrack-${safe}-${todayISO()}.json`, JSON.stringify(data, null, 2), 'application/json');
    },
    onSuccess: () => toast.show('Copy saved'),
    onError: (e: Error) => showAlert('Could not save a copy', clearError(e.message)),
  });

  const clear = useMutation({
    mutationFn: async () => {
      setPasswordError(null);
      if (!password) { setPasswordError('Enter your password'); throw new Error('validation'); }
      // Signing in again proves the password, and gives a fresh login token that the database checks.
      const { error } = await supabase.auth.signInWithPassword({ email: session?.user.email ?? '', password });
      if (error) {
        setPasswordError(/invalid login/i.test(error.message) ? 'That password is not correct.' : error.message);
        throw new Error('validation');
      }
      return unwrap(await supabase.rpc('clear_business_data', { p_business: bid, p_sections: all })) as Record<string, number>;
    },
    onSuccess: async (deleted) => {
      const n = Object.values(deleted).reduce((a, b) => a + b, 0);
      setResult(`${n} record${n === 1 ? '' : 's'} deleted.`);
      setAsking(false); setPassword(''); setChosen([]);
      toast.show('Data cleared');
      await qc.invalidateQueries();
    },
    onError: (e: Error) => { if (e.message !== 'validation') showAlert('Could not clear the data', clearError(e.message)); },
  });

  if (role !== 'owner') return <Screen><Empty icon="lock-closed-outline" title="Owner only" text="Only the owner of the business can clear data." /></Screen>;
  return (
    <Screen hero={<PageHero icon="trash-outline" title="Clear data" text="Delete records you no longer need, like test data" />}>
      <View style={{ flexDirection: 'row', backgroundColor: colors.dangerBg, borderRadius: 18, padding: 14, marginBottom: 16, borderWidth: 1, borderColor: '#FECACA' }}>
        <Ionicons name="warning" size={20} color={colors.danger} />
        <T v="small" color={colors.danger} style={{ marginLeft: 10, flex: 1 }}>
          Deleted records cannot be brought back. The free Supabase plan keeps no backups, so save a copy first. Your business, team and settings are not deleted.
        </T>
      </View>

      {result ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', backgroundColor: colors.okBg, borderRadius: 18, padding: 14, marginBottom: 16 }}>
          <Ionicons name="checkmark-circle" size={20} color={colors.ok} />
          <T v="bodyStrong" style={{ marginLeft: 10 }}>{result}</T>
        </View>
      ) : null}

      <QueryState isLoading={counts.isLoading} error={counts.error ? new Error(clearError((counts.error as Error).message)) : null} skeleton onRetry={() => counts.refetch()}>
        <SectionCard icon="checkbox-outline" tone="danger" title="Choose what to delete" text="Tap to tick">
          <Row style={{ marginBottom: 8 }}>
            <Button title="Tick all" kind="ghost" compact onPress={() => { setResult(null); setChosen(available.map((s) => s.key)); }} style={{ marginTop: 0, marginBottom: 0, paddingHorizontal: 0 }} />
            {chosen.length ? <Button title="Untick all" kind="ghost" compact onPress={() => setChosen([])} style={{ marginTop: 0, marginBottom: 0, paddingHorizontal: 0 }} /> : null}
          </Row>
          {available.map((s, i) => {
            const by = chosen.includes(s.key) ? undefined : forcedBy(s.key, chosen);
            const on = chosen.includes(s.key) || !!by;
            const n = counts.data?.[s.key] ?? 0;
            return (
              <Pressable key={s.key} onPress={() => (by ? undefined : toggle(s.key))} disabled={!!by || asking}
                accessibilityRole="checkbox" accessibilityState={{ checked: on, disabled: !!by }} aria-checked={on} accessibilityLabel={`${s.label}, ${n} records`}
                style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', paddingVertical: 12, borderTopWidth: i ? 1 : 0, borderTopColor: colors.border, opacity: pressed ? 0.6 : 1 })}>
                <Ionicons name={on ? 'checkbox' : 'square-outline'} size={26} color={on ? (by ? colors.subtle : colors.danger) : colors.borderStrong} />
                <Ionicons name={s.icon as IconName} size={20} color={colors.muted} style={{ marginLeft: 12 }} />
                <View style={{ flex: 1, minWidth: 0, marginHorizontal: 12 }}>
                  <T v="bodyStrong">{s.label}</T>
                  <Muted>{by ? `Also deleted, because ${SECTIONS.find((x) => x.key === by)!.label.toLowerCase()} need it` : s.detail}</Muted>
                </View>
                <T v="bodyStrong" color={n ? colors.text : colors.subtle}>{n}</T>
              </Pressable>
            );
          })}
        </SectionCard>

        {all.length ? (
          <>
            <Button title={`Save a copy first (${total} records)`} icon="download-outline" kind="secondary" onPress={() => backup.mutate()} loading={backup.isPending} disabled={asking && clear.isPending} />
            {!asking ? (
              <Button title={`Delete ${total} record${total === 1 ? '' : 's'}`} icon="trash-outline" kind="danger" onPress={() => { setResult(null); setAsking(true); }} />
            ) : (
              <SectionCard icon="lock-closed-outline" tone="danger" title="Confirm with your password" text={`Deletes: ${all.map((k) => SECTIONS.find((s) => s.key === k)!.label.toLowerCase()).join(', ')}`}>
                <Field label={`Password for ${session?.user.email ?? ''}`} icon="lock-closed-outline" value={password} onChangeText={setPassword} secureTextEntry
                  autoCapitalize="none" autoComplete="current-password" error={passwordError} onSubmitEditing={() => clear.mutate()} />
                <ErrorText>{null}</ErrorText>
                <Row>
                  <Button title="Cancel" kind="secondary" disabled={clear.isPending} onPress={() => { setAsking(false); setPassword(''); setPasswordError(null); }} style={{ flex: 1, marginRight: 8, marginBottom: 0 }} />
                  <Button title="Delete for good" kind="destructive" onPress={() => clear.mutate()} loading={clear.isPending} style={{ flex: 1, marginBottom: 0, borderRadius: radii.md }} />
                </Row>
              </SectionCard>
            )}
          </>
        ) : <Muted style={{ textAlign: 'center', marginTop: 4 }}>Tick at least one section.</Muted>}
      </QueryState>
    </Screen>
  );
}
