// Perfil tipo videojuego: XP, nivel, atributos y logros, calculados con datos reales.
// Nada se "regala": cada punto sale de algo que quedó registrado en la app.

import type { StatsRaw } from '@/db/repo';

import { computeSpans } from './markers';
import { parseLocal } from './time';

// ─── XP y nivel ──────────────────────────────────────────────────────────────

export const XP_RULES = {
  gymSession: 60, // por sesión de gym medida (marcadores o actividad de ejercicio)
  studyMinute: 1, // por minuto de estudio
  debtPer10k: 1, // por cada $10.000 abonados a deudas
  marker: 3, // por marcador etiquetado
  meal: 4, // por comida registrada
  bodyMetric: 15, // por medida corporal
  review: 20, // por reseña en la biblioteca
};

/** XP necesaria para pasar del nivel n al n+1: crece suave para que siempre se sienta progreso. */
export const xpForLevel = (n: number) => Math.round(100 * Math.pow(n, 1.35));

export function levelFromXp(xp: number) {
  let level = 1;
  let remaining = xp;
  while (remaining >= xpForLevel(level)) {
    remaining -= xpForLevel(level);
    level += 1;
  }
  return { level, into: remaining, needed: xpForLevel(level) };
}

const TITLES: [number, string][] = [
  [1, 'Novato'],
  [3, 'Aprendiz'],
  [6, 'Operador'],
  [10, 'Veterano'],
  [15, 'Élite'],
  [22, 'Maestro'],
  [30, 'Leyenda'],
];
export const titleFor = (level: number) => [...TITLES].reverse().find(([l]) => level >= l)?.[1] ?? 'Novato';

// ─── Métricas base ───────────────────────────────────────────────────────────

const minutes = (a: string, b: string) => (parseLocal(b).getTime() - parseLocal(a).getTime()) / 60000;
const isStudy = (l: { activity: string; category: string | null }) =>
  l.category === 'estudio' || /estudi|pomodoro/i.test(l.activity);
const isExercise = (l: { activity: string; category: string | null }) =>
  l.category === 'ejercicio' || /gym|entren/i.test(l.activity);

export function baseMetrics(raw: StatsRaw) {
  const spans = computeSpans(raw.markers);
  const gymSpans = spans.filter((s) => s.span === 'gym');
  const exerciseLogs = raw.logs.filter(isExercise);
  const gymDays = new Set([...gymSpans.map((s) => s.date), ...exerciseLogs.map((l) => l.started_at.slice(0, 10))]);
  const gymMinutes =
    gymSpans.reduce((s, g) => s + g.minutes, 0) + exerciseLogs.reduce((s, l) => s + minutes(l.started_at, l.ended_at), 0);
  const studyMinutes = raw.logs.filter(isStudy).reduce((s, l) => s + minutes(l.started_at, l.ended_at), 0);
  const pomodoros = raw.logs.filter((l) => /pomodoro/i.test(l.activity)).length;
  const labeled = raw.markers.filter((m) => m.kind !== 'pendiente');
  const wakeTimes = labeled.filter((m) => m.kind === 'desperte').map((m) => m.at.slice(11, 16));
  const gymArrivals = labeled.filter((m) => m.kind === 'llegue_gym').map((m) => m.at.slice(11, 16));
  const sleep = spans.filter((s) => s.span === 'sueno');
  return {
    spans,
    gymSessions: gymDays.size,
    gymDays,
    gymMinutes,
    studyMinutes,
    pomodoros,
    markers: labeled.length,
    wakeTimes,
    gymArrivals,
    sleepAvg: sleep.length ? sleep.reduce((s, x) => s + x.minutes, 0) / sleep.length : null,
    streak: longestStreak([...gymDays]),
  };
}

/** Racha más larga de días consecutivos. */
function longestStreak(days: string[]): number {
  const sorted = [...new Set(days)].sort();
  let best = 0;
  let cur = 0;
  let prev: Date | null = null;
  for (const d of sorted) {
    const date = parseLocal(`${d} 12:00:00`);
    cur = prev && Math.round((date.getTime() - prev.getTime()) / 86_400_000) === 1 ? cur + 1 : 1;
    best = Math.max(best, cur);
    prev = date;
  }
  return best;
}

// ─── Atributos (0–99) ────────────────────────────────────────────────────────

export interface Attribute {
  key: string;
  label: string;
  value: number;
  hint: string;
}

const clamp = (n: number) => Math.max(0, Math.min(99, Math.round(n)));

