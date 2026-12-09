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
  setAlarm?(hour: number, minute: number, label: string, days: number[]): string;
  mediaControl?(action: string): { ok: boolean; error?: string; app?: string; cancion?: string | null; artista?: string | null };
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

/** Alarma en la app Reloj. days: 1=domingo … 7=sábado; vacío = una vez. */
export const setAlarm = (hour: number, minute: number, label: string, days: number[] = []) =>
  native?.setAlarm ? native.setAlarm(hour, minute, label, days) : 'no_soportado';

/** Siguiente, anterior, pausa, reproducir, volumen o qué suena, en la app de música activa. */
export const mediaControl = (action: string) =>
  native?.mediaControl ? native.mediaControl(action) : { ok: false, error: 'no_soportado' };

export const drain = async (): Promise<RawNotificationEvent[]> => (native ? native.drain() : []);

export function subscribe(listener: (e: RawNotificationEvent) => void): () => void {
  if (!native) return () => {};
  const sub = native.addListener('onNotification', listener);
  return () => sub.remove();
}
