import { requireOptionalNativeModule, type EventSubscription } from 'expo';

export interface RawNotificationEvent {
  key: string;
  packageName: string;
  title: string;
  text: string;
  postedAt: number;
}

interface NotificationListenerNative {
  hasPermission(): boolean;
  openPermissionSettings(): void;
  drain(): Promise<RawNotificationEvent[]>;
  addListener(event: 'onNotification', listener: (e: RawNotificationEvent) => void): EventSubscription;
}

// Opcional: en web o en Expo Go el módulo no existe y la app debe seguir funcionando.
const native = requireOptionalNativeModule<NotificationListenerNative>('NotificationListener');

export const isAvailable = native != null;

export const hasPermission = (): boolean => native?.hasPermission() ?? false;

export const openPermissionSettings = (): void => native?.openPermissionSettings();

export const drain = async (): Promise<RawNotificationEvent[]> => (native ? native.drain() : []);

export function subscribe(listener: (e: RawNotificationEvent) => void): () => void {
  if (!native) return () => {};
  const sub = native.addListener('onNotification', listener);
  return () => sub.remove();
}
