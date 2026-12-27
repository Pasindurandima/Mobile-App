// CredTrack UI kit. Screens build from these parts so spacing, colours and fonts stay consistent.
import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator, Animated, Dimensions, FlatList, Keyboard, KeyboardAvoidingView, Modal, Platform, Pressable, RefreshControl,
  ScrollView, StyleProp, StyleSheet, Text, TextInput, TextInputProps, TextStyle, View, ViewStyle,
} from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import DateTimePicker, { DateTimePickerAndroid } from '@react-native-community/datetimepicker';
import { colors, fonts, radii, shadow, space, touch, type, TypeVariant } from '../theme';
import { isValidISODate, toISO } from '../lib/dates';
import { revealDelta } from '../lib/reveal';

export type IconName = React.ComponentProps<typeof Ionicons>['name'];
export type Tone = 'ok' | 'warn' | 'danger' | 'info' | 'muted' | 'accent' | 'primary';

const TONES: Record<Tone, { bg: string; fg: string }> = {
  ok: { bg: colors.okBg, fg: colors.ok },
  warn: { bg: colors.warnBg, fg: colors.warn },
  danger: { bg: colors.dangerBg, fg: colors.danger },
  info: { bg: colors.infoBg, fg: colors.info },
  muted: { bg: colors.surfaceAlt, fg: colors.muted },
  accent: { bg: colors.accentLight, fg: colors.accentDark },
  primary: { bg: colors.primarySoft, fg: colors.primary },
};
export const toneColors = (t: Tone) => TONES[t];

// ---------- Text ---------------------------------------------------------

/** Text in the app font. `v` picks a size/weight from the type scale. */
export function T({ v = 'body', color, style, children, ...rest }: {
  v?: TypeVariant; color?: string; style?: StyleProp<TextStyle>; children?: React.ReactNode;
} & Omit<React.ComponentProps<typeof Text>, 'style'>) {
  return <Text {...rest} style={[type[v], { color: color ?? colors.text }, style]}>{children}</Text>;
}

export function H({ children, style }: { children: React.ReactNode; style?: StyleProp<TextStyle> }) {
  return <T v="h" style={[{ marginTop: space.sm, marginBottom: space.sm }, style]}>{children}</T>;
}

/** Section title with an optional link on the right ("See all"). */
export function SectionHeader({ title, action, onAction }: { title: string; action?: string; onAction?: () => void }) {
  return (
    <View style={s.sectionHeader}>
      <T v="h">{title}</T>
      {action && onAction ? (
        <Pressable onPress={onAction} hitSlop={12} accessibilityRole="button" accessibilityLabel={`${action} ${title}`}>
          <T v="smallStrong" color={colors.accentDark}>{action}</T>
        </Pressable>
      ) : null}
    </View>
  );
}

export function Muted({ children, style, numberOfLines }: { children: React.ReactNode; style?: StyleProp<TextStyle>; numberOfLines?: number }) {
  return <T v="small" color={colors.muted} style={style} numberOfLines={numberOfLines}>{children}</T>;
}

/** Money amount. Uses tabular digits so columns of numbers line up. */
export function Money({ children, color, big, style }: { children: React.ReactNode; color?: string; big?: boolean; style?: StyleProp<TextStyle> }) {
  return (
    <Text style={[big ? type.title : type.bodyStrong, { color: color ?? colors.text, fontVariant: ['tabular-nums'] }, style]}>
      {children}
    </Text>
  );
}

// ---------- Layout -------------------------------------------------------

export type ViewRef = React.ComponentRef<typeof View>;
const RevealContext = createContext<(block: React.RefObject<ViewRef | null>) => void>(() => {});
/** Scrolls the surrounding Screen just enough to show a block above the keyboard. */
export const useReveal = () => useContext(RevealContext);

/** Top and bottom of the part of the window that the keyboard does not cover. */
function visibleArea(): { top: number; bottom: number } {
  if (Platform.OS === 'web') {
    const v = window.visualViewport;
    return v ? { top: v.offsetTop, bottom: v.offsetTop + v.height } : { top: 0, bottom: window.innerHeight };
  }
  return { top: 0, bottom: Keyboard.metrics()?.screenY ?? Dimensions.get('window').height };
}

