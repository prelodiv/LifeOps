// Vigía de logros: revisa los logros cuando cambian los datos o la app vuelve al frente,
// y manda una notificación por cada logro nuevo ("🏆 Hora maldita").
// La primera vez solo guarda los que ya estaban desbloqueados, sin avisar (no es un logro nuevo).

import * as Notifications from 'expo-notifications';
import { type SQLiteDatabase, useSQLiteContext } from 'expo-sqlite';
import { useEffect } from 'react';
import { AppState } from 'react-native';

import { getSetting, getStatsRaw, setSetting, syncAchievements } from '@/db/repo';
import { achievements, baseMetrics, type Achievement } from '@/domain/rpg';

import { onDataChanged } from './bus';

const CHANNEL_ID = 'recordatorios';
let running: Promise<Achievement[]> | null = null;

/** Revisa logros y avisa los nuevos. Devuelve los recién desbloqueados. */
export function checkAchievements(db: SQLiteDatabase): Promise<Achievement[]> {
  // Si ya hay una revisión en curso, se reutiliza: así no se avisa dos veces el mismo logro.
  running ??= (async () => {
    try {
      const raw = await getStatsRaw(db);
      const list = achievements(raw, baseMetrics(raw));
      const freshKeys = await syncAchievements(
        db,
        list.filter((a) => a.unlocked).map((a) => a.key),
      );
      const ready = (await getSetting(db, 'achievements_notify_ready', '0')) === '1';
      if (!ready) {
        await setSetting(db, 'achievements_notify_ready', '1');
        return [];
      }
      const fresh = list.filter((a) => freshKeys.includes(a.key));
      for (const a of fresh) {
        await Notifications.scheduleNotificationAsync({
          content: { title: `🏆 Logro desbloqueado: ${a.title}`, body: a.description, data: { url: '/status' } },
          trigger: { channelId: CHANNEL_ID },
        }).catch(() => undefined);
      }
      return fresh;
    } catch {
      return [];
    } finally {
      running = null;
    }
  })();
  return running;
}

export function AchievementWatch() {
  const db = useSQLiteContext();
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    const later = (ms: number) => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => void checkAchievements(db), ms);
    };
    later(4000);
    const offData = onDataChanged(() => later(1500));
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active') later(1500);
    });
    return () => {
      if (timer) clearTimeout(timer);
      offData();
      sub.remove();
    };
  }, [db]);
  return null;
}
