import { LOCK_AFTER_MS, LockInput, shouldLock } from '../src/lib/appLock';

const T0 = 1_700_000_000_000;
const start: LockInput = { enabled: true, supported: true, signedIn: true, backgroundedAt: null, now: T0 };
const afterAway = (ms: number): LockInput => ({ ...start, backgroundedAt: T0, now: T0 + ms });

describe('shouldLock', () => {
  test('locks when the app starts', () => expect(shouldLock(start)).toBe(true));

  test('locks only after more than 30 seconds in the background', () => {
    expect(LOCK_AFTER_MS).toBe(30_000);
    expect(shouldLock(afterAway(0))).toBe(false);
    expect(shouldLock(afterAway(29_999))).toBe(false);
    expect(shouldLock(afterAway(30_000))).toBe(false);
    expect(shouldLock(afterAway(30_001))).toBe(true);
    expect(shouldLock(afterAway(24 * 60 * 60 * 1000))).toBe(true);
  });

  test('locks when the clock was moved back', () => expect(shouldLock(afterAway(-1))).toBe(true));

  test.each(['enabled', 'supported', 'signedIn'] as const)('never locks when %s is false', (key) => {
    expect(shouldLock({ ...start, [key]: false })).toBe(false);
    expect(shouldLock({ ...afterAway(60_000), [key]: false })).toBe(false);
  });
});
