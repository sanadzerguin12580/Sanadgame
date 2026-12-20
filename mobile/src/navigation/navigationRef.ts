import { createNavigationContainerRef } from '@react-navigation/native';
import type { RootStackParamList } from './types';

export const navigationRef = createNavigationContainerRef<RootStackParamList>();

/** Navigate from outside React (notifications, socket events). */
export function navigateFromOutside<K extends keyof RootStackParamList>(name: K, params?: RootStackParamList[K]): void {
  if (!navigationRef.isReady()) return;
  const navigate = navigationRef.navigate as unknown as (target: string, targetParams?: unknown) => void;
  navigate(name, params);
}

export function currentRouteName(): string | undefined {
  return navigationRef.isReady() ? navigationRef.getCurrentRoute()?.name : undefined;
}