/** Slim navy curve that joins a page to the navy navigation header. First element inside the standard page padding. */
export function HeroEdge() {
  return <View style={{ height: 22, marginTop: -space.lg, marginHorizontal: -space.lg, marginBottom: space.lg, backgroundColor: colors.primary, borderBottomLeftRadius: 24, borderBottomRightRadius: 24 }} />;
}

export function Screen({ children, hero, scroll = true, pad = true, refreshing, onRefresh }: {
  /** Page top from heroes.tsx. Without it, pages get a slim navy edge. */
  hero?: React.ReactNode; children: React.ReactNode; scroll?: boolean; pad?: boolean; refreshing?: boolean; onRefresh?: () => void;
}) {
  const frame = useRef<ViewRef>(null);
  const scroller = useRef<React.ComponentRef<typeof ScrollView>>(null);
  const offset = useRef(0);
  const reveal = useCallback((block: React.RefObject<ViewRef | null>) => {
    frame.current?.measureInWindow((_x, frameTop) => {
      block.current?.measureInWindow((_bx, top, _w, height) => {
        const area = visibleArea();
        const by = revealDelta(top, top + height, Math.max(frameTop, area.top), area.bottom);
        if (by > 0) scroller.current?.scrollTo({ y: offset.current + by, animated: true });
      });
    });
  }, []);
  const inner = pad ? { padding: space.lg, paddingBottom: 48 } : undefined;
  if (!scroll) return <View style={[{ flex: 1, backgroundColor: colors.bg }, inner]}>{children}</View>;
  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <View ref={frame} style={{ flex: 1 }}>
        <ScrollView
          ref={scroller} onScroll={(e) => { offset.current = e.nativeEvent.contentOffset.y; }} scrollEventThrottle={16}
          style={{ flex: 1, backgroundColor: colors.bg }} contentContainerStyle={inner} keyboardShouldPersistTaps="handled"
          refreshControl={onRefresh ? <RefreshControl refreshing={!!refreshing} onRefresh={onRefresh} tintColor={colors.primary} colors={[colors.primary]} /> : undefined}
        >
          <RevealContext.Provider value={reveal}>{hero ?? (pad ? <HeroEdge /> : null)}{children}</RevealContext.Provider>
        </ScrollView>
      </View>
    </KeyboardAvoidingView>
  );
}

export function Card({ children, style, onPress, accessibilityLabel }: {
  children: React.ReactNode; style?: StyleProp<ViewStyle>; onPress?: () => void; accessibilityLabel?: string;
}) {
  if (!onPress) return <View style={[s.card, style]}>{children}</View>;
  return (
    <Pressable
      onPress={onPress} accessibilityRole="button" accessibilityLabel={accessibilityLabel}
      style={({ pressed }) => [s.card, style, pressed && { opacity: 0.85, transform: [{ scale: 0.99 }] }]}
    >
      {children}
    </Pressable>
  );
}

export function Row({ children, style }: { children: React.ReactNode; style?: StyleProp<ViewStyle> }) {
  return <View style={[{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }, style]}>{children}</View>;
}

export function Divider({ style }: { style?: StyleProp<ViewStyle> }) {
  return <View style={[{ height: 1, backgroundColor: colors.border, marginVertical: space.sm }, style]} />;
}

/** Label on the left, value on the right. Used for totals and details. */
export function KV({ label, value, color, strong }: { label: string; value: React.ReactNode; color?: string; strong?: boolean }) {
  return (
    <Row style={{ paddingVertical: 6 }}>
      <Muted>{label}</Muted>
      {typeof value === 'string' || typeof value === 'number'
        ? <Money color={color} style={strong ? type.h : undefined}>{value}</Money>
        : value}
    </Row>
  );
}

// ---------- Icons, avatars, pills ---------------------------------------

export function IconBubble({ icon, tone = 'primary', size = 40 }: { icon: IconName; tone?: Tone; size?: number }) {
  const t = TONES[tone];
  return (
    <View style={{ width: size, height: size, borderRadius: size / 2.6, backgroundColor: t.bg, alignItems: 'center', justifyContent: 'center' }}>
      <Ionicons name={icon} size={size * 0.5} color={t.fg} />
    </View>
  );
}

