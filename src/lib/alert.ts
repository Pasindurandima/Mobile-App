import { Alert, Platform } from 'react-native';

/** Shows a message with an OK button. React Native's Alert does nothing in a browser, so the web app uses the browser's own box. */
export function showAlert(title: string, message?: string) {
  if (Platform.OS === 'web') {
    globalThis.alert?.(message ? `${title}\n\n${message}` : title);
    return;
  }
  Alert.alert(title, message);
}
