// Enrutamiento de modelos: la app elige el modelo según la tarea, no el usuario.
// El usuario solo elige un modo (ahorro / equilibrado / potente) en Ajustes.
//
// Precios por millón de tokens según la página oficial de OpenAI (nov 2026).

import type { SQLiteDatabase } from 'expo-sqlite';

import { getSetting, setSetting } from '@/db/repo';

import { estimateSpendUsd } from './openai';

export type AiTask = 'chat' | 'vision' | 'analysis';
export type AiMode = 'ahorro' | 'equilibrado' | 'potente';

export const PRICES: Record<string, { input: number; output: number }> = {
  'gpt-6-luna': { input: 0.1, output: 0.5 },
  'gpt-5.6-luna': { input: 0.2, output: 1.2 },
  'gpt-5.4-mini': { input: 0.75, output: 4.5 },
};

/** Qué modelo usa cada tarea en cada modo. */
export const MODES: Record<AiMode, { label: string; description: string; models: Record<AiTask, string> }> = {
  ahorro: {
    label: 'Ahorro',
    description: 'Todo con el modelo más barato. Ideal para registrar el día.',
    models: { chat: 'gpt-6-luna', vision: 'gpt-6-luna', analysis: 'gpt-6-luna' },
  },
  equilibrado: {
    label: 'Equilibrado',
    description: 'Barato para el día a día; uno mejor solo para análisis de la semana o el mes.',
    models: { chat: 'gpt-6-luna', vision: 'gpt-6-luna', analysis: 'gpt-5.6-luna' },
  },
  potente: {
    label: 'Potente',
    description: 'Mejores respuestas y fotos, cuesta varias veces más.',
    models: { chat: 'gpt-5.6-luna', vision: 'gpt-5.4-mini', analysis: 'gpt-5.4-mini' },
  },
};

export const DEFAULT_MODE: AiMode = 'ahorro';

export async function getMode(db: SQLiteDatabase): Promise<AiMode> {
  const v = await getSetting(db, 'ai_mode', DEFAULT_MODE);
  return v in MODES ? (v as AiMode) : DEFAULT_MODE;
}

export async function modelFor(db: SQLiteDatabase, task: AiTask): Promise<string> {
  return MODES[await getMode(db)].models[task];
}

/** Mensajes que piden pensar más (análisis, planes) van al modelo de análisis. */
export function taskForMessage(text: string): AiTask {
  return /semana|mes\b|an[aá]lisis|analiza|resumen|c[oó]mo voy|plan(ea|ifica)|estrategia|proyecci/i.test(text) ? 'analysis' : 'chat';
}

/** Suma el costo real de una llamada según el precio de ese modelo. */
export async function addSpend(db: SQLiteDatabase, model: string, usage: { input: number; output: number }) {
  const price = PRICES[model] ?? PRICES['gpt-5.4-mini']; // si no se conoce, se estima por lo alto
  const cost = (usage.input * price.input + usage.output * price.output) / 1_000_000;
  const prev = Number(await getSetting(db, 'ai_spent_usd', '0'));
  await setSetting(db, 'ai_spent_usd', String(prev + cost));
}

/** Gasto total estimado de IA en US$. */
export async function getSpentUsd(db: SQLiteDatabase): Promise<number> {
  return (
    Number(await getSetting(db, 'ai_spent_usd', '0')) +
    estimateSpendUsd(
      Number(await getSetting(db, 'ai_tokens_in', '0')),
      Number(await getSetting(db, 'ai_tokens_out', '0')),
      Number(await getSetting(db, 'ai_audio_seconds', '0')),
    )
  );
}