const AVATAR = [['#E0E7FF', '#3730A3'], ['#FFEDD5', '#9A3412'], ['#DCFCE7', '#166534'], ['#FCE7F3', '#9D174D'], ['#E0F2FE', '#075985'], ['#F3E8FF', '#6B21A8']];

/** Initials in a soft colour. The same name always gets the same colour. */
export function Avatar({ name, size = 40 }: { name: string; size?: number }) {
  const initials = name.trim().split(/\s+/).slice(0, 2).map((w) => w[0]?.toUpperCase() ?? '').join('') || '?';
  const [bg, fg] = AVATAR[Array.from(name.trim()).reduce((n, ch) => n + (ch.codePointAt(0) ?? 0), 0) % AVATAR.length];
  return (
    <View style={{ width: size, height: size, borderRadius: size * 0.33, backgroundColor: bg, alignItems: 'center', justifyContent: 'center' }}>
      <T v="smallStrong" color={fg} style={{ fontSize: size * 0.36 }}>{initials}</T>
    </View>
  );
}

export function Badge({ text, tone = 'info', icon }: { text: string; tone?: Tone; icon?: IconName }) {
  const t = TONES[tone];
  return (
    <View style={[s.badge, { backgroundColor: t.bg }]} accessibilityLabel={text}>
      {icon ? <Ionicons name={icon} size={12} color={t.fg} style={{ marginRight: 4 }} /> : null}
      <Text style={[type.tiny, { color: t.fg, fontFamily: fonts.semibold }]}>{text}</Text>
    </View>
  );
}

// ---------- Buttons ------------------------------------------------------

type ButtonKind = 'primary' | 'accent' | 'secondary' | 'ghost' | 'danger' | 'destructive';
const BTN: Record<ButtonKind, { bg: string; fg: string; border?: string }> = {
  primary: { bg: colors.primary, fg: colors.onPrimary },
  accent: { bg: colors.accent, fg: colors.primaryDark },
  secondary: { bg: colors.card, fg: colors.primary, border: colors.borderStrong },
  ghost: { bg: 'transparent', fg: colors.primary },
  danger: { bg: colors.card, fg: colors.danger, border: '#FECACA' },
  /** Solid red, for the final step of something that cannot be undone. */
  destructive: { bg: colors.danger, fg: '#FFFFFF' },
};

export function Button({ title, onPress, kind = 'primary', loading, disabled, style, icon, compact, accessibilityLabel = title }: {
  title: string; onPress: () => void; kind?: ButtonKind; loading?: boolean; disabled?: boolean;
  style?: StyleProp<ViewStyle>; icon?: IconName; compact?: boolean; accessibilityLabel?: string;
}) {
  const c = BTN[kind];
  const off = disabled || loading;
  return (
    <Pressable
      onPress={onPress} disabled={off} accessibilityRole="button" accessibilityLabel={accessibilityLabel} accessibilityState={{ disabled: !!off, busy: !!loading }}
      style={({ pressed }) => [
        s.btn, compact && { minHeight: 40, paddingVertical: 8, paddingHorizontal: 14 },
        { backgroundColor: c.bg, borderWidth: c.border ? 1 : 0, borderColor: c.border, opacity: off ? 0.55 : pressed ? 0.85 : 1 },
        style,
      ]}
    >
      {loading ? <ActivityIndicator color={c.fg} /> : (
        <View style={{ flexDirection: 'row', alignItems: 'center' }}>
          {icon ? <Ionicons name={icon} size={18} color={c.fg} style={{ marginRight: 8 }} /> : null}
          <Text style={[type.bodyStrong, { color: c.fg }]}>{title}</Text>
        </View>
      )}
    </Pressable>
  );
}

