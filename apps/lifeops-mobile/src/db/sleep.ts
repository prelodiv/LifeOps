import type { SQLiteDatabase } from 'expo-sqlite';

import { addMarker } from './repo';

/**
 * Noches de sueño. Honor Health no comparte datos con otras apps (no usa Health Connect), así que
 * la fuente es el pantallazo de "Dormir" que lee Saiky, o los marcadores "Me fui a dormir" / "Me desperté".
 */
export interface SleepLog {
  id: number;
  date: string;
  slept_at: string | null;
  woke_at: string | null;
  in_bed_min: number | null;
  deep_min: number | null;
  light_min: number | null;
  rem_min: number | null;
  awake_count: number | null;
  source: string;
}

export interface SleepInput {
  date: string; // día en que se despertó
  sleptAt: string | null; // HH:MM
  wokeAt: string | null; // HH:MM
  inBedMin: number | null;
  deepMin: number | null;
  lightMin: number | null;
  remMin: number | null;
  awakeCount: number | null;
  source?: string;
}

const pad = (n: number) => String(n).padStart(2, '0');
const prevDay = (date: string) => {
  const d = new Date(`${date}T12:00:00`);
  d.setDate(d.getDate() - 1);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};

/** "01:36" del 8 dic → 2026-12-08 01:36:00; "23:10" del 8 dic → 2026-12-07 23:10:00 (se acostó la noche anterior). */
export function sleptAtIso(date: string, hhmm: string): string {
  return `${Number(hhmm.slice(0, 2)) >= 15 ? prevDay(date) : date} ${hhmm}:00`;
}

const minutesBetween = (a: string, b: string) => Math.round((new Date(b.replace(' ', 'T')).getTime() - new Date(a.replace(' ', 'T')).getTime()) / 60000);

/** Guarda (o reemplaza) la noche y deja los marcadores de dormir/despertar para los retos. */
export async function upsertSleep(db: SQLiteDatabase, s: SleepInput): Promise<SleepLog> {
  const slept = s.sleptAt ? sleptAtIso(s.date, s.sleptAt) : null;
  const woke = s.wokeAt ? `${s.date} ${s.wokeAt}:00` : null;
  const inBed = s.inBedMin ?? (slept && woke ? minutesBetween(slept, woke) : null);
  await db.runAsync(
    `INSERT INTO sleep_logs (date, slept_at, woke_at, in_bed_min, deep_min, light_min, rem_min, awake_count, source)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(date) DO UPDATE SET slept_at = excluded.slept_at, woke_at = excluded.woke_at, in_bed_min = excluded.in_bed_min,
       deep_min = excluded.deep_min, light_min = excluded.light_min, rem_min = excluded.rem_min,
       awake_count = excluded.awake_count, source = excluded.source`,
    s.date,
    slept,
    woke,
    inBed,
    s.deepMin,
    s.lightMin,
    s.remMin,
    s.awakeCount,
    s.source ?? 'honor',
  );
  // Marcadores: solo si no había uno cerca (±90 min), para no duplicar lo que ya dijo por voz.
  for (const [kind, at] of [
    ['dormir', slept],
    ['desperte', woke],
  ] as const) {
    if (!at) continue;
    const near = await db.getFirstAsync<{ n: number }>(
      `SELECT COUNT(*) AS n FROM markers WHERE kind = ? AND abs(strftime('%s', at) - strftime('%s', ?)) < 5400`,
      kind,
      at,
    );
    if (!near?.n) await addMarker(db, at, kind, 'Honor Health');
  }
  return (await db.getFirstAsync<SleepLog>('SELECT * FROM sleep_logs WHERE date = ?', s.date))!;
}

export const getSleepLogs = (db: SQLiteDatabase, days = 30) =>
  db.getAllAsync<SleepLog>(`SELECT * FROM sleep_logs WHERE date >= date('now','localtime', ?) ORDER BY date DESC`, `-${days} days`);

export const deleteSleep = (db: SQLiteDatabase, id: number) => db.runAsync('DELETE FROM sleep_logs WHERE id = ?', id);

export interface SleepSummary {
  nights: number;
  avgMin: number | null;
  avgDeepPct: number | null;
  avgBedtime: string | null; // HH:MM
  avgWake: string | null;
  under6: number;
}

/** Promedios de las noches dadas. La hora promedio de acostarse cuenta 23:00 y 01:00 como cercanas. */
export function summarizeSleep(logs: SleepLog[]): SleepSummary {
  const withBed = logs.filter((l) => l.in_bed_min != null);
  const avg = (xs: number[]) => (xs.length ? Math.round(xs.reduce((a, b) => a + b, 0) / xs.length) : null);
  const clockAvg = (times: string[], shift: number) => {
    if (!times.length) return null;
    const mins = times.map((t) => {
      const m = Number(t.slice(11, 13)) * 60 + Number(t.slice(14, 16));
      return (m + shift) % 1440;
    });
    const a = (avg(mins)! - shift + 1440) % 1440;
    return `${pad(Math.floor(a / 60))}:${pad(a % 60)}`;
  };
  const deepPct = logs
    .filter((l) => l.deep_min != null && l.light_min != null && l.rem_min != null)
    .map((l) => (100 * l.deep_min!) / (l.deep_min! + l.light_min! + l.rem_min! || 1));
  return {
    nights: logs.length,
    avgMin: avg(withBed.map((l) => l.in_bed_min!)),
    avgDeepPct: avg(deepPct),
    avgBedtime: clockAvg(logs.flatMap((l) => (l.slept_at ? [l.slept_at] : [])), 720),
    avgWake: clockAvg(logs.flatMap((l) => (l.woke_at ? [l.woke_at] : [])), 0),
    under6: withBed.filter((l) => l.in_bed_min! < 360).length,
  };
}

export const hm = (min: number | null | undefined) => (min == null ? '—' : `${Math.floor(min / 60)} h ${pad(min % 60)} min`);
