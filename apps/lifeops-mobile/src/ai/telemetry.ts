// Observabilidad de Saiky (fase 1 de docs/ai/saiky-agente-roadmap.md).
//
// Una TRAZA es una interacción completa: lo que el usuario pidió → todas las vueltas con el modelo
// → las herramientas que se ejecutaron → cómo terminó. Dentro de la traza se guardan:
//   - cada llamada al modelo (span de modelo): tokens, costo, latencia, error
//   - cada herramienta (span de herramienta): argumentos, decisión del usuario, resultado, latencia
//
// Regla: la telemetría NUNCA rompe la app. Si guardar una traza falla, se ignora en silencio.
// Todo se queda en el teléfono (SQLite); nada se manda a terceros.

import type { SQLiteDatabase } from 'expo-sqlite';

import { nowLocalIso } from '@/db/repo';

import { PRICES, TRANSCRIBE_PRICE_PER_MIN } from './prices';

export type TraceChannel = 'chat' | 'voz' | 'comida';
export type TraceOutcome = 'ok' | 'error' | 'abandonada';

/** Costo en US$ de una llamada según el precio del modelo (si no se conoce, se estima por lo alto). */
export function costUsd(model: string, usage: { input: number; output: number }, audioSeconds = 0): number {
  if (audioSeconds > 0) return (audioSeconds / 60) * (TRANSCRIBE_PRICE_PER_MIN[model] ?? 0.006);
  const price = PRICES[model] ?? PRICES['gpt-5.4-mini'];
  return (usage.input * price.input + usage.output * price.output) / 1_000_000;
}

async function safe<T>(fn: () => Promise<T>): Promise<T | null> {
  try {
    return await fn();
  } catch {
    return null;
  }
}

export async function startTrace(db: SQLiteDatabase, channel: TraceChannel, userText: string | null, task: string | null = null) {
  const r = await safe(() =>
    db.runAsync('INSERT INTO ai_traces (started_at, channel, task, user_text) VALUES (?, ?, ?, ?)', nowLocalIso(), channel, task, userText),
  );
  return r?.lastInsertRowId ?? null;
}

export async function endTrace(
  db: SQLiteDatabase,
  traceId: number | null,
  outcome: TraceOutcome,
  extra: { error?: string | null; finalText?: string | null } = {},
) {
  if (traceId == null) return;
  await safe(() =>
    db.runAsync(
      "UPDATE ai_traces SET ended_at = ?, outcome = ?, error = ?, final_text = COALESCE(?, final_text) WHERE id = ? AND outcome = 'en_curso'",
      nowLocalIso(),
      outcome,
      extra.error ?? null,
      extra.finalText ?? null,
      traceId,
    ),
  );
}

/** Guarda el texto de la respuesta sin cerrar la traza (el modelo puede seguir pidiendo herramientas). */
export async function setTraceText(db: SQLiteDatabase, traceId: number | null, text: string) {
  if (traceId == null || !text) return;
  await safe(() => db.runAsync("UPDATE ai_traces SET final_text = COALESCE(final_text || '\n', '') || ? WHERE id = ?", text, traceId));
}

export async function recordModelCall(
  db: SQLiteDatabase,
  traceId: number | null,
  call: {
    step: number;
    model: string;
    usage?: { input: number; output: number };
    audioSeconds?: number;
    latencyMs: number;
    ok: boolean;
    error?: string | null;
  },
) {
  if (traceId == null) return;
  const usage = call.usage ?? { input: 0, output: 0 };
  await safe(() =>
    db.runAsync(
      `INSERT INTO ai_model_calls (trace_id, at, step, model, tokens_in, tokens_out, audio_seconds, cost_usd, latency_ms, ok, error)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      traceId,
      nowLocalIso(),
      call.step,
      call.model,
      usage.input,
      usage.output,
      call.audioSeconds ?? 0,
      call.ok ? costUsd(call.model, usage, call.audioSeconds ?? 0) : 0,
      Math.round(call.latencyMs),
      call.ok ? 1 : 0,
      call.error ?? null,
    ),
  );
}

export async function recordToolCall(
  db: SQLiteDatabase,
  traceId: number | null,
  call: {
    step: number;
    tool: string;
    args: unknown;
    writes: boolean;
    decision: 'auto' | 'aceptada' | 'rechazada';
    ok: boolean | null;
    error?: string | null;
    latencyMs?: number | null;
  },
) {
  if (traceId == null) return;
  await safe(() =>
    db.runAsync(
      `INSERT INTO ai_tool_calls (trace_id, at, step, tool, args, writes, decision, ok, error, latency_ms)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      traceId,
      nowLocalIso(),
      call.step,
      call.tool,
      JSON.stringify(call.args ?? {}),
      call.writes ? 1 : 0,
      call.decision,
      call.ok == null ? null : call.ok ? 1 : 0,
      call.error ?? null,
      call.latencyMs == null ? null : Math.round(call.latencyMs),
    ),
  );
}