/** Round icon with a caption under it (quick actions, Call / WhatsApp). */
export function IconAction({ icon, label, onPress, tone = 'primary', disabled }: {
  icon: IconName; label: string; onPress: () => void; tone?: Tone; disabled?: boolean;
}) {
  return (
    <Pressable
      onPress={onPress} disabled={disabled} accessibilityRole="button" accessibilityLabel={label}
      style={({ pressed }) => [{ alignItems: 'center', flex: 1, paddingVertical: 4, opacity: disabled ? 0.4 : pressed ? 0.7 : 1 }]}
    >
      <IconBubble icon={icon} tone={tone} size={48} />
      <T v="smallStrong" style={{ marginTop: 6, textAlign: 'center' }} numberOfLines={1}>{label}</T>
    </Pressable>
  );
}

/** Small square icon button (header actions, inline actions). */
export function IconButton({ icon, onPress, label, color = colors.primary, badge }: {
  icon: IconName; onPress: () => void; label: string; color?: string; badge?: number;
}) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={label} hitSlop={8}
      style={({ pressed }) => [s.iconBtn, pressed && { opacity: 0.7 }]}>
      <Ionicons name={icon} size={22} color={color} />
      {badge ? <View style={s.dot}><Text style={[type.tiny, { color: '#fff', fontFamily: fonts.bold }]}>{badge > 9 ? '9+' : badge}</Text></View> : null}
    </Pressable>
  );
}

// ---------- Lists and stats ---------------------------------------------

/** Standard list row: icon/avatar on the left, title + subtitle, value on the right. */
export function ListItem({ title, subtitle, meta, left, right, footer, onPress, style }: {
  title: string; subtitle?: string | null; meta?: React.ReactNode; left?: React.ReactNode; right?: React.ReactNode; footer?: React.ReactNode;
  onPress?: () => void; style?: StyleProp<ViewStyle>;
}) {
  return (
    <Card onPress={onPress} style={[{ paddingVertical: 14, borderRadius: 18 }, style]} accessibilityLabel={title}>
      <View style={{ flexDirection: 'row', alignItems: 'center' }}>
      {left ? <View style={{ marginRight: space.md }}>{left}</View> : null}
      <View style={{ flex: 1, minWidth: 0 }}>
        <T v="bodyStrong" numberOfLines={1}>{title}</T>
        {subtitle ? <Muted numberOfLines={1}>{subtitle}</Muted> : null}
        {meta}
      </View>
      {right ? <View style={{ alignItems: 'flex-end', marginLeft: space.sm }}>{right}</View> : null}
      {onPress && !right ? <Ionicons name="chevron-forward" size={18} color={colors.subtle} /> : null}
      </View>
      {footer}
    </Card>
  );
}

export function StatCard({ label, value, icon, tone = 'primary', sub, style, onPress }: {
  label: string; value: string; icon?: IconName; tone?: Tone; sub?: string; style?: StyleProp<ViewStyle>; onPress?: () => void;
}) {
  return (
    <Card style={[{ flex: 1, minWidth: 0 }, style]} onPress={onPress} accessibilityLabel={`${label}: ${value}`}>
      {icon ? <View style={{ marginBottom: space.sm }}><IconBubble icon={icon} tone={tone} size={34} /></View> : null}
      <Muted numberOfLines={1}>{label}</Muted>
      <Money style={{ marginTop: 2 }}>{value}</Money>
      {sub ? <T v="tiny" color={colors.subtle} style={{ marginTop: 2 }}>{sub}</T> : null}
    </Card>
  );
}

// ---------- Forms --------------------------------------------------------

