import React from 'react';
import { Platform } from 'react-native';
import { Tabs } from 'expo-router';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors, fonts, headerOptions } from '../../src/theme';

type IconName = React.ComponentProps<typeof Ionicons>['name'];

/** Filled icon when the tab is selected, outline otherwise. */
const icon = (on: IconName, off: IconName) =>
  ({ color, size, focused }: { color: unknown; size: number; focused: boolean }) =>
    <Ionicons name={focused ? on : off} color={color as string} size={size - 1} />;

export default function TabsLayout() {
  const insets = useSafeAreaInsets();
  return (
    <Tabs
      screenOptions={{
        ...headerOptions,
        headerTitleStyle: { ...headerOptions.headerTitleStyle, fontSize: 20 },
        tabBarActiveTintColor: colors.primary,
        tabBarInactiveTintColor: colors.subtle,
        tabBarLabelStyle: { fontFamily: fonts.semibold, fontSize: 11 },
        tabBarStyle: {
          backgroundColor: colors.card, borderTopColor: colors.border,
          height: 68 + insets.bottom, paddingTop: 6, paddingBottom: Platform.OS === 'ios' ? insets.bottom : insets.bottom + 6,
        },
      }}
    >
      <Tabs.Screen name="index" options={{ title: 'Dashboard', headerShown: false, tabBarIcon: icon('grid', 'grid-outline') }} />
      <Tabs.Screen name="suppliers" options={{ title: 'Suppliers', tabBarIcon: icon('storefront', 'storefront-outline') }} />
      <Tabs.Screen name="purchases" options={{ title: 'Purchases', tabBarIcon: icon('receipt', 'receipt-outline') }} />
      <Tabs.Screen name="payments" options={{ title: 'Payments', tabBarIcon: icon('wallet', 'wallet-outline') }} />
      <Tabs.Screen name="more" options={{ title: 'More', tabBarIcon: icon('apps', 'apps-outline') }} />
    </Tabs>
  );
}
