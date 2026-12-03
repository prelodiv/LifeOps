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
  requestSaikyTile?(): Promise<'agregado' | 'ya_estaba' | 'rechazado' | 'no_soportado' | 'error'>;
  addListener(event: 'onNotification', listener: (e: RawNotificationEvent) => void): EventSubscription;
}

// Opcional: en web o en Expo Go el módulo no existe y la app debe seguir funcionando.
const native = requireOptionalNativeModule<NotificationListenerNative>('NotificationListener');

export const isAvailable = native != null;

export const hasPermission = (): boolean => native?.hasPermission() ?? false;

export const openPermissionSettings = (): void => native?.openPermissionSettings();

/** Pide agregar el botón "Saiky" al panel rápido (Android 13+). */
export const requestSaikyTile = async () => (native?.requestSaikyTile ? native.requestSaikyTile() : 'no_soportado');

export const drain = async (): Promise<RawNotificationEvent[]> => (native ? native.drain() : []);

export function subscribe(listener: (e: RawNotificationEvent) => void): () => void {
  if (!native) return () => {};
  const sub = native.addListener('onNotification', listener);
  return () => sub.remove();
}