export function attributes(raw: StatsRaw, m: ReturnType<typeof baseMetrics>): Attribute[] {
  return [
    { key: 'fue', label: 'Fuerza', value: clamp(m.gymSessions * 4 + m.gymMinutes / 60), hint: 'Sesiones y horas de gym' },
    { key: 'int', label: 'Intelecto', value: clamp(m.studyMinutes / 30 + m.pomodoros * 2), hint: 'Horas de estudio y pomodoros' },
    { key: 'dis', label: 'Disciplina', value: clamp(m.streak * 8 + m.markers / 3 + m.wakeTimes.filter((t) => t < '05:00').length * 5), hint: 'Rachas, madrugadas y marcadores' },
    { key: 'riq', label: 'Riqueza', value: clamp(raw.debtPaid / 100_000 + raw.closedDebts * 15), hint: 'Plata abonada a deudas' },
    { key: 'vit', label: 'Vitalidad', value: clamp(raw.meals * 1.5 + raw.bodyCount * 5), hint: 'Comidas y medidas registradas' },
    { key: 'cul', label: 'Cultura', value: clamp(raw.libraryCount * 6), hint: 'Reseñas en la biblioteca' },
  ];
}

export function totalXp(raw: StatsRaw, m: ReturnType<typeof baseMetrics>): number {
  return Math.round(
    m.gymSessions * XP_RULES.gymSession +
      m.studyMinutes * XP_RULES.studyMinute +
      Math.floor(raw.debtPaid / 10_000) * XP_RULES.debtPer10k +
      m.markers * XP_RULES.marker +
      raw.meals * XP_RULES.meal +
      raw.bodyCount * XP_RULES.bodyMetric +
      raw.libraryCount * XP_RULES.review,
  );
}

// ─── Logros ──────────────────────────────────────────────────────────────────

export interface Achievement {
  key: string;
  title: string;
  description: string;
  icon: string; // nombre de Ionicons
  unlocked: boolean;
  progress?: string;
}