/** Text input with a label. Optional icon on the left; password fields get a show/hide button. */
export function Field({ label, error, hint, icon, ...props }: { label: string; error?: string | null; hint?: string; icon?: IconName } & TextInputProps) {
  const [focused, setFocused] = useState(false);
  const [reveal, setReveal] = useState(false);
  const secure = !!props.secureTextEntry;
  return (
    <View style={{ marginBottom: space.md }}>
      <Text style={s.label}>{label}</Text>
      <View style={{ justifyContent: 'center' }}>
        <TextInput
          placeholderTextColor={colors.subtle} accessibilityLabel={label}
          {...props}
          secureTextEntry={secure && !reveal}
          onFocus={(e) => { setFocused(true); props.onFocus?.(e); }}
          onBlur={(e) => { setFocused(false); props.onBlur?.(e); }}
          style={[
            s.input, icon ? { minHeight: 52, paddingLeft: 46 } : null, secure ? { paddingRight: 52 } : null,
            focused && { borderColor: colors.primary, backgroundColor: colors.card },
            error ? { borderColor: colors.danger } : null,
            props.multiline ? { minHeight: 84, textAlignVertical: 'top', paddingTop: 12 } : null,
            props.editable === false ? { backgroundColor: colors.surfaceAlt, color: colors.muted } : null,
          ]}
        />
        {icon ? (
          <View style={[{ position: 'absolute', left: 15, pointerEvents: 'none' }, props.multiline ? { top: 14 } : null]}>
            <Ionicons name={icon} size={19} color={error ? colors.danger : focused ? colors.primary : colors.subtle} />
          </View>
        ) : null}
        {secure ? (
          <Pressable onPress={() => setReveal((v) => !v)} accessibilityRole="button" accessibilityLabel={reveal ? 'Hide password' : 'Show password'}
            style={{ position: 'absolute', right: 2, width: 48, height: 48, alignItems: 'center', justifyContent: 'center' }}>
            <Ionicons name={reveal ? 'eye-off-outline' : 'eye-outline'} size={20} color={colors.muted} />
          </Pressable>
        ) : null}
      </View>
      {error ? <Text style={s.err}>{error}</Text> : hint ? <Muted style={{ marginTop: 4 }}>{hint}</Muted> : null}
    </View>
  );
}

const fmtDate = (iso: string) => {
  const d = new Date(`${iso}T00:00:00`);
  return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
};

/**
 * Date input that stores yyyy-mm-dd. Opens the native date picker on Android/iOS;
 * on the web it uses the browser's own date picker.
 */
export function DateField({ label, value, onChange, error, optional, minimumDate, maximumDate }: {
  label: string; value: string; onChange: (iso: string) => void; error?: string | null; optional?: boolean;
  minimumDate?: string; maximumDate?: string;
}) {
  const [iosOpen, setIosOpen] = useState(false);
  if (Platform.OS === 'web') {
    return (
      <View style={{ marginBottom: space.md }}>
        <Text style={s.label}>{label}</Text>
        <View style={{ justifyContent: 'center' }}>
          {React.createElement('input', {
            type: 'date', value, min: minimumDate || undefined, max: maximumDate || undefined, 'aria-label': label,
            className: value ? undefined : 'date-empty',
            onChange: (e: { target: { value: string } }) => onChange(e.target.value),
            style: {
              boxSizing: 'border-box', width: '100%', minWidth: 0, height: 52, padding: '0 10px 0 44px', margin: 0,
              WebkitAppearance: 'none', appearance: 'none', backgroundColor: colors.bg, color: colors.text,
              border: `1px solid ${error ? colors.danger : colors.border}`, borderRadius: radii.md,
              fontFamily: fonts.regular, fontSize: 16, textAlign: 'left',
            },
          })}
          <Ionicons name="calendar-outline" size={19} color={value ? colors.primary : colors.subtle} style={{ position: 'absolute', left: 15, pointerEvents: 'none' }} />
        </View>
        {error ? <Text style={s.err}>{error}</Text> : null}
      </View>
    );
  }
  const current = isValidISODate(value) ? new Date(`${value}T00:00:00`) : new Date();
  const min = minimumDate && isValidISODate(minimumDate) ? new Date(`${minimumDate}T00:00:00`) : undefined;
  const max = maximumDate && isValidISODate(maximumDate) ? new Date(`${maximumDate}T00:00:00`) : undefined;
  const open = () => {
    if (Platform.OS === 'android') {
      DateTimePickerAndroid.open({
        value: current, mode: 'date', minimumDate: min, maximumDate: max,
        onChange: (e, d) => { if (e.type === 'set' && d) onChange(toISO(d)); },
      });
    } else setIosOpen(true);
  };
  return (
    <View style={{ marginBottom: space.md }}>
      <Text style={s.label}>{label}</Text>
      <Pressable onPress={open} accessibilityRole="button" accessibilityLabel={`${label}: ${value ? fmtDate(value) : 'not set'}`}
        style={[s.input, { flexDirection: 'row', alignItems: 'center' }, error ? { borderColor: colors.danger } : null]}>
        <Ionicons name="calendar-outline" size={18} color={colors.muted} style={{ marginRight: 8 }} />
        <T style={{ flex: 1 }} color={value ? colors.text : colors.subtle}>{value && isValidISODate(value) ? fmtDate(value) : 'Select a date'}</T>
        {optional && value ? (
          <Pressable onPress={() => onChange('')} hitSlop={10} accessibilityLabel={`Clear ${label}`}>
            <Ionicons name="close-circle" size={18} color={colors.subtle} />
          </Pressable>
        ) : null}
      </Pressable>
      {error ? <Text style={s.err}>{error}</Text> : null}
      {Platform.OS === 'ios' ? (
        <Modal visible={iosOpen} transparent animationType="slide" onRequestClose={() => setIosOpen(false)}>
          <Pressable style={{ flex: 1, backgroundColor: colors.overlay }} onPress={() => setIosOpen(false)} />
          <View style={s.sheet}>
            <Row style={{ paddingHorizontal: 8 }}><T v="h">{label}</T><Button title="Done" kind="ghost" compact onPress={() => setIosOpen(false)} /></Row>
            <DateTimePicker value={current} mode="date" display="inline" minimumDate={min} maximumDate={max}
              onChange={(_e, d) => { if (d) onChange(toISO(d)); }} />
          </View>
        </Modal>
      ) : null}
    </View>
  );
}

