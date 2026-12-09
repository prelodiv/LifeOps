import type { SQLiteDatabase } from 'expo-sqlite';

import { currentMonth, getMonthBills } from '@/db/bills';
import { getChallengeViews } from '@/db/challenges';
import { getBudgets, getExerciseKcalForDate, getKcalGoal, getMealsForDate, toDateKey } from '@/db/repo';

/**
 * Puntaje del día (0–100) con cinco partes. Cada parte dice cuánto aporta y qué falta para
 * cerrar bien el día; las que no aplican (domingo sin gym, sin presupuesto) no cuentan.
 */
export interface ScorePart {
  key: 'sueno' | 'gym' | 'comida' | 'plata' | 'retos';
  label: string;
  points: number;
  max: number;
  detail: string;
  todo: string | null;
}

export interface DayScore {
  date: string;
  score: number | null;
  parts: ScorePart[];
  pendingBills: number;
}

const hm = (min: number) => `${Math.floor(min / 60)} h ${String(min % 60).padStart(2, '0')}`;
const cop = (n: number) => `$${n.toLocaleString('es-CO')}`;

export async function computeDayScore(db: SQLiteDatabase, now = new Date()): Promise<DayScore> {
  const date = toDateKey(now);
  const parts: ScorePart[] = [];

  // Sueño (25): la noche que terminó hoy, contra 7 h.
  const sleep = await db.getFirstAsync<{ in_bed_min: number | null }>('SELECT in_bed_min FROM sleep_logs WHERE date = ?', date);
  if (sleep?.in_bed_min != null) {
    const r = Math.min(1, sleep.in_bed_min / 420);
    parts.push({
      key: 'sueno',
      label: 'Sueño',
      points: Math.round(25 * r),
      max: 25,
      detail: `${hm(sleep.in_bed_min)} de 7 h`,
      todo: r < 1 ? 'Hoy acuéstate más temprano' : null,
    });
  } else {
    parts.push({ key: 'sueno', label: 'Sueño', points: 0, max: 25, detail: 'Sin registrar', todo: 'Pásale a Saiky el pantallazo de Honor Health' });
  }

  // Gym (20): llegó al gym o registró ejercicio. El domingo es descanso y no cuenta.
  if (now.getDay() !== 0) {
    const gym = await db.getFirstAsync<{ n: number }>(
      "SELECT COUNT(*) AS n FROM markers WHERE kind IN ('llegue_gym','termine_gym') AND substr(at, 1, 10) = ?",
      date,
    );
    const went = (gym?.n ?? 0) > 0 || (await getExerciseKcalForDate(db, date)) > 0;
    parts.push({
      key: 'gym',
      label: 'Gym',
      points: went ? 20 : 0,
      max: 20,
      detail: went ? 'Hecho' : 'Pendiente',
      todo: went ? null : 'Ve al gym y dile a Saiky "llegué al gym"',
    });
  }

  // Comida (20): comidas registradas dentro de la meta de calorías (+10% de margen).
  const meals = await getMealsForDate(db, date);
  const { goal } = await getKcalGoal(db);
  const eaten = meals.reduce((a, m) => a + (m.calories ?? 0), 0);
  if (meals.length === 0) {
    parts.push({ key: 'comida', label: 'Comida', points: 0, max: 20, detail: 'Nada registrado', todo: 'Cuéntale a Saiky qué comiste' });
  } else {
    const over = eaten > goal * 1.1;
    parts.push({
      key: 'comida',
      label: 'Comida',
      points: over ? Math.max(0, Math.round(20 * (1 - (eaten - goal) / goal))) : Math.min(20, 8 + meals.length * 4),
      max: 20,
      detail: `${eaten} de ${goal} kcal · ${meals.length} comida${meals.length === 1 ? '' : 's'}`,
      todo: over ? 'Te pasaste de calorías: cena liviano' : meals.length < 3 ? 'Registra las demás comidas' : null,
    });
  }

  // Plata (15): lo gastado hoy en comida y salidas contra lo que toca por día del presupuesto.
  const budgets = await getBudgets(db);
  const daysInMonth = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
  const allowance = Math.round(((budgets.comida ?? 0) + (budgets.salidas ?? 0)) / daysInMonth);
  if (allowance > 0) {
    const row = await db.getFirstAsync<{ s: number | null }>(
      "SELECT SUM(amount) AS s FROM transactions WHERE kind IN ('expense','card_purchase') AND category IN ('comida','salidas') AND substr(occurred_at, 1, 10) = ?",
      date,
    );
    const spent = row?.s ?? 0;
    const ok = spent <= allowance;
    parts.push({
      key: 'plata',
      label: 'Plata',
      points: ok ? 15 : Math.max(0, Math.round(15 * (1 - (spent - allowance) / allowance))),
      max: 15,
      detail: `${cop(spent)} de ${cop(allowance)} del día`,
      todo: ok ? null : 'Hoy ya no gastes más en salidas',
    });
  }

  // Retos (20): los diarios cumplidos hoy.
  const daily = (await getChallengeViews(db, now)).filter((c) => c.period === 'dia');
  if (daily.length > 0) {
    const met = daily.filter((c) => c.met).length;
    const missing = daily.filter((c) => !c.met).map((c) => c.title);
    parts.push({
      key: 'retos',
      label: 'Retos',
      points: Math.round((20 * met) / daily.length),
      max: 20,
      detail: `${met} de ${daily.length}`,
      todo: missing.length ? `Falta: ${missing.slice(0, 2).join(', ')}` : null,
    });
  }

  const max = parts.reduce((a, p) => a + p.max, 0);
  const got = parts.reduce((a, p) => a + p.points, 0);
  const pendingBills = (await getMonthBills(db, currentMonth())).filter((b) => !b.paid && b.day != null && b.day <= now.getDate()).length;
  return { date, score: max ? Math.round((100 * got) / max) : null, parts, pendingBills };
}

export const scoreWord = (s: number | null) =>
  s == null ? 'Sin datos' : s >= 85 ? 'Día redondo' : s >= 65 ? 'Buen día' : s >= 40 ? 'Vas a medias' : 'Día flojo';
