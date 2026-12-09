import { useSQLiteContext } from 'expo-sqlite';
import { useEffect } from 'react';
import { AppState } from 'react-native';

import { backupDb } from '@/db/backup';
import { getSetting } from '@/db/repo';
import { refreshTrmIfStale } from '@/domain/trm';

import { startWake, wakeStatus } from '../../modules/notification-listener';

import { emitDataChanged, onDataChanged } from './bus';
import { setupNotifications, syncReminders } from './reminders';
import { refreshWidget } from './widget-sync';

/** Tareas al abrir la app o volver a ella: dólar del día, recordatorios al día y copia de seguridad. */
export function DailyJobs() {
  const db = useSQLiteContext();

  useEffect(() => {
    const run = async () => {
      if (await refreshTrmIfStale(db)) emitDataChanged();
      await syncReminders(db);
    };
    // Copia al salir de la app: lo último que metiste queda respaldado.
    const backup = () => void backupDb(db).catch(() => undefined);
    backup();
    // El widget se repinta con cada cambio de datos (comida, marcador, gasto...).
    // Si dejaste "Hola Saiky" prendido y Android lo mató, se vuelve a prender al abrir la app.
    void getSetting(db, 'saiky_escucha', '0').then((v) => {
      if (v === '1' && !wakeStatus().escuchando) startWake();
    });
    const widget = () => void refreshWidget(db).catch(() => undefined);
    widget();
    const offData = onDataChanged(widget);
    void setupNotifications().then(run);
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') void run();
      if (state === 'background') {
        backup();
        widget();
      }
    });
    return () => {
      sub.remove();
      offData();
    };
  }, [db]);

  return null;
}
