import React, { useMemo, useState } from 'react';
import { View } from 'react-native';
import { useRouter } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { supabase } from '../../src/lib/supabase';
import { useBusiness } from '../../src/context/BusinessContext';
import { CLAIM_STATUS, claimDays, claimError, ClaimFilter, claimSearch, matchesFilter, WarrantyClaim } from '../../src/lib/claims';
import { formatDate, todayISO } from '../../src/lib/dates';
import { canWrite } from '../../src/lib/types';
import { ListHero, SearchBar } from '../../src/components/heroes';
import { Badge, Button, Chips, Empty, IconBubble, IconName, ListItem, Muted, QueryState, Screen } from '../../src/components/ui';
import { radii } from '../../src/theme';

/** Every warranty claim: what is with you, at the supplier, and ready for the customer. */
export default function Claims() {
  const router = useRouter();
  const { business, role } = useBusiness();
  const bid = business?.id ?? '';
  const today = todayISO();
  const [filter, setFilter] = useState<ClaimFilter>('open');
  const [search, setSearch] = useState('');
  const list = useQuery({
    queryKey: ['claims', bid],
    queryFn: async () => {
      const { data, error } = await supabase.from('warranty_claims').select('*, shops(shop_name)').eq('business_id', bid).order('received_on', { ascending: false }).order('created_at', { ascending: false });
      if (error) throw new Error(claimError(error.message));
      return data as unknown as WarrantyClaim[];
    },
  });
  const all = list.data ?? [];
  const count = (f: ClaimFilter) => all.filter((c) => matchesFilter(c, f)).length;
  const shown = useMemo(() => all.filter((c) => matchesFilter(c, filter) && claimSearch(c, search)), [all, filter, search]);
  const ready = count('ready');

  return (
    <Screen hero={<ListHero label="Warranty claims" value={`${count('open')} open`}
      note={ready ? `${ready} ready for the customer to collect` : 'Repairs and replacements, with the supplier'} />}>
      {canWrite(role) ? <Button title="New claim" icon="add" kind="accent" onPress={() => router.push('/claims/new')} style={{ marginTop: 0, minHeight: 54, borderRadius: radii.lg }} /> : null}
      <SearchBar value={search} onChange={setSearch} placeholder="Customer, product, S/N or CLM number" />
      <Chips<ClaimFilter> wrap value={filter} onChange={setFilter} options={[
        { value: 'open', label: `Open (${count('open')})` }, { value: 'received', label: `With you (${count('received')})` },
        { value: 'at_supplier', label: `At supplier (${count('at_supplier')})` }, { value: 'ready', label: `Ready (${ready})` },
        { value: 'closed', label: 'Handed over' }, { value: 'all', label: 'All' },
      ]} />
      <QueryState isLoading={list.isLoading} error={list.error} skeleton onRetry={() => list.refetch()}>
        {shown.length ? (
          <View>
            {shown.map((c) => {
              const st = CLAIM_STATUS[c.status];
              const days = claimDays(c, today);
              return (
                <ListItem key={c.id} onPress={() => router.push({ pathname: '/claims/[id]', params: { id: c.id } })}
                  left={<IconBubble icon={st.icon as IconName} tone={st.tone} size={44} />}
                  title={`${c.claim_number} · ${c.customer_name}`}
                  subtitle={`${c.product_name}${c.serial_text ? ` · S/N ${c.serial_text}` : ''}`}
                  meta={<Muted numberOfLines={1}>{c.status === 'closed' ? `Handed over ${formatDate(c.closed_on)}` : `${days} day${days === 1 ? '' : 's'}${c.status === 'at_supplier' && c.shops ? ` · at ${c.shops.shop_name}` : ''}${c.in_warranty ? '' : ' · out of warranty'}`}</Muted>}
                  right={<Badge text={st.text} tone={st.tone} />} />
              );
            })}
          </View>
        ) : <Empty icon="construct-outline" title={all.length ? 'Nothing here' : 'No claims yet'}
          text={all.length ? 'Try another filter or word.' : 'When a customer brings a unit back under warranty, tap New claim and scan its S/N.'} />}
      </QueryState>
    </Screen>
  );
}
