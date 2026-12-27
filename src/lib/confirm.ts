import { Alert, Platform } from 'react-native';

/**
 * Asks "are you sure?" before an important action. Uses the native dialog on phones
 * and the browser's confirm box on the web preview (where Alert buttons do not work).
 */
export function confirmAction(title: string, message: string, confirmLabel: string, onConfirm: () => void, destructive = true) {
  if (Platform.OS === 'web') {
    if (globalThis.confirm?.(`${title}\n\n${message}`)) onConfirm();
    return;
  }
  Alert.alert(title, message, [
    { text: 'Cancel', style: 'cancel' },
    { text: confirmLabel, style: destructive ? 'destructive' : 'default', onPress: onConfirm },
  ]);
}
