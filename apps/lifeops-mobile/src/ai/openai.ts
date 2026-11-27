// Cliente mínimo de la Responses API de OpenAI (fetch puro, sin SDK).
// La clave vive en SecureStore (cifrada por Android), nunca en el código ni en GitHub.
// Riesgo aceptado para v1 personal: la clave está en el teléfono. Mitigación: proyecto propio
// en OpenAI con límite duro de gasto. Siguiente paso: moverla al servicio "AI Orchestrator".

import * as SecureStore from 'expo-secure-store';

import { TOOLS } from './tools';

const KEY_NAME = 'openai_api_key';
const ENDPOINT = 'https://api.openai.com/v1/responses';
export const DEFAULT_MODEL = 'gpt-6-luna';
// Precio por millón de tokens según la página oficial (nov 2026). Solo para estimar el gasto.
export const PRICE_PER_MTOK = { input: 0.1, output: 0.5 };

export const getApiKey = () => SecureStore.getItemAsync(KEY_NAME);
export const setApiKey = (key: string) =>
  key.trim() ? SecureStore.setItemAsync(KEY_NAME, key.trim()) : SecureStore.deleteItemAsync(KEY_NAME);

export interface FunctionCall {
  call_id: string;
  name: string;
  arguments: string;
}

export interface ModelTurn {
  responseId: string;
  text: string;
  calls: FunctionCall[];
  usage: { input: number; output: number };
}

type InputItem =
  | { role: 'user'; content: string }
  | { type: 'function_call_output'; call_id: string; output: string };

const TOOL_SCHEMAS = TOOLS.map((t) => ({
  type: 'function' as const,
  name: t.name,
  description: t.description,
  parameters: t.parameters,
  strict: false,
}));

export class AiError extends Error {}

/** Una vuelta con el modelo. Encadena la conversación con previous_response_id. */
export async function callModel(opts: {
  model: string;
  instructions: string;
  input: InputItem[];
  previousResponseId: string | null;
}): Promise<ModelTurn> {
  const key = await getApiKey();
  if (!key) throw new AiError('Falta tu clave de OpenAI. Ponla en Ajustes → Asistente.');

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 60_000);
  let res: Response;
  try {
    res = await fetch(ENDPOINT, {
      method: 'POST',
      signal: controller.signal,
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
      body: JSON.stringify({
        model: opts.model,
        instructions: opts.instructions, // se reenvía siempre: no se hereda con previous_response_id
        input: opts.input,
        tools: TOOL_SCHEMAS,
        previous_response_id: opts.previousResponseId ?? undefined,
      }),
    });
  } catch {
    throw new AiError('No hay conexión con OpenAI. Revisa el internet.');
  } finally {
    clearTimeout(timeout);
  }

  const json = await res.json().catch(() => null);
  if (!res.ok) {
    const code = json?.error?.code ?? res.status;
    if (res.status === 401) throw new AiError('La clave de OpenAI no es válida.');
    if (res.status === 429) throw new AiError('Límite de OpenAI alcanzado (gasto o velocidad). Revisa tu límite en el panel.');
    throw new AiError(`OpenAI respondió con error (${code}).`);
  }

  const output: { type: string; call_id?: string; name?: string; arguments?: string; content?: { type: string; text?: string }[] }[] =
    json.output ?? [];
  const text = output
    .filter((o) => o.type === 'message')
    .flatMap((o) => o.content ?? [])
    .filter((c) => c.type === 'output_text')
    .map((c) => c.text ?? '')
    .join('\n')
    .trim();
  const calls = output
    .filter((o) => o.type === 'function_call')
    .map((o) => ({ call_id: o.call_id!, name: o.name!, arguments: o.arguments ?? '{}' }));

  return {
    responseId: json.id,
    text,
    calls,
    usage: { input: json.usage?.input_tokens ?? 0, output: json.usage?.output_tokens ?? 0 },
  };
}

// ─── Presupuesto ─────────────────────────────────────────────────────────────

export const DEFAULT_BUDGET_USD = 5;
export const TRANSCRIBE_USD_PER_MIN = 0.0045; // gpt-transcribe, página oficial nov 2026

/** Gasto estimado acumulado: tokens del chat + minutos de audio. */
export function estimateSpendUsd(tokensIn: number, tokensOut: number, audioSeconds: number): number {
  return (
    (tokensIn * PRICE_PER_MTOK.input + tokensOut * PRICE_PER_MTOK.output) / 1_000_000 +
    (audioSeconds / 60) * TRANSCRIBE_USD_PER_MIN
  );
}

// ─── Voz a texto ─────────────────────────────────────────────────────────────

const TRANSCRIBE_ENDPOINT = 'https://api.openai.com/v1/audio/transcriptions';

