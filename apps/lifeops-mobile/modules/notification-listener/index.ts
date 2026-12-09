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
  ensureConnected?(): string;
  externalDir?(): string;
  copyDbToExternal?(name: string): string;
  updateWidget?(json: string): void;
  wakeStatus?(): WakeStatus;
  downloadWakeModel?(): Promise<string>;
  startWake?(phrase: string): string;
  resumeWake?(): void;
  stopWake?(): void;
  openOverlaySettings?(): void;
  requestPinWidget?(): string;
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

/** Reconecta el lector si Android lo dejó mudo. conectado | reconectando | sin_permiso. */
export const ensureConnected = () => (native?.ensureConnected ? native.ensureConnected() : 'no_soportado');

export interface WakeStatus {
  modelo: boolean;
  escuchando: boolean;
  sobreApps?: boolean;
  error?: string | null;
}

/** "Hola Saiky" (Vosk): estado, descarga del modelo, prender y apagar. */
export const wakeStatus = (): WakeStatus => (native?.wakeStatus ? native.wakeStatus() : { modelo: false, escuchando: false });
export const downloadWakeModel = async () => (native?.downloadWakeModel ? native.downloadWakeModel() : 'no_soportado');
export type WakePhrase = 'oye_asistente' | 'hola_asistente' | 'saiky';
export const startWake = (phrase: WakePhrase = 'hola_asistente') => (native?.startWake ? native.startWake(phrase) : 'no_soportado');
/** Saiky terminó de oírte: que el modo escucha vuelva ya. */
export const resumeWake = () => native?.resumeWake?.();
export const stopWake = () => native?.stopWake?.();
export const openOverlaySettings = () => native?.openOverlaySettings?.();

/** Lo que muestra el widget de inicio. */
export const updateWidget = (data: { score: number | null; word: string; line: string; color: string }) =>
  native?.updateWidget?.(JSON.stringify(data));

/** Pide anclar el widget en la pantalla de inicio. pedido | no_soportado. */
export const requestPinWidget = () => (native?.requestPinWidget ? native.requestPinWidget() : 'no_soportado');

/** Copia la base a la carpeta que el PC lee por USB. ok | error. */
export const copyDbToExternal = (name: string) => (native?.copyDbToExternal ? native.copyDbToExternal(name) : 'no_soportado');

/** Carpeta que el PC puede leer por USB; vacío si no hay. */
export const externalDir = () => (native?.externalDir ? native.externalDir() : '');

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
