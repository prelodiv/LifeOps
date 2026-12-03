// Retos: compromisos que Deivid se pone ("gym 5 veces por semana", "levantarme a las 4:30",
// "mandar 1 hoja de vida al día", "reto de código del día").
// - gym y despertar se miden solos con los marcadores (no hay que marcar nada).
// - manual: se marca con un toque o diciéndole a Saiky ("ya mandé la hoja de vida").
// Periodo: día (se reinicia cada día) o semana (lunes a domingo). La racha cuenta periodos cumplidos seguidos.

import type { SQLiteDatabase } from 'expo-sqlite';

export type ChallengeKind =
  | 'manual'
  | 'gym'
  | 'despertar'
  | 'dormir'
  | 'llegar_trabajo'
  | 'estudio'
  | 'comidas'
  | 'calorias'
  | 'sin_salidas'
  | 'pesarse'
  | 'ahorro'
  | 'coleccion';

/** Qué mide cada tipo y qué significa su umbral/hora. Lo usan la pantalla, Saiky y la validación. */
export const KIND_INFO: Record<
  ChallengeKind,
  { label: string; measures: string; usesTime?: string; threshold?: { label: string; default: number }; weeklyOnly?: boolean }
> = {
  manual: { label: 'Lo marco yo', measures: 'Lo marcas tú o se lo dices a Saiky' },
  gym: { label: 'Días de gym', measures: 'Días con "llegué al gym" o ejercicio registrado', weeklyOnly: true },
  despertar: { label: 'Hora de levantarme', measures: 'Días con "me desperté" a esa hora o antes', usesTime: 'A más tardar', weeklyOnly: true },
  dormir: { label: 'Hora de dormir', measures: 'Días con "me fui a dormir" a esa hora o antes', usesTime: 'A más tardar', weeklyOnly: true },
  llegar_trabajo: { label: 'Llegar al trabajo', measures: 'Días con "llegué al trabajo" a esa hora o antes', usesTime: 'A más tardar', weeklyOnly: true },
  estudio: { label: 'Estudiar', measures: 'Días con minutos de estudio o pomodoro', threshold: { label: 'Minutos mínimos al día', default: 30 }, weeklyOnly: true },
  comidas: { label: 'Registrar comidas', measures: 'Días con las comidas registradas', threshold: { label: 'Comidas mínimas al día', default: 3 }, weeklyOnly: true },
  calorias: { label: 'Calorías en la meta', measures: 'Días con comidas registradas sin pasarse del límite', threshold: { label: 'Límite kcal al día', default: 2200 }, weeklyOnly: true },
  sin_salidas: { label: 'Sin gastar en salidas', measures: 'Días sin gastos en salidas ni domicilios (cuenta al terminar el día)', weeklyOnly: true },
  pesarse: { label: 'Pesarme', measures: 'Medidas de peso registradas', weeklyOnly: true },
  ahorro: { label: 'Abonar a metas', measures: 'Abonos al ahorro de tus metas', weeklyOnly: true },
  coleccion: { label: 'Terminar obras', measures: 'Películas, series, libros o juegos terminados', weeklyOnly: true },
};
export type ChallengePeriod = 'dia' | 'semana';
export type ChallengeCategory = 'salud' | 'trabajo' | 'aprender' | 'codigo' | 'plata' | 'otro';

export interface Challenge {
  id: number;
  title: string;
  kind: ChallengeKind;
  period: ChallengePeriod;
  target: number;
  target_time: string | null;
  threshold: number | null;
  category: ChallengeCategory;
  active: number;
  created_at: string;
}

export interface ChallengeView extends Challenge {
  /** Lo que lleva en el periodo actual. */
  done: number;
  met: boolean;
  /** Periodos cumplidos seguidos (contando el actual si ya se cumplió). */
  streak: number;
  /** Mejor racha en las últimas 12 semanas / 60 días. */
  best: number;
  periodLabel: string;
  /** Detalle del día: "Hoy te levantaste 4:22". */
  hint: string | null;
}

const pad = (n: number) => String(n).padStart(2, '0');
const key = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const addDays = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
/** Lunes de la semana de d. */
const monday = (d: Date) => addDays(d, -((d.getDay() + 6) % 7));

const plusMinutes = (hhmm: string, extra: number) => {
  const [h, m] = hhmm.split(':').map(Number);
  const t = h * 60 + m + extra;
  return `${pad(Math.floor(t / 60) % 24)}:${pad(t % 60)}`;
};