/** Sube la nota de voz y devuelve el texto. El audio no se guarda en ningún lado después. */
export async function transcribe(uri: string): Promise<string> {
  const key = await getApiKey();
  if (!key) throw new AiError('Falta tu clave de OpenAI. Ponla en Ajustes → Asistente.');

  const form = new FormData();
  // Patrón de React Native para adjuntar un archivo local en multipart/form-data.
  // En Android el fetch de RN necesita el esquema file:// para leer el archivo local.
  const fileUri = uri.startsWith('file://') || uri.startsWith('content://') ? uri : `file://${uri}`;
  form.append('file', { uri: fileUri, name: 'nota.m4a', type: 'audio/m4a' } as unknown as Blob);
  form.append('model', 'gpt-transcribe');
  form.append('language', 'es');

  let res: Response;
  try {
    res = await fetch(TRANSCRIBE_ENDPOINT, { method: 'POST', headers: { Authorization: `Bearer ${key}` }, body: form });
  } catch (e) {
    // Mostrar el motivo real: "Network request failed" suele ser el archivo de audio, no el internet.
    throw new AiError(`No se pudo enviar la nota de voz a OpenAI (${e instanceof Error ? e.message : String(e)}).`);
  }
  const json = await res.json().catch(() => null);
  if (!res.ok) {
    if (res.status === 401) throw new AiError('La clave de OpenAI no es válida.');
    if (res.status === 429) throw new AiError('Límite de OpenAI alcanzado (gasto o velocidad).');
    throw new AiError(`No se pudo transcribir (${res.status}: ${json?.error?.message ?? json?.error?.code ?? 'sin detalle'}).`);
  }
  return String(json?.text ?? '').trim();
}

// ─── Utilidades ──────────────────────────────────────────────────────────────

/** Llamada mínima para comprobar que la clave funciona. Cuesta una fracción de centavo. */
export async function testConnection(model: string): Promise<{ ok: boolean; message: string; usage?: ModelTurn['usage'] }> {
  try {
    const turn = await callModel({
      model,
      instructions: 'Responde solo con la palabra: listo',
      input: [{ role: 'user', content: '¿Estás ahí?' }],
      previousResponseId: null,
    });
    return { ok: true, message: `Conectado con ${model}. Respuesta: "${turn.text || 'listo'}"`, usage: turn.usage };
  } catch (e) {
    return { ok: false, message: e instanceof Error ? e.message : String(e) };
  }
}

/** Estima comida y calorías desde una foto (detalle bajo = barato). Devuelve null si no se pudo leer. */
export async function estimateMealFromPhoto(
  model: string,
  base64Jpeg: string,
  hint: string,
): Promise<{ result: { descripcion: string; calorias: number } | null; usage: ModelTurn['usage'] }> {
  const key = await getApiKey();
  if (!key) throw new AiError('Falta tu clave de OpenAI. Ponla en Ajustes → Asistente.');
  const res = await fetch(ENDPOINT, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
    body: JSON.stringify({
      model,
      instructions:
        'Eres nutricionista en Colombia. Mira la foto y estima qué hay y las calorías totales del plato completo. ' +
        'Responde SOLO un JSON: {"descripcion": "texto corto en español", "calorias": entero}.',
      input: [
        {
          role: 'user',
          content: [
            { type: 'input_text', text: hint ? `Contexto del usuario: ${hint}` : 'Estima este plato.' },
            { type: 'input_image', image_url: `data:image/jpeg;base64,${base64Jpeg}`, detail: 'low' },
          ],
        },
      ],
    }),
  }).catch(() => {
    throw new AiError('No hay conexión con OpenAI. Revisa el internet.');
  });
  const json = await res.json().catch(() => null);
  if (!res.ok) throw new AiError(res.status === 401 ? 'La clave de OpenAI no es válida.' : `OpenAI respondió con error (${res.status}).`);
  const usage = { input: json?.usage?.input_tokens ?? 0, output: json?.usage?.output_tokens ?? 0 };
  const text: string = (json?.output ?? [])
    .filter((o: { type: string }) => o.type === 'message')
    .flatMap((o: { content?: { type: string; text?: string }[] }) => o.content ?? [])
    .map((c: { text?: string }) => c.text ?? '')
    .join('');
  const match = text.match(/\{[\s\S]*\}/);
  try {
    const parsed = match ? JSON.parse(match[0]) : null;
    const kcal = Math.round(Number(parsed?.calorias));
    return { result: parsed && Number.isFinite(kcal) ? { descripcion: String(parsed.descripcion ?? ''), calorias: kcal } : null, usage };
  } catch {
    return { result: null, usage };
  }
}
