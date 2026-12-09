import { useSQLiteContext } from 'expo-sqlite';
import { useEffect } from 'react';
import { AppState } from 'react-native';

import { ingestNotifications } from '@/db/repo';

import * as Listener from '../../modules/notification-listener';

import { emitDataChanged } from './bus';

/**
 * Mantiene "Por confirmar" al día:
 * 1. Al abrir la app y cada vez que vuelve al frente, vacía la cola nativa (lo que llegó con la app cerrada).
 * 2. Mientras la app está abierta, recibe cada notificación al instante.
 * Como la tabla tiene dedupe_key UNIQUE, recibir la misma notificación por ambos caminos no la duplica.
 */
export function NotificationSync() {
  const db = useSQLiteContext();

  useEffect(() => {
    if (!Listener.isAvailable) return;

    const drainNow = async () => {
      const items = await Listener.drain();
      if (items.length > 0 && (await ingestNotifications(db, items)) > 0) emitDataChanged();
    };

    Listener.ensureConnected();
    void drainNow();
    const appState = AppState.addEventListener('change', (state) => {
      if (state !== 'active') return;
      Listener.ensureConnected();
      void drainNow();
    });
    const unsubscribe = Listener.subscribe((item) => {
      void ingestNotifications(db, [item]).then((n) => {
        if (n > 0) emitDataChanged();
      });
    });

    return () => {
      appState.remove();
      unsubscribe();
    };
  }, [db]);

  return null;
}
