import AsyncStorage from '@react-native-async-storage/async-storage';

/** ok: found. unknown: a code the app does not know. error: a problem, like a serial sold before. */
export type ScanTone = 'ok' | 'unknown' | 'error';

const KEY = 'credtrack.scanSound';
let on = true;
AsyncStorage.getItem(KEY).then((v) => { on = v !== 'off'; }).catch(() => {});

export const scanSoundOn = () => on;
export async function setScanSound(value: boolean) {
  on = value;
  await AsyncStorage.setItem(KEY, value ? 'on' : 'off');
}
