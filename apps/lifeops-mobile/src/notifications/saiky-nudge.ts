// Saiky habla primero: a las 8 p. m. avisa qué retos del día faltan ("Te falta: hoja de vida, reto de código").
// Se reprograma cada vez que abres la app; si ya cumpliste todo, no molesta.

import * as Notifications from 'expo-notifications';
import type { SQLiteDatabase } from 'expo-sqlite';

import { getChallengeViews } from '@/db/challenges';
import { getSetting, setSetting } from '@/db/repo';

const NUDGE_HOUR = 20;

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
