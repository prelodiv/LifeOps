// Cliente mínimo de la Responses API de OpenAI (fetch puro, sin SDK).
// La clave vive en SecureStore (cifrada por Android), nunca en el código ni en GitHub.
// Riesgo aceptado para v1 personal: la clave está en el teléfono. Mitigación: proyecto propio
// en OpenAI con límite duro de gasto. Siguiente paso: moverla al servicio "AI Orchestrator".

import { File } from 'expo-file-system';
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

export type InputPart = { type: 'input_text'; text: string } | { type: 'input_image'; image_url: string; detail: 'auto' | 'low' | 'high' };

type InputItem =
  | { role: 'user'; content: string | InputPart[] }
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
  /** Herramientas que elige el router para este mensaje. null = todas. */
  tools?: string[] | null;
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
        tools: opts.tools ? TOOL_SCHEMAS.filter((t) => opts.tools!.includes(t.name)) : TOOL_SCHEMAS,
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

/** Contexto y vocabulario para la transcripción (español de Medellín, nombres de la app y jerga de plata). */
const TRANSCRIBE_PROMPT =
  'Dictado en español de Medellín, Colombia, para LiveOps, la app personal de Deivid. El asistente se llama Saiky. ' +
  'Palabras frecuentes: Saiky, LiveOps, El Sistema, marcador, agenda, rutina, pomodoro, gym, Smart Fit, ciclovía, ' +
  'Genshin, LoL, corrientazo, arepa, kumis, Bancolombia, Nequi, Rappi, Falabella, Daviplata, TRM, ' +
  'lucas, mil, un palo, quincena, cuota, deuda, kcal, calorías, proteína. ' +
  'Horas como "a las 4:30", "5 y media". Montos como "18 mil", "200 lucas", "un palo".';

/**
 * Modelos de transcripción en orden de preferencia. Si OpenAI responde que un modelo no existe
 * o no está disponible para la cuenta, se prueba el siguiente y se recuerda el que funcionó.
 */
const TRANSCRIBE_MODELS = ['gpt-transcribe', 'gpt-4o-mini-transcribe', 'whisper-1'];
let workingTranscribeModel: string | null = null;

/** Modelo con el que se transcribió la última vez (para mostrarlo en Ajustes / diagnóstico). */
export const getTranscribeModel = () => workingTranscribeModel;

/** Sube la nota de voz y devuelve el texto. El audio no se guarda en ningún lado después. */
export async function transcribe(uri: string): Promise<string> {
  const key = await getApiKey();
  if (!key) throw new AiError('Falta tu clave de OpenAI. Ponla en Ajustes → Asistente.');

  const candidates = workingTranscribeModel ? [workingTranscribeModel] : TRANSCRIBE_MODELS;
  let lastError = '';
  // En Android el fetch de RN necesita el esquema file:// para leer el archivo local (arreglo del 27 nov).
  const fileUri = uri.startsWith('file://') || uri.startsWith('content://') ? uri : `file://${uri}`;
  for (const model of candidates) {
    const form = new FormData();
    // El fetch de Expo (SDK 58) no acepta el patrón viejo de RN { uri, name, type }:
    // falla con "Unsupported FormDataPart implementation". El File de expo-file-system sí (tiene bytes()).
    form.append('file', new File(fileUri) as unknown as Blob);
    form.append('model', model);
    form.append('language', 'es');
    // El "prompt" le da al modelo el vocabulario y el acento: sin esto inventa nombres propios y jerga.
    form.append('prompt', TRANSCRIBE_PROMPT);

    let res: Response;
    try {
      res = await fetch(TRANSCRIBE_ENDPOINT, { method: 'POST', headers: { Authorization: `Bearer ${key}` }, body: form });
    } catch (e) {
      // Mostrar el motivo real: "Network request failed" suele ser el archivo de audio, no el internet.
      throw new AiError(`No se pudo enviar la nota de voz a OpenAI (${e instanceof Error ? e.message : String(e)}).`);
    }
    const json = await res.json().catch(() => null);
    if (res.ok) {
      workingTranscribeModel = model;
      return String(json?.text ?? '').trim();
    }
    if (res.status === 401) throw new AiError('La clave de OpenAI no es válida.');
    if (res.status === 429) throw new AiError('Límite de OpenAI alcanzado (gasto o velocidad).');
    const code = String(json?.error?.code ?? '');
    const message = String(json?.error?.message ?? res.status);
    lastError = `${model}: ${message}`;
    // Modelo inexistente o sin acceso → probar el siguiente. Cualquier otro error (audio dañado...) se reporta ya.
    const modelProblem = res.status === 404 || res.status === 403 || code === 'model_not_found' || /model/i.test(message);
    if (!modelProblem) break;
    if (workingTranscribeModel) {
      workingTranscribeModel = null; // el que funcionaba dejó de existir: la próxima vez se prueban todos
    }
  }
  throw new AiError(`No se pudo transcribir. OpenAI dijo: ${lastError}`);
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

export interface MealEstimate {
  descripcion: string;
  calorias: number;
  items: { nombre: string; porcion: string; kcal: number }[];
  supuestos: string;
  confianza: 'alta' | 'media' | 'baja';
}

/** Structured Outputs: el modelo está obligado a devolver exactamente esta forma (sin regex ni JSON roto). */
const MEAL_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['descripcion', 'calorias', 'items', 'supuestos', 'confianza'],
  properties: {
    descripcion: { type: 'string', description: 'Resumen corto del plato en español.' },
    calorias: { type: 'integer', description: 'Total de kcal de lo que se comió (no del plato servido si comió menos).' },
    items: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['nombre', 'porcion', 'kcal'],
        properties: { nombre: { type: 'string' }, porcion: { type: 'string' }, kcal: { type: 'integer' } },
      },
    },
    supuestos: { type: 'string', description: 'Qué se supuso (aceite, tamaño de porción...). Vacío si nada.' },
    confianza: { type: 'string', enum: ['alta', 'media', 'baja'] },
  },
} as const;

