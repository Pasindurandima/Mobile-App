// CredTrack design tokens. Every colour, size and font used by the app comes from here,
// so a future dark mode only needs a second palette with the same keys.
import { Platform, TextStyle, ViewStyle } from 'react-native';

const light = {
  // Brand
  primary: '#172554', primaryDark: '#0F1A3D', primaryLight: '#E0E7FF', primarySoft: '#EEF2FF', onPrimary: '#FFFFFF',
  accent: '#F97316', accentDark: '#C2410C', accentLight: '#FFEDD5',
  // Surfaces and text
  bg: '#F8FAFC', card: '#FFFFFF', surfaceAlt: '#F1F5F9', overlay: 'rgba(15,23,42,0.45)',
  text: '#0F172A', muted: '#64748B', subtle: '#94A3B8', border: '#E2E8F0', borderStrong: '#CBD5E1',
  // Status (text colour on light background / soft background / solid fill)
  danger: '#DC2626', dangerBg: '#FEE2E2',
  warn: '#B45309', warnBg: '#FEF3C7', warnFill: '#F59E0B',
  ok: '#16A34A', okBg: '#DCFCE7',
  info: '#2563EB', infoBg: '#DBEAFE',
};

export type Palette = typeof light;

/** Dark palette, defined so screens can switch later. Not active yet. */
export const darkPalette: Palette = {
  primary: '#93A5FF', primaryDark: '#C7D2FE', primaryLight: '#1E2A5A', primarySoft: '#172042', onPrimary: '#0B1220',
  accent: '#FB923C', accentDark: '#FDBA74', accentLight: '#431D0A',
  bg: '#0B1220', card: '#111A2E', surfaceAlt: '#16213A', overlay: 'rgba(0,0,0,0.6)',
  text: '#E2E8F0', muted: '#94A3B8', subtle: '#64748B', border: '#1E293B', borderStrong: '#334155',
  danger: '#F87171', dangerBg: '#3B1212', warn: '#FBBF24', warnBg: '#3A2A05', warnFill: '#F59E0B',
  ok: '#4ADE80', okBg: '#0F2E1A', info: '#60A5FA', infoBg: '#0F2340',
};

export const colors: Palette = light;

/** Chart series colours (purchases / payments / expenses). */
export const series = { purchases: '#172554', payments: '#F97316', expenses: '#64748B' };

export const space = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 32 };
export const radii = { sm: 8, md: 12, lg: 16, xl: 22, pill: 999 };
/** Kept for older imports. */
export const radius = radii.md;

export const fonts = {
  regular: 'Inter_400Regular',
  medium: 'Inter_500Medium',
  semibold: 'Inter_600SemiBold',
  bold: 'Inter_700Bold',
  heavy: 'Inter_800ExtraBold',
};

export const type = {
  display: { fontFamily: fonts.heavy, fontSize: 28, lineHeight: 34, letterSpacing: -0.5 },
  title: { fontFamily: fonts.bold, fontSize: 20, lineHeight: 26, letterSpacing: -0.2 },
  h: { fontFamily: fonts.bold, fontSize: 17, lineHeight: 22 },
  body: { fontFamily: fonts.regular, fontSize: 15, lineHeight: 21 },
  bodyStrong: { fontFamily: fonts.semibold, fontSize: 15, lineHeight: 21 },
  small: { fontFamily: fonts.regular, fontSize: 13, lineHeight: 18 },
  smallStrong: { fontFamily: fonts.semibold, fontSize: 13, lineHeight: 18 },
  tiny: { fontFamily: fonts.medium, fontSize: 11, lineHeight: 14, letterSpacing: 0.3 },
} satisfies Record<string, TextStyle>;
export type TypeVariant = keyof typeof type;

export const shadow: ViewStyle = Platform.select({
  android: { elevation: 2 },
  default: { shadowColor: '#0F172A', shadowOpacity: 0.06, shadowRadius: 12, shadowOffset: { width: 0, height: 4 } },
}) as ViewStyle;

/** Shared header look for stacked screens and tabs: brand navy, joined to the phone's status bar. */
export const headerOptions = {
  headerStyle: { backgroundColor: light.primary },
  headerShadowVisible: false,
  headerTintColor: '#FFFFFF',
  headerTitleStyle: { fontFamily: fonts.bold, fontSize: 18, color: '#FFFFFF' },
  headerBackButtonDisplayMode: 'minimal' as const,
};

/** Minimum touch target (Android guidance is 48dp). */
export const touch = 48;
