import React, { useEffect } from 'react';
import { ActivityIndicator, Text, View } from 'react-native';
import { DarkTheme, DefaultTheme, NavigationContainer, type Theme } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { Ionicons } from '@expo/vector-icons';
import { useT } from '../i18n/useT';
import { useAuthStore } from '../store/auth';
import { useCallsStore } from '../store/calls';
import { useChatStore } from '../store/chat';
import { useTheme, type AppColors } from '../theme';
import { totalUnread } from '../utils/messages';
import type { MainTabParamList, RootStackParamList } from './types';
import { navigationRef, navigateFromOutside } from './navigationRef';
import { ChatsScreen } from '../screens/MainTabs';
import { PhoneScreen } from '../screens/auth/PhoneScreen';
import { OtpScreen } from '../screens/auth/OtpScreen';
import { ProfileSetupScreen } from '../screens/auth/ProfileSetupScreen';
import { ChatScreen } from '../screens/chat/ChatScreen';
import { NewChatScreen } from '../screens/chat/NewChatScreen';
import { NewGroupScreen } from '../screens/chat/NewGroupScreen';
import { GroupInfoScreen } from '../screens/chat/GroupInfoScreen';
import { ArchivedScreen } from '../screens/chat/ArchivedScreen';
import { StarredScreen } from '../screens/chat/StarredScreen';
import { GlobalSearchScreen } from '../screens/chat/GlobalSearchScreen';
import { MediaGalleryScreen } from '../screens/chat/MediaGalleryScreen';
import { ImageViewerScreen } from '../screens/chat/ImageViewerScreen';
import { StoriesScreen } from '../screens/stories/StoriesScreen';
import { StoryViewerScreen } from '../screens/stories/StoryViewerScreen';
import { CreateStoryScreen } from '../screens/stories/CreateStoryScreen';
import { StoryViewersScreen } from '../screens/stories/StoryViewersScreen';
import { NotesScreen } from '../screens/notes/NotesScreen';
import { NoteEditorScreen } from '../screens/notes/NoteEditorScreen';
import { CallsScreen } from '../screens/calls/CallsScreen';
import { CallScreen } from '../screens/calls/CallScreen';
import { SettingsScreen } from '../screens/settings/SettingsScreen';
import { ProfileScreen } from '../screens/settings/ProfileScreen';
import { PrivacyScreen } from '../screens/settings/PrivacyScreen';
import { NotificationSettingsScreen } from '../screens/settings/NotificationSettingsScreen';
import { AppearanceScreen } from '../screens/settings/AppearanceScreen';
import { BlockedScreen } from '../screens/settings/BlockedScreen';
import { StickerCreatorScreen } from '../screens/settings/StickerCreatorScreen';

const Stack = createNativeStackNavigator<RootStackParamList>();
const Tab = createBottomTabNavigator<MainTabParamList>();

function tabIcon(name: React.ComponentProps<typeof Ionicons>['name'], color: string, size: number, focused: boolean): React.ReactNode {
  return <Ionicons name={focused ? name : ((`${name}-outline` as unknown) as React.ComponentProps<typeof Ionicons>['name'])} size={size} color={color} />;
}

function MainTabs(): React.JSX.Element {
  const t = useT();
  const { colors } = useTheme();
  const chats = useChatStore((state) => state.chats);
  const unread = totalUnread(chats);
  return (
    <Tab.Navigator
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: colors.primary,
        tabBarInactiveTintColor: colors.textMuted,
        tabBarStyle: { backgroundColor: colors.tabBar, borderTopColor: colors.border },
        tabBarLabelStyle: { fontSize: 11, fontWeight: '600' },
      }}
    >
      <Tab.Screen
        name="ChatsTab"
        component={ChatsScreen}
        options={{ title: t('tabChats'), tabBarButtonTestID: 'tab-chats', tabBarBadge: unread > 0 ? (unread > 99 ? '99+' : unread) : undefined, tabBarIcon: ({ color, size, focused }) => tabIcon('chatbubbles', color, size, focused) }}
      />
      <Tab.Screen name="StoriesTab" component={StoriesScreen} options={{ title: t('tabStories'), tabBarButtonTestID: 'tab-stories', tabBarIcon: ({ color, size, focused }) => tabIcon('aperture', color, size, focused) }} />
      <Tab.Screen name="NotesTab" component={NotesScreen} options={{ title: t('tabNotes'), tabBarButtonTestID: 'tab-notes', tabBarIcon: ({ color, size, focused }) => tabIcon('document-text', color, size, focused) }} />
      <Tab.Screen name="CallsTab" component={CallsScreen} options={{ title: t('tabCalls'), tabBarButtonTestID: 'tab-calls', tabBarIcon: ({ color, size, focused }) => tabIcon('call', color, size, focused) }} />
      <Tab.Screen name="SettingsTab" component={SettingsScreen} options={{ title: t('tabSettings'), tabBarButtonTestID: 'tab-settings', tabBarIcon: ({ color, size, focused }) => tabIcon('settings', color, size, focused) }} />
    </Tab.Navigator>
  );
}