/** Días (YYYY-MM-DD) en que pasó lo que mide el reto, con cuántas veces. */
async function hitsByDay(db: SQLiteDatabase, c: Challenge, fromKey: string, todayKey: string): Promise<Map<string, number>> {
  const map = new Map<string, number>();
  const th = c.threshold ?? KIND_INFO[c.kind].threshold?.default ?? 1;
  const daysWhere = async (sql: string, ...params: (string | number)[]) => {
    for (const r of await db.getAllAsync<{ day: string; n?: number }>(sql, ...params)) map.set(r.day, r.n ?? 1);
  };
  /** Marcador a la hora o antes (5 min de gracia). Dormir: después de medianoche cuenta como tarde. */
  const markerBy = async (kind: string, late: boolean) => {
    const limit = plusMinutes(c.target_time ?? '05:00', 5);
    const rows = await db.getAllAsync<{ day: string; first: string }>(
      'SELECT substr(at, 1, 10) AS day, MIN(substr(at, 12, 5)) AS first FROM markers WHERE kind = ? AND at >= ? GROUP BY day',
      kind,
      fromKey,
    );
    for (const r of rows) {
      const afterMidnight = late && limit >= '18:00' && r.first < '12:00';
      if (!afterMidnight && r.first <= limit) map.set(r.day, 1);
    }
  };
  switch (c.kind) {
    case 'gym':
      await daysWhere(
        `SELECT DISTINCT substr(at, 1, 10) AS day FROM markers WHERE kind IN ('llegue_gym','termine_gym') AND at >= ?
         UNION
         SELECT DISTINCT substr(started_at, 1, 10) FROM activity_logs WHERE category = 'ejercicio' AND started_at >= ?`,
        fromKey,
        fromKey,
      );
      break;
    case 'despertar':
      await markerBy('desperte', false);
      break;
    case 'dormir':
      await markerBy('dormir', true);
      break;
    case 'llegar_trabajo':
      await markerBy('llegue_trabajo', false);
      break;
    case 'estudio': {
      const rows = await db.getAllAsync<{ day: string; mins: number }>(
        `SELECT substr(started_at, 1, 10) AS day, SUM((julianday(ended_at) - julianday(started_at)) * 1440) AS mins
         FROM activity_logs WHERE ended_at IS NOT NULL AND started_at >= ?
           AND (category = 'estudio' OR lower(activity) LIKE '%estudi%' OR lower(activity) LIKE '%pomodoro%')
         GROUP BY day`,
        fromKey,
      );
      for (const r of rows) if (r.mins >= th) map.set(r.day, 1);
      break;
    }
    case 'comidas': {
      const rows = await db.getAllAsync<{ day: string; n: number }>(
        'SELECT substr(eaten_at, 1, 10) AS day, COUNT(*) AS n FROM meals WHERE eaten_at >= ? GROUP BY day',
        fromKey,
      );
      for (const r of rows) if (r.n >= th) map.set(r.day, 1);
      break;
    }
    case 'calorias': {
      const rows = await db.getAllAsync<{ day: string; kcal: number | null; n: number }>(
        'SELECT substr(eaten_at, 1, 10) AS day, SUM(calories) AS kcal, COUNT(*) AS n FROM meals WHERE eaten_at >= ? GROUP BY day',
        fromKey,
      );
      // Solo cuenta un día con al menos 2 comidas registradas: no vale "no registré nada".
      for (const r of rows) if (r.n >= 2 && (r.kcal ?? 0) > 0 && (r.kcal ?? 0) <= th) map.set(r.day, 1);
      break;
    }
    case 'sin_salidas': {
      const spent = new Set(
        (
          await db.getAllAsync<{ day: string }>(
            "SELECT DISTINCT substr(occurred_at, 1, 10) AS day FROM transactions WHERE category = 'salidas' AND kind IN ('expense','card_purchase') AND occurred_at >= ?",
            fromKey,
          )
        ).map((r) => r.day),
      );
      // Desde que existe el reto y solo días ya terminados (hoy todavía puede gastar).
      const start = c.created_at.slice(0, 10) > fromKey ? c.created_at.slice(0, 10) : fromKey;
      for (let d = new Date(`${start}T12:00:00`); key(d) < todayKey; d = addDays(d, 1)) if (!spent.has(key(d))) map.set(key(d), 1);
      break;
    }
    case 'pesarse':
      await daysWhere(
        'SELECT substr(measured_at, 1, 10) AS day, COUNT(*) AS n FROM body_metrics WHERE weight_kg IS NOT NULL AND measured_at >= ? GROUP BY day',
        fromKey,
      );
      break;
    case 'ahorro':
      await daysWhere('SELECT substr(at, 1, 10) AS day, COUNT(*) AS n FROM goal_contributions WHERE amount > 0 AND at >= ? GROUP BY day', fromKey);
      break;
    case 'coleccion':
      await daysWhere(
        "SELECT COALESCE(finished_on, substr(created_at, 1, 10)) AS day, COUNT(*) AS n FROM library_items WHERE status = 'terminado' AND COALESCE(finished_on, created_at) >= ? GROUP BY day",
        fromKey,
      );
      break;
    default:
      await daysWhere(
        'SELECT substr(at, 1, 10) AS day, COUNT(*) AS n FROM challenge_checks WHERE challenge_id = ? AND at >= ? GROUP BY day',
        c.id,
        fromKey,
      );
  }
  return map;
}