export function achievements(raw: StatsRaw, m: ReturnType<typeof baseMetrics>): Achievement[] {
  const earlyGym = m.gymArrivals.filter((t) => t < '05:30').length;
  const lostKg = raw.firstWeightKg != null && raw.weightKg != null ? Math.max(0, raw.firstWeightKg - raw.weightKg) : 0;
  const defs: (Omit<Achievement, 'unlocked'> & { done: boolean })[] = [
    { key: 'hora_maldita', title: 'Hora maldita', description: 'Llegar al gym antes de las 5:30 a. m.', icon: 'moon', done: earlyGym >= 1 },
    { key: 'hora_maldita_10', title: 'Ya es costumbre', description: '10 llegadas al gym antes de las 5:30', icon: 'flame', done: earlyGym >= 10, progress: `${earlyGym}/10` },
    { key: 'madrugador', title: 'Madrugador', description: 'Despertarse antes de las 5:00', icon: 'sunny', done: m.wakeTimes.some((t) => t < '05:00') },
    { key: 'gym_1', title: 'Primer entreno', description: 'Completar una sesión de gym medida', icon: 'barbell', done: m.gymSessions >= 1 },
    { key: 'gym_10', title: 'Hierro', description: '10 sesiones de gym', icon: 'barbell', done: m.gymSessions >= 10, progress: `${m.gymSessions}/10` },
    { key: 'gym_30', title: 'Acero', description: '30 sesiones de gym', icon: 'shield', done: m.gymSessions >= 30, progress: `${m.gymSessions}/30` },
    { key: 'racha_3', title: 'Racha x3', description: '3 días seguidos de gym', icon: 'flash', done: m.streak >= 3, progress: `${m.streak}/3` },
    { key: 'racha_7', title: 'Semana perfecta', description: '7 días seguidos de gym', icon: 'flash', done: m.streak >= 7, progress: `${m.streak}/7` },
    { key: 'pomodoro_1', title: 'Enfocado', description: 'Terminar un pomodoro', icon: 'timer', done: m.pomodoros >= 1 },
    { key: 'estudio_10h', title: 'Estudioso', description: '10 horas de estudio', icon: 'school', done: m.studyMinutes >= 600, progress: `${Math.floor(m.studyMinutes / 60)}/10 h` },
    { key: 'primer_abono', title: 'Primer golpe', description: 'Registrar un abono a una deuda', icon: 'cash', done: raw.debtPaid > 0 },
    { key: 'abono_1m', title: 'Un palo menos', description: 'Abonar $1.000.000 a deudas', icon: 'trending-down', done: raw.debtPaid >= 1_000_000, progress: `${Math.floor(raw.debtPaid / 10_000) / 100}M/1M` },
    { key: 'deuda_pagada', title: 'Libre de una', description: 'Pagar una deuda completa', icon: 'trophy', done: raw.closedDebts >= 1 },
    { key: 'limite_comida', title: 'Con la rienda', description: 'Ir por debajo del límite de comida del mes', icon: 'restaurant', done: raw.foodLimit > 0 && raw.foodSpent > 0 && raw.foodSpent < raw.foodLimit },
    { key: 'foto_comida', title: 'Food critic', description: 'Registrar una comida con foto', icon: 'camera', done: raw.mealPhotos >= 1 },
    { key: 'medidas_3', title: 'Seguimiento', description: 'Registrar 3 medidas corporales', icon: 'body', done: raw.bodyCount >= 3 },
    { key: 'marcadores_20', title: 'Cronometrista', description: '20 marcadores etiquetados', icon: 'flag', done: m.markers >= 20, progress: `${m.markers}/20` },
    { key: 'lector', title: 'El sistema te ve', description: 'Confirmar un movimiento detectado', icon: 'eye', done: raw.confirmedNotifications >= 1 },
    { key: 'biblioteca_5', title: 'Curador', description: '5 reseñas en la Colección', icon: 'library', done: raw.libraryCount >= 5, progress: `${raw.libraryCount}/5` },
    { key: 'cinefilo_12', title: 'Cinéfilo', description: '12 películas o series terminadas este año', icon: 'film', done: raw.watchedThisYear >= 12, progress: `${raw.watchedThisYear}/12` },
    { key: 'critico', title: 'Crítico', description: '5 reseñas con opinión de verdad (no solo nota)', icon: 'create', done: raw.reviewsWithOpinion >= 5, progress: `${raw.reviewsWithOpinion}/5` },
    { key: 'meta_paso_1', title: 'Primer paso', description: 'Completar un paso de una meta', icon: 'footsteps', done: raw.goalStepsDone >= 1 },
    { key: 'meta_pasos_10', title: 'Constructor', description: '10 pasos de metas completados', icon: 'construct', done: raw.goalStepsDone >= 10, progress: `${raw.goalStepsDone}/10` },
    { key: 'meta_abono', title: 'Alcancía', description: 'Primer abono al ahorro de una meta', icon: 'wallet', done: raw.goalContributions >= 1 },
    { key: 'meta_1m', title: 'Un palo ahorrado', description: 'Ahorrar $1.000.000 para tus metas', icon: 'diamond', done: raw.goalSaved >= 1_000_000, progress: `${Math.floor(raw.goalSaved / 10_000) / 100}M/1M` },
    { key: 'meta_lograda', title: 'Misión cumplida', description: 'Lograr una meta completa', icon: 'ribbon', done: raw.goalsAchieved >= 1 },
    { key: 'peso_5', title: 'Menos 5', description: 'Bajar 5 kg desde tu primera medida', icon: 'trending-down', done: lostKg >= 5, progress: `${lostKg.toFixed(1)}/5 kg` },
    { key: 'peso_10', title: 'Otra persona', description: 'Bajar 10 kg desde tu primera medida', icon: 'body', done: lostKg >= 10, progress: `${lostKg.toFixed(1)}/10 kg` },
    { key: 'reto_1', title: 'Palabra cumplida', description: 'Cumplir un reto en su periodo (día o semana)', icon: 'checkmark-done', done: raw.challenges.bestStreak >= 1 },
    { key: 'reto_dias_7', title: 'Siete de siete', description: 'Cumplir un reto diario 7 días seguidos', icon: 'calendar', done: raw.challenges.bestDailyStreak >= 7, progress: `${raw.challenges.bestDailyStreak}/7` },
    { key: 'reto_dias_30', title: 'Hábito de hierro', description: 'Cumplir un reto diario 30 días seguidos', icon: 'medal', done: raw.challenges.bestDailyStreak >= 30, progress: `${raw.challenges.bestDailyStreak}/30` },
    { key: 'reto_semanas_4', title: 'Un mes en serio', description: 'Cumplir un reto semanal 4 semanas seguidas', icon: 'podium', done: raw.challenges.bestWeeklyStreak >= 4, progress: `${raw.challenges.bestWeeklyStreak}/4` },
    { key: 'saiky_25', title: 'Mano derecha', description: '25 cosas hechas con Saiky', icon: 'sparkles', done: raw.saikyOk >= 25, progress: `${raw.saikyOk}/25` },
  ];
  return defs.map(({ done, ...a }) => ({ ...a, unlocked: done }));
}
