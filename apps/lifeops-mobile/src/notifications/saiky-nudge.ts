// Saiky habla primero: a las 8 p. m. avisa qué retos del día faltan ("Te falta: hoja de vida, reto de código").
// Se reprograma cada vez que abres la app; si ya cumpliste todo, no molesta.

import * as Notifications from 'expo-notifications';
import type { SQLiteDatabase } from 'expo-sqlite';

import { getChallengeViews } from '@/db/challenges';
import { getSetting, setSetting } from '@/db/repo';

const NUDGE_HOUR = 20;
const REVIEW_HOUR = 19;

const JOURNAL_HOUR = 21;

/** Todos los días 9 p. m.: "¿Qué hiciste hoy?". Al tocarla, Saiky pregunta y escucha el resumen del día. */
export async function scheduleDailyJournal(db: SQLiteDatabase): Promise<void> {
  const prev = await getSetting(db, 'saiky_journal_id', '');
  if (prev) await Notifications.cancelScheduledNotificationAsync(prev).catch(() => undefined);
  const id = await Notifications.scheduleNotificationAsync({
    content: {
      title: 'Saiky · resumen del día',
      body: '¿Qué hiciste hoy? Toca y cuéntamelo de corrido: yo lleno lo que falte.',
      data: { url: '/asistente?diario=1' },
    },
    trigger: { type: Notifications.SchedulableTriggerInputTypes.DAILY, hour: JOURNAL_HOUR, minute: 0, channelId: 'recordatorios' },
  });
  await setSetting(db, 'saiky_journal_id', id);
}

/** Domingo 7 p. m.: "Tu semana está lista". Al tocarla, Saiky hace el análisis y te lo lee. */
export async function scheduleWeeklyReview(db: SQLiteDatabase): Promise<void> {
  const prev = await getSetting(db, 'saiky_review_id', '');
  if (prev) await Notifications.cancelScheduledNotificationAsync(prev).catch(() => undefined);
  const id = await Notifications.scheduleNotificationAsync({
    content: {
      title: 'Saiky · tu semana',
      body: 'Ya tengo el análisis de tu semana: sueño, plata, gym y retos. Toca y te lo cuento.',
      data: { url: '/asistente?semana=1' },
    },
    trigger: { type: Notifications.SchedulableTriggerInputTypes.WEEKLY, weekday: 1, hour: REVIEW_HOUR, minute: 0, channelId: 'recordatorios' },
  });
  await setSetting(db, 'saiky_review_id', id);
}

export async function scheduleSaikyNudge(db: SQLiteDatabase): Promise<void> {
  const prev = await getSetting(db, 'saiky_nudge_id', '');
  if (prev) await Notifications.cancelScheduledNotificationAsync(prev).catch(() => undefined);
  await setSetting(db, 'saiky_nudge_id', '');

  const now = new Date();
  const at = new Date(now.getFullYear(), now.getMonth(), now.getDate(), NUDGE_HOUR, 0);
  if (at <= now) return;

  const views = await getChallengeViews(db, now);
  const dailyMissing = views.filter((c) => c.period === 'dia' && !c.met).map((c) => c.title);
  // Semanales en riesgo: quedan menos días que los que faltan (contando hoy).
  const daysLeft = 7 - ((now.getDay() + 6) % 7);
  const weeklyRisk = views
    .filter((c) => c.period === 'semana' && !c.met && c.target - c.done >= daysLeft)
    .map((c) => `${c.title} (${c.done}/${c.target})`);
  if (!dailyMissing.length && !weeklyRisk.length) return;

  const lines = [
    dailyMissing.length ? `Te falta hoy: ${dailyMissing.join(', ')}.` : null,
    weeklyRisk.length ? `En riesgo esta semana: ${weeklyRisk.join(', ')}.` : null,
  ].filter(Boolean);
  const id = await Notifications.scheduleNotificationAsync({
    content: { title: 'Saiky', body: lines.join(' '), data: { url: '/retos' } },
    trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: at, channelId: 'recordatorios' },
  });
  await setSetting(db, 'saiky_nudge_id', id);
}
