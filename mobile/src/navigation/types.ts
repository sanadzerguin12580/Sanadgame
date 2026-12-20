import type { NavigatorScreenParams } from '@react-navigation/native';

export type MainTabParamList = {
  ChatsTab: undefined;
  StoriesTab: undefined;
  NotesTab: undefined;
  CallsTab: undefined;
  SettingsTab: undefined;
};

export type RootStackParamList = {
  Main: NavigatorScreenParams<MainTabParamList> | undefined;
  Phone: undefined;
  Otp: { phone: string; devCode?: string; resendAfterSeconds?: number };
  ProfileSetup: { isNewUser?: boolean } | undefined;
  Chat: { chatId: string; highlightMessageId?: string };
  NewChat: undefined;
  NewGroup: undefined;
  GroupInfo: { chatId: string };
  Archived: undefined;
  Starred: undefined;
  GlobalSearch: undefined;
  MediaGallery: { chatId: string };
  ImageViewer: { mediaId: string; mime: string; name?: string; width?: number; height?: number };
  StoryViewer: { userId: string };
  CreateStory: { type?: 'IMAGE' | 'VIDEO' | 'TEXT' } | undefined;
  StoryViewers: { storyId: string };
  NoteEditor: { noteId?: string } | undefined;
  Call: undefined;
  Profile: undefined;
  Privacy: undefined;
  NotificationSettings: undefined;
  Appearance: undefined;
  Blocked: undefined;
  StickerCreator: undefined;
};