export const rateTrace = (db: SQLiteDatabase, traceId: number, rating: 1 | -1 | null, note: string | null = null) =>
  safe(() => db.runAsync('UPDATE ai_traces SET rating = ?, rating_note = ? WHERE id = ?', rating, note, traceId));

/** Mide cuánto tarda una promesa (ms). */
export async function timed<T>(fn: () => Promise<T>): Promise<{ value: T; ms: number }> {
  const t0 = Date.now();
  const value = await fn();
  return { value, ms: Date.now() - t0 };
}

// ─── Lecturas para el Laboratorio ─────────────────────────────────────────────

export interface LabStats {
  traces: number;
  errors: number;
  abandoned: number;
  thumbsUp: number;
  thumbsDown: number;
  costUsd: number;
  tokensIn: number;
  tokensOut: number;
  modelCalls: number;
  latencyP50: number | null;
  latencyP95: number | null;
  byChannel: { channel: string; n: number }[];
  byModel: { model: string; calls: number; errors: number; cost: number; avg_ms: number }[];
  byTool: { tool: string; writes: number; uses: number; errors: number; rejected: number; avg_ms: number | null }[];
  byDay: { day: string; cost: number; traces: number }[];
  recentErrors: { at: string; where: string; error: string }[];
  recentDown: { id: number; user_text: string | null; final_text: string | null; rating_note: string | null }[];
  signals: { signal: string; n: number }[];
  recentSignals: { id: number; signal: string; signal_detail: string | null; user_text: string | null; final_text: string | null }[];
}

function percentile(sorted: number[], p: number): number | null {
  if (sorted.length === 0) return null;
  const i = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return sorted[i];
}