async function wakeHint(db: SQLiteDatabase, today: string): Promise<string | null> {
  const r = await db.getFirstAsync<{ first: string | null }>(
    "SELECT MIN(substr(at, 12, 5)) AS first FROM markers WHERE kind = 'desperte' AND substr(at, 1, 10) = ?",
    today,
  );
  return r?.first ? `Hoy te levantaste a las ${r.first}` : 'Hoy no has marcado "me desperté"';
}

export async function getChallengeViews(db: SQLiteDatabase, now = new Date(), onlyActive = true): Promise<ChallengeView[]> {
  const list = await db.getAllAsync<Challenge>(
    `SELECT * FROM challenges ${onlyActive ? 'WHERE active = 1' : ''} ORDER BY active DESC, period, id`,
  );
  const today = key(now);
  const views: ChallengeView[] = [];
  for (const c of list) {
    const span = c.period === 'dia' ? 60 : 84;
    const hits = await hitsByDay(db, c, key(addDays(now, -span)), today);
    const sumRange = (from: Date, days: number) => {
      let s = 0;
      for (let i = 0; i < days; i++) s += hits.get(key(addDays(from, i))) ?? 0;
      return s;
    };
    // Periodos hacia atrás: 0 = el actual.
    const periods = c.period === 'dia' ? 60 : 12;
    const counts = Array.from({ length: periods }, (_, i) =>
      c.period === 'dia' ? (hits.get(key(addDays(now, -i))) ?? 0) : sumRange(addDays(monday(now), -7 * i), 7),
    );
    const done = counts[0];
    const met = done >= c.target;
    // Racha: el periodo actual cuenta si ya se cumplió; si no, todavía no la rompe.
    let streak = 0;
    for (let i = met ? 0 : 1; i < counts.length && counts[i] >= c.target; i++) streak++;
    let best = 0;
    let run = 0;
    for (const n of [...counts].reverse()) {
      run = n >= c.target ? run + 1 : 0;
      best = Math.max(best, run);
    }
    views.push({
      ...c,
      done,
      met,
      streak,
      best,
      periodLabel: c.period === 'dia' ? 'hoy' : 'esta semana',
      hint: c.kind === 'despertar' ? await wakeHint(db, today) : c.kind === 'manual' ? null : KIND_INFO[c.kind].measures,
    });
  }
  return views;
}

export interface ChallengeInput {
  title: string;
  kind: ChallengeKind;
  period: ChallengePeriod;
  target: number;
  targetTime: string | null;
  threshold?: number | null;
  category: ChallengeCategory;
}

export async function saveChallenge(db: SQLiteDatabase, id: number | null, c: ChallengeInput): Promise<number> {
  if (!c.title.trim()) throw new Error('El reto necesita un nombre.');
  if (!Number.isInteger(c.target) || c.target < 1 || c.target > (c.period === 'dia' ? 20 : 7 * 20))
    throw new Error('La meta del reto debe ser un número positivo.');
  const info = KIND_INFO[c.kind];
  if (!info) throw new Error(`Tipo de reto desconocido: ${c.kind}`);
  if (info.usesTime && !/^\d{2}:\d{2}$/.test(c.targetTime ?? '')) throw new Error('Pon la hora del reto (HH:MM).');
  if (info.weeklyOnly && c.period === 'dia' && c.target > 1) throw new Error('Ese reto cuenta días: usa periodo semana.');
  const threshold = info.threshold ? (c.threshold ?? info.threshold.default) : null;
  if (id == null) {
    const r = await db.runAsync(
      'INSERT INTO challenges (title, kind, period, target, target_time, threshold, category) VALUES (?, ?, ?, ?, ?, ?, ?)',
      c.title.trim(),
      c.kind,
      c.period,
      c.target,
      c.targetTime,
      threshold,
      c.category,
    );
    return r.lastInsertRowId;
  }
  await db.runAsync(
    'UPDATE challenges SET title = ?, kind = ?, period = ?, target = ?, target_time = ?, threshold = ?, category = ? WHERE id = ?',
    c.title.trim(),
    c.kind,
    c.period,
    c.target,
    c.targetTime,
    threshold,
    c.category,
    id,
  );
  return id;
}

