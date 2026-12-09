import * as Notifications from 'expo-notifications';
import { AndroidImportance } from 'expo-notifications';
import type { SQLiteDatabase } from 'expo-sqlite';

import { getRemindableEvents, toDateKey } from '@/db/repo';

import { scheduleDailyJournal, scheduleSaikyNudge, scheduleWeeklyReview } from './saiky-nudge';

const CHANNEL_ID = 'recordatorios';
const DIGEST_HOUR = 21; // resumen de mañana a las 9 p. m.

// Mostrar el recordatorio aunque la app esté abierta.
Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldPlaySound: true,
    shouldSetBadge: false,
    shouldShowBanner: true,
    shouldShowList: true,
  }),
});

/** Canal + permiso. En Android 13+ el permiso solo se puede pedir después de crear un canal. */
export async function setupNotifications(): Promise<boolean> {
  await Notifications.setNotificationChannelAsync(CHANNEL_ID, {
    name: 'Recordatorios',
    importance: AndroidImportance.MAX,
    vibrationPattern: [0, 300, 200, 300],
    lightColor: '#8247FF',
  });
  const current = await Notifications.getPermissionsAsync();
  if (current.granted) return true;
  const asked = await Notifications.requestPermissionsAsync();
  return asked.granted;
}

function atLocal(date: string, time: string): Date {
  const [y, m, d] = date.split('-').map(Number);
  const [hh, mm] = time.split(':').map(Number);
  return new Date(y, m - 1, d, hh, mm);
}

/**
 * Re-sincroniza TODOS los recordatorios desde la base: cancela lo programado y vuelve a programar.
 * Es idempotente: llamarla dos veces deja el mismo resultado, así que se puede llamar
 * después de cualquier cambio sin llevar la cuenta de qué notificación corresponde a qué evento.
 */
export async function syncReminders(db: SQLiteDatabase): Promise<number> {
  const permission = await Notifications.getPermissionsAsync();
  if (!permission.granted) return 0;

  await Notifications.cancelAllScheduledNotificationsAsync();

  const now = new Date();
  const until = new Date(now);
  until.setDate(until.getDate() + 30);
  const events = await getRemindableEvents(db, toDateKey(now), toDateKey(until));

  let scheduled = 0;
  for (const e of events) {
    if (!e.time) continue;
    const when = atLocal(e.date, e.time);
    if (when <= now) continue;
    await Notifications.scheduleNotificationAsync({
      content: {
        title: `${e.time} · ${e.title}`,
        body: e.notes ?? (e.activity ? 'Abre LiveOps y toca Empezar para medir el tiempo.' : 'LiveOps'),
        data: { eventId: e.id, date: e.date },
      },
      trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: when, channelId: CHANNEL_ID },
    });
    scheduled += 1;
  }

  // Resumen de mañana, hoy a las 9 p. m. (si ya pasó esa hora, no se programa).
  const tomorrow = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
  const tomorrowKey = toDateKey(tomorrow);
  const tomorrowEvents = events.filter((e) => e.date === tomorrowKey);
  const digestAt = new Date(now.getFullYear(), now.getMonth(), now.getDate(), DIGEST_HOUR, 0);
  if (tomorrowEvents.length > 0 && digestAt > now) {
    const lines = tomorrowEvents.slice(0, 6).map((e) => `${e.time} ${e.title}`);
    await Notifications.scheduleNotificationAsync({
      content: {
        title: `Mañana: ${tomorrowEvents.length} cosas en la agenda`,
        body: lines.join('\n'),
        data: { date: tomorrowKey },
      },
      trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: digestAt, channelId: CHANNEL_ID },
    });
    scheduled += 1;
  }
  // cancelAll de arriba también borró el aviso de Saiky: se vuelve a programar.
  await scheduleSaikyNudge(db).catch(() => undefined);
  await scheduleWeeklyReview(db).catch(() => undefined);
  await scheduleDailyJournal(db).catch(() => undefined);
  return scheduled;
}
