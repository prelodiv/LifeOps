import type { SQLiteDatabase } from 'expo-sqlite';

import { copyDbToExternal } from '../../modules/notification-listener';

import { setSetting } from './repo';

/**
 * Copia completa de la base en una carpeta que el PC lee por USB. El script de instalación la baja
 * a private/backups antes de cada instalación, así el celular nunca es la única copia.
 * Primero vuelca el WAL al archivo principal para que la copia quede completa.
 * El resultado (fecha o error) queda en settings.backup_last y se ve en Ajustes.
 */
export async function backupDb(db: SQLiteDatabase): Promise<string> {
  let r: string;
  try {
    await db.execAsync('PRAGMA wal_checkpoint(TRUNCATE);');
    r = copyDbToExternal('lifeops.db');
  } catch (e) {
    r = `error: ${e instanceof Error ? e.message : String(e)}`;
  }
  await setSetting(db, 'backup_last', r === 'ok' ? new Date().toLocaleString('es-CO') : `falló: ${r}`);
  return r;
}