/** Estadísticas de los últimos `days` días (0 = todo). */
export async function getLabStats(db: SQLiteDatabase, days: number): Promise<LabStats> {
  const since = days > 0 ? `datetime('now','localtime','-${Math.floor(days)} days')` : "'0000'";
  const [traces, calls, latencies, byChannel, byModel, byTool, byDay, errModel, errTool, errTrace, down, signals, recentSignals] = await Promise.all([
    db.getFirstAsync<{ n: number; errors: number; abandoned: number; up: number; down: number }>(
      `SELECT COUNT(*) AS n,
              SUM(outcome = 'error') AS errors, SUM(outcome = 'abandonada') AS abandoned,
              SUM(rating = 1) AS up, SUM(rating = -1) AS down
       FROM ai_traces WHERE started_at >= ${since}`,
    ),
    db.getFirstAsync<{ n: number; cost: number | null; tin: number | null; tout: number | null }>(
      `SELECT COUNT(*) AS n, SUM(cost_usd) AS cost, SUM(tokens_in) AS tin, SUM(tokens_out) AS tout FROM ai_model_calls WHERE at >= ${since}`,
    ),
    db.getAllAsync<{ ms: number }>(`SELECT latency_ms AS ms FROM ai_model_calls WHERE ok = 1 AND at >= ${since} ORDER BY latency_ms`),
    db.getAllAsync<{ channel: string; n: number }>(`SELECT channel, COUNT(*) AS n FROM ai_traces WHERE started_at >= ${since} GROUP BY channel ORDER BY n DESC`),
    db.getAllAsync<{ model: string; calls: number; errors: number; cost: number; avg_ms: number }>(
      `SELECT model, COUNT(*) AS calls, SUM(ok = 0) AS errors, SUM(cost_usd) AS cost, AVG(latency_ms) AS avg_ms
       FROM ai_model_calls WHERE at >= ${since} GROUP BY model ORDER BY calls DESC`,
    ),
    db.getAllAsync<{ tool: string; writes: number; uses: number; errors: number; rejected: number; avg_ms: number | null }>(
      `SELECT tool, MAX(writes) AS writes, COUNT(*) AS uses, SUM(ok = 0) AS errors, SUM(decision = 'rechazada') AS rejected, AVG(latency_ms) AS avg_ms
       FROM ai_tool_calls WHERE at >= ${since} GROUP BY tool ORDER BY uses DESC`,
    ),
    db.getAllAsync<{ day: string; cost: number; traces: number }>(
      `SELECT substr(t.started_at, 1, 10) AS day, COALESCE(SUM(m.cost_usd), 0) AS cost, COUNT(DISTINCT t.id) AS traces
       FROM ai_traces t LEFT JOIN ai_model_calls m ON m.trace_id = t.id
       WHERE t.started_at >= datetime('now','localtime','-14 days') GROUP BY day ORDER BY day`,
    ),
    db.getAllAsync<{ at: string; where: string; error: string }>(
      `SELECT at, 'modelo ' || model AS "where", error FROM ai_model_calls WHERE ok = 0 AND at >= ${since} ORDER BY at DESC LIMIT 8`,
    ),
    db.getAllAsync<{ at: string; where: string; error: string }>(
      `SELECT at, 'herramienta ' || tool AS "where", error FROM ai_tool_calls WHERE ok = 0 AND at >= ${since} ORDER BY at DESC LIMIT 8`,
    ),
    db.getAllAsync<{ at: string; where: string; error: string }>(
      `SELECT started_at AS at, 'traza ' || channel AS "where", error FROM ai_traces WHERE outcome = 'error' AND error IS NOT NULL AND started_at >= ${since} ORDER BY started_at DESC LIMIT 8`,
    ),
    db.getAllAsync<{ id: number; user_text: string | null; final_text: string | null; rating_note: string | null }>(
      `SELECT id, user_text, final_text, rating_note FROM ai_traces WHERE rating = -1 AND started_at >= ${since} ORDER BY started_at DESC LIMIT 10`,
    ),
    db.getAllAsync<{ signal: string; n: number }>(
      `SELECT signal, COUNT(*) AS n FROM ai_traces WHERE signal IS NOT NULL AND started_at >= ${since} GROUP BY signal ORDER BY n DESC`,
    ),
    db.getAllAsync<{ id: number; signal: string; signal_detail: string | null; user_text: string | null; final_text: string | null }>(
      `SELECT id, signal, signal_detail, user_text, final_text FROM ai_traces WHERE signal IS NOT NULL AND started_at >= ${since} ORDER BY id DESC LIMIT 12`,
    ),
  ]);
  const ms = latencies.map((l) => l.ms);
  return {
    traces: traces?.n ?? 0,
    errors: traces?.errors ?? 0,
    abandoned: traces?.abandoned ?? 0,
    thumbsUp: traces?.up ?? 0,
    thumbsDown: traces?.down ?? 0,
    costUsd: calls?.cost ?? 0,
    tokensIn: calls?.tin ?? 0,
    tokensOut: calls?.tout ?? 0,
    modelCalls: calls?.n ?? 0,
    latencyP50: percentile(ms, 50),
    latencyP95: percentile(ms, 95),
    byChannel,
    byModel,
    byTool,
    byDay,
    recentErrors: [...errModel, ...errTool, ...errTrace].sort((a, b) => b.at.localeCompare(a.at)).slice(0, 10),
    recentDown: down,
    signals,
    recentSignals,
  };
}

/** Traza completa para depurar una respuesta mala. */
export async function getTraceDetail(db: SQLiteDatabase, id: number) {
  const [trace, models, tools] = await Promise.all([
    db.getFirstAsync<Record<string, unknown>>('SELECT * FROM ai_traces WHERE id = ?', id),
    db.getAllAsync<Record<string, unknown>>('SELECT * FROM ai_model_calls WHERE trace_id = ? ORDER BY id', id),
    db.getAllAsync<Record<string, unknown>>('SELECT * FROM ai_tool_calls WHERE trace_id = ? ORDER BY id', id),
  ]);
  return trace ? { trace, models, tools } : null;
}

/** Reloj en ms para medir latencias desde manejadores de eventos (no se usa durante el render). */
export const clock = () => Date.now();
