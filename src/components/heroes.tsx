// Page tops in the brand style. Each one continues the navy navigation header, and the next element overlaps its lower edge.
import React from 'react';
import { Platform, Pressable, TextInput, View, ViewStyle } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { colors, fonts, radii, space, type } from '../theme';
import { BrandHero, onHero } from './BrandHero';
import { Button, Card, IconBubble, IconName, Muted, Skeleton, T, Tone } from './ui';

const OVERLAP = 36;

/** Gradient area across the full width. Use it as the first element inside a page with the standard padding. */
export function HeroBand({ children }: { children: React.ReactNode }) {
  return (
    <BrandHero style={{ marginTop: -space.lg, marginHorizontal: -space.lg, marginBottom: -OVERLAP, paddingTop: space.sm, paddingHorizontal: space.lg, paddingBottom: OVERLAP + 20, borderBottomLeftRadius: 28, borderBottomRightRadius: 28 }}>
      {children}
    </BrandHero>
  );
}

/** Large amounts get smaller text, so a number is never cut off. */
const valueSize = (v: string) => (v.length > 19 ? 16 : v.length > 14 ? 20 : 27);

/** Top of a list: the most useful number on the left, the main action on the right (`action` is read aloud, the button shows its first word). */
export function ListHero({ label, value, note, action, onAction }: {
  label: string; value: string | null; note?: string; action?: string | false; onAction?: () => void;
}) {
  return (
    <HeroBand>
      <View style={{ flexDirection: 'row', alignItems: 'center' }}>
        <View style={{ flex: 1, minWidth: 0, marginRight: space.md }}>
          <T v="small" color={onHero.soft}>{label}</T>
          {value === null
            ? <Skeleton height={26} width={130} style={{ marginVertical: 5, backgroundColor: onHero.glassBorder }} />
            : <T color={onHero.text} style={{ fontFamily: fonts.heavy, fontSize: valueSize(value), lineHeight: 36, letterSpacing: -0.6, fontVariant: ['tabular-nums'] }}>{value}</T>}
          <T v="small" color={onHero.soft}>{note ?? ' '}</T>
        </View>
        {action && onAction ? <Button title={action.split(' ')[0]} accessibilityLabel={action} icon="add" kind="accent" onPress={onAction} style={{ marginTop: 0, marginBottom: 0, paddingHorizontal: 16, borderRadius: radii.lg }} /> : null}
      </View>
    </HeroBand>
  );
}

/** Top of a form or settings page: an icon (or avatar) with a title and one line of explanation. */
export function PageHero({ icon, left, title, text }: { icon?: IconName; left?: React.ReactNode; title: string; text: string }) {
  return (
    <HeroBand>
      <View style={{ flexDirection: 'row', alignItems: 'center' }}>
        {left ?? (
          <View style={{ width: 52, height: 52, borderRadius: 17, backgroundColor: onHero.glass, borderWidth: 1, borderColor: onHero.glassBorder, alignItems: 'center', justifyContent: 'center' }}>
            <Ionicons name={icon ?? 'ellipse-outline'} size={25} color={onHero.text} />
          </View>
        )}
        <View style={{ flex: 1, minWidth: 0, marginLeft: 14 }}>
          <T v="title" color={onHero.text} numberOfLines={1}>{title}</T>
          <T v="small" color={onHero.soft} numberOfLines={2} style={{ marginTop: 2 }}>{text}</T>
        </View>
      </View>
    </HeroBand>
  );
}

const raised: ViewStyle = {
  backgroundColor: colors.card, borderRadius: 18, borderWidth: 1, borderColor: colors.border,
  ...(Platform.select({
    android: { elevation: 5 },
    default: { shadowColor: '#172554', shadowOpacity: 0.12, shadowRadius: 20, shadowOffset: { width: 0, height: 8 } },
  }) as ViewStyle),
};

/** Floating search box, with an optional filter button that shows how many filters are on. */
export function SearchBar({ value, onChange, placeholder, onFilter, filters = 0 }: {
  value: string; onChange: (v: string) => void; placeholder: string; onFilter?: () => void; filters?: number;
}) {
  return (
    <View style={{ flexDirection: 'row', marginBottom: space.lg }}>
      <View style={[raised, { flex: 1, minWidth: 0, justifyContent: 'center' }]}>
        <TextInput value={value} onChangeText={onChange} placeholder={placeholder} placeholderTextColor={colors.muted} accessibilityLabel="Search"
          autoCorrect={false} autoCapitalize="none" returnKeyType="search"
          style={[type.body, { color: colors.text, height: 54, paddingLeft: 46, paddingRight: value ? 46 : 14, borderRadius: 17 }]} />
        <Ionicons name="search" size={20} color={colors.primary} style={{ position: 'absolute', left: 16, pointerEvents: 'none' }} />
        {value ? (
          <Pressable onPress={() => onChange('')} accessibilityRole="button" accessibilityLabel="Clear search"
            style={{ position: 'absolute', right: 2, width: 46, height: 48, alignItems: 'center', justifyContent: 'center' }}>
            <Ionicons name="close-circle" size={20} color={colors.subtle} />
          </Pressable>
        ) : null}
      </View>
      {onFilter ? (
        <Pressable onPress={onFilter} accessibilityRole="button" accessibilityLabel={filters ? `Filters, ${filters} on` : 'Filters'}
          style={({ pressed }) => [raised, { width: 56, marginLeft: 10, alignItems: 'center', justifyContent: 'center', opacity: pressed ? 0.8 : 1 }, filters ? { backgroundColor: colors.primary, borderColor: colors.primary } : null]}>
          <Ionicons name="options-outline" size={22} color={filters ? colors.onPrimary : colors.primary} />
        </Pressable>
      ) : null}
    </View>
  );
}

/** White panel with an icon and title, used to group the fields of a form. */
export function SectionCard({ icon, tone = 'primary', title, text, children }: {
  icon: IconName; tone?: Tone; title: string; text?: string; children: React.ReactNode;
}) {
  return (
    <Card style={{ borderRadius: 22, padding: 18, marginBottom: space.lg }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: space.lg }}>
        <IconBubble icon={icon} tone={tone} size={40} />
        <View style={{ flex: 1, marginLeft: space.md }}>
          <T v="h">{title}</T>
          {text ? <Muted>{text}</Muted> : null}
        </View>
      </View>
      {children}
    </Card>
  );
}

/** Tinted button used in pairs or threes at the bottom of a list card. */
export function PillAction({ icon, label, tone, onPress, accessibilityLabel }: {
  icon: IconName; label: string; tone: 'info' | 'ok' | 'accent'; onPress: () => void; accessibilityLabel: string;
}) {
  const c = { info: [colors.infoBg, colors.info], ok: [colors.okBg, '#15803D'], accent: [colors.accentLight, colors.accentDark] }[tone];
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={accessibilityLabel}
      style={({ pressed }) => ({ flexGrow: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', minHeight: 44, paddingHorizontal: 8, borderRadius: radii.md, backgroundColor: c[0], opacity: pressed ? 0.7 : 1 })}>
      <Ionicons name={icon} size={17} color={c[1]} />
      <T v="smallStrong" color={c[1]} style={{ marginLeft: 6 }}>{label}</T>
    </Pressable>
  );
}
