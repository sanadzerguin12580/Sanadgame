import React, { useEffect } from 'react';
import { StatusBar } from 'expo-status-bar';
import * as Notifications from 'expo-notifications';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { RootNavigator } from './src/navigation/RootNavigator';
import { navigationRef, navigateFromOutside } from './src/navigation/navigationRef';
import { chatIdFromNotificationData, configureNotifications } from './src/services/notifications';
import { useAuthStore } from './src/store/auth';
import { useTheme } from './src/theme';

export default function App(): React.JSX.Element {
  const hydrate = useAuthStore((state) => state.hydrate);
  const theme = useTheme();

  useEffect(() => {
    void configureNotifications();
    void hydrate();
  }, [hydrate]);

  // Tapping a push notification opens the related chat when the payload contains a chat id.
  useEffect(() => {
    let subscription: { remove: () => void } | null = null;
    try {
      subscription = Notifications.addNotificationResponseReceivedListener((response) => {
        const chatId = chatIdFromNotificationData(response.notification.request.content.data);
        if (chatId && useAuthStore.getState().status === 'authenticated' && navigationRef.isReady()) {
          navigateFromOutside('Chat', { chatId });
        }
      });
    } catch {
      // notifications are not available on this platform
    }
    return () => subscription?.remove();
  }, []);

  return (
    <SafeAreaProvider>
      <StatusBar style={theme.isDark ? 'light' : 'dark'} />
      <RootNavigator />
    </SafeAreaProvider>
  );
}
