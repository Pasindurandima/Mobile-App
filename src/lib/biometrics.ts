import AsyncStorage from '@react-native-async-storage/async-storage';
import * as LocalAuthentication from 'expo-local-authentication';
import { Platform } from 'react-native';

const KEY = 'credtrack.appLock';

// Kept in memory too, so the app can hide its content immediately when it goes to the background.
let enabled = false;

export const appLockEnabled = () => enabled;

export async function loadAppLockEnabled(): Promise<boolean> {
  enabled = (await AsyncStorage.getItem(KEY)) === 'on';
  return enabled;
}

export async function setAppLockEnabled(on: boolean): Promise<void> {
  await AsyncStorage.setItem(KEY, on ? 'on' : 'off');
  enabled = on;
}

/** True only on a phone with a face or fingerprint sensor that the user has set up. Never throws. */
export async function biometricsSupported(): Promise<boolean> {
  if (Platform.OS === 'web') return false;
  try {
    return (await LocalAuthentication.hasHardwareAsync()) && (await LocalAuthentication.isEnrolledAsync());
  } catch {
    return false;
  }
}

/** Shows the system prompt. The phone's own passcode is allowed as a fallback. Never throws. */
export async function authenticate(promptMessage: string): Promise<boolean> {
  if (Platform.OS === 'web') return false;
  try {
    return (await LocalAuthentication.authenticateAsync({ promptMessage, cancelLabel: 'Cancel', disableDeviceFallback: false })).success;
  } catch {
    return false;
  }
}
