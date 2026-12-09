import type { SQLiteDatabase } from 'expo-sqlite';

/**
 * Diario y "registro del día": todo lo que quedó guardado en una fecha, junto, para que Saiky
 * compare con lo que le cuentas en el resumen de la noche y solo agregue lo que falta.
 */
export async function getDayRecord(db: SQLiteDatabase, date: string) {
  const [markers, meals, activities, money, events, checks, sleep, journal] = await Promise.all([
    db.getAllAsync<{ at: string; kind: string; note: string | null }>(
      'SELECT substr(at, 12, 5) AS at, kind, note FROM markers WHERE substr(at, 1, 10) = ? ORDER BY at',
      date,
    ),
    db.getAllAsync<{ at: string; meal_type: string | null; description: string | null; calories: number | null }>(
      'SELECT substr(eaten_at, 12, 5) AS at, meal_type, description, calories FROM meals WHERE substr(eaten_at, 1, 10) = ? ORDER BY eaten_at',
      date,
    ),
    db.getAllAsync<{ activity: string; start: string; end: string | null; category: string | null; note: string | null; kcal: number | null }>(
      `SELECT activity, substr(started_at, 12, 5) AS start, substr(ended_at, 12, 5) AS end, category, note, kcal
       FROM activity_logs WHERE substr(started_at, 1, 10) = ? ORDER BY started_at`,
      date,
    ),
    db.getAllAsync<{ at: string; kind: string; amount: number; description: string | null; category: string | null }>(
      'SELECT substr(occurred_at, 12, 5) AS at, kind, amount, description, category FROM transactions WHERE substr(occurred_at, 1, 10) = ? ORDER BY occurred_at',
      date,
    ),
    db.getAllAsync<{ time: string | null; title: string; done: number }>('SELECT time, title, done FROM events WHERE date = ? ORDER BY time', date),
    db.getAllAsync<{ title: string; at: string }>(
      `SELECT c.title, substr(k.at, 12, 5) AS at FROM challenge_checks k JOIN challenges c ON c.id = k.challenge_id
       WHERE substr(k.at, 1, 10) = ? ORDER BY k.at`,
      date,
    ),
    db.getFirstAsync<{ slept_at: string | null; woke_at: string | null; in_bed_min: number | null }>(
      'SELECT slept_at, woke_at, in_bed_min FROM sleep_logs WHERE date = ?',
      date,
    ),
    db.getFirstAsync<{ text: string }>('SELECT text FROM day_journal WHERE date = ?', date),
  ]);
  return {
    fecha: date,
    marcadores: markers,
    comidas: meals,
    actividades_y_ejercicio: activities,
    plata: money,
    agenda: events.map((e) => ({ hora: e.time, titulo: e.title, hecho: !!e.done })),
    retos_marcados: checks,
    sueno: sleep,
    diario_previo: journal?.text ?? null,
  };
}

export async function saveJournal(db: SQLiteDatabase, date: string, text: string, mood: string | null) {
  await db.runAsync(
    `INSERT INTO day_journal (date, text, mood) VALUES (?, ?, ?)
     ON CONFLICT(date) DO UPDATE SET text = excluded.text, mood = COALESCE(excluded.mood, mood)`,
    date,
    text.slice(0, 4000),
    mood,
  );
}

export const getJournal = (db: SQLiteDatabase, days = 14) =>
  db.getAllAsync<{ date: string; text: string; mood: string | null }>(
    "SELECT date, text, mood FROM day_journal WHERE date >= date('now','localtime', ?) ORDER BY date DESC",
    `-${days} days`,
  );
