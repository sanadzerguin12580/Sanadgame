import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';

/** How push notifications behave while the app is in the foreground. */
export async function configureNotifications(): Promise<void> {
  try {
    Notifications.setNotificationHandler({
      handleNotification: async () => ({
        shouldShowBanner: true,
        shouldShowList: true,
        shouldPlaySound: true,
        shouldSetBadge: false,
      }),
    });
    if (Platform.OS === 'android') {
      await Notifications.setNotificationChannelAsync('default', {
        name: 'Messages and calls',
        importance: 4, // AndroidImportance.HIGH
        vibrationPattern: [0, 200, 120, 200],
        lightColor: '#0B7A75',
        sound: 'default',
      });
    }
  } catch {
    // notifications are optional on unsupported platforms (web, Expo Go)
  }
}

/**
 * Native FCM (Android) / APNs (iOS) device token. Returns null when push is not
 * configured in this build (for example Expo Go or a build without
 * google-services.json / APNs credentials).
 */
export async function getPushTokenSafe(): Promise<string | null> {
  if (Platform.OS === 'web') return null;
  try {
    const permission = await Notifications.getPermissionsAsync();
    let granted = permission.granted;
    if (!granted && permission.canAskAgain) {
      const requested = await Notifications.requestPermissionsAsync();
      granted = requested.granted;
    }
    if (!granted) return null;
    const token = await Notifications.getDevicePushTokenAsync();
    const value = typeof token.data === 'string' ? token.data : String(token.data ?? '');
    return value.length >= 10 ? value : null;
  } catch {
    return null;
  }
}

/** Extract a chat id from a notification payload, when present. */
export function chatIdFromNotificationData(data: unknown): string | null {
  if (!data || typeof data !== 'object') return null;
  const record = data as Record<string, unknown>;
  const value = record.chatId;
  return typeof value === 'string' && value.length > 0 ? value : null;
}
