import React from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, View, ViewStyle } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors, space } from '../theme';
import { IconBubble, IconName, T, Tone } from './ui';
import { BrandHero, BrandMark, onHero, Rise } from './BrandHero';

/** Keeps forms a comfortable width on tablets and computers. */
export const column: ViewStyle = { width: '100%', maxWidth: 480, alignSelf: 'center' };

/** Floating white panel that overlaps the hero. */
export const floatingCard: ViewStyle = {
  backgroundColor: colors.card, borderRadius: 28, padding: space.xl, borderWidth: 1, borderColor: colors.border,
  ...(Platform.select({
    android: { elevation: 8 },
    default: { shadowColor: '#172554', shadowOpacity: 0.14, shadowRadius: 32, shadowOffset: { width: 0, height: 16 } },
  }) as ViewStyle),
};

const FEATURES: { icon: IconName; label: string; tone: Tone }[] = [
  { icon: 'receipt-outline', label: 'Purchases', tone: 'primary' },
  { icon: 'wallet-outline', label: 'Payments', tone: 'ok' },
  { icon: 'document-text-outline', label: 'Quotations', tone: 'accent' },
];

/** Gradient brand header with a floating form card, shared by Sign in and Register. */
export function AuthShell({ title, subtitle, children, footer }: {
  title: string; subtitle: string; children: React.ReactNode; footer: React.ReactNode;
}) {
  const insets = useSafeAreaInsets();
  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: colors.bg }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView contentContainerStyle={{ flexGrow: 1 }} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
        <BrandHero style={{ paddingTop: insets.top + 28, paddingBottom: 92, paddingHorizontal: space.xl }}>
          <View style={column}>
            <View style={{ flexDirection: 'row', alignItems: 'center' }}>
              <BrandMark size={44} />
              <T v="title" color={onHero.text} style={{ marginLeft: 12, fontSize: 22 }}>CredTrack</T>
            </View>
            <T v="display" color={onHero.text} style={{ marginTop: 32, fontSize: 34, lineHeight: 40, letterSpacing: -0.9 }}>{title}</T>
            <T color={onHero.soft} style={{ marginTop: 8, maxWidth: 320, lineHeight: 22 }}>{subtitle}</T>
          </View>
        </BrandHero>

        <View style={{ paddingHorizontal: space.lg, marginTop: -60, flexGrow: 1 }}>
          <View style={[column, { flexGrow: 1 }]}>
            <Rise><View style={floatingCard}>{children}</View></Rise>
            <View style={{ flexDirection: 'row', justifyContent: 'center', alignItems: 'center', flexWrap: 'wrap', marginTop: space.xl }}>{footer}</View>

            <View style={{ flexGrow: 1, minHeight: space.xl }} />
            <View style={{ flexDirection: 'row' }}>
              {FEATURES.map((f) => (
                <View key={f.label} style={{ flex: 1, alignItems: 'center' }}>
                  <IconBubble icon={f.icon} tone={f.tone} size={40} />
                  <T v="tiny" color={colors.muted} style={{ marginTop: 6 }}>{f.label}</T>
                </View>
              ))}
            </View>
            <View style={{ flexDirection: 'row', justifyContent: 'center', alignItems: 'center', marginTop: space.lg }}>
              <Ionicons name="lock-closed" size={12} color={colors.muted} />
              <T v="tiny" color={colors.muted} style={{ marginLeft: 6 }}>Only your team can see your records</T>
            </View>
            <View style={{ height: insets.bottom + 20 }} />
          </View>
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