const MEAL_INSTRUCTIONS = [
  'Eres nutricionista en Colombia y estimas calorías de comidas reales (porciones caseras colombianas).',
  'REGLA PRINCIPAL: el contexto que escribe el usuario manda sobre lo que se ve en la foto.',
  '- Si corrige algo ("eso es pollo, no cerdo", "son 2 huevos"), créele.',
  '- Si dice cuánto comió ("me comí la mitad", "sin el arroz", "repetí"), calcula SOLO lo que comió.',
  '- Si menciona algo que no se ve (aceite, mantequilla, salsas, gaseosa, azúcar en el jugo, cómo se preparó), súmalo.',
  '- Si no hay foto, estima solo con el texto.',
  'Desglosa por alimento con su porción estimada en gramos o medidas caseras. Sé realista, no optimista: la comida frita y de calle lleva aceite.',
  'Pon en "supuestos" lo que tuviste que suponer, y la confianza según qué tan claro está.',
].join('\n');

/** Estima qué se comió y sus calorías con foto, con texto o con ambos. Devuelve null si no se pudo. */
export async function estimateMeal(
  model: string,
  input: { photoB64: string | null; description: string; context: string; mealType: string | null },
): Promise<{ result: MealEstimate | null; usage: ModelTurn['usage'] }> {
  const key = await getApiKey();
  if (!key) throw new AiError('Falta tu clave de OpenAI. Ponla en Ajustes → Asistente.');
  const userText = [
    input.mealType ? `Comida: ${input.mealType}.` : null,
    input.description.trim() ? `Qué comí: ${input.description.trim()}` : null,
    input.context.trim() ? `Contexto (manda sobre la foto): ${input.context.trim()}` : null,
    input.photoB64 ? null : 'No hay foto: estima solo con el texto.',
  ]
    .filter(Boolean)
    .join('\n');
  const content: unknown[] = [{ type: 'input_text', text: userText || 'Estima este plato.' }];
  if (input.photoB64) content.push({ type: 'input_image', image_url: `data:image/jpeg;base64,${input.photoB64}`, detail: 'auto' });

  const res = await fetch(ENDPOINT, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
    body: JSON.stringify({
      model,
      instructions: MEAL_INSTRUCTIONS,
      input: [{ role: 'user', content }],
      text: { format: { type: 'json_schema', name: 'estimacion_comida', schema: MEAL_SCHEMA, strict: true } },
    }),
  }).catch(() => {
    throw new AiError('No hay conexión con OpenAI. Revisa el internet.');
  });
  const json = await res.json().catch(() => null);
  if (!res.ok) throw new AiError(res.status === 401 ? 'La clave de OpenAI no es válida.' : `OpenAI respondió con error (${json?.error?.code ?? res.status}).`);
  const usage = { input: json?.usage?.input_tokens ?? 0, output: json?.usage?.output_tokens ?? 0 };
  const text: string = (json?.output ?? [])
    .filter((o: { type: string }) => o.type === 'message')
    .flatMap((o: { content?: { type: string; text?: string }[] }) => o.content ?? [])
    .map((c: { text?: string }) => c.text ?? '')
    .join('');
  try {
    const parsed = JSON.parse(text) as MealEstimate;
    const kcal = Math.round(Number(parsed.calorias));
    if (!Number.isFinite(kcal) || kcal < 0) return { result: null, usage };
    return { result: { ...parsed, calorias: kcal }, usage };
  } catch {
    return { result: null, usage };
  }
}

// ─── Informe de Smart Fit (bioimpedancia) ────────────────────────────────────

