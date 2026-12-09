import type { SQLiteDatabase } from 'expo-sqlite';

import { getChallengeViews } from '@/db/challenges';
import { getJournal } from '@/db/journal';
import { getSleepLogs, summarizeSleep } from '@/db/sleep';

/**
 * Números de la semana (lunes a hoy) contra la semana anterior, ya sumados, para que Saiky
 * haga el análisis sin tener que traer todo el historial (más barato y sin inventar).
 */
export async function weekNumbers(db: SQLiteDatabase, now = new Date()) {
  const pad = (n: number) => String(n).padStart(2, '0');
  const key = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const monday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - ((now.getDay() + 6) % 7));
  const prevMonday = new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() - 7);
  const from = key(monday);
  const prevFrom = key(prevMonday);
  const to = key(now);

  const spend = (a: string, b: string) =>
    db.getAllAsync<{ category: string | null; total: number }>(
      `SELECT category, SUM(amount) AS total FROM transactions
       WHERE kind IN ('expense','card_purchase') AND substr(occurred_at, 1, 10) BETWEEN ? AND ?
       GROUP BY category ORDER BY total DESC`,
      a,
      b,
    );
  const gymDays = async (a: string, b: string) =>
    (
      await db.getFirstAsync<{ n: number }>(
        "SELECT COUNT(DISTINCT substr(at, 1, 10)) AS n FROM markers WHERE kind IN ('llegue_gym','termine_gym') AND substr(at, 1, 10) BETWEEN ? AND ?",
        a,
        b,
      )
    )?.n ?? 0;
  const meals = (a: string, b: string) =>
    db.getFirstAsync<{ days: number; kcal: number | null }>(
      'SELECT COUNT(DISTINCT substr(eaten_at, 1, 10)) AS days, SUM(calories) AS kcal FROM meals WHERE substr(eaten_at, 1, 10) BETWEEN ? AND ?',
      a,
      b,
    );
  const wakes = await db.getAllAsync<{ day: string; t: string }>(
    "SELECT substr(at, 1, 10) AS day, MIN(substr(at, 12, 5)) AS t FROM markers WHERE kind = 'desperte' AND substr(at, 1, 10) BETWEEN ? AND ? GROUP BY day",
    from,
    to,
  );

  const sleepAll = await getSleepLogs(db, 14);
  const prevTo = key(new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() - 1));
  const [spendNow, spendPrev, gymNow, gymPrev, mealsNow, mealsPrev, challenges] = await Promise.all([
    spend(from, to),
    spend(prevFrom, prevTo),
    gymDays(from, to),
    gymDays(prevFrom, prevTo),
    meals(from, to),
    meals(prevFrom, prevTo),
    getChallengeViews(db, now),
  ]);
  const sum = (xs: { total: number }[]) => xs.reduce((a, x) => a + x.total, 0);

  return {
    semana: { desde: from, hasta: to },
    gasto: { total: sum(spendNow), semana_anterior: sum(spendPrev), por_categoria: spendNow },
    gym: { dias: gymNow, semana_anterior: gymPrev },
    sueno: {
      esta_semana: summarizeSleep(sleepAll.filter((l) => l.date >= from)),
      semana_anterior: summarizeSleep(sleepAll.filter((l) => l.date >= prevFrom && l.date < from)),
    },
    despertares: wakes.map((w) => `${w.day}: ${w.t}`),
    comida: {
      dias_registrados: mealsNow?.days ?? 0,
      kcal_promedio: mealsNow?.days ? Math.round((mealsNow.kcal ?? 0) / mealsNow.days) : null,
      kcal_promedio_anterior: mealsPrev?.days ? Math.round((mealsPrev.kcal ?? 0) / mealsPrev.days) : null,
    },
    diario: (await getJournal(db, 7)).map((j) => ({ fecha: j.date, animo: j.mood, texto: j.text.slice(0, 600) })),
    retos: challenges.map((c) => ({ reto: c.title, periodo: c.period, lleva: c.done, meta: c.target, cumplido: c.met, racha: c.streak })),
  };
}
