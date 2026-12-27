import React, { createContext, useCallback, useContext, useRef, useState } from 'react';
import { Animated, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors, fonts, radii, shadow } from '../theme';

type Tone = 'success' | 'error' | 'info';
interface ToastApi { show: (message: string, tone?: Tone) => void }
const Ctx = createContext<ToastApi>({ show: () => {} });

const ICON: Record<Tone, React.ComponentProps<typeof Ionicons>['name']> = {
  success: 'checkmark-circle', error: 'alert-circle', info: 'information-circle',
};
const TINT: Record<Tone, string> = { success: colors.ok, error: colors.danger, info: colors.info };

/** One message at a time, shown at the bottom for about 3 seconds. Tap to dismiss. */
export function ToastProvider({ children }: { children: React.ReactNode }) {
  const insets = useSafeAreaInsets();
  const [toast, setToast] = useState<{ message: string; tone: Tone } | null>(null);
  const anim = useRef(new Animated.Value(0)).current;
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const native = Platform.OS !== 'web';

  const hide = useCallback(() => {
    Animated.timing(anim, { toValue: 0, duration: 180, useNativeDriver: native }).start(() => setToast(null));
  }, [anim, native]);

  const show = useCallback((message: string, tone: Tone = 'success') => {
    if (timer.current) clearTimeout(timer.current);
    setToast({ message, tone });
    anim.setValue(0);
    Animated.spring(anim, { toValue: 1, useNativeDriver: native, friction: 8 }).start();
    timer.current = setTimeout(hide, tone === 'error' ? 4500 : 3000);
  }, [anim, hide, native]);

  return (
    <Ctx.Provider value={{ show }}>
      {children}
      {toast ? (
        <Animated.View
          pointerEvents="box-none"
          style={[s.wrap, { bottom: insets.bottom + 72, opacity: anim, transform: [{ translateY: anim.interpolate({ inputRange: [0, 1], outputRange: [24, 0] }) }] }]}
        >
          <Pressable onPress={hide} accessibilityRole="alert" accessibilityLiveRegion="polite" style={s.toast}>
            <Ionicons name={ICON[toast.tone]} size={20} color={TINT[toast.tone]} />
            <View style={{ flex: 1, marginLeft: 10 }}><Text style={s.text}>{toast.message}</Text></View>
          </Pressable>
        </Animated.View>
      ) : null}
    </Ctx.Provider>
  );
}

export const useToast = () => useContext(Ctx);

const s = StyleSheet.create({
  wrap: { position: 'absolute', left: 16, right: 16, alignItems: 'center' },
  toast: {
    flexDirection: 'row', alignItems: 'center', backgroundColor: '#0F172A', borderRadius: radii.lg,
    paddingVertical: 12, paddingHorizontal: 14, maxWidth: 520, width: '100%', ...shadow,
  },
  text: { color: '#F8FAFC', fontFamily: fonts.medium, fontSize: 14, lineHeight: 19 },
});
