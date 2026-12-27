import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, Keyboard, Modal, Platform, View } from 'react-native';
import { FullWindowOverlay } from 'react-native-screens';
import { useQueryClient } from '@tanstack/react-query';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAuth } from '../context/AuthContext';
import { shouldLock } from '../lib/appLock';
import { appLockEnabled, authenticate, biometricsSupported, loadAppLockEnabled } from '../lib/biometrics';
import { colors, space } from '../theme';
import { BrandHero, BrandMark, onHero } from './BrandHero';
import { Button, T } from './ui';

/**
 * checking: app just started, nothing is shown yet.
 * covered:  app is in the background (or coming back), content is hidden but no unlock is needed yet.
 */
type Phase = 'checking' | 'open' | 'covered' | 'locked';

/** Hides the whole app behind Face ID / fingerprint. Does nothing on the web. */
export function AppLock({ children }: { children: React.ReactNode }) {
  return Platform.OS === 'web' ? <>{children}</> : <PhoneLock>{children}</PhoneLock>;
}

function PhoneLock({ children }: { children: React.ReactNode }) {
  const { session, loading, signOut } = useAuth();
  const qc = useQueryClient();
  const signedIn = !!session;
  const [phase, setPhaseState] = useState<Phase>('checking');
  // The screens are created only after the first unlock, so a locked start loads no pages.
  // Later they stay in memory under the cover, so a half-filled form is not lost.
  const [showApp, setShowApp] = useState(false);
  const phaseRef = useRef<Phase>('checking');
  const signedInRef = useRef(signedIn);
  const backgroundedAt = useRef<number | null>(null);
  signedInRef.current = signedIn;

  const setPhase = useCallback((p: Phase) => { phaseRef.current = p; setPhaseState(p); }, []);
  const open = useCallback(() => { backgroundedAt.current = null; setShowApp(true); setPhase('open'); }, [setPhase]);

  // App start, and every sign-out.
  useEffect(() => {
    if (loading) return;
    if (!signedIn) { open(); return; }
    if (phaseRef.current !== 'checking') return; // signed in just now with a password
    let cancelled = false;
    (async () => {
      const enabled = await loadAppLockEnabled().catch(() => false);
      const supported = enabled && (await biometricsSupported());
      if (cancelled) return;
      if (shouldLock({ enabled, supported, signedIn: true, backgroundedAt: null, now: Date.now() })) setPhase('locked');
      else open();
    })();
    return () => { cancelled = true; };
  }, [loading, signedIn, open, setPhase]);

  // Leaving the app and coming back.
  useEffect(() => {
    const sub = AppState.addEventListener('change', async (state) => {
      if (state !== 'active') {
        if (phaseRef.current === 'open' && appLockEnabled() && signedInRef.current) { Keyboard.dismiss(); setPhase('covered'); }
        // iPhones report "inactive" for short interruptions such as Control Centre. Only "background" starts the clock.
        if (state === 'background' && phaseRef.current === 'covered') backgroundedAt.current ??= Date.now();
        return;
      }
      if (phaseRef.current !== 'covered') return;
      const since = backgroundedAt.current;
      if (since === null) { open(); return; }
      const now = Date.now();
      const supported = await biometricsSupported();
      // The app may have been left again, or the user signed out, while we were asking.
      if (phaseRef.current !== 'covered' || AppState.currentState !== 'active') return;
      if (shouldLock({ enabled: appLockEnabled(), supported, signedIn: signedInRef.current, backgroundedAt: since, now })) setPhase('locked');
      else open();
    });
    return () => sub.remove();
  }, [open, setPhase]);

  async function switchToPassword() {
    // Remove the screens and their data first, so nothing is visible on the way to the sign-in page.
    setShowApp(false);
    qc.clear();
    await signOut();
  }

  return (
    <View style={{ flex: 1, backgroundColor: colors.primary }}>
      {showApp ? children : null}
      {signedIn && (phase === 'covered' || phase === 'locked') ? (
        <Cover>{phase === 'locked' ? <LockScreen onUnlock={open} onUsePassword={switchToPassword} /> : <Backdrop />}</Cover>
      ) : null}
    </View>
  );
}

/** Draws above everything, including open bottom sheets and iPhone modal pages, which a normal view cannot cover. */
function Cover({ children }: { children: React.ReactNode }) {
  if (Platform.OS === 'ios') return <FullWindowOverlay>{children}</FullWindowOverlay>;
  return <Modal visible animationType="none" statusBarTranslucent navigationBarTranslucent onRequestClose={() => {}}>{children}</Modal>;
}

function Backdrop({ children }: { children?: React.ReactNode }) {
  const insets = useSafeAreaInsets();
  return (
    <BrandHero style={{ flex: 1, borderBottomLeftRadius: 0, borderBottomRightRadius: 0, paddingTop: insets.top, paddingBottom: insets.bottom + space.xl, paddingHorizontal: space.xl }}>
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
        <BrandMark size={76} />
        <T v="title" color={onHero.text} style={{ marginTop: space.lg, fontSize: 24 }}>CredTrack</T>
      </View>
      {children}
    </BrandHero>
  );
}

function LockScreen({ onUnlock, onUsePassword }: { onUnlock: () => void; onUsePassword: () => Promise<void> }) {
  const [busy, setBusy] = useState<'unlock' | 'password' | null>(null);
  const [message, setMessage] = useState('Locked to keep your records private.');
  const mounted = useRef(true);

  const unlock = useCallback(async () => {
    setBusy('unlock');
    const ok = await authenticate('Unlock CredTrack');
    if (!mounted.current) return;
    setBusy(null);
    if (ok) onUnlock();
    else setMessage('Not unlocked. Tap Unlock to try again.');
  }, [onUnlock]);

  useEffect(() => {
    mounted.current = true;
    unlock();
    return () => { mounted.current = false; };
  }, [unlock]);

  async function password() {
    setBusy('password');
    await onUsePassword().catch(() => {});
    if (!mounted.current) return; // signed out: this screen is gone
    setBusy(null);
    setMessage('Could not sign out. Check your internet connection and try again.');
  }

  return (
    <Backdrop>
      <View style={{ width: '100%', maxWidth: 420, alignSelf: 'center' }}>
        <T color={onHero.soft} style={{ textAlign: 'center', marginBottom: space.lg }}>{message}</T>
        <Button title="Unlock" icon="lock-open-outline" kind="accent" onPress={unlock} loading={busy === 'unlock'} disabled={!!busy} />
        <Button title="Sign in with password instead" kind="secondary" onPress={password} loading={busy === 'password'} disabled={!!busy} />
      </View>
    </Backdrop>
  );
}
