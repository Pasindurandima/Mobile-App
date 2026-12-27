import React, { useState } from 'react';
import { Pressable, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useRouter } from 'expo-router';
import { ActivityItem, dayMoney, daySections } from '../lib/activity';
import { formatMoney, fromCents } from '../lib/money';
import { colors, radii, space } from '../theme';
import { Card, IconBubble, IconName, Muted, Row, T } from './ui';

/** Everything that happened on one day, by kind, with money in and out at the top. */
export function DayActivity({ items, currency }: { items: ActivityItem[]; currency: string }) {
  const router = useRouter();
  const [closed, setClosed] = useState<string[]>([]);
  if (!items.length) return null;
  const sections = daySections(items);
  const { inCents, outCents } = dayMoney(items);
  const money = (c: number) => formatMoney(fromCents(c), currency);
  return (
    <View>
      <Row style={{ marginTop: space.md, marginBottom: space.sm }}><T v="h">What happened</T><Muted>{items.length} record{items.length === 1 ? '' : 's'}</Muted></Row>
      {inCents || outCents ? (
        <View style={{ flexDirection: 'row', marginBottom: space.md }}>
          <View style={{ flex: 1, backgroundColor: colors.okBg, borderRadius: radii.lg, padding: 12, marginRight: 8 }}>
            <Muted>Money in</Muted><T v="bodyStrong" color="#15803D">{money(inCents)}</T>
          </View>
          <View style={{ flex: 1, backgroundColor: colors.dangerBg, borderRadius: radii.lg, padding: 12 }}>
            <Muted>Money out</Muted><T v="bodyStrong" color={colors.danger}>{money(outCents)}</T>
          </View>
        </View>
      ) : null}
      {sections.map((s) => {
        const open = !closed.includes(s.kind);
        return (
          <Card key={s.kind} style={{ borderRadius: 18, paddingVertical: 10 }}>
            <Pressable onPress={() => setClosed((c) => (open ? [...c, s.kind] : c.filter((k) => k !== s.kind)))} accessibilityRole="button"
              accessibilityState={{ expanded: open }} accessibilityLabel={`${s.label}: ${s.items.length}, ${money(s.cents)}`}
              style={{ flexDirection: 'row', alignItems: 'center', minHeight: 44 }}>
              <IconBubble icon={s.icon as IconName} tone={s.tone} size={36} />
              <T v="bodyStrong" style={{ flex: 1, marginLeft: 10 }}>{s.label} <Muted>({s.items.length})</Muted></T>
              <T v="bodyStrong" style={{ marginRight: 6 }}>{money(s.cents)}</T>
              <Ionicons name={open ? 'chevron-up' : 'chevron-down'} size={18} color={colors.subtle} />
            </Pressable>
            {open ? s.items.map((i) => (
              <Pressable key={i.id} onPress={() => router.push({ pathname: i.link.pathname as never, params: { id: i.link.id } })} accessibilityRole="button" accessibilityLabel={`${i.title}, ${i.detail}, ${money(i.cents)}`}
                style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', paddingVertical: 10, paddingLeft: 46, borderTopWidth: 1, borderTopColor: colors.border, opacity: pressed ? 0.6 : 1 })}>
                <View style={{ flex: 1, minWidth: 0, marginRight: 8 }}>
                  <T numberOfLines={1}>{i.title}</T>
                  <Muted numberOfLines={1}>{i.detail}{i.void ? ' · reversed or cancelled' : ''}</Muted>
                </View>
                <T v="smallStrong" color={i.void ? colors.subtle : colors.text} style={i.void ? { textDecorationLine: 'line-through' } : undefined}>{money(i.cents)}</T>
              </Pressable>
            )) : null}
          </Card>
        );
      })}
    </View>
  );
}
