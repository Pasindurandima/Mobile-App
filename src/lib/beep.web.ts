// Web: scanner sounds made by the browser, so no sound files are downloaded.
// iPhones only allow sound after a tap, so prepareBeep() is called from the tap that opens the scanner.
import { ScanTone, scanSoundOn } from './scanSound';

let ctx: AudioContext | null = null;

export function prepareBeep() {
  try {
    // Safari 16.4+: let the sound play like media, even when the ringer switch is on silent (where supported).
    const session = (navigator as unknown as { audioSession?: { type: string } }).audioSession;
    if (session) session.type = 'playback';
    const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) return;
    ctx ??= new Ctx();
    if (ctx.state === 'suspended') ctx.resume().catch(() => {});
  } catch { /* sound is optional */ }
}

const TONES: Record<ScanTone, [freq: number, ms: number][]> = {
  ok: [[2400, 95]],
  unknown: [[700, 90], [0, 60], [520, 110]],
  error: [[330, 160], [0, 50], [250, 260]],
};

export function beep(tone: ScanTone) {
  try { navigator.vibrate?.(tone === 'ok' ? 40 : [60, 60, 60]); } catch { /* not on iPhone */ }
  if (!scanSoundOn() || !ctx) return;
  let t = ctx.currentTime + 0.01;
  for (const [freq, ms] of TONES[tone]) {
    const len = ms / 1000;
    if (freq) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = tone === 'ok' ? 'sine' : 'square';
      osc.frequency.value = freq;
      gain.gain.setValueAtTime(0, t);
      gain.gain.linearRampToValueAtTime(tone === 'ok' ? 0.35 : 0.12, t + 0.004);
      gain.gain.setValueAtTime(tone === 'ok' ? 0.35 : 0.12, t + len - 0.004);
      gain.gain.linearRampToValueAtTime(0, t + len);
      osc.connect(gain).connect(ctx.destination);
      osc.start(t);
      osc.stop(t + len);
    }
    t += len;
  }
}

export function releaseBeep() { /* the audio context is kept for the next scan */ }
