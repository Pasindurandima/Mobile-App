// Decides when the biometric app lock is shown. No React Native imports, so it is easy to test.

/** The app may be in the background this long before it locks again. */
export const LOCK_AFTER_MS = 30_000;

export interface LockInput {
  /** The user switched the lock on in Settings. */
  enabled: boolean;
  /** The phone has a fingerprint or face sensor and the user has registered one. */
  supported: boolean;
  signedIn: boolean;
  /** When the app went to the background (ms). Null means the app has just started. */
  backgroundedAt: number | null;
  now: number;
}

export function shouldLock({ enabled, supported, signedIn, backgroundedAt, now }: LockInput): boolean {
  if (!enabled || !supported || !signedIn) return false;
  if (backgroundedAt === null) return true;
  const away = now - backgroundedAt;
  // A negative time means the phone's clock was moved back. Lock, because we cannot tell how long it was.
  return away > LOCK_AFTER_MS || away < 0;
}
