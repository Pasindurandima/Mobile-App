import React, { useEffect, useState } from 'react';
import { Stack, useRouter, useSegments } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Platform, View } from 'react-native';
import {
  useFonts, Inter_400Regular, Inter_500Medium, Inter_600SemiBold, Inter_700Bold, Inter_800ExtraBold,
} from '@expo-google-fonts/inter';
import { AuthProvider, useAuth } from '../src/context/AuthContext';
import { BusinessProvider, useBusiness } from '../src/context/BusinessContext';
import { isConfigured } from '../src/lib/supabase';
import { T } from '../src/components/ui';
import { ToastProvider } from '../src/components/toast';
import { AppLock } from '../src/components/AppLock';
import { BootScreen } from '../src/components/BootScreen';
import { colors, headerOptions } from '../src/theme';

const queryClient = new QueryClient({ defaultOptions: { queries: { retry: 1, staleTime: 15_000 } } });

function Guard() {
  const { session, loading } = useAuth();
  const { business, loading: bizLoading } = useBusiness();
  const segments = useSegments();
  const router = useRouter();
  const first = segments[0] as string | undefined;

  useEffect(() => {
    if (loading || bizLoading) return;
    if (!session) { if (first !== '(auth)') router.replace('/login'); return; }
    if (!business) { if (first !== 'select-business') router.replace('/select-business'); return; }
    if (first === '(auth)') router.replace('/');
  }, [session, loading, bizLoading, business, first]);

  if (loading || bizLoading) return <BootScreen />;

  return (
    <Stack screenOptions={{ ...headerOptions, contentStyle: { backgroundColor: colors.bg }, animation: 'slide_from_right' }}>
      <Stack.Screen name="(auth)" options={{ headerShown: false }} />
      <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
      <Stack.Screen name="select-business" options={{ title: 'Your businesses', headerShown: false }} />
      <Stack.Screen name="shops/form" options={{ title: 'Supplier', presentation: 'modal', animation: 'slide_from_bottom' }} />
      <Stack.Screen name="shops/[id]" options={{ title: 'Supplier' }} />
      <Stack.Screen name="customers/index" options={{ title: 'Customers' }} />
      <Stack.Screen name="customers/[id]" options={{ title: 'Customer' }} />
      <Stack.Screen name="customers/form" options={{ title: 'Customer', presentation: 'modal', animation: 'slide_from_bottom' }} />
      <Stack.Screen name="products/index" options={{ title: 'Products' }} />
      <Stack.Screen name="products/form" options={{ title: 'Product', presentation: 'modal', animation: 'slide_from_bottom' }} />
      <Stack.Screen name="purchases/new" options={{ title: 'New credit purchase' }} />
      <Stack.Screen name="purchases/[id]" options={{ title: 'Purchase' }} />
      <Stack.Screen name="payments/new" options={{ title: 'Record payment' }} />
      <Stack.Screen name="payments/[id]" options={{ title: 'Payment' }} />
      <Stack.Screen name="quotations/index" options={{ title: 'Quotations' }} />
      <Stack.Screen name="quotations/form" options={{ title: 'Quotation' }} />
      <Stack.Screen name="quotations/[id]" options={{ title: 'Quotation' }} />
      <Stack.Screen name="invoices/index" options={{ title: 'Customer invoices' }} />
      <Stack.Screen name="invoices/form" options={{ title: 'Invoice' }} />
      <Stack.Screen name="invoices/[id]" options={{ title: 'Invoice' }} />
      <Stack.Screen name="income" options={{ title: 'Money received' }} />
      <Stack.Screen name="inventory/index" options={{ title: 'Inventory' }} />
      <Stack.Screen name="inventory/count" options={{ title: 'Stock count' }} />
      <Stack.Screen name="warranty" options={{ title: 'Warranty check' }} />
      <Stack.Screen name="claims/index" options={{ title: 'Warranty claims' }} />
      <Stack.Screen name="claims/new" options={{ title: 'New claim' }} />
      <Stack.Screen name="claims/[id]" options={{ title: 'Claim' }} />
      <Stack.Screen name="returns/index" options={{ title: 'Customer returns' }} />
      <Stack.Screen name="returns/new" options={{ title: 'Return items' }} />
      <Stack.Screen name="returns/[id]" options={{ title: 'Return' }} />
      <Stack.Screen name="inventory/[id]" options={{ title: 'Stock' }} />
      <Stack.Screen name="orders/index" options={{ title: 'Orders & deliveries' }} />
      <Stack.Screen name="orders/form" options={{ title: 'Order' }} />
      <Stack.Screen name="orders/[id]" options={{ title: 'Order' }} />
      <Stack.Screen name="due" options={{ title: 'Payment calendar' }} />
      <Stack.Screen name="reports" options={{ title: 'Reports' }} />
      <Stack.Screen name="members" options={{ title: 'Team & roles' }} />
      <Stack.Screen name="settings" options={{ title: 'Settings' }} />
      <Stack.Screen name="quotation-settings" options={{ title: 'Document design' }} />
      <Stack.Screen name="clear-data" options={{ title: 'Clear data' }} />
      <Stack.Screen name="notifications" options={{ title: 'Alerts' }} />
    </Stack>
  );
}

export default function Root() {
  const [fontsLoaded, fontError] = useFonts({ Inter_400Regular, Inter_500Medium, Inter_600SemiBold, Inter_700Bold, Inter_800ExtraBold });
  // On a slow connection the web app does not wait for the fonts: it starts with the phone's font and switches when they arrive.
  const [fontWaitOver, setFontWaitOver] = useState(false);
  useEffect(() => {
    if (Platform.OS !== 'web') return;
    const t = setTimeout(() => setFontWaitOver(true), 1200);
    return () => clearTimeout(t);
  }, []);

  if (!isConfigured) {
    return (
      <View style={{ flex: 1, justifyContent: 'center', padding: 24, backgroundColor: colors.bg }}>
        <T v="title" style={{ marginBottom: 8 }}>CredTrack is not configured</T>
        <T>Create a .env file (see .env.example) with EXPO_PUBLIC_SUPABASE_URL and EXPO_PUBLIC_SUPABASE_ANON_KEY, then restart Expo.</T>
      </View>
    );
  }
  // Wait for the fonts (normally a few milliseconds). If they fail or are slow, carry on with the system font.
  if (!fontsLoaded && !fontError && !fontWaitOver) return <BootScreen />;

  return (
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <BusinessProvider>
          <ToastProvider>
            <StatusBar style="light" />
            <AppLock>
              <Guard />
            </AppLock>
          </ToastProvider>
        </BusinessProvider>
      </AuthProvider>
    </QueryClientProvider>
  );
}
