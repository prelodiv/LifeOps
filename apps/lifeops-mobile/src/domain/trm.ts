import type { SQLiteDatabase } from 'expo-sqlite';

import { getSetting, setSetting, toDateKey } from '@/db/repo';

// TRM oficial de la Superintendencia Financiera, publicada como datos abiertos en datos.gov.co.
// Es pública: no necesita clave y no se envía ningún dato del usuario.
const TRM_URL = 'https://www.datos.gov.co/resource/32sa-8pi3.json?$order=vigenciadesde%20DESC&$limit=1';

export async function fetchOfficialTrm(): Promise<number | null> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 10_000);
  try {
    const res = await fetch(TRM_URL, { signal: controller.signal });
    if (!res.ok) return null;
    const rows = (await res.json()) as { valor?: string }[];
    const value = Number(rows[0]?.valor);
    // Sanidad: si la respuesta trae algo absurdo, no se toca el valor guardado.
    return Number.isFinite(value) && value > 1000 && value < 20000 ? Math.round(value) : null;
  } catch {
    return null; // sin internet: se reintenta la próxima vez que se abra la app
  } finally {
    clearTimeout(timeout);
  }
}

/** Actualiza la TRM como máximo una vez al día. Devuelve true si cambió. */
export async function refreshTrmIfStale(db: SQLiteDatabase): Promise<boolean> {
  const today = toDateKey(new Date());
  if ((await getSetting(db, 'trm_updated_on', '')) === today) return false;
  const trm = await fetchOfficialTrm();
  if (trm == null) return false;
  await setSetting(db, 'trm', String(trm));
  await setSetting(db, 'trm_updated_on', today);
  return true;
}
