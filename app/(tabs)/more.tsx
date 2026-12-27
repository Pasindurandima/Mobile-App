import React from 'react';
import { Pressable, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useRouter } from 'expo-router';
import { useBusiness } from '../../src/context/BusinessContext';
import { roleLabel } from '../../src/lib/labels';
import { PageHero } from '../../src/components/heroes';
import { BusinessMark } from '../../src/components/BusinessMark';
import { useBranding } from '../../src/lib/branding';
import { Card, IconBubble, IconName, Muted, Screen, T, Tone } from '../../src/components/ui';
import { colors, space } from '../../src/theme';

interface Item { title: string; sub: string; href: string; icon: IconName; tone: Tone }

const SECTIONS: { title: string; items: Item[] }[] = [
  {
    title: 'Money',
    items: [
      { title: 'Payment calendar', sub: 'Upcoming, due and overdue invoices', href: '/due', icon: 'calendar-outline', tone: 'danger' },
      { title: 'Quotations', sub: 'Price quotes for customers, shareable as PDF', href: '/quotations', icon: 'document-text-outline', tone: 'info' },
      { title: 'Money received', sub: 'Everything customers paid you, by day and month', href: '/income', icon: 'trending-up-outline', tone: 'ok' },
      { title: 'Customer invoices', sub: 'Full, part and credit sales', href: '/invoices', icon: 'receipt-outline', tone: 'accent' },
      { title: 'Customers', sub: 'What they owe, and what they paid', href: '/customers', icon: 'people-outline', tone: 'primary' },
      { title: 'Warranty check', sub: 'Scan a serial number: customer and warranty', href: '/warranty', icon: 'shield-checkmark-outline', tone: 'ok' },
      { title: 'Warranty claims', sub: 'Repairs and replacements, with the supplier', href: '/claims', icon: 'construct-outline', tone: 'warn' },
      { title: 'Customer returns', sub: 'Items brought back, refunds and credit', href: '/returns', icon: 'arrow-undo-outline', tone: 'danger' },
      { title: 'Inventory', sub: 'Stock on hand, low stock and counts', href: '/inventory', icon: 'layers-outline', tone: 'primary' },
      { title: 'Orders & deliveries', sub: 'Daraz, cash on delivery, paid first', href: '/orders', icon: 'cart-outline', tone: 'accent' },
      { title: 'Products', sub: 'Product list with cost and selling prices', href: '/products', icon: 'cube-outline', tone: 'warn' },
      { title: 'Reports', sub: 'Purchases, outstanding, payments, quotations', href: '/reports', icon: 'bar-chart-outline', tone: 'ok' },
    ],
  },
  {
    title: 'Business',
    items: [
      { title: 'Alerts', sub: 'Payments due, claims back, low stock, orders', href: '/notifications', icon: 'notifications-outline', tone: 'warn' },
      { title: 'Team & roles', sub: 'Invite users and assign roles', href: '/members', icon: 'shield-checkmark-outline', tone: 'primary' },
      { title: 'Switch business', sub: 'Open another business or create one', href: '/select-business', icon: 'swap-horizontal-outline', tone: 'muted' },
      { title: 'Settings', sub: 'Profile, business, reminders, sign out', href: '/settings', icon: 'settings-outline', tone: 'muted' },
    ],
  },
];

export default function More() {
  const router = useRouter();
  const { business, role } = useBusiness();
  const branding = useBranding(business?.id ?? '');
  return (
    <Screen hero={<PageHero left={<BusinessMark name={business?.business_name ?? ''} logo={branding.data?.logo ?? null} size={52} />} title={business?.business_name ?? ''} text={`${roleLabel(role)} · ${business?.currency_code ?? ''}`} />}>
      {SECTIONS.map((sec) => (
        <Card key={sec.title} style={{ borderRadius: 22, paddingVertical: 8, marginBottom: space.lg }}>
          <T v="smallStrong" color={colors.muted} style={{ marginTop: 8, marginBottom: 4 }}>{sec.title}</T>
          {sec.items.map((i, n) => (
            <Pressable key={i.href} onPress={() => router.push(i.href as never)} accessibilityRole="button" accessibilityLabel={i.title}
              style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', paddingVertical: 12, borderTopWidth: n ? 1 : 0, borderTopColor: colors.border, opacity: pressed ? 0.6 : 1 })}>
              <IconBubble icon={i.icon} tone={i.tone} size={44} />
              <View style={{ flex: 1, marginHorizontal: space.md }}><T v="bodyStrong">{i.title}</T><Muted numberOfLines={1}>{i.sub}</Muted></View>
              <Ionicons name="chevron-forward" size={18} color={colors.subtle} />
            </Pressable>
          ))}
        </Card>
      ))}
    </Screen>
  );
}
