import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';

/** Scheduled reminders need the phone app. Browsers cannot schedule them. */
export const remindersSupported = Platform.OS !== 'web';

const KEY = 'credtrack.reminders';

if (remindersSupported) Notifications.setNotificationHandler({
  handleNotification: async () => ({ shouldShowBanner: true, shouldShowList: true, shouldPlaySound: false, shouldSetBadge: false }),
});

export async function remindersEnabled(): Promise<boolean> {
  return (await AsyncStorage.getItem(KEY)) !== 'off';
}
export async function setRemindersEnabled(on: boolean) {
  await AsyncStorage.setItem(KEY, on ? 'on' : 'off');
  if (!on && remindersSupported) await Notifications.cancelAllScheduledNotificationsAsync();
}

export interface Reminder { title: string; body: string; date: Date }

/** Replaces all scheduled local reminders with the given upcoming ones (09:00 on the due date). */
export async function scheduleReminders(items: Reminder[]): Promise<number> {
  if (!remindersSupported || !(await remindersEnabled())) return 0;
  if (Platform.OS === 'android') {
    await Notifications.setNotificationChannelAsync('default', { name: 'Payment reminders', importance: Notifications.AndroidImportance.DEFAULT });
  }
  let perm = await Notifications.getPermissionsAsync();
  if (!perm.granted) perm = await Notifications.requestPermissionsAsync();
  if (!perm.granted) return 0;
  await Notifications.cancelAllScheduledNotificationsAsync();
  let n = 0;
  for (const r of items) {
    if (r.date.getTime() <= Date.now()) continue;
    await Notifications.scheduleNotificationAsync({
      content: { title: r.title, body: r.body },
      trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: r.date },
    });
    n++;
  }
  return n;
}