function navigationTheme(colors: AppColors, isDark: boolean): Theme {
  const base = isDark ? DarkTheme : DefaultTheme;
  return {
    ...base,
    colors: {
      ...base.colors,
      primary: colors.primary,
      background: colors.background,
      card: colors.surface,
      text: colors.text,
      border: colors.border,
      notification: colors.primary,
    },
  };
}

/** Opens the call screen for any active call and closes it when the call is dismissed. */
function useCallNavigation(): void {
  const active = useCallsStore((state) => state.active);
  const callId = active?.call.id ?? null;
  const phase = active?.phase ?? null;

  useEffect(() => {
    if (callId) navigateFromOutside('Call');
     
  }, [callId]);

  useEffect(() => {
    if (phase !== 'ended') return undefined;
    const timer = setTimeout(() => {
      useCallsStore.getState().dismiss();
      navigateFromOutside('Main');
    }, 1800);
    return () => clearTimeout(timer);
  }, [phase, callId]);
}

export function RootNavigator(): React.JSX.Element {
  const status = useAuthStore((state) => state.status);
  const { colors, isDark } = useTheme();
  useCallNavigation();

  if (status === 'loading') {
    return (
      <View style={{ flex: 1, backgroundColor: colors.background, alignItems: 'center', justifyContent: 'center' }}>
        <ActivityIndicator size="large" color={colors.primary} />
        <Text style={{ color: colors.textMuted, marginTop: 12 }}>Wasl</Text>
      </View>
    );
  }

  return (
    <NavigationContainer ref={navigationRef} theme={navigationTheme(colors, isDark)}>
      <Stack.Navigator
        screenOptions={{
          headerShown: false,
          animation: 'slide_from_right',
          contentStyle: { backgroundColor: colors.background },
        }}
      >
        {status === 'unauthenticated' ? (
          <>
            <Stack.Screen name="Phone" component={PhoneScreen} />
            <Stack.Screen name="Otp" component={OtpScreen} />
          </>
        ) : (
          <>
            <Stack.Screen name="Main" component={MainTabs} />
            <Stack.Screen name="ProfileSetup" component={ProfileSetupScreen} options={{ gestureEnabled: false }} />
            <Stack.Screen name="Chat" component={ChatScreen} />
            <Stack.Screen name="NewChat" component={NewChatScreen} />
            <Stack.Screen name="NewGroup" component={NewGroupScreen} />
            <Stack.Screen name="GroupInfo" component={GroupInfoScreen} />
            <Stack.Screen name="Archived" component={ArchivedScreen} />
            <Stack.Screen name="Starred" component={StarredScreen} />
            <Stack.Screen name="GlobalSearch" component={GlobalSearchScreen} />
            <Stack.Screen name="MediaGallery" component={MediaGalleryScreen} />
            <Stack.Screen name="ImageViewer" component={ImageViewerScreen} options={{ animation: 'fade' }} />
            <Stack.Screen name="StoryViewer" component={StoryViewerScreen} options={{ animation: 'fade' }} />
            <Stack.Screen name="CreateStory" component={CreateStoryScreen} />
            <Stack.Screen name="StoryViewers" component={StoryViewersScreen} />
            <Stack.Screen name="NoteEditor" component={NoteEditorScreen} />
            <Stack.Screen name="Call" component={CallScreen} options={{ animation: 'fade', gestureEnabled: false }} />
            <Stack.Screen name="Profile" component={ProfileScreen} />
            <Stack.Screen name="Privacy" component={PrivacyScreen} />
            <Stack.Screen name="NotificationSettings" component={NotificationSettingsScreen} />
            <Stack.Screen name="Appearance" component={AppearanceScreen} />
            <Stack.Screen name="Blocked" component={BlockedScreen} />
            <Stack.Screen name="StickerCreator" component={StickerCreatorScreen} />
          </>
        )}
      </Stack.Navigator>
    </NavigationContainer>
  );
}
