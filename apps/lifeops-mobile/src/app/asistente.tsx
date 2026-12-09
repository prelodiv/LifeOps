import Ionicons from '@expo/vector-icons/Ionicons';
import { resumeWake } from '../../modules/notification-listener';
import { router, useLocalSearchParams } from 'expo-router';
import * as ImagePicker from 'expo-image-picker';
import * as Speech from 'expo-speech';
import { AudioModule, RecordingPresets, setAudioModeAsync, useAudioRecorder, useAudioRecorderState } from 'expo-audio';
import { useSQLiteContext, type SQLiteDatabase } from 'expo-sqlite';
import { useEffect, useRef, useState } from 'react';
import { Alert, Image, KeyboardAvoidingView, Pressable, ScrollView, StyleSheet, Text, TextInput, View, type ScrollViewInstance } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { buildInstructions } from '@/ai/instructions';
import { memoryBlock } from '@/ai/memory';
import { AUTO_APPLY, routeTags, TOOL_TAGS, toolsForTags, type ToolTag } from '@/ai/router';
import { countAction, saveReview } from '@/ai/feedback-cadence';
import { detectCorrection, detectImplicitFeedback } from '@/ai/implicit-feedback';
import { parseQuickCommand } from '@/ai/quick-commands';
import { addSpend, getSpentUsd, modelFor, taskForMessage, type AiTask } from '@/ai/models';
import {
  AiError,
  callModel,
  DEFAULT_BUDGET_USD,
  getApiKey,
  getTranscribeModel,
  testConnection,
  transcribe,
  type FunctionCall,
  type ModelTurn,
} from '@/ai/openai';
import { clock, endTrace, rateTrace, recordModelCall, recordToolCall, setTraceText, startTrace, timed } from '@/ai/telemetry';
import { executeTool, TOOL_BY_NAME, TOOLS } from '@/ai/tools';
import { addMarker, getSetting, setSetting, toDateKey } from '@/db/repo';
import { markerLabel } from '@/domain/markers';
import { emitDataChanged } from '@/notifications/bus';
import { SlashHeader } from '@/ui/components';
import { QuickFeedbackCard, ReviewCard } from '@/ui/feedback-cards';
import { useLoader } from '@/ui/use-loader';
import { C, glow, GRADIENT, SKEW, T, UNSKEW } from '@/ui/theme';

type Msg =
  | { id: number; role: 'user'; text: string; photo?: string }
  | { id: number; role: 'assistant'; text: string; traceId: number | null; rating?: 1 | -1 }
  | { id: number; role: 'action'; text: string; ok: boolean }
  | { id: number; role: 'error'; text: string };

/** Omit que respeta cada variante de la unión (Omit normal la aplana). */
type NewMsg = Msg extends infer M ? (M extends Msg ? Omit<M, 'id'> : never) : never;

interface Pending {
  responseId: string;
  step: number;
  calls: { call: FunctionCall; args: Record<string, unknown>; writes: boolean; summary: string }[];
}

const MAX_STEPS = 6;

const KEY_UI = {
  none: { text: 'Sin clave de OpenAI: el chat no puede responder', color: '#FFB547' },
  untested: { text: 'Clave guardada · todavía sin probar', color: '#9C98CC' },
  ok: { text: 'Conectado a OpenAI ✓', color: '#3DB4FF' },
  error: { text: 'La clave no funcionó: revísala en Ajustes', color: '#E048FF' },
} as const;

/** Estado de la conexión con OpenAI: se muestra arriba del chat para que siempre se sepa si funciona. */
async function loadKeyStatus(db: SQLiteDatabase): Promise<'none' | 'untested' | 'ok' | 'error'> {
  if (!(await getApiKey())) return 'none';
  const last = await getSetting(db, 'ai_key_status', 'untested');
  return last === 'ok' || last === 'error' ? last : 'untested';
}

async function loadSpend(db: SQLiteDatabase) {
  const used = await getSpentUsd(db);
  const budget = Number(await getSetting(db, 'ai_budget_usd', String(DEFAULT_BUDGET_USD))) || DEFAULT_BUDGET_USD;
  return { used, budget };
}
let nextId = 1;

function parseArgs(raw: string): Record<string, unknown> {
  try {
    const v = JSON.parse(raw);
    return v && typeof v === 'object' ? v : {};
  } catch {
    return {};
  }
}

/**
 * Grabación pensada para dictado, no para música: mono, 16 kHz y la fuente de Android
 * "voice_recognition" (sin el procesamiento que distorsiona la voz). Archivos más livianos
 * y mejor transcripción que el preset HIGH_QUALITY (estéreo 44 kHz).
 */
