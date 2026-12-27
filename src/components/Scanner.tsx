import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Animated, Easing, Modal, Platform, Pressable, TextInput, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { beep, prepareBeep, releaseBeep } from '../lib/beep';
import { cleanCode } from '../lib/scan';
import { boxSize } from '../lib/scanArea';
import type { ScanTone } from '../lib/scanSound';
import { colors, fonts, radii } from '../theme';
import { CameraFeed } from './CameraFeed';
import { T } from './ui';

export interface ScanResult { tone: ScanTone; message: string; detail?: string }

/** How long the same code is ignored, so one barcode held in view is not counted many times. */
const SAME_CODE_MS = 1800;
const TONE_COLOR: Record<ScanTone, string> = { ok: '#16A34A', unknown: '#F59E0B', error: '#DC2626' };
const TONE_ICON: Record<ScanTone, React.ComponentProps<typeof Ionicons>['name']> = { ok: 'checkmark-circle', unknown: 'help-circle', error: 'close-circle' };

/**
 * Full-screen barcode scanner. `onCode` decides what a code means and returns what to show and play.
 * continuous: stays open for the next code (items, serials, stock counts). Otherwise it closes after a good scan.
 * Opening it must come from a tap (iPhones only allow sound after one): call prepareBeep() via openScanner().
 */