export function ErrorText({ children }: { children?: string | null }) {
  if (!children) return null;
  return (
    <View style={s.errorBox} accessibilityRole="alert">
      <Ionicons name="alert-circle" size={18} color={colors.danger} style={{ marginRight: 8 }} />
      <T v="small" color={colors.danger} style={{ flex: 1 }}>{children}</T>
    </View>
  );
}

/** Bottom-sheet picker (shops, customers, payment methods, roles, categories). Searchable when the list is long. */
export function Picker<T extends string>({ label, value, options, onChange, error, icon }: {
  label: string; icon?: IconName; value: T | null; options: { value: T; label: string }[]; onChange: (v: T) => void; error?: string | null;
}) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const current = options.find((o) => o.value === value);
  const shown = q ? options.filter((o) => o.label.toLowerCase().includes(q.toLowerCase())) : options;
  const close = () => { setOpen(false); setQ(''); };
  return (
    <View style={{ marginBottom: space.md }}>
      <Text style={s.label}>{label}</Text>
      <Pressable onPress={() => setOpen(true)} accessibilityRole="button" accessibilityLabel={`${label}: ${current?.label ?? 'not selected'}`}
        style={[s.input, { flexDirection: 'row', alignItems: 'center' }, icon ? { minHeight: 52 } : null, error ? { borderColor: colors.danger } : null]}>
        {icon ? <Ionicons name={icon} size={19} color={current ? colors.primary : colors.subtle} style={{ marginRight: 12 }} /> : null}
        <Text style={[type.body, { flex: 1, color: current ? colors.text : colors.subtle }]} numberOfLines={1}>{current?.label ?? 'Select...'}</Text>
        <Ionicons name="chevron-down" size={18} color={colors.muted} />
      </Pressable>
      {error ? <Text style={s.err}>{error}</Text> : null}
      <Modal visible={open} transparent animationType="slide" onRequestClose={close}>
        <Pressable style={{ flex: 1, backgroundColor: colors.overlay }} onPress={close} />
        <View style={[s.sheet, { maxHeight: '70%' }]}>
          <View style={s.grabber} />
          <T v="h" style={{ paddingHorizontal: 12, paddingBottom: 8 }}>{label}</T>
          {options.length > 8 ? (
            <View style={{ paddingHorizontal: 12 }}>
              <TextInput value={q} onChangeText={setQ} placeholder="Search..." placeholderTextColor={colors.subtle} style={[s.input, { marginBottom: 8 }]} accessibilityLabel={`Search ${label}`} />
            </View>
          ) : null}
          <FlatList
            data={shown} keyExtractor={(o) => o.value || '__all'} keyboardShouldPersistTaps="handled"
            ListEmptyComponent={<Empty text="Nothing to choose from yet." />}
            renderItem={({ item }) => {
              const sel = item.value === value;
              return (
                <Pressable onPress={() => { onChange(item.value); close(); }} style={({ pressed }) => [s.opt, pressed && { backgroundColor: colors.surfaceAlt }]} accessibilityRole="button" accessibilityState={{ selected: sel }}>
                  <Text style={[sel ? type.bodyStrong : type.body, { flex: 1, color: sel ? colors.primary : colors.text }]}>{item.label}</Text>
                  {sel ? <Ionicons name="checkmark" size={20} color={colors.primary} /> : null}
                </Pressable>
              );
            }}
          />
        </View>
      </Modal>
    </View>
  );
}

