import React, { useEffect, useId, useRef } from 'react';
import { Animated, Platform, StyleProp, StyleSheet, View, ViewStyle } from 'react-native';
import Svg, { Circle, Defs, LinearGradient, RadialGradient, Rect, Stop } from 'react-native-svg';
import Ionicons from '@expo/vector-icons/Ionicons';
import { colors } from '../theme';

/** Text colours for use on top of BrandHero. */
export const onHero = { text: '#FFFFFF', soft: '#C7D2FE', glass: 'rgba(255,255,255,0.12)', glassBorder: 'rgba(255,255,255,0.18)' };

/**
 * Navy gradient panel with soft glows and rings, used behind the headers of the sign-in and business screens.
 * The top edge stays plain brand navy so it joins the phone's status bar without a line.
 */
export function BrandHero({ children, style }: { children: React.ReactNode; style?: StyleProp<ViewStyle> }) {
  // Two screens can be mounted at once, so gradient ids must be unique.
  const id = useId().replace(/[^a-zA-Z0-9]/g, '');
  return (
    <View style={[{ backgroundColor: colors.primary, overflow: 'hidden', borderBottomLeftRadius: 32, borderBottomRightRadius: 32 }, style]}>
      <View style={[StyleSheet.absoluteFill, { pointerEvents: 'none' }]} aria-hidden>
        <Svg width="100%" height="100%">
          <Defs>
            <LinearGradient id={`${id}bg`} x1="0" y1="0" x2="0" y2="1">
              <Stop offset="0" stopColor={colors.primary} />
              <Stop offset="0.45" stopColor="#1E2F78" />
              <Stop offset="1" stopColor="#3142A8" />
            </LinearGradient>
            <LinearGradient id={`${id}top`} x1="0" y1="0" x2="0" y2="1">
              <Stop offset="0" stopColor={colors.primary} stopOpacity="1" />
              <Stop offset="1" stopColor={colors.primary} stopOpacity="0" />
            </LinearGradient>
            <RadialGradient id={`${id}warm`} cx="50%" cy="50%" r="50%">
              <Stop offset="0" stopColor={colors.accent} stopOpacity="0.55" />
              <Stop offset="1" stopColor={colors.accent} stopOpacity="0" />
            </RadialGradient>
            <RadialGradient id={`${id}cool`} cx="50%" cy="50%" r="50%">
              <Stop offset="0" stopColor="#60A5FA" stopOpacity="0.4" />
              <Stop offset="1" stopColor="#60A5FA" stopOpacity="0" />
            </RadialGradient>
          </Defs>
          <Rect width="100%" height="100%" fill={`url(#${id}bg)`} />
          <Circle cx="100%" cy="62%" r="150" fill={`url(#${id}warm)`} />
          <Circle cx="4%" cy="100%" r="170" fill={`url(#${id}cool)`} />
          {[70, 112, 154].map((r) => (
            <Circle key={r} cx="100%" cy="62%" r={r} fill="none" stroke="#FFFFFF" strokeOpacity="0.09" strokeWidth="1" />
          ))}
          <Rect width="100%" height="60%" fill={`url(#${id}top)`} />
        </Svg>
      </View>
      {children}
    </View>
  );
}

/** The orange wallet tile, same as the app icon. */
export function BrandMark({ size = 48 }: { size?: number }) {
  return (
    <View style={{ width: size, height: size, borderRadius: size * 0.3, backgroundColor: colors.accent, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: 'rgba(255,255,255,0.28)' }}>
      <Ionicons name="wallet" size={size * 0.54} color="#fff" />
    </View>
  );
}

/** Fades and lifts its content into place once, when the screen opens. */
export function Rise({ children, delay = 0, style }: { children: React.ReactNode; delay?: number; style?: StyleProp<ViewStyle> }) {
  const v = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const a = Animated.timing(v, { toValue: 1, duration: 420, delay, useNativeDriver: Platform.OS !== 'web' });
    a.start();
    return () => a.stop();
  }, [v, delay]);
  return (
    <Animated.View style={[style, { opacity: v, transform: [{ translateY: v.interpolate({ inputRange: [0, 1], outputRange: [18, 0] }) }] }]}>
      {children}
    </Animated.View>
  );
}