export function Scanner({ visible, title, hint, continuous, manualLabel = 'Type the code', onCode, onClose }: {
  visible: boolean; title: string; hint?: string; continuous?: boolean; manualLabel?: string;
  onCode: (code: string) => ScanResult | Promise<ScanResult>; onClose: () => void;
}) {
  const insets = useSafeAreaInsets();
  const [torch, setTorch] = useState(false);
  const [canTorch, setCanTorch] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [last, setLast] = useState<ScanResult | null>(null);
  const [count, setCount] = useState(0);
  const [typed, setTyped] = useState('');
  const [viewW, setViewW] = useState(0);
  const recent = useRef<{ code: string; at: number } | null>(null);
  const busy = useRef(false);
  const flash = useRef(new Animated.Value(0)).current;
  const line = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (!visible) return;
    prepareBeep();
    setLast(null); setCount(0); setTyped(''); setCameraError(null); setTorch(false);
    recent.current = null;
    const loop = Animated.loop(Animated.timing(line, { toValue: 1, duration: 1600, easing: Easing.inOut(Easing.quad), useNativeDriver: Platform.OS !== 'web' }));
    loop.start();
    return () => { loop.stop(); line.setValue(0); releaseBeep(); };
  }, [visible, line]);

  const handle = useCallback(async (raw: string, fromKeyboard = false) => {
    const code = cleanCode(raw);
    if (!code || busy.current) return;
    const now = Date.now();
    if (!fromKeyboard && recent.current?.code === code && now - recent.current.at < SAME_CODE_MS) return;
    recent.current = { code, at: now };
    busy.current = true;
    try {
      const result = await onCode(code);
      beep(result.tone);
      setLast(result);
      if (result.tone === 'ok') setCount((c) => c + 1);
      flash.setValue(1);
      Animated.timing(flash, { toValue: 0, duration: 450, useNativeDriver: Platform.OS !== 'web' }).start();
      if (result.tone === 'ok' && !continuous) setTimeout(onClose, 350);
    } finally {
      busy.current = false;
    }
  }, [onCode, continuous, onClose, flash]);

  const onError = useCallback((m: string) => setCameraError(m), []);
  const onTorchAvailable = useCallback((v: boolean) => setCanTorch(v), []);
  const box = boxSize(viewW);
  const submitTyped = () => { const v = typed; setTyped(''); handle(v, true); };

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose} statusBarTranslucent presentationStyle="fullScreen">
      <View style={{ flex: 1, backgroundColor: '#000' }}>
        <View style={{ flex: 1 }} onLayout={(e) => setViewW(e.nativeEvent.layout.width)}>
          {cameraError ? (
            <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: 28 }}>
              <Ionicons name="camera-outline" size={44} color="#94A3B8" />
              <T color="#E2E8F0" style={{ textAlign: 'center', marginTop: 12 }}>{cameraError}</T>
            </View>
          ) : <CameraFeed active={visible} torch={torch} onCode={(c) => handle(c)} onError={onError} onTorchAvailable={onTorchAvailable} />}

          {/* Aiming frame with a moving line. It sits exactly in the middle: the web reader reads that band (lib/scanArea). */}
          {!cameraError && viewW ? (
            <View pointerEvents="none" style={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, alignItems: 'center', justifyContent: 'center' }}>
              <View style={{ width: box.w, height: box.h, borderRadius: 18, borderWidth: 2, borderColor: 'rgba(255,255,255,0.85)', overflow: 'hidden' }}>
                <Animated.View style={{ position: 'absolute', left: 12, right: 12, height: 2, backgroundColor: colors.accent, opacity: 0.9,
                  transform: [{ translateY: line.interpolate({ inputRange: [0, 0.5, 1], outputRange: [10, box.h - 14, 10] }) }] }} />
              </View>
              <View style={{ position: 'absolute', top: '50%', left: 0, right: 0, marginTop: box.h / 2 + 14, alignItems: 'center' }}>
                <T v="small" color="#E2E8F0" style={{ textAlign: 'center', marginHorizontal: 24, paddingHorizontal: 12, paddingVertical: 6, borderRadius: 12, backgroundColor: 'rgba(0,0,0,0.55)', overflow: 'hidden' }}>{hint ? `${hint.replace(/\.$/, '')}. ` : ''}Hold the barcode flat inside the box, 10–15 cm away.</T>
              </View>
            </View>
          ) : null}
          <Animated.View pointerEvents="none" style={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, borderWidth: 6, borderColor: last ? TONE_COLOR[last.tone] : 'transparent', opacity: flash }} />

          {/* Top bar */}
          <View style={{ position: 'absolute', top: insets.top + 8, left: 12, right: 12, flexDirection: 'row', alignItems: 'center' }}>
            <Pressable onPress={onClose} accessibilityRole="button" accessibilityLabel="Close scanner"
              style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: 'rgba(0,0,0,0.55)', alignItems: 'center', justifyContent: 'center' }}>
              <Ionicons name="close" size={24} color="#fff" />
            </Pressable>
            <T v="bodyStrong" color="#fff" numberOfLines={1} style={{ flex: 1, textAlign: 'center', marginHorizontal: 8 }}>{title}</T>
            {canTorch && !cameraError ? (
              <Pressable onPress={() => setTorch((t) => !t)} accessibilityRole="button" accessibilityLabel={torch ? 'Turn the light off' : 'Turn the light on'}
                style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: torch ? colors.accent : 'rgba(0,0,0,0.55)', alignItems: 'center', justifyContent: 'center' }}>
                <Ionicons name={torch ? 'flash' : 'flash-outline'} size={22} color="#fff" />
              </Pressable>
            ) : <View style={{ width: 44 }} />}
          </View>
        </View>

        {/* Result, typed code and Done */}
        <View style={{ backgroundColor: '#0B1220', paddingHorizontal: 16, paddingTop: 14, paddingBottom: insets.bottom + 14, borderTopLeftRadius: 22, borderTopRightRadius: 22 }}>
          <View accessibilityLiveRegion="polite" style={{ minHeight: 52, flexDirection: 'row', alignItems: 'center', marginBottom: 12 }}>
            {last ? (
              <>
                <Ionicons name={TONE_ICON[last.tone]} size={28} color={TONE_COLOR[last.tone]} />
                <View style={{ flex: 1, marginLeft: 10 }}>
                  <T v="bodyStrong" color="#fff" numberOfLines={2}>{last.message}</T>
                  {last.detail ? <T v="small" color="#94A3B8" numberOfLines={2}>{last.detail}</T> : null}
                </View>
              </>
            ) : <T color="#94A3B8" style={{ flex: 1 }}>Point the camera at a barcode.</T>}
            {continuous && count ? (
              <View style={{ minWidth: 40, height: 32, borderRadius: 16, paddingHorizontal: 10, backgroundColor: '#16A34A', alignItems: 'center', justifyContent: 'center', marginLeft: 8 }}>
                <T v="bodyStrong" color="#fff">{count}</T>
              </View>
            ) : null}
          </View>
          <View style={{ flexDirection: 'row', alignItems: 'center' }}>
            <TextInput value={typed} onChangeText={setTyped} onSubmitEditing={submitTyped} placeholder={manualLabel} placeholderTextColor="#64748B"
              autoCapitalize="characters" autoCorrect={false} returnKeyType="done" accessibilityLabel={manualLabel}
              style={{ flex: 1, height: 48, borderRadius: radii.md, backgroundColor: '#1E293B', color: '#fff', paddingHorizontal: 14, fontFamily: fonts.regular, fontSize: 16 }} />
            <Pressable onPress={submitTyped} disabled={!typed.trim()} accessibilityRole="button" accessibilityLabel="Add the typed code"
              style={{ height: 48, paddingHorizontal: 16, marginLeft: 8, borderRadius: radii.md, backgroundColor: typed.trim() ? colors.accent : '#334155', alignItems: 'center', justifyContent: 'center' }}>
              <T v="bodyStrong" color="#fff">Add</T>
            </Pressable>
          </View>
          <Pressable onPress={onClose} accessibilityRole="button" accessibilityLabel="Done scanning"
            style={{ height: 50, marginTop: 10, borderRadius: radii.md, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center' }}>
            <T v="bodyStrong" color={colors.primary}>{continuous && count ? `Done (${count})` : 'Done'}</T>
          </Pressable>
        </View>
      </View>
    </Modal>
  );
}

/** Opens a scanner from a tap. Use the returned `open` in onPress, so iPhones allow the beep. */
export function useScanner() {
  const [visible, setVisible] = useState(false);
  return {
    visible,
    open: () => { prepareBeep(); setVisible(true); },
    close: () => setVisible(false),
  };
}
