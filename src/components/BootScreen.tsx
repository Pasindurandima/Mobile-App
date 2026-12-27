import React from 'react';
import { ActivityIndicator, Image, Platform, Text, View } from 'react-native';
import { colors } from '../theme';

/**
 * Shown while the app starts. On the web it looks the same as the splash in public/index.html,
 * so the screen does not flash between the two. It uses the system font, because the app's own fonts may still be loading.
 */
export function BootScreen() {
  return (
    <View style={{ flex: 1, backgroundColor: colors.bg, alignItems: 'center', justifyContent: 'center', gap: 14 }}>
      {Platform.OS === 'web' ? (
        <>
          <Image source={{ uri: '/icons/apple-touch-icon.png' }} style={{ width: 72, height: 72, borderRadius: 18 }} />
          <Text style={{ fontSize: 19, fontWeight: '700', color: colors.primary, letterSpacing: -0.2 }}>CredTrack</Text>
        </>
      ) : null}
      <ActivityIndicator size="large" color={colors.primary} />
    </View>
  );
}
