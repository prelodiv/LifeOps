import { File } from 'expo-file-system';
import type { SQLiteDatabase } from 'expo-sqlite';

import { externalDir } from '../../modules/notification-listener';

/**
 * Copia completa de la base en una carpeta que el PC lee por USB. El script de instalación la baja
 * a private/backups antes de cada instalación, así el celular nunca es la única copia.
 * VACUUM INTO deja un archivo consistente aunque la app esté escribiendo.
 */
export async function backupDb(db: SQLiteDatabase): Promise<string | null> {
  const dir = externalDir();
  if (!dir) return null;
  const path = `${dir}/lifeops-backup.db`;
  const file = new File(`file://${path}`);
  if (file.exists) file.delete();
  await db.execAsync(`VACUUM INTO '${path.replace(/'/g, "''")}'`);
  return path;
}
