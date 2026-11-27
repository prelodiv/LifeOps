import { useSQLiteContext } from 'expo-sqlite';
import { useEffect } from 'react';
import { AppState } from 'react-native';

import { refreshTrmIfStale } from '@/domain/trm';

import { emitDataChanged } from './bus';
import { setupNotifications, syncReminders } from './reminders';

/** Tareas al abrir la app o volver a ella: dólar del día y recordatorios al día. */
export function DailyJobs() {
  const db = useSQLiteContext();

  useEffect(() => {
    const run = async () => {
      if (await refreshTrmIfStale(db)) emitDataChanged();
      await syncReminders(db);
    };
    void setupNotifications().then(run);
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') void run();
    });
    return () => sub.remove();
  }, [db]);

  return null;
}
