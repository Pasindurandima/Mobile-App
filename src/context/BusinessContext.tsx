import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase, unwrap } from '../lib/supabase';
import type { Business, Membership, Role } from '../lib/types';
import { useAuth } from './AuthContext';

interface BizState {
  memberships: Membership[];
  loading: boolean;
  business: Business | null;
  role: Role | undefined;
  currency: string;
  selectBusiness: (id: string) => Promise<void>;
  refresh: () => void;
}
const Ctx = createContext<BizState>({
  memberships: [], loading: true, business: null, role: undefined, currency: 'LKR', selectBusiness: async () => {}, refresh: () => {},
});
const KEY = 'credtrack.selectedBusiness';
/** The last business list seen, kept on the phone so the app opens without waiting for the network. */
const LIST_KEY = 'credtrack.memberships';
interface SavedList { userId: string; memberships: Membership[] }

export function BusinessProvider({ children }: { children: React.ReactNode }) {
  const { session } = useAuth();
  const qc = useQueryClient();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [restored, setRestored] = useState(false);
  const [saved, setSaved] = useState<SavedList | null>(null);

  useEffect(() => {
    AsyncStorage.multiGet([KEY, LIST_KEY])
      .then(([[, id], [, list]]) => {
        setSelectedId(id);
        try { if (list) setSaved(JSON.parse(list) as SavedList); } catch { /* a broken copy is ignored */ }
      })
      .catch(() => {})
      .finally(() => setRestored(true));
  }, []);

  const q = useQuery({
    queryKey: ['memberships', session?.user.id],
    enabled: !!session,
    queryFn: async () =>
      unwrap(await supabase.from('business_members').select('*, businesses(*)').eq('user_id', session!.user.id).eq('status', 'active')) as unknown as Membership[],
  });

  // Keep a copy of the fresh list for the next launch.
  useEffect(() => {
    if (!q.data || !session) return;
    AsyncStorage.setItem(LIST_KEY, JSON.stringify({ userId: session.user.id, memberships: q.data } satisfies SavedList)).catch(() => {});
  }, [q.data, session?.user.id]);

  // Until the network answers, use the copy from the last launch (only if it belongs to the same user).
  const savedList = saved && session && saved.userId === session.user.id ? saved.memberships : null;
  const memberships = q.data ?? savedList ?? [];
  const current = memberships.find((m) => m.business_id === selectedId) ?? null;

  const selectBusiness = useCallback(async (id: string) => {
    await AsyncStorage.setItem(KEY, id);
    qc.removeQueries({ predicate: (query) => query.queryKey[0] !== 'memberships' });
    setSelectedId(id);
  }, [qc]);

  const value = useMemo<BizState>(() => ({
    memberships,
    loading: !restored || (!!session && q.isLoading && !savedList),
    business: current?.businesses ?? null,
    role: current?.role,
    currency: current?.businesses.currency_code ?? 'LKR',
    selectBusiness,
    refresh: () => { q.refetch(); },
  }), [memberships, restored, session, q.isLoading, savedList, current, selectBusiness]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
/** The selected business, the user's role in it, and the list of businesses they belong to. */
export const useBusiness = () => useContext(Ctx);