/** Horizontal filter/segment chips. */
export function Chips<V extends string>({ options, value, onChange, style, wrap }: {
  options: { value: V; label: string; count?: number }[]; value: V; onChange: (v: V) => void; style?: StyleProp<ViewStyle>;
  /** Show every option on as many lines as needed, instead of one line that scrolls sideways. */
  wrap?: boolean;
}) {
  const chips = options.map((o) => {
        const sel = value === o.value;
        return (
          <Pressable key={o.value} onPress={() => onChange(o.value)} accessibilityRole="button" accessibilityState={{ selected: sel }}
            style={[s.chip, sel ? { backgroundColor: colors.primary, borderColor: colors.primary } : null]}>
            <Text style={[type.smallStrong, { color: sel ? colors.onPrimary : colors.text }]}>
              {o.label}{o.count !== undefined ? `  ${o.count}` : ''}
            </Text>
          </Pressable>
        );
      });
  if (wrap) return <View style={[{ flexDirection: 'row', flexWrap: 'wrap', rowGap: 8, marginBottom: space.md }, style]}>{chips}</View>;
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} style={[{ marginBottom: space.md, flexGrow: 0 }, style]} contentContainerStyle={{ paddingRight: 8 }}>
      {chips}
    </ScrollView>
  );
}

/** Two-to-four option switch with equal widths (e.g. FIFO / Manual / Later). */
export function Segmented<V extends string>({ options, value, onChange }: { options: { value: V; label: string }[]; value: V; onChange: (v: V) => void }) {
  return (
    <View style={s.segment}>
      {options.map((o) => {
        const sel = o.value === value;
        return (
          <Pressable key={o.value} onPress={() => onChange(o.value)} accessibilityRole="button" accessibilityState={{ selected: sel }}
            style={[s.segmentItem, sel && { backgroundColor: colors.card, ...shadow }]}>
            <Text style={[type.smallStrong, { color: sel ? colors.primary : colors.muted }]}>{o.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

// ---------- Loading / empty / error -------------------------------------

export function Loading() {
  return <View style={{ padding: 32 }}><ActivityIndicator size="large" color={colors.primary} /></View>;
}

/** Grey placeholder block that gently pulses while data loads. */
export function Skeleton({ height = 16, width = '100%', style }: { height?: number; width?: number | `${number}%`; style?: StyleProp<ViewStyle> }) {
  const pulse = useRef(new Animated.Value(0.5)).current;
  useEffect(() => {
    const native = Platform.OS !== 'web';
    const loop = Animated.loop(Animated.sequence([
      Animated.timing(pulse, { toValue: 1, duration: 650, useNativeDriver: native }),
      Animated.timing(pulse, { toValue: 0.5, duration: 650, useNativeDriver: native }),
    ]));
    loop.start();
    return () => loop.stop();
  }, [pulse]);
  return <Animated.View style={[{ height, width, borderRadius: radii.sm, backgroundColor: colors.border, opacity: pulse }, style]} />;
}

export function SkeletonList({ rows = 4 }: { rows?: number }) {
  return (
    <View accessibilityLabel="Loading">
      {Array.from({ length: rows }).map((_, i) => (
        <View key={i} style={[s.card, { flexDirection: 'row', alignItems: 'center' }]}>
          <Skeleton height={40} width={40} style={{ borderRadius: 14, marginRight: 12 }} />
          <View style={{ flex: 1 }}>
            <Skeleton height={14} width="60%" />
            <Skeleton height={12} width="40%" style={{ marginTop: 8 }} />
          </View>
          <Skeleton height={16} width={70} />
        </View>
      ))}
    </View>
  );
}

export function Empty({ text, title, icon = 'file-tray-outline', action, onAction }: {
  text: string; title?: string; icon?: IconName; action?: string; onAction?: () => void;
}) {
  return (
    <View style={{ paddingVertical: 28, paddingHorizontal: 16, alignItems: 'center' }}>
      <IconBubble icon={icon} tone="muted" size={52} />
      {title ? <T v="bodyStrong" style={{ marginTop: 12, textAlign: 'center' }}>{title}</T> : null}
      <Muted style={{ marginTop: title ? 4 : 12, textAlign: 'center', maxWidth: 300 }}>{text}</Muted>
      {action && onAction ? <Button title={action} onPress={onAction} compact kind="secondary" style={{ marginTop: 12 }} /> : null}
    </View>
  );
}

export function QueryState({ isLoading, error, children, skeleton, onRetry }: {
  isLoading: boolean; error: unknown; children: React.ReactNode; skeleton?: boolean; onRetry?: () => void;
}) {
  if (isLoading) return skeleton ? <SkeletonList /> : <Loading />;
  if (error) {
    return (
      <View>
        <ErrorText>{(error as Error).message}</ErrorText>
        {onRetry ? <Button title="Try again" kind="secondary" compact onPress={onRetry} icon="refresh" /> : null}
      </View>
    );
  }
  return <>{children}</>;
}

const s = StyleSheet.create({
  card: {
    backgroundColor: colors.card, borderRadius: radii.lg, padding: space.lg, marginBottom: space.md,
    borderWidth: 1, borderColor: colors.border, ...shadow,
  },
  sectionHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: space.lg, marginBottom: space.sm },
  badge: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 8, paddingVertical: 3, borderRadius: radii.pill, alignSelf: 'flex-start' },
  btn: {
    borderRadius: radii.md, minHeight: touch, paddingVertical: 12, paddingHorizontal: 18,
    alignItems: 'center', justifyContent: 'center', marginTop: 4, marginBottom: space.sm,
  },
  iconBtn: { width: 44, height: 44, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  dot: {
    position: 'absolute', top: 4, right: 2, minWidth: 18, height: 18, borderRadius: 9, paddingHorizontal: 4,
    backgroundColor: colors.accent, alignItems: 'center', justifyContent: 'center', borderWidth: 2, borderColor: colors.card,
  },
  label: { ...type.smallStrong, color: colors.text, marginBottom: 6 },
  input: {
    backgroundColor: colors.bg, borderWidth: 1, borderColor: colors.border, borderRadius: radii.md,
    paddingHorizontal: 14, paddingVertical: 12, minHeight: touch, color: colors.text, ...type.body,
  },
  err: { ...type.small, color: colors.danger, marginTop: 4 },
  errorBox: {
    flexDirection: 'row', alignItems: 'center', backgroundColor: colors.dangerBg, borderRadius: radii.md,
    padding: space.md, marginBottom: space.md,
  },
  opt: { flexDirection: 'row', alignItems: 'center', minHeight: touch + 4, paddingHorizontal: 16, borderBottomWidth: 1, borderBottomColor: colors.border },
  sheet: { backgroundColor: colors.card, borderTopLeftRadius: radii.xl, borderTopRightRadius: radii.xl, paddingTop: 8, paddingBottom: 24 },
  grabber: { alignSelf: 'center', width: 40, height: 4, borderRadius: 2, backgroundColor: colors.borderStrong, marginBottom: 10 },
  chip: {
    paddingHorizontal: 14, minHeight: 38, justifyContent: 'center', borderRadius: radii.pill, marginRight: 8,
    backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border,
  },
  segment: { flexDirection: 'row', backgroundColor: colors.surfaceAlt, borderRadius: radii.md, padding: 4, marginBottom: space.md },
  segmentItem: { flex: 1, minHeight: 40, alignItems: 'center', justifyContent: 'center', borderRadius: radii.sm },
});
