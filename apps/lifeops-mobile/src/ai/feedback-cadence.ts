// Feedback explícito con cadencia: Saiky pide calificación sin volverse cansón.
//   - Cada 3–4 acciones: feedback rápido (⚡ Power up / Power down) sobre la última respuesta.
//   - Cada 7–8 acciones: revisión estructurada (entendió, acciones, rapidez, forma + qué mejorar).
// Una "acción" = una interacción terminada bien (chat, dictado o estimación de comida).
// Los umbrales llevan un poco de azar (3 o 4, 7 u 8) para que no se sienta mecánico.
// El estado vive en settings para sobrevivir a cerrar la app.

import type { SQLiteDatabase } from 'expo-sqlite';

import { getSetting, nowLocalIso, setSetting } from '@/db/repo';

export type FeedbackAsk = 'quick' | 'review' | null;

const rand = (a: number, b: number) => a + Math.floor(Math.random() * (b - a + 1));

/** Suma una acción y dice si toca pedir feedback ahora. */
export async function countAction(db: SQLiteDatabase): Promise<FeedbackAsk> {
  try {
    const count = Number(await getSetting(db, 'saiky_actions', '0')) + 1;
    let nextQuick = Number(await getSetting(db, 'saiky_next_quick', '0'));
    let nextReview = Number(await getSetting(db, 'saiky_next_review', '0'));
    if (!nextQuick) nextQuick = count + rand(3, 4) - 1;
    if (!nextReview) nextReview = count + rand(7, 8) - 1;

    let ask: FeedbackAsk = null;
    if (count >= nextReview) {
      ask = 'review';
      nextReview = count + rand(7, 8);
      nextQuick = count + rand(3, 4); // la revisión reemplaza al rápido de ese turno
    } else if (count >= nextQuick) {
      ask = 'quick';
      nextQuick = count + rand(3, 4);
    }
    await setSetting(db, 'saiky_actions', String(count));
    await setSetting(db, 'saiky_next_quick', String(nextQuick));
    await setSetting(db, 'saiky_next_review', String(nextReview));
    return ask;
  } catch {
    return null;
  }
}

export interface ReviewInput {
  understood: number | null;
  actions: number | null;
  speed: number | null;
  tone: number | null;
  note: string | null;
}

/** Guarda la revisión estructurada sobre las trazas desde la última revisión hasta ahora. */
export async function saveReview(db: SQLiteDatabase, r: ReviewInput) {
  const last = await db.getFirstAsync<{ to_trace_id: number | null }>('SELECT to_trace_id FROM ai_reviews ORDER BY id DESC LIMIT 1');
  const max = await db.getFirstAsync<{ id: number | null }>('SELECT MAX(id) AS id FROM ai_traces');
  await db.runAsync(
    'INSERT INTO ai_reviews (at, from_trace_id, to_trace_id, understood, actions, speed, tone, note) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
    nowLocalIso(),
    (last?.to_trace_id ?? 0) + 1,
    max?.id ?? null,
    r.understood,
    r.actions,
    r.speed,
    r.tone,
    r.note,
  );
}

/** Promedios de las revisiones (para el Laboratorio). */
export const getReviewSummary = (db: SQLiteDatabase, days: number) =>
  db.getFirstAsync<{ n: number; understood: number | null; actions: number | null; speed: number | null; tone: number | null }>(
    `SELECT COUNT(*) AS n, AVG(understood) AS understood, AVG(actions) AS actions, AVG(speed) AS speed, AVG(tone) AS tone
     FROM ai_reviews ${days > 0 ? `WHERE at >= datetime('now','localtime','-${Math.floor(days)} days')` : ''}`,
  );

export const getRecentReviewNotes = (db: SQLiteDatabase) =>
  db.getAllAsync<{ at: string; note: string }>("SELECT at, note FROM ai_reviews WHERE note IS NOT NULL AND note <> '' ORDER BY id DESC LIMIT 8");