const VOICE_PRESET = {
  ...RecordingPresets.HIGH_QUALITY,
  sampleRate: 16000,
  numberOfChannels: 1,
  bitRate: 64000,
  isMeteringEnabled: true,
  android: { ...RecordingPresets.HIGH_QUALITY.android, audioSource: 'voice_recognition' as const },
};

export default function AsistenteScreen() {
  const db = useSQLiteContext();
  const { tema, voz, t: vozToken, pregunta, semana, diario, enviar } = useLocalSearchParams<{
    tema?: string;
    voz?: string;
    t?: string;
    pregunta?: string;
    semana?: string;
    diario?: string;
    enviar?: string;
  }>();
  // Resumen del día: el relato es largo, se aguantan pausas más largas y hasta 3 minutos.
  const journalMode = useRef(false);
  // Modo voz: se abrió desde el botón del panel rápido. Escucha, corta solo al quedarse callado y envía.
  const voiceMode = useRef(false);
  const heardVoice = useRef(false);
  const lastLoudAt = useRef(0);
  // send() se declara más abajo; el modo voz lo llama a través de esta referencia.
  const sendRef = useRef<(spoken?: string) => void>(() => undefined);
  // Si le hablaste, te contesta hablando (hasta que vuelvas a escribir).
  const talkBack = useRef(false);
  // Voz elegida en Ajustes (identificador del motor de voz del teléfono); vacío = la de siempre.
  const voiceRef = useRef('');
  useEffect(() => {
    void getSetting(db, 'saiky_voz', '').then((v) => {
      voiceRef.current = v;
    });
  }, [db]);
  const say = (reply: string) => {
    if (!talkBack.current) return;
    const clean = reply.replace(/[*_#`>]/g, '').replace(/\p{Extended_Pictographic}/gu, '').slice(0, 900);
    Speech.stop();
    Speech.speak(clean, {
      language: voiceRef.current ? undefined : 'es-US',
      voice: voiceRef.current || undefined,
      rate: 1.05,
      // Terminó de contestar: el modo escucha vuelve a oír de una.
      onDone: () => resumeWake(),
    });
  };
  const health = tema === 'salud';
  const scroll = useRef<ScrollViewInstance>(null);
  const [messages, setMessages] = useState<Msg[]>([]);
  const [text, setText] = useState(pregunta ?? '');
  // Foto adjunta al próximo mensaje (plato, captura de Honor Health, recibo, póster...).
  const [photo, setPhoto] = useState<{ uri: string; b64: string; mime: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [pending, setPending] = useState<Pending | null>(null);
  const previousId = useRef<string | null>(null);
  // Traza de observabilidad del mensaje en curso (ver src/ai/telemetry.ts).
  const traceId = useRef<number | null>(null);
  // Feedback con cadencia: rápido cada 3–4 acciones, revisión cada 7–8 (src/ai/feedback-cadence.ts).
  const [ask, setAsk] = useState<{ kind: 'quick' | 'review'; traceId: number | null } | null>(null);

  // Si la revisión tocó en otra pantalla (ej. comida), se muestra al abrir el chat.
  useEffect(() => {
    void getSetting(db, 'saiky_review_pending', '0').then((v) => {
      if (v === '1') setAsk({ kind: 'review', traceId: null });
    });
  }, [db]);
  const recorder = useAudioRecorder(VOICE_PRESET);
  const recState = useAudioRecorderState(recorder);
  const [transcribing, setTranscribing] = useState(false);

  // Gasto estimado de IA (se recarga al entrar y después de cada llamada).
  const { data: spendData, reload: refreshSpend } = useLoader(loadSpend);
  const spend = spendData ?? { used: 0, budget: DEFAULT_BUDGET_USD };
  const { data: keyStatus, reload: reloadKey } = useLoader(loadKeyStatus);
  const [testingKey, setTestingKey] = useState(false);

  const push = (m: NewMsg) => {
    setMessages((prev) => [...prev, { ...m, id: nextId++ } as Msg]);
    setTimeout(() => scroll.current?.scrollToEnd({ animated: true }), 80);
  };

  const markKey = async (status: 'ok' | 'error') => {
    await setSetting(db, 'ai_key_status', status);
    await reloadKey();
  };

  const testKey = async () => {
    setTestingKey(true);
    const m = await modelFor(db, 'chat');
    const r = await testConnection(m);
    if (r.usage) await addSpend(db, m, r.usage);
    await markKey(r.ok ? 'ok' : 'error');
    setTestingKey(false);
    if (!r.ok) push({ role: 'error', text: r.message });
  };

  /** Tope local: además del límite duro en OpenAI, la app no llama si ya se pasó del presupuesto. */
  const checkBudget = async () => {
    const { used, budget } = await loadSpend(db);
    if (used >= budget) throw new AiError(`Llegaste al tope de US$${budget}. Súbelo en Ajustes → Asistente si quieres seguir.`);
  };

  const toggleMic = async () => {
    if (recState.isRecording) {
      const seconds = Math.ceil((recState.durationMillis ?? 0) / 1000);
      setTranscribing(true);
      const voiceTrace = await startTrace(db, 'voz', null);
      const t0 = clock();
      try {
        await recorder.stop();
        const uri = recorder.uri;
        if (!uri) throw new AiError('La grabación no dejó archivo de audio. Intenta de nuevo.');
        if ((recState.durationMillis ?? 0) < 800) {
          throw new AiError('La grabación fue muy corta. Toca el micrófono, habla y toca de nuevo para terminar.');
        }
        await checkBudget();
        const said = await transcribe(uri);
        await recordModelCall(db, voiceTrace, {
          step: 0,
          model: getTranscribeModel() ?? 'gpt-transcribe',
          audioSeconds: seconds,
          latencyMs: clock() - t0,
          ok: true,
        });
        await endTrace(db, voiceTrace, said ? 'ok' : 'error', { finalText: said || null, error: said ? null : 'Transcripción vacía' });
        await setSetting(db, 'ai_audio_seconds', String(Number(await getSetting(db, 'ai_audio_seconds', '0')) + seconds));
        await refreshSpend();
        // Asistente de verdad: lo que dices se envía de una (si había algo escrito, va junto).
        if (said) {
          voiceMode.current = false;
          const journal = journalMode.current;
          journalMode.current = false;
          const typed = text.trim();
          setText('');
          const full = typed ? `${typed} ${said}` : said;
          sendRef.current(journal ? `Resumen de mi día: ${full}` : full);
        }
      } catch (e) {
        const msg = e instanceof AiError ? e.message : `No se pudo transcribir: ${String(e)}`;
        await recordModelCall(db, voiceTrace, { step: 0, model: getTranscribeModel() ?? 'transcripción', audioSeconds: seconds, latencyMs: clock() - t0, ok: false, error: msg });
        await endTrace(db, voiceTrace, 'error', { error: msg });
        push({ role: 'error', text: msg });
      } finally {
        setTranscribing(false);
      }
      return;
    }
    try {
      const perm = await AudioModule.requestRecordingPermissionsAsync();
      if (!perm.granted) return Alert.alert('Sin micrófono', 'Dale permiso de micrófono a LiveOps en Ajustes de Android.');
      await setAudioModeAsync({ playsInSilentMode: true, allowsRecording: true });
      Speech.stop();
      await recorder.prepareToRecordAsync();
      recorder.record();
      // Corte automático también con el micrófono del chat: te callas y envía.
      voiceMode.current = true;
      heardVoice.current = false;
      lastLoudAt.current = clock();
      heardVoice.current = false;
      lastLoudAt.current = clock();
    } catch (e) {
      push({ role: 'error', text: `No se pudo grabar: ${e instanceof Error ? e.message : String(e)}` });
    }
  };

  // Desde la notificación de las 9 p. m.: Saiky pregunta en voz alta y queda escuchando el relato del día.
  useEffect(() => {
    if (diario !== '1') return;
    talkBack.current = true;
    journalMode.current = true;
    setTimeout(
      () =>
        push({
          role: 'assistant',
          traceId: null,
          text: '¿Qué hiciste hoy? Cuéntamelo todo de corrido, desde que te levantaste. Yo reviso qué ya estaba y lleno lo que falta.',
        }),
      0,
    );
    Speech.speak('¿Qué hiciste hoy? Cuéntamelo todo, desde que te levantaste.', {
      language: voiceRef.current ? undefined : 'es-US',
      voice: voiceRef.current || undefined,
      onDone: () => {
        voiceMode.current = true;
        void toggleMic();
      },
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [diario]);

  // Botones que ya traen la pregunta (ej. coach de dieta): se envía sola.
  useEffect(() => {
    if (enviar !== '1' || !pregunta) return;
    const id = setTimeout(() => {
      setText('');
      sendRef.current(pregunta);
    }, 400);
    return () => clearTimeout(id);
  }, [enviar, pregunta]);

  // Desde la notificación del domingo: pide el análisis de la semana y lo lee en voz alta.
  useEffect(() => {
    if (semana !== '1') return;
    talkBack.current = true;
    const id = setTimeout(() => sendRef.current('Hazme el análisis de mi semana'), 400);
    return () => clearTimeout(id);
  }, [semana]);

  // Botón del panel rápido: cada toque trae un t nuevo y arranca a escuchar.
  useEffect(() => {
    if (voz !== '1' || recState.isRecording || transcribing) return;
    voiceMode.current = true;
    const id = setTimeout(() => void toggleMic(), 250);
    return () => clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [voz, vozToken]);

  // Corte automático en modo voz: después de oír la voz, 1,8 s de silencio terminan la grabación (máximo 60 s).
  useEffect(() => {
    if (!voiceMode.current || !recState.isRecording) return;
    const now = clock();
    const level = recState.metering ?? -160;
    if (level > -38) {
      heardVoice.current = true;
      lastLoudAt.current = now;
    }
    const elapsed = recState.durationMillis ?? 0;
    const silence = journalMode.current ? 4000 : 1800;
    const maxMs = journalMode.current ? 180_000 : 60_000;
    if ((heardVoice.current && now - lastLoudAt.current > silence) || elapsed > maxMs) {
      voiceMode.current = voiceMode.current && heardVoice.current; // sin voz no se envía nada
      setTimeout(() => void toggleMic(), 0);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [recState.metering, recState.durationMillis, recState.isRecording]);

  /** Power up / Power down opcional. El feedback implícito (repetición, frustración, corrección) se detecta solo. */
  const rate = (msgId: number, trace: number, rating: 1 | -1 | null) => {
    setMessages((prev) => prev.map((x) => (x.id === msgId && x.role === 'assistant' ? { ...x, rating: rating ?? undefined } : x)));
    void rateTrace(db, trace, rating);
  };

  // Modelo de la conversación actual: se elige por el primer mensaje (chat normal o análisis).
  const currentTask = useRef<AiTask>('chat');
  const currentModel = useRef<string | null>(null);

  const trackUsage = async (u: ModelTurn['usage']) => {
    if (currentModel.current) await addSpend(db, currentModel.current, u);
  };

  const model = async () => {
    currentModel.current = await modelFor(db, currentTask.current);
    return currentModel.current;
  };

  /** Llama al modelo midiendo latencia, tokens y errores dentro de la traza actual. */
  // Orquestador (src/ai/router.ts): grupos de herramientas de esta conversación. null = todas.
  const convTags = useRef<Set<ToolTag> | null | undefined>(undefined);
  const activeTools = (): string[] | null => {
    if (convTags.current == null) return null;
    const allowed = new Set(toolsForTags(convTags.current) ?? []);
    // Herramientas sin etiqueta (nuevas) van siempre: mejor de más que dejar a Saiky sin manos.
    return TOOLS.filter((t) => !TOOL_TAGS[t.name] || allowed.has(t.name)).map((t) => t.name);
  };
  const routeMessage = async (t: string, hasPhoto: boolean) => {
    const tags = routeTags(t, hasPhoto);
    if (tags == null || convTags.current === null) convTags.current = null;
    else convTags.current = new Set([...(convTags.current ?? []), ...tags]);
    await recordToolCall(db, traceId.current, {
      step: 0,
      tool: 'router',
      args: { tags: convTags.current ? [...convTags.current] : ['todas'], herramientas: activeTools()?.length ?? TOOLS.length },
      writes: false,
      decision: 'auto',
      ok: true,
      latencyMs: 0,
    });
  };

  const tracedCall = async (step: number, input: Parameters<typeof callModel>[0]['input']): Promise<ModelTurn> => {
    const m = await model();
    const t0 = clock();
    try {
      const instructions = buildInstructions(new Date(), health) + (await memoryBlock(db));
      const turn = await callModel({ model: m, instructions, input, previousResponseId: previousId.current, tools: activeTools() });
      await recordModelCall(db, traceId.current, { step, model: m, usage: turn.usage, latencyMs: clock() - t0, ok: true });
      return turn;
    } catch (e) {
      await recordModelCall(db, traceId.current, { step, model: m, latencyMs: clock() - t0, ok: false, error: e instanceof Error ? e.message : String(e) });
      throw e;
    }
  };

  /** Procesa una respuesta: muestra texto, ejecuta lecturas solas y pide confirmación para escrituras. */
  const handleTurn = async (turn: ModelTurn, step: number): Promise<void> => {
    await trackUsage(turn.usage);
    if (keyStatus !== 'ok') await markKey('ok');
    await refreshSpend();
    previousId.current = turn.responseId;
    if (turn.text) {
      push({ role: 'assistant', text: turn.text, traceId: traceId.current });
      say(turn.text);
      await setTraceText(db, traceId.current, turn.text);
    }
    if (turn.calls.length === 0 || step >= MAX_STEPS) {
      await endTrace(db, traceId.current, 'ok');
      const kind = await countAction(db);
      if (kind) {
        setAsk({ kind, traceId: traceId.current });
        setTimeout(() => scroll.current?.scrollToEnd({ animated: true }), 120);
      }
      return;
    }

    const calls = turn.calls.map((call) => {
      const tool = TOOL_BY_NAME.get(call.name);
      const args = parseArgs(call.arguments);
      return { call, args, writes: tool?.writes ?? true, summary: tool ? tool.summarize(args) : call.name };
    });

    // Autonomía: lo seguro se aplica solo; plata, saldos y borrados se confirman.
    const autonomous = (await getSetting(db, 'saiky_autonomia', '1')) === '1';
    if (calls.some((c) => c.writes && !(autonomous && AUTO_APPLY.has(c.call.name)))) {
      setPending({ responseId: turn.responseId, step, calls });
      return;
    }
    await runCalls(calls, true, step, true);
  };

  /** applied = true cuando Saiky las ejecutó solo (lecturas o escrituras seguras), sin que tocaras Confirmar. */
  const runCalls = async (calls: Pending['calls'], accepted: boolean, step: number, applied = false) => {
    const outputs = [];
    let wrote = false;
    for (const c of calls) {
      let output: unknown;
      if (c.writes && !accepted) {
        output = { ok: false, error: 'El usuario canceló esta acción.' };
        push({ role: 'action', text: c.summary, ok: false });
        await recordToolCall(db, traceId.current, { step, tool: c.call.name, args: c.args, writes: true, decision: 'rechazada', ok: null });
      } else {
        const { value: r, ms } = await timed(() => executeTool(db, c.call.name, c.args));
        output = r;
        await recordToolCall(db, traceId.current, {
          step,
          tool: c.call.name,
          args: c.args,
          writes: c.writes,
          decision: c.writes && !applied ? 'aceptada' : 'auto',
          ok: r.ok,
          error: r.ok ? null : r.error,
          latencyMs: ms,
        });
        if (r.ok) await detectCorrection(db, traceId.current, c.call.name);
        if (c.writes) {
          wrote = wrote || r.ok;
          push({ role: 'action', text: r.ok ? c.summary : `${c.summary} — ${r.error}`, ok: r.ok });
        }
      }
      outputs.push({ type: 'function_call_output' as const, call_id: c.call.call_id, output: JSON.stringify(output) });
    }
    if (wrote) emitDataChanged();

    await checkBudget();
    const turn = await tracedCall(step + 1, outputs);
    await handleTurn(turn, step + 1);
  };

  const guard = async (fn: () => Promise<void>) => {
    setBusy(true);
    try {
      await fn();
    } catch (e) {
      if (e instanceof AiError && /no es válida/.test(e.message)) await markKey('error');
      await endTrace(db, traceId.current, 'error', { error: e instanceof Error ? e.message : String(e) });
      push({ role: 'error', text: e instanceof AiError ? e.message : `Algo falló: ${e instanceof Error ? e.message : String(e)}` });
    } finally {
      setBusy(false);
    }
  };

  const pickPhoto = () => {
    const open = async (source: 'camera' | 'library') => {
      if (source === 'camera') {
        const perm = await ImagePicker.requestCameraPermissionsAsync();
        if (!perm.granted) return Alert.alert('Sin cámara', 'Dale permiso de cámara a LiveOps en Ajustes de Android.');
      }
      const options: ImagePicker.ImagePickerOptions = { mediaTypes: ['images'], quality: 0.5, base64: true };
      const r = source === 'camera' ? await ImagePicker.launchCameraAsync(options) : await ImagePicker.launchImageLibraryAsync(options);
      const a = r.assets?.[0];
      if (!r.canceled && a?.base64) setPhoto({ uri: a.uri, b64: a.base64, mime: a.mimeType ?? 'image/jpeg' });
    };
    Alert.alert('Foto para Saiky', 'Un plato, una captura de Honor Health, un recibo, un póster…', [
      { text: 'Cancelar', style: 'cancel' },
      { text: 'Galería', onPress: () => void open('library') },
      { text: 'Cámara', onPress: () => void open('camera') },
    ]);
  };

  const send = (spoken?: string) => {
    const typed = (spoken ?? text).trim();
    const pic = photo;
    if ((!typed && !pic) || busy || pending) return;
    const t = typed || 'Mira esta imagen.';
    if (spoken == null) setText('');
    talkBack.current = spoken != null;
    setPhoto(null);
    push({ role: 'user', text: typed, photo: pic?.uri });
    currentTask.current = pic ? 'vision' : taskForMessage(t);
    void guard(async () => {
      traceId.current = await startTrace(db, 'chat', t, currentTask.current);
      await detectImplicitFeedback(db, traceId.current, t);

      // Camino rápido: comandos simples se ejecutan sin IA (gratis, instantáneo). Ver src/ai/quick-commands.ts.
      const quick = pic ? null : parseQuickCommand(t, new Date());
      if (quick) {
        const t0 = clock();
        const pad = (n: number) => String(n).padStart(2, '0');
        const hhmm = `${pad(quick.at.getHours())}:${pad(quick.at.getMinutes())}`;
        await addMarker(db, `${toDateKey(quick.at)} ${hhmm}:00`, quick.kind, quick.note);
        await recordToolCall(db, traceId.current, {
          step: 0,
          tool: `rapido:${quick.kind}`,
          args: { hora: hhmm, dicha: quick.timeSaid },
          writes: true,
          decision: 'auto',
          ok: true,
          latencyMs: clock() - t0,
        });
        emitDataChanged();
        const label = markerLabel(quick.kind);
        push({ role: 'action', text: `⚡ ${label} · ${hhmm}${quick.note ? ` · ${quick.note}` : ''}`, ok: true });
        const reply = `Listo: "${label}" a las ${hhmm}. Si la hora no es, dime "en realidad fue a las …".`;
        push({ role: 'assistant', text: reply, traceId: traceId.current });
        say(`Listo: ${label}, a las ${hhmm}.`);
        await endTrace(db, traceId.current, 'ok', { finalText: reply });
        const kind = await countAction(db);
        if (kind) setAsk({ kind, traceId: traceId.current });
        return;
      }

      await checkBudget();
      await routeMessage(t, !!pic);
      const turn = await tracedCall(0, [
        {
          role: 'user',
          content: pic
            ? [
                { type: 'input_text', text: t },
                { type: 'input_image', image_url: `data:${pic.mime};base64,${pic.b64}`, detail: 'auto' },
              ]
            : t,
        },
      ]);
      await handleTurn(turn, 0);
    });
  };

  useEffect(() => {
    sendRef.current = send;
  });

  const resolvePending = (accepted: boolean) => {
    const p = pending;
    if (!p) return;
    setPending(null);
    void guard(() => runCalls(p.calls, accepted, p.step));
  };

  const reset = () => {
    if (pending) void endTrace(db, traceId.current, 'abandonada');
    traceId.current = null;
    previousId.current = null;
    convTags.current = undefined;
    Speech.stop();
    setMessages([]);
    setPending(null);
  };

  return (
    <SafeAreaView style={s.screen} edges={['top', 'bottom']}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior="padding">
        <View style={{ paddingHorizontal: 18, paddingTop: 10 }}>
          {keyStatus ? (
            <View style={[s.keyBar, { borderColor: KEY_UI[keyStatus].color }]}>
              <View style={[s.keyDot, { backgroundColor: KEY_UI[keyStatus].color }]} />
              <Text style={[T.small, { flex: 1, color: KEY_UI[keyStatus].color, fontWeight: '800' }]}>{KEY_UI[keyStatus].text}</Text>
              {keyStatus === 'none' ? (
                <Pressable onPress={() => router.push('/ajustes')} hitSlop={8}>
                  <Text style={[T.label, { color: C.acid }]}>Poner clave</Text>
                </Pressable>
              ) : (
                <Pressable onPress={testKey} disabled={testingKey} hitSlop={8}>
                  <Text style={[T.label, { color: C.acid }]}>{testingKey ? 'Probando…' : 'Probar'}</Text>
                </Pressable>
              )}
            </View>
          ) : null}
          <SlashHeader
            kicker={`${health ? "Coach de salud" : "Asistente"} · US$${spend.used.toFixed(3)} de ${spend.budget}`}
            title="Saiky"
            menu
            right={
              <Pressable onPress={reset} hitSlop={12} accessibilityLabel="Nueva conversación">
                <Ionicons name="refresh" size={22} color={C.dim} />
              </Pressable>
            }
          />
        </View>

        <ScrollView ref={scroll} contentContainerStyle={{ padding: 18, gap: 10 }} keyboardShouldPersistTaps="handled">
          {messages.length === 0 ? (
            <View style={{ gap: 10, paddingTop: 20 }}>
              <Text style={[T.h2, { color: C.dim }]}>Cuéntame tu día.</Text>
              {(health
                ? [
                    'Hoy hice pierna una hora y 20 minutos de cardio en la elíptica',
                    'Almorcé arroz, pollo, ensalada y un jugo en agua',
                    '¿Cuántas calorías me quedan hoy?',
                    'Quiero bajar grasa sin perder músculo, ¿qué me recomiendas comer mañana?',
                  ]
                : [
                    'Almorcé un corrientazo de 18 mil y pagué 85 lucas de parqueadero',
                    '¿Cuánto me queda para comida este mes?',
                    'Mañana a las 3 tengo cita médica, recuérdame',
                    'Le pagué 200 mil a Steven',
                  ]
              ).map((ex) => (
                <Pressable key={ex} onPress={() => setText(ex)}>
                  <View style={s.example}>
                    <Text style={[T.small, { color: C.text }]}>{ex}</Text>
                  </View>
                </Pressable>
              ))}
            </View>
          ) : null}

          {messages.map((m) =>
            m.role === 'user' ? (
              <View key={m.id} style={[s.bubble, s.user]}>
                {m.photo ? <Image source={{ uri: m.photo }} style={{ width: 180, height: 180, marginBottom: m.text ? 6 : 0 }} resizeMode="cover" /> : null}
                {m.text ? <Text style={[T.body, { color: C.text }]}>{m.text}</Text> : null}
              </View>
            ) : m.role === 'assistant' ? (
              <View key={m.id} style={[s.bubble, s.assistant]}>
                <Text style={[T.body, { fontWeight: '500', lineHeight: 22 }]}>{m.text}</Text>
                {m.traceId != null ? (
                  <View style={{ flexDirection: 'row', gap: 14, marginTop: 6, justifyContent: 'flex-end' }}>
                    {([1, -1] as const).map((r) => (
                      <Pressable key={r} hitSlop={8} onPress={() => rate(m.id, m.traceId!, m.rating === r ? null : r)}>
                        <Ionicons
                          name={r === 1 ? (m.rating === 1 ? 'flash' : 'flash-outline') : m.rating === -1 ? 'flash-off' : 'flash-off-outline'}
                          size={16}
                          color={m.rating === r ? (r === 1 ? C.acid : C.magenta) : C.faint}
                        />
                      </Pressable>
                    ))}
                  </View>
                ) : null}
              </View>
            ) : m.role === 'action' ? (
              <View key={m.id} style={{ flexDirection: 'row', gap: 8, alignItems: 'center' }}>
                <Ionicons name={m.ok ? 'checkmark-circle' : 'close-circle'} size={18} color={m.ok ? C.acid : C.faint} />
                <Text style={[T.small, { color: m.ok ? C.acid : C.faint, flex: 1 }]}>{m.text}</Text>
              </View>
            ) : (
              <View key={m.id} style={[s.bubble, { borderColor: C.magenta, alignSelf: 'stretch' }]}>
                <Text style={[T.small, { color: C.magenta }]}>{m.text}</Text>
                {m.text.includes('Ajustes') ? (
                  <Pressable onPress={() => router.push('/ajustes')}>
                    <Text style={[T.label, { color: C.acid, marginTop: 6 }]}>Abrir ajustes</Text>
                  </Pressable>
                ) : null}
              </View>
            ),
          )}

          {ask?.kind === 'quick' ? (
            <QuickFeedbackCard
              onRate={(r) => {
                if (ask.traceId != null) {
                  const lastAssistant = [...messages].reverse().find((x) => x.role === 'assistant' && x.traceId === ask.traceId);
                  if (lastAssistant) rate(lastAssistant.id, ask.traceId, r);
                  else void rateTrace(db, ask.traceId, r);
                }
                setAsk(null);
              }}
              onSkip={() => setAsk(null)}
            />
          ) : null}
          {ask?.kind === 'review' ? (
            <ReviewCard
              onSubmit={(r) => {
                void saveReview(db, r).then(() => setSetting(db, 'saiky_review_pending', '0'));
                setAsk(null);
                push({ role: 'action', text: 'Revisión guardada. Gracias, con esto mejoro.', ok: true });
              }}
              onSkip={() => {
                void setSetting(db, 'saiky_review_pending', '0');
                setAsk(null);
              }}
            />
          ) : null}

          {pending ? (
            <View style={s.pending}>
              <Text style={[T.label, { color: C.acid, marginBottom: 8 }]}>¿Aplico esto?</Text>
              {pending.calls
                .filter((c) => c.writes)
                .map((c) => (
                  <Text key={c.call.call_id} style={[T.body, { marginBottom: 4 }]}>
                    • {c.summary}
                  </Text>
                ))}
              <View style={{ flexDirection: 'row', gap: 10, marginTop: 12 }}>
                <Pressable onPress={() => resolvePending(true)} style={{ flex: 1 }}>
                  <View style={[s.btn, { backgroundColor: C.acid, borderColor: C.acid }]}>
                    <Text style={[s.btnText, { color: C.acidInk }]}>Sí, aplicar</Text>
                  </View>
                </Pressable>
                <Pressable onPress={() => resolvePending(false)} style={{ flex: 1 }}>
                  <View style={s.btn}>
                    <Text style={s.btnText}>Cancelar</Text>
                  </View>
                </Pressable>
              </View>
            </View>
          ) : null}

          {busy ? <Text style={[T.label, { color: C.hot }]}>Saiky está pensando…</Text> : null}
        </ScrollView>

        {photo ? (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 18, paddingTop: 8 }}>
            <Image source={{ uri: photo.uri }} style={{ width: 56, height: 56 }} />
            <Text style={[T.small, { flex: 1, fontSize: 12 }]}>Foto lista. Escribe o dicta qué quieres que haga con ella, o envíala así.</Text>
            <Pressable onPress={() => setPhoto(null)} hitSlop={10} accessibilityLabel="Quitar foto">
              <Ionicons name="close-circle" size={24} color={C.dim} />
            </Pressable>
          </View>
        ) : null}
        <View style={s.inputRow}>
          <TextInput
            value={text}
            onChangeText={setText}
            placeholder={recState.isRecording ? `Grabando… ${Math.floor((recState.durationMillis ?? 0) / 1000)} s` : transcribing ? 'Transcribiendo…' : 'Cuéntale al sistema…'}
            placeholderTextColor={C.faint}
            style={s.input}
            multiline
            editable={!pending}
          />
          <Pressable onPress={pickPhoto} disabled={busy || !!pending} accessibilityLabel="Adjuntar foto" hitSlop={6} style={{ justifyContent: 'center' }}>
            <Ionicons name={photo ? 'image' : 'camera-outline'} size={24} color={photo ? C.acid : C.dim} />
          </Pressable>
          <Pressable onPress={toggleMic} disabled={busy || transcribing || !!pending} accessibilityLabel="Dictar">
            <View style={[s.mic, recState.isRecording && s.micOn, (busy || transcribing || !!pending) && { opacity: 0.4 }]}>
              <Ionicons
                name={recState.isRecording ? 'stop' : transcribing ? 'hourglass-outline' : 'mic'}
                size={22}
                color={recState.isRecording ? C.text : C.acid}
                style={{ transform: [{ skewX: UNSKEW }] }}
              />
            </View>
          </Pressable>
          <Pressable onPress={() => send()} disabled={busy || !!pending} accessibilityLabel="Enviar">
            <View style={[s.send, (busy || pending) && { opacity: 0.4 }]}>
              <Ionicons name="arrow-up" size={22} color={C.acidInk} style={{ transform: [{ skewX: UNSKEW }] }} />
            </View>
          </Pressable>
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  keyBar: { flexDirection: 'row', alignItems: 'center', gap: 8, borderWidth: 1, paddingHorizontal: 10, paddingVertical: 7, marginBottom: 8 },
  keyDot: { width: 8, height: 8, borderRadius: 4 },
  screen: { flex: 1, backgroundColor: C.bg, experimental_backgroundImage: GRADIENT.screen },
  bubble: { maxWidth: '88%', padding: 12, borderWidth: 1 },
  user: { alignSelf: 'flex-end', backgroundColor: C.hotDeep, borderColor: C.hot, boxShadow: glow('rgba(130,71,255,0.45)', 14) },
  assistant: { alignSelf: 'flex-start', backgroundColor: C.panel, borderColor: C.line, borderLeftWidth: 3, borderLeftColor: C.acid },
  example: { borderWidth: 1, borderColor: C.line, padding: 12, backgroundColor: C.panel },
  pending: { borderWidth: 2, borderColor: C.acid, padding: 14, backgroundColor: C.panel },
  btn: { borderWidth: 1.5, borderColor: C.text, paddingVertical: 11, alignItems: 'center', transform: [{ skewX: SKEW }] },
  btnText: { color: C.text, fontWeight: '900', fontStyle: 'italic', textTransform: 'uppercase', transform: [{ skewX: UNSKEW }] },
  inputRow: { flexDirection: 'row', alignItems: 'flex-end', gap: 10, padding: 12, borderTopWidth: 2, borderTopColor: C.hot },
  input: {
    flex: 1,
    maxHeight: 120,
    backgroundColor: C.panelHi,
    borderWidth: 1,
    borderColor: C.line,
    color: C.text,
    paddingHorizontal: 14,
    paddingVertical: 10,
    fontSize: 16,
  },
  mic: { width: 48, height: 46, borderWidth: 2, borderColor: C.acid, alignItems: 'center', justifyContent: 'center', transform: [{ skewX: SKEW }] },
  micOn: { backgroundColor: C.magenta, borderColor: C.magenta, boxShadow: glow('rgba(224,72,255,0.7)', 18) },
  send: { boxShadow: glow('rgba(61,180,255,0.5)', 16), width: 48, height: 46, backgroundColor: C.acid, alignItems: 'center', justifyContent: 'center', transform: [{ skewX: SKEW }] },
});