export interface BodyReport {
  fecha: string | null;
  peso_kg: number | null;
  grasa_pct: number | null;
  grasa_kg: number | null;
  masa_libre_grasa_kg: number | null;
  musculo_esqueletico_kg: number | null;
  agua_l: number | null;
  imc: number | null;
  grasa_visceral: number | null;
  metabolismo_basal_kcal: number | null;
  edad_metabolica: number | null;
  observaciones: string;
  es_informe_corporal: boolean;
}

const nullableNumber = (description: string) => ({ type: ['number', 'null'], description });

const BODY_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: [
    'fecha',
    'peso_kg',
    'grasa_pct',
    'grasa_kg',
    'masa_libre_grasa_kg',
    'musculo_esqueletico_kg',
    'agua_l',
    'imc',
    'grasa_visceral',
    'metabolismo_basal_kcal',
    'edad_metabolica',
    'observaciones',
    'es_informe_corporal',
  ],
  properties: {
    fecha: { type: ['string', 'null'], description: 'Fecha de la medición en YYYY-MM-DD, o null si no aparece.' },
    peso_kg: nullableNumber('Peso en kg.'),
    grasa_pct: nullableNumber('Porcentaje de grasa corporal (PGC).'),
    grasa_kg: nullableNumber('Masa grasa en kg.'),
    masa_libre_grasa_kg: nullableNumber('Masa libre de grasa / masa magra en kg.'),
    musculo_esqueletico_kg: nullableNumber('Masa muscular esquelética en kg.'),
    agua_l: nullableNumber('Agua corporal total en litros.'),
    imc: nullableNumber('Índice de masa corporal.'),
    grasa_visceral: nullableNumber('Nivel o área de grasa visceral, tal como sale.'),
    metabolismo_basal_kcal: nullableNumber('Tasa metabólica basal en kcal.'),
    edad_metabolica: nullableNumber('Edad metabólica en años.'),
    observaciones: { type: 'string', description: 'Lo más útil del informe en 1–3 frases en español (recomendaciones, segmentos, etc.). Vacío si nada.' },
    es_informe_corporal: { type: 'boolean', description: 'false si el archivo NO es un informe de composición corporal.' },
  },
} as const;

const BODY_INSTRUCTIONS = [
  'Lees informes de bioimpedancia (Smart Fit, InBody, Tanita) y extraes los valores EXACTOS que aparecen.',
  '- Copia los números tal cual, con sus decimales. No calcules ni inventes: si un valor no aparece, null.',
  '- Si el informe trae historial de varias fechas, usa SOLO la medición más reciente.',
  '- Las fechas pueden venir como DD/MM/AAAA: conviértelas a YYYY-MM-DD.',
].join('\n');

/** Lee un PDF o una foto del informe de Smart Fit y devuelve las medidas. */
export async function extractBodyReport(
  model: string,
  file: { base64: string; mime: string; name: string },
): Promise<{ result: BodyReport | null; usage: ModelTurn['usage'] }> {
  const key = await getApiKey();
  if (!key) throw new AiError('Falta tu clave de OpenAI. Ponla en Ajustes → Asistente.');
  const isPdf = file.mime === 'application/pdf' || /\.pdf$/i.test(file.name);
  const content: unknown[] = [
    { type: 'input_text', text: 'Extrae las medidas de este informe de composición corporal.' },
    isPdf
      ? { type: 'input_file', filename: file.name || 'informe.pdf', file_data: `data:application/pdf;base64,${file.base64}` }
      : { type: 'input_image', image_url: `data:${file.mime || 'image/jpeg'};base64,${file.base64}`, detail: 'high' },
  ];
  const res = await fetch(ENDPOINT, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
    body: JSON.stringify({
      model,
      instructions: BODY_INSTRUCTIONS,
      input: [{ role: 'user', content }],
      text: { format: { type: 'json_schema', name: 'informe_corporal', schema: BODY_SCHEMA, strict: true } },
    }),
  }).catch(() => {
    throw new AiError('No hay conexión con OpenAI. Revisa el internet.');
  });
  const json = await res.json().catch(() => null);
  if (!res.ok) {
    const detail = json?.error?.message ? `: ${String(json.error.message).slice(0, 160)}` : '';
    throw new AiError(res.status === 401 ? 'La clave de OpenAI no es válida.' : `OpenAI respondió con error (${json?.error?.code ?? res.status})${detail}`);
  }
  const usage = { input: json?.usage?.input_tokens ?? 0, output: json?.usage?.output_tokens ?? 0 };
  const text: string = (json?.output ?? [])
    .filter((o: { type: string }) => o.type === 'message')
    .flatMap((o: { content?: { type: string; text?: string }[] }) => o.content ?? [])
    .map((c: { text?: string }) => c.text ?? '')
    .join('');
  try {
    return { result: JSON.parse(text) as BodyReport, usage };
  } catch {
    return { result: null, usage };
  }
}
