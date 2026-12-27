import React from 'react';
import { FlatList, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase, unwrap } from '../src/lib/supabase';
import { useBusiness } from '../src/context/BusinessContext';
import { alertLook } from '../src/lib/alerts';
import { formatDate, localDateOf } from '../src/lib/dates';
import type { AppNotification } from '../src/lib/types';
import { Button, Card, Empty, IconBubble, Muted, QueryState, Row, T, HeroEdge } from '../src/components/ui';
import { colors, space } from '../src/theme';

export default function Notifications() {
  const qc = useQueryClient();
  const router = useRouter();
  const { business } = useBusiness();
  const bid = business?.id ?? '';
  const list = useQuery({
    queryKey: ['notifications', bid],
    queryFn: async () => unwrap(await supabase.from('notifications').select('*').eq('business_id', bid).order('created_at', { ascending: false }).limit(100)) as unknown as (AppNotification & { entity_id: string | null })[],
  });
  const read = useMutation({
    mutationFn: async (id: string | 'all') => {
      const q = supabase.from('notifications').update({ is_read: true }).eq('business_id', bid);
      return unwrap(await (id === 'all' ? q.eq('is_read', false) : q.eq('id', id)).select());
    },
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['notifications', bid] }); qc.invalidateQueries({ queryKey: ['unread', bid] }); },
  });
  const unread = (list.data ?? []).filter((n) => !n.is_read).length;

  return (
    <FlatList
      style={{ backgroundColor: colors.bg }} contentContainerStyle={{ padding: space.lg, paddingBottom: 48 }}
      data={list.data ?? []} keyExtractor={(n) => n.id}
      refreshing={list.isRefetching} onRefresh={() => list.refetch()}
      ListHeaderComponent={
        <View>
          <HeroEdge />
          {unread > 0 ? <Button title={`Mark all ${unread} as read`} icon="checkmark-done-outline" kind="secondary" onPress={() => read.mutate('all')} loading={read.isPending} /> : null}
          <QueryState isLoading={list.isLoading} error={list.error} skeleton onRetry={() => list.refetch()}>{null}</QueryState>
        </View>
      }
      ListEmptyComponent={list.isLoading || list.error ? undefined : (
        <Empty icon="notifications-off-outline" title="You're all caught up" text="Alerts come here for supplier and customer payments that are due soon or overdue, warranty claims that are back, low stock, and online orders not sent or not paid. They are checked each time you open the Dashboard." />
      )}
      renderItem={({ item: n }) => {
        const look = alertLook(n.notification_type);
        return (
          <Card
            onPress={() => {
              if (!n.is_read) read.mutate(n.id);
              if (n.entity_id && look.screen) router.push({ pathname: look.screen, params: { id: n.entity_id } });
            }}
            style={[{ flexDirection: 'row' }, !n.is_read && { borderColor: look.unreadBorder, backgroundColor: look.unreadBg }]}
            accessibilityLabel={`${n.title}. ${n.message}`}
          >
            <IconBubble icon={look.icon as React.ComponentProps<typeof IconBubble>['icon']} tone={look.tone} />
            <View style={{ flex: 1, marginLeft: 12 }}>
              <Row>
                <T v="bodyStrong" style={{ flex: 1 }}>{n.title}</T>
                {!n.is_read ? <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: colors.accent }} accessibilityLabel="Unread" /> : null}
              </Row>
              <T v="small" style={{ marginTop: 2 }}>{n.message}</T>
              <Muted style={{ marginTop: 4 }}>{formatDate(localDateOf(n.created_at))}</Muted>
            </View>
          </Card>
        );
      }}
    />
  );
}
