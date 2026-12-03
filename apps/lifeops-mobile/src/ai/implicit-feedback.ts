// Feedback implícito: detectar que Saiky la embarró sin pedirle al usuario que califique.
//
// Idea: lo que el usuario hace DESPUÉS de una respuesta dice si sirvió.
//   1. Repetición  → manda casi el mismo mensaje poco después: la respuesta anterior no resolvió.
//   2. Frustración → "no me entendiste", "lo hiciste mal", "eso no era"...
//   3. Corrección  → borra lo que Saiky acababa de registrar (borrar_registro sobre algo reciente).
// La señal se guarda en la traza ANTERIOR (la culpable), no en la nueva.
//
// Es heurística (reglas), barata y sin IA. Cuando haya evals (fase 3) se mide qué tan bien acierta.

import type { SQLiteDatabase } from 'expo-sqlite';

/** Ventana en la que un mensaje nuevo todavía "reacciona" a la respuesta anterior. */
const WINDOW_MIN = 15;
/** Qué tan parecidos deben ser dos mensajes para contar como repetición (Jaccard de palabras). */
const REPEAT_THRESHOLD = 0.6;

const FRUSTRATION = [
  /no\s+me\s+(entend|escuch|ley)/,
  /no\s+(entend[ie]ste|entiendes|captaste)/,
  /(lo|la)\s+hiciste\s+mal/,
  /(est[aá]|qued[oó]|eso\s+est[aá])\s+mal/,
  /no\s+(era|es)\s+(eso|as[ií])/,
  /eso\s+no\s+(fue|es|era|dije)/,
  /yo\s+no\s+dije/,
  /te\s+(dije|acabo\s+de\s+decir)/,
  /(otra\s+vez|de\s+nuevo)\s+(lo\s+mismo|mal)/,
  /no\s+sirve/,
  /qu[eé]\s+(hiciste|pas[oó])\?/,
  /\b(error|equivocad[oa]|incorrect[oa])\b/,
  /^no[\s,.!]+(no|eso|as[ií])/,
  /\bputa\b|\bjueputa\b|\bmarica\b.*\bno\b/,
];

const STOP = new Set(['el', 'la', 'los', 'las', 'un', 'una', 'de', 'del', 'a', 'al', 'y', 'o', 'que', 'en', 'me', 'mi', 'por', 'para', 'con', 'se', 'lo', 'es', 'ya', 'pues']);

export function normalize(text: string): string {
  return text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^\p{L}\p{N}\s:?]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function words(text: string): Set<string> {
  return new Set(
    normalize(text)
      .split(' ')
      .filter((w) => w.length > 1 && !STOP.has(w)),
  );
}

/** Similitud de Jaccard: palabras en común / palabras en total. 1 = idénticos. */
export function similarity(a: string, b: string): number {
  const A = words(a);
  const B = words(b);
  if (A.size === 0 || B.size === 0) return 0;
  let common = 0;
  for (const w of A) if (B.has(w)) common++;
  return common / (A.size + B.size - common);
}

export function isFrustrated(text: string): string | null {
  const t = normalize(text);
  const hit = FRUSTRATION.find((re) => re.test(t));
  return hit ? hit.source : null;
}

async function markPrevious(db: SQLiteDatabase, prevId: number, signal: 'repeticion' | 'frustracion' | 'correccion', detail: string) {
  try {
    // No se pisa una señal más fuerte: frustración > corrección > repetición.
    await db.runAsync(
      `UPDATE ai_traces SET signal = ?, signal_detail = ?
       WHERE id = ? AND (signal IS NULL OR (? = 'frustracion') OR (? = 'correccion' AND signal = 'repeticion'))`,
      signal,
      detail,
      prevId,
      signal,
      signal,
    );
  } catch {
    // la telemetría nunca rompe la app
  }
}

/**
 * Se llama al empezar una traza de chat con el mensaje nuevo.
 * Mira la traza de chat anterior (si fue hace poco) y la marca si el mensaje nuevo indica que falló.
 */
export async function detectImplicitFeedback(db: SQLiteDatabase, newTraceId: number | null, userText: string) {
  if (newTraceId == null) return;
  try {
    const prev = await db.getFirstAsync<{ id: number; user_text: string | null }>(
      `SELECT id, user_text FROM ai_traces
       WHERE channel = 'chat' AND id < ? AND started_at >= datetime('now','localtime','-${WINDOW_MIN} minutes')
       ORDER BY id DESC LIMIT 1`,
      newTraceId,
    );
    if (!prev) return;
    const frustration = isFrustrated(userText);
    if (frustration) {
      await markPrevious(db, prev.id, 'frustracion', `"${userText.slice(0, 120)}"`);
      return;
    }
    if (prev.user_text) {
      const sim = similarity(prev.user_text, userText);
      if (sim >= REPEAT_THRESHOLD) await markPrevious(db, prev.id, 'repeticion', `${Math.round(sim * 100)}% parecido: "${userText.slice(0, 120)}"`);
    }
  } catch {
    // la telemetría nunca rompe la app
  }
}

/**
 * Corrección: si Saiky borra un registro (borrar_registro) que fue creado por una herramienta
 * en otra traza de los últimos minutos, esa traza anterior registró algo mal.
 */
export async function detectCorrection(db: SQLiteDatabase, currentTraceId: number | null, toolName: string) {
  if (currentTraceId == null || toolName !== 'borrar_registro') return;
  try {
    const prev = await db.getFirstAsync<{ trace_id: number; tool: string }>(
      `SELECT trace_id, tool FROM ai_tool_calls
       WHERE writes = 1 AND decision = 'aceptada' AND ok = 1 AND tool <> 'borrar_registro' AND trace_id < ?
         AND at >= datetime('now','localtime','-${WINDOW_MIN * 2} minutes')
       ORDER BY id DESC LIMIT 1`,
      currentTraceId,
    );
    if (prev) await markPrevious(db, prev.trace_id, 'correccion', `Se borró lo que registró ${prev.tool}`);
  } catch {
    // la telemetría nunca rompe la app
  }
}
