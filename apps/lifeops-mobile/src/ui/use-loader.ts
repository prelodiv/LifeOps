import { useFocusEffect } from 'expo-router';
import { useSQLiteContext, type SQLiteDatabase } from 'expo-sqlite';
import { useCallback, useState } from 'react';
import { AppState } from 'react-native';

import { onDataChanged } from '@/notifications/bus';

/**
 * Carga datos de SQLite cada vez que la pantalla gana foco, y expone `reload` para después de un cambio.
 * Así, al volver de "registrar pago", la lista ya muestra el saldo nuevo.
 */
export function useLoader<T>(loader: (db: SQLiteDatabase) => Promise<T>, deps: unknown[] = []) {
  const db = useSQLiteContext();
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Los parámetros de los que depende la consulta (ej. el día elegido). Si cambian, se recarga.
  const depsKey = JSON.stringify(deps);

  const reload = useCallback(async () => {
    try {
      setData(await loader(db));
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [db, depsKey]);

  useFocusEffect(
    useCallback(() => {
      void reload();
      // Al volver de otra app (ej. Ajustes de Android) la pantalla no "gana foco", pero la app sí vuelve al frente.
      // El pequeño retraso deja que NotificationSync guarde primero lo que llegó.
      const sub = AppState.addEventListener('change', (state) => {
        if (state === 'active') setTimeout(() => void reload(), 400);
      });
      const unsubscribe = onDataChanged(() => void reload());
      return () => {
        sub.remove();
        unsubscribe();
      };
    }, [reload]),
  );

  return { data, error, reload, db };
}