export const setChallengeActive = (db: SQLiteDatabase, id: number, active: boolean) =>
  db.runAsync('UPDATE challenges SET active = ? WHERE id = ?', active ? 1 : 0, id);

export const deleteChallenge = (db: SQLiteDatabase, id: number) => db.runAsync('DELETE FROM challenges WHERE id = ?', id);

/** Marca un reto manual ("mandé una hoja de vida"). */
export async function checkChallenge(db: SQLiteDatabase, id: number, note: string | null, at: string) {
  const c = await db.getFirstAsync<Challenge>('SELECT * FROM challenges WHERE id = ?', id);
  if (!c) throw new Error(`No existe el reto #${id}.`);
  if (c.kind !== 'manual') throw new Error(`"${c.title}" se mide solo con tus datos de LiveOps; no hay que marcarlo.`);
  const r = await db.runAsync('INSERT INTO challenge_checks (challenge_id, at, note) VALUES (?, ?, ?)', id, at, note);
  return r.lastInsertRowId;
}

/** Deshace la última marca de hoy (por si tocó dos veces). */
export async function undoLastCheck(db: SQLiteDatabase, id: number, today: string) {
  await db.runAsync(
    'DELETE FROM challenge_checks WHERE id = (SELECT id FROM challenge_checks WHERE challenge_id = ? AND substr(at, 1, 10) = ? ORDER BY at DESC LIMIT 1)',
    id,
    today,
  );
}

/** Para logros: cuántos periodos se han cumplido en total y la mejor racha. */
export async function getChallengeStats(db: SQLiteDatabase) {
  const views = await getChallengeViews(db, new Date(), false);
  return {
    count: views.length,
    metNow: views.filter((v) => v.met).length,
    bestStreak: views.reduce((m, v) => Math.max(m, v.best), 0),
    bestWeeklyStreak: views.filter((v) => v.period === 'semana').reduce((m, v) => Math.max(m, v.best), 0),
    bestDailyStreak: views.filter((v) => v.period === 'dia').reduce((m, v) => Math.max(m, v.best), 0),
  };
}

/** Retos con los que arranca (los puede editar o pausar). */
export const DEFAULT_CHALLENGES: ChallengeInput[] = [
  { title: 'Gym 5 veces por semana', kind: 'gym', period: 'semana', target: 5, targetTime: null, category: 'salud' },
  { title: 'Levantarme a las 4:30 (5 días)', kind: 'despertar', period: 'semana', target: 5, targetTime: '04:30', category: 'salud' },
  { title: 'Mandar 1 hoja de vida', kind: 'manual', period: 'dia', target: 1, targetTime: null, category: 'trabajo' },
  { title: 'Aprender algo nuevo', kind: 'manual', period: 'dia', target: 1, targetTime: null, category: 'aprender' },
  { title: 'Reto de código del día', kind: 'manual', period: 'dia', target: 1, targetTime: null, category: 'codigo' },
  { title: 'Estudiar 30 min (5 días)', kind: 'estudio', period: 'semana', target: 5, targetTime: null, threshold: 30, category: 'aprender' },
  { title: 'Registrar mis comidas (5 días)', kind: 'comidas', period: 'semana', target: 5, targetTime: null, threshold: 3, category: 'salud' },
  { title: 'Días sin gastar en salidas (5)', kind: 'sin_salidas', period: 'semana', target: 5, targetTime: null, category: 'plata' },
  { title: 'Pesarme 1 vez por semana', kind: 'pesarse', period: 'semana', target: 1, targetTime: null, category: 'salud' },
];

export async function seedChallengesOnce(db: SQLiteDatabase) {
  const done = await db.getFirstAsync<{ value: string }>("SELECT value FROM settings WHERE key = 'seeded_challenges'");
  if (done) return;
  for (const c of DEFAULT_CHALLENGES) await saveChallenge(db, null, c);
  await db.runAsync("INSERT INTO settings (key, value) VALUES ('seeded_challenges', '1')");
}
