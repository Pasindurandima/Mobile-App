// Phone app: short scanner sounds from small files, and a vibration.
import { createAudioPlayer, setAudioModeAsync, type AudioPlayer } from 'expo-audio';
import * as Haptics from 'expo-haptics';
import { ScanTone, scanSoundOn } from './scanSound';

const FILES: Record<ScanTone, number> = {
  ok: require('../../assets/sounds/scan-ok.wav'),
  unknown: require('../../assets/sounds/scan-unknown.wav'),
  error: require('../../assets/sounds/scan-error.wav'),
};
let players: Partial<Record<ScanTone, AudioPlayer>> = {};

/** Call when the scanner opens, so the first beep plays without delay. */
export function prepareBeep() {
  setAudioModeAsync({ playsInSilentMode: true }).catch(() => {});
  for (const t of Object.keys(FILES) as ScanTone[]) players[t] ??= createAudioPlayer(FILES[t]);
}

export function beep(tone: ScanTone) {
  Haptics.notificationAsync(tone === 'ok' ? Haptics.NotificationFeedbackType.Success : tone === 'unknown' ? Haptics.NotificationFeedbackType.Warning : Haptics.NotificationFeedbackType.Error).catch(() => {});
  if (!scanSoundOn()) return;
  const p = players[tone] ?? (players[tone] = createAudioPlayer(FILES[tone]));
  try { p.seekTo(0); p.play(); } catch { /* sound is optional */ }
}

export function releaseBeep() {
  for (const p of Object.values(players)) p?.remove();
  players = {};
}
