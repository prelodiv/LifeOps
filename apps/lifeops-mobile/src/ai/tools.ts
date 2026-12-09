// ─── Capa de herramientas: la app como API para la IA ────────────────────────
// Cada acción de LiveOps se define UNA vez aquí: nombre, descripción, parámetros (JSON Schema)
// y la función que la ejecuta. La UI y el asistente usan las mismas funciones del repositorio,
// así la IA no tiene "puertas traseras": solo puede hacer lo que la app ya sabe hacer, con las
// mismas validaciones y la misma atomicidad.
//
// Reglas de seguridad:
// - Las herramientas de lectura (`writes: false`) se ejecutan directo.
// - Las de escritura (`writes: true`) se muestran al usuario para que las confirme antes de aplicarse.
// - Los montos siempre llegan como pesos enteros; las fechas como YYYY-MM-DD; las horas como HH:MM.

import type { SQLiteDatabase } from 'expo-sqlite';
import { Linking } from 'react-native';

import * as Phone from '../../modules/notification-listener';

import {
  addBodyMetric,
  addMarker,
  getLatestWeight,
  logExercise,
  deleteActivityLog,
  deleteMarker,
  deleteMeal,
  deleteTransaction,
  saveLibraryItem,
  getLibrary,
  getYearSummary,
  itemYear,
  setLibraryCover,
  saveGoal,
  addGoalStep,
  setGoalStatus,
  type GoalCategory,
  type GoalStatus,
  type GoalTracking,
  type LibraryItem,
  getGoals,
  getGoalDetail,
  addGoalContribution,
  toggleGoalStep,
  labelMarker,
  addEvent,
  addMeal,
  addTransaction,
  getBudgets,
  getEventsForDate,
  getMainAccount,
  createDebt,
  toggleEvent,
  updateEvent,
  addRoutineBlock,
  getPendingNotifications,
  ignoreNotification,
  setSetting,
  deleteLibraryItem,
  deleteGoal,
  deleteGoalStep,
  deleteGoalContribution,
  deleteEvent,
  deleteDebt,
  deleteBodyMetric,
  setAccountBalance,
  updateDebt,
  getMonthSpending,
  getMonthSpendingByCategory,
  getOpenActivities,
  getOpenDebts,
  getRoutineForWeekday,
  getWeekSummary,
  logPastActivity,
  nowLocalIso,
  startActivity,
  stopActivity,
  toDateKey,
} from '@/db/repo';
import {
  checkChallenge,
  deleteChallenge,
  getChallengeViews,
  setChallengeActive,
  undoLastCheck,
  saveChallenge,
  type ChallengeCategory,
  type ChallengeKind,
  type ChallengePeriod,
} from '@/db/challenges';
import { ACTIVITY_LABEL, type Debt, type DebtKind } from '@/db/types';
import { addRecurring, currentMonth, findRecurring, getMonthBills, setBillPaid } from '@/db/bills';
import { getSleepLogs, hm, summarizeSleep, upsertSleep } from '@/db/sleep';

import { weekNumbers } from '@/domain/week-review';

import { getDayRecord, moodInfo, saveJournal, setMood, type MoodKey } from '@/db/journal';

import { getExerciseKcalForDate, getKcalGoal, getMealsForDate } from '@/db/repo';
import { searchEverything } from '@/db/search';

import { findPhone } from './contacts';
import { addGap, addMemory, deleteMemory } from './memory';
import { EXERCISES, exerciseKcalFor, type Intensity } from '@/domain/calories';
import { findFoods } from '@/domain/foods';
import { MARKER_KINDS, MEAL_MARKERS, markerLabel } from '@/domain/markers';
import { syncReminders } from '@/notifications/reminders';
import { autoPoster } from '@/ui/posters';

type JsonSchema = {
  type: 'object';
  properties: Record<string, { type: string; description: string; enum?: string[] }>;
  required?: string[];
};

export interface ToolDef {
  name: string;
  description: string;
  parameters: JsonSchema;
  /** true = cambia datos: requiere confirmación del usuario. */
  writes: boolean;
  /** Texto corto para mostrar en la confirmación: "Gasto de $45.000 en comida". */
  summarize: (args: Record<string, unknown>) => string;
  run: (db: SQLiteDatabase, args: Record<string, unknown>) => Promise<unknown>;
}

// ─── Validación mínima de argumentos ─────────────────────────────────────────

class ToolArgError extends Error {}

function int(args: Record<string, unknown>, key: string): number {
  const v = Number(args[key]);
  if (!Number.isSafeInteger(v) || v <= 0) throw new ToolArgError(`"${key}" debe ser un entero positivo en pesos.`);
  return v;
}
function str(args: Record<string, unknown>, key: string, required = true): string | null {
  const v = args[key];
  if (v == null || v === '') {
    if (required) throw new ToolArgError(`Falta "${key}".`);
    return null;
  }
  return String(v).trim();
}
function num(args: Record<string, unknown>, key: string): number | null {
  if (args[key] == null || args[key] === '') return null;
  const v = Number(args[key]);
  if (!Number.isFinite(v)) throw new ToolArgError(`"${key}" debe ser un número.`);
  return v;
}
function date(args: Record<string, unknown>, key: string): string {
  const v = str(args, key) ?? '';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) throw new ToolArgError(`"${key}" debe ser una fecha YYYY-MM-DD.`);
  return v;
}
function time(args: Record<string, unknown>, key: string): string | null {
  const v = str(args, key, false);
  if (v == null) return null;
  // El modelo a veces manda "8:10" o "08:10:00": se normaliza a "08:10" en vez de fallar.
  const m = v.match(/^(\d{1,2}):([0-5]\d)(?::\d{2})?$/);
  if (!m || Number(m[1]) > 23) throw new ToolArgError(`"${key}" debe ser una hora HH:MM.`);
  return `${m[1].padStart(2, '0')}:${m[2]}`;
}

/** Busca una deuda por nombre aproximado ("rappi", "claro 1", "steven"). */
async function findDebt(db: SQLiteDatabase, name: string, cardsOnly = false): Promise<Debt> {
  const debts = (await getOpenDebts(db)).filter((d) => !cardsOnly || d.kind === 'credit_card' || d.kind === 'revolving');
  const q = name.toLowerCase();
  const match =
    debts.find((d) => d.name.toLowerCase() === q) ??
    debts.find((d) => d.name.toLowerCase().includes(q) || d.creditor.toLowerCase().includes(q));
  if (!match) throw new ToolArgError(`No encontré la deuda "${name}". Opciones: ${debts.map((d) => d.name).join(', ')}.`);
  return match;
}

/** Busca una obra de la Colección por título aproximado. */
async function findLibraryItem(db: SQLiteDatabase, title: string, required: boolean): Promise<LibraryItem | null> {
  const norm = (t: string) => t.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\(.*?\)/g, '').trim();
  const q = norm(title);
  const all = await getLibrary(db);
  const match = all.find((i) => norm(i.title) === q) ?? all.find((i) => norm(i.title).includes(q) || q.includes(norm(i.title)));
  if (!match && required) throw new ToolArgError(`No encontré "${title}" en la Colección.`);
  return match ?? null;
}

const cop = (n: number) => `$${n.toLocaleString('es-CO')}`;

const MARKER_KEYS = [...MARKER_KINDS, ...MEAL_MARKERS].map((k) => k.key);

const ACTIVITY_CATEGORIES = ['ejercicio', 'estudio', 'trabajo', 'transporte', 'ocio', 'redes', 'busqueda_empleo', 'descanso', 'hogar', 'social', 'otro'];

const EXPENSE_CATEGORIES = ['comida', 'salidas', 'gasolina', 'mercado', 'servicios', 'suscripciones', 'salud', 'moto', 'otros'];

// ─── Herramientas ────────────────────────────────────────────────────────────

export const TOOLS: ToolDef[] = [
  // Lectura
  {
    name: 'consultar_finanzas',
    description: 'Saldo de Bancolombia, deuda total propia, gasto e ingresos del mes, gasto por categoría y límites mensuales.',
    parameters: { type: 'object', properties: {} },
    writes: false,
    summarize: () => 'Consultar finanzas',
    run: async (db) => {
      const [account, debts, month, byCategory, budgets] = await Promise.all([
        getMainAccount(db),
        getOpenDebts(db),
        getMonthSpending(db),
        getMonthSpendingByCategory(db),
        getBudgets(db),
      ]);
      return {
        saldo_bancolombia: account?.balance ?? 0,
        deuda_propia: debts.filter((d) => d.payer === 'me').reduce((s, d) => s + d.balance, 0),
        mes: month,
        gasto_por_categoria: byCategory,
        limites: budgets,
      };
    },
  },
  {
    name: 'listar_deudas',
    description: 'Lista las deudas activas con saldo, cuota, día de pago, interés conocido y quién la paga.',
    parameters: { type: 'object', properties: {} },
    writes: false,
    summarize: () => 'Listar deudas',
    run: async (db) =>
      (await getOpenDebts(db)).map((d) => ({
        nombre: d.name,
        tipo: d.kind,
        saldo: d.balance,
        cuota: d.installment,
        dia_pago: d.due_day,
        interes: d.interest_note,
        paga: d.payer,
      })),
  },
  {
    name: 'consultar_agenda',
    description: 'Eventos, bloques de rutina y actividades en curso de una fecha.',
    parameters: {
      type: 'object',
      properties: { fecha: { type: 'string', description: 'YYYY-MM-DD. Por defecto hoy.' } },
    },
    writes: false,
    summarize: (a) => `Consultar agenda ${a.fecha ?? 'de hoy'}`,
    run: async (db, args) => {
      const d = args.fecha ? date(args, 'fecha') : toDateKey(new Date());
      const [y, m, dd] = d.split('-').map(Number);
      const [events, routine, open] = await Promise.all([
        getEventsForDate(db, d),
        getRoutineForWeekday(db, new Date(y, m - 1, dd).getDay()),
        getOpenActivities(db),
      ]);
      return { fecha: d, eventos: events, rutina: routine, actividades_en_curso: open };
    },
  },

  {
    name: 'consultar_semana',
    description:
      'Resumen de los últimos 7 días: horas por categoría de actividad (ocio, ejercicio, estudio, trabajo, transporte...), calorías promedio por día y gasto por categoría.',
    parameters: { type: 'object', properties: {} },
    writes: false,
    summarize: () => 'Consultar semana',
    run: (db) => getWeekSummary(db),
  },

  {
    name: 'buscar_calorias',
    description:
      'Busca calorías aproximadas en la tabla local de comidas colombianas (corrientazo, arepa, huevo, empanada…). Úsala SIEMPRE antes de estimar calorías: es gratis y consistente.',
    parameters: {
      type: 'object',
      properties: { comida: { type: 'string', description: 'Lo que comió, en palabras del usuario.' } },
      required: ['comida'],
    },
    writes: false,
    summarize: (a) => `Buscar calorías de ${a.comida}`,
    run: async (_db, a) => {
      const found = findFoods(str(a, 'comida')!, 8);
      return found.length
        ? found.map((f) => ({ alimento: f.name, porcion: f.portion, kcal: f.kcal }))
        : { sin_resultados: true, nota: 'No está en la tabla: estima con tu conocimiento y dilo como aproximado.' };
    },
  },
  {
    name: 'listar_registros_recientes',
    description:
      'Lista lo último registrado (movimientos, marcadores, actividades, comidas) con su id, para poder corregir o borrar algo cuando el usuario dice "en realidad…".',
    parameters: { type: 'object', properties: {} },
    writes: false,
    summarize: () => 'Ver registros recientes',
    run: async (db) => ({
      movimientos: await db.getAllAsync('SELECT id, occurred_at, kind, amount, description, category FROM transactions ORDER BY id DESC LIMIT 10'),
      marcadores: await db.getAllAsync('SELECT id, at, kind, note FROM markers ORDER BY id DESC LIMIT 10'),
      actividades: await db.getAllAsync(
        'SELECT id, activity, category, started_at, ended_at FROM activity_logs ORDER BY id DESC LIMIT 10',
      ),
      comidas: await db.getAllAsync('SELECT id, eaten_at, meal_type, description, calories FROM meals ORDER BY id DESC LIMIT 10'),
    }),
  },

  // Escritura (requieren confirmación)
  {
    name: 'borrar_registro',
    description:
      'Borra un registro por id para corregirlo (después se crea el correcto). Borrar un movimiento deshace su efecto en los saldos.',
    parameters: {
      type: 'object',
      properties: {
        tipo: {
          type: 'string',
          description: 'Qué se borra.',
          enum: ['movimiento', 'marcador', 'actividad', 'comida', 'obra', 'meta', 'paso_meta', 'abono_meta', 'reto', 'evento', 'deuda', 'medida'],
        },
        id: { type: 'integer', description: 'Id del registro (de listar_registros_recientes, consultar_coleccion, consultar_metas, consultar_retos, consultar_agenda o listar_deudas).' },
        motivo: { type: 'string', description: 'Por qué se borra, corto.' },
      },
      required: ['tipo', 'id'],
    },
    writes: true,
    summarize: (a) => `Borrar ${a.tipo} #${a.id}${a.motivo ? ` (${a.motivo})` : ''}`,
    run: async (db, a) => {
      const id = int(a, 'id');
      switch (str(a, 'tipo')) {
        case 'movimiento':
          return deleteTransaction(db, id);
        case 'marcador':
          return deleteMarker(db, id);
        case 'actividad':
          return deleteActivityLog(db, id);
        case 'comida':
          return deleteMeal(db, id);
        case 'obra':
          return deleteLibraryItem(db, id);
        case 'meta':
          return deleteGoal(db, id);
        case 'paso_meta':
          return deleteGoalStep(db, id);
        case 'abono_meta':
          return deleteGoalContribution(db, id);
        case 'reto':
          return deleteChallenge(db, id);
        case 'evento':
          await deleteEvent(db, id);
          return syncReminders(db);
        case 'deuda':
          return deleteDebt(db, id);
        case 'medida':
          return deleteBodyMetric(db, id);
        default:
          throw new ToolArgError('Tipo no válido.');
      }
    },
  },
  {
    name: 'consultar_metas',
    description: 'Lista las metas (viajes, moto, peso, deudas, trabajo...) con su avance, estado, de qué dependen y sus pasos pendientes.',
    parameters: { type: 'object', properties: {}, required: [] },
    writes: false,
    summarize: () => 'Consultar metas',
    run: async (db) => {
      const goals = await getGoals(db);
      return Promise.all(
        goals.map(async (g) => {
          const detail = await getGoalDetail(db, g.id);
          return {
            id: g.id,
            meta: g.title,
            estado: g.status,
            avance_pct: Math.round(g.progress.ratio * 100),
            avance: g.progress.label,
            falta: g.progress.remaining,
            depende_de: g.blockedByTitle,
            plazo: g.horizon,
            pasos_pendientes: (detail?.steps ?? []).filter((st) => !st.done).map((st) => ({ id: st.id, paso: st.title })),
          };
        }),
      );
    },
  },
  {
    name: 'abonar_meta',
    description: 'Registra un abono (o retiro, con monto negativo) al ahorro de una meta de ahorro. Usa consultar_metas para el id.',
    parameters: {
      type: 'object',
      properties: {
        meta_id: { type: 'integer', description: 'Id de la meta.' },
        monto: { type: 'integer', description: 'Pesos. Negativo = retiro.' },
        nota: { type: 'string', description: 'Nota opcional.' },
      },
      required: ['meta_id', 'monto'],
    },
    writes: true,
    summarize: (a) => `${Number(a.monto) < 0 ? 'Retiro' : 'Abono'} de $${Math.abs(Number(a.monto)).toLocaleString('es-CO')} a la meta #${a.meta_id}`,
    run: (db, a) => {
      const monto = Number(a.monto);
      if (!Number.isSafeInteger(monto) || monto === 0) throw new ToolArgError('"monto" debe ser un entero distinto de cero.');
      return addGoalContribution(db, int(a, 'meta_id'), monto, str(a, 'nota', false));
    },
  },
  {
    name: 'marcar_paso_meta',
    description: 'Marca (o desmarca) un paso de una meta como hecho. Usa consultar_metas para el id del paso.',
    parameters: { type: 'object', properties: { paso_id: { type: 'integer', description: 'Id del paso.' } }, required: ['paso_id'] },
    writes: true,
    summarize: (a) => `Marcar el paso #${a.paso_id} de una meta`,
    run: (db, a) => toggleGoalStep(db, int(a, 'paso_id')),
  },
  {
    name: 'registrar_resena',
    description:
      'Guarda en la Colección una película, serie, libro, anime o juego con nota (0.0 a 10.0, un decimal) y la opinión del usuario. ' +
      'La app busca y pone sola el póster oficial. Si la obra ya existe, la actualiza (no la duplica).',
    parameters: {
      type: 'object',
      properties: {
        tipo: { type: 'string', description: 'Tipo.', enum: ['pelicula', 'serie', 'libro', 'anime', 'juego', 'otro'] },
        titulo: { type: 'string', description: 'Título como se conoce en Colombia/Latinoamérica (ej. "La nueva Focker").' },
        titulo_original: {
          type: 'string',
          description: 'Título original o en inglés si lo sabes (ej. "Focker In-Law"); sirve para encontrar el póster. Vacío si no lo sabes.',
        },
        estado: { type: 'string', description: 'Estado.', enum: ['terminado', 'en_curso', 'pendiente', 'abandonado'] },
        calificacion: { type: 'number', description: 'La nota que dio el usuario, de 0.0 a 10.0, un decimal (ej. 7 o 8.5).' },
        coleccion: { type: 'string', description: 'Colección opcional (ej. "Maratón Hunger Games"). Si no la dice, no la pongas: se agrupa por año.' },
        opinion: {
          type: 'string',
          description:
            'La opinión del usuario con SUS palabras, solo con ortografía, tildes, mayúsculas y puntuación corregidas y frases ordenadas. ' +
            'Prohibido resumir, agregar ideas, quitar ideas o cambiar su tono, groserías o jerga.',
        },
      },
      required: ['tipo', 'titulo'],
    },
    writes: true,
    summarize: (a) =>
      `Colección: ${a.titulo}${a.calificacion != null ? ` (${Number(a.calificacion).toFixed(1)}/10)` : ''}${a.opinion ? `\n"${String(a.opinion)}"` : ''}`,
    run: async (db, a) => {
      const rating = num(a, 'calificacion');
      if (rating != null && (rating < 0 || rating > 10)) throw new ToolArgError('La nota va de 0.0 a 10.0.');
      const kind = str(a, 'tipo')!;
      const title = str(a, 'titulo')!;
      const estado = str(a, 'estado', false) ?? 'terminado';
      const existing = await findLibraryItem(db, title, false);
      const id = await saveLibraryItem(db, existing?.id ?? null, {
        kind,
        title: existing?.title ?? title,
        status: estado,
        rating: rating ?? existing?.rating ?? null,
        opinion: str(a, 'opinion', false) ?? existing?.opinion ?? null,
        coverUri: existing?.cover_uri ?? null,
        finishedOn: existing?.finished_on ?? (estado === 'terminado' ? toDateKey(new Date()) : null),
        collection: str(a, 'coleccion', false) ?? existing?.collection ?? null,
      });
      let poster = existing?.cover_uri ? 'ya tenía' : 'no encontrado';
      if (!existing?.cover_uri) {
        const uri = await autoPoster(kind, [str(a, 'titulo_original', false), title]);
        if (uri) {
          await setLibraryCover(db, id, uri);
          poster = 'puesto';
        }
      }
      return {
        id,
        accion: existing ? 'actualizada' : 'nueva',
        poster,
        nota: poster === 'no encontrado' ? 'Dile que no encontré el póster y que puede buscarlo en Colección → editar.' : undefined,
      };
    },
  },
  {
    name: 'consultar_coleccion',
    description:
      'Consulta la Colección: resumen por año (cuántas películas/series/libros terminó y su promedio), lista de obras con nota y opinión, o busca una por título.',
    parameters: {
      type: 'object',
      properties: {
        anio: { type: 'integer', description: 'Año (ej. 2026). Por defecto el actual.' },
        tipo: { type: 'string', description: 'Filtrar por tipo.', enum: ['pelicula', 'serie', 'libro', 'anime', 'juego', 'otro'] },
        buscar: { type: 'string', description: 'Parte del título para buscar una obra.' },
      },
      required: [],
    },
    writes: false,
    summarize: () => 'Consultar la Colección',
    run: async (db, a) => {
      const year = String(num(a, 'anio') ?? new Date().getFullYear());
      const tipo = str(a, 'tipo', false);
      const q = str(a, 'buscar', false)?.toLowerCase();
      const all = await getLibrary(db);
      const items = all.filter(
        (i) => (q ? i.title.toLowerCase().includes(q) : itemYear(i) === year) && (!tipo || i.kind === tipo),
      );
      return {
        anio: q ? undefined : year,
        resumen: q ? undefined : (await getYearSummary(db, year)).map((r) => ({ tipo: r.kind, terminadas: r.n, promedio: r.avg ? Math.round(r.avg * 10) / 10 : null })),
        obras: items.slice(0, 40).map((i) => ({
          id: i.id,
          titulo: i.title,
          tipo: i.kind,
          estado: i.status,
          nota: i.rating,
          opinion: i.opinion,
          coleccion: i.collection,
          fecha: i.finished_on,
          tiene_poster: !!i.cover_uri,
        })),
      };
    },
  },
  {
    name: 'editar_resena',
    description: 'Cambia la nota, la opinión, el estado o la colección de una obra que ya está en la Colección. Busca por título.',
    parameters: {
      type: 'object',
      properties: {
        titulo: { type: 'string', description: 'Título (o parte) de la obra.' },
        calificacion: { type: 'number', description: 'Nueva nota 0.0–10.0.' },
        opinion: {
          type: 'string',
          description: 'Opinión completa nueva, con las palabras del usuario y solo ortografía y puntuación corregidas. Si quiere AGREGAR algo, une la anterior con lo nuevo.',
        },
        estado: { type: 'string', description: 'Estado.', enum: ['terminado', 'en_curso', 'pendiente', 'abandonado'] },
        coleccion: { type: 'string', description: 'Colección.' },
      },
      required: ['titulo'],
    },
    writes: true,
    summarize: (a) =>
      `Editar "${a.titulo}"${a.calificacion != null ? ` · nota ${Number(a.calificacion).toFixed(1)}` : ''}${a.opinion ? `\n"${String(a.opinion)}"` : ''}`,
    run: async (db, a) => {
      const item = (await findLibraryItem(db, str(a, 'titulo')!, true))!;
      const rating = num(a, 'calificacion');
      if (rating != null && (rating < 0 || rating > 10)) throw new ToolArgError('La nota va de 0.0 a 10.0.');
      const estado = str(a, 'estado', false) ?? item.status;
      await saveLibraryItem(db, item.id, {
        kind: item.kind,
        title: item.title,
        status: estado,
        rating: rating ?? item.rating,
        opinion: str(a, 'opinion', false) ?? item.opinion,
        coverUri: item.cover_uri,
        finishedOn: item.finished_on ?? (estado === 'terminado' ? toDateKey(new Date()) : null),
        collection: str(a, 'coleccion', false) ?? item.collection,
      });
      return { id: item.id, titulo: item.title };
    },
  },
  {
    name: 'crear_meta',
    description:
      'Crea una meta nueva (viaje, moto, cuerpo, deudas, trabajo, hogar). Seguimiento: ahorro (necesita monto), peso (necesita peso objetivo), deudas, o pasos.',
    parameters: {
      type: 'object',
      properties: {
        titulo: { type: 'string', description: 'Nombre corto de la meta.' },
        categoria: { type: 'string', description: 'Categoría.', enum: ['viaje', 'moto', 'cuerpo', 'deudas', 'trabajo', 'hogar', 'otro'] },
        seguimiento: { type: 'string', description: 'Cómo se mide el avance.', enum: ['ahorro', 'peso', 'deudas', 'pasos'] },
        monto_objetivo: { type: 'integer', description: 'Pesos, si es de ahorro.' },
        peso_objetivo: { type: 'number', description: 'Kg, si es de peso.' },
        plazo: { type: 'string', description: 'Texto libre: "6 meses", "2027".' },
        fecha_objetivo: { type: 'string', description: 'YYYY-MM-DD si dio una fecha.' },
        por_que: { type: 'string', description: 'Por qué la quiere, con sus palabras.' },
        pasos: { type: 'string', description: 'Pasos separados por " | " (ej. "Sacar pase | Cotizar | Ahorrar la inicial").' },
        depende_de: { type: 'integer', description: 'Id de otra meta que tiene que pasar primero.' },
      },
      required: ['titulo', 'categoria', 'seguimiento'],
    },
    writes: true,
    summarize: (a) =>
      `Meta nueva: ${a.titulo}${a.monto_objetivo ? ` · ${cop(Number(a.monto_objetivo))}` : ''}${a.peso_objetivo ? ` · ${a.peso_objetivo} kg` : ''}${a.pasos ? `\nPasos: ${String(a.pasos).split('|').map((x) => x.trim()).join(', ')}` : ''}`,
    run: async (db, a) => {
      const tracking = str(a, 'seguimiento') as GoalTracking;
      const fecha = str(a, 'fecha_objetivo', false);
      if (fecha && !/^\d{4}-\d{2}-\d{2}$/.test(fecha)) throw new ToolArgError('"fecha_objetivo" debe ser YYYY-MM-DD.');
      const id = await saveGoal(
        db,
        null,
        {
          title: str(a, 'titulo')!,
          category: str(a, 'categoria') as GoalCategory,
          tracking,
          targetAmount: a.monto_objetivo != null ? int(a, 'monto_objetivo') : null,
          startValue: tracking === 'peso' ? await getLatestWeight(db) : null,
          targetValue: num(a, 'peso_objetivo'),
          horizon: str(a, 'plazo', false),
          targetDate: fecha,
          why: str(a, 'por_que', false),
          notes: null,
          blockedBy: num(a, 'depende_de'),
        },
        (str(a, 'pasos', false) ?? '').split('|'),
      );
      return { id };
    },
  },
  {
    name: 'agregar_paso_meta',
    description: 'Agrega un paso a una meta existente. Usa consultar_metas para el id.',
    parameters: {
      type: 'object',
      properties: { meta_id: { type: 'integer', description: 'Id de la meta.' }, paso: { type: 'string', description: 'El paso.' } },
      required: ['meta_id', 'paso'],
    },
    writes: true,
    summarize: (a) => `Paso nuevo en la meta #${a.meta_id}: ${a.paso}`,
    run: async (db, a) => {
      await addGoalStep(db, int(a, 'meta_id'), str(a, 'paso')!);
      return { ok: true };
    },
  },
  {
    name: 'cambiar_estado_meta',
    description: 'Marca una meta como lograda, en espera, descartada o de nuevo activa.',
    parameters: {
      type: 'object',
      properties: {
        meta_id: { type: 'integer', description: 'Id de la meta.' },
        estado: { type: 'string', description: 'Estado nuevo.', enum: ['activa', 'en_espera', 'lograda', 'descartada'] },
      },
      required: ['meta_id', 'estado'],
    },
    writes: true,
    summarize: (a) => `Meta #${a.meta_id} → ${String(a.estado).replace('_', ' ')}`,
    run: async (db, a) => {
      await setGoalStatus(db, int(a, 'meta_id'), str(a, 'estado') as GoalStatus);
      return { ok: true };
    },
  },
  {
    name: 'consultar_retos',
    description:
      'Lista los retos de Deivid (gym por semana, hora de levantarse, hoja de vida diaria, aprender algo, reto de código...) con lo que lleva en el periodo, si ya lo cumplió y su racha.',
    parameters: { type: 'object', properties: {}, required: [] },
    writes: false,
    summarize: () => 'Consultar retos',
    run: async (db) =>
      (await getChallengeViews(db)).map((c) => ({
        id: c.id,
        reto: c.title,
        tipo: c.kind === 'manual' ? 'se marca a mano' : 'se mide solo con marcadores',
        periodo: c.period,
        lleva: `${c.done}/${c.target} ${c.periodLabel}`,
        cumplido: c.met,
        racha: c.streak,
        mejor_racha: c.best,
        detalle: c.hint,
      })),
  },
  {
    name: 'marcar_reto',
    description:
      'Marca como hecho un reto manual ("ya mandé la hoja de vida", "hoy aprendí X", "terminé el reto de código"). Usa consultar_retos para el id. Los retos automáticos (gym, despertar, estudio, comidas...) NO se marcan: se miden solos.',
    parameters: {
      type: 'object',
      properties: {
        reto_id: { type: 'integer', description: 'Id del reto.' },
        nota: { type: 'string', description: 'Detalle corto en sus palabras (a qué empresa, qué aprendió, qué ejercicio).' },
      },
      required: ['reto_id'],
    },
    writes: true,
    summarize: (a) => `Reto #${a.reto_id} hecho${a.nota ? `: ${a.nota}` : ''}`,
    run: async (db, a) => ({ id: await checkChallenge(db, int(a, 'reto_id'), str(a, 'nota', false), nowLocalIso()) }),
  },
  {
    name: 'crear_reto',
    description:
      'Crea un reto nuevo. Casi todo se mide solo con los datos de LiveOps (marcadores, comidas, gastos, estudio, peso, metas, colección); manual es para lo demás (hoja de vida, aprender algo). ' +
      'periodo: dia o semana; meta: cuántas veces en el periodo (ej. gym 5 por semana; hoja de vida 1 por día).',
    parameters: {
      type: 'object',
      properties: {
        titulo: { type: 'string', description: 'Nombre corto del reto.' },
        tipo: {
          type: 'string',
          description:
            'Cómo se mide: manual (lo marca él), gym, despertar/dormir/llegar_trabajo (con hora_objetivo), estudio (umbral = minutos al día), comidas (umbral = comidas al día), calorias (umbral = límite kcal), sin_salidas, pesarse, ahorro (abonos a metas), coleccion (obras terminadas).',
          enum: ['manual', 'gym', 'despertar', 'dormir', 'llegar_trabajo', 'estudio', 'comidas', 'calorias', 'sin_salidas', 'pesarse', 'ahorro', 'coleccion'],
        },
        umbral: { type: 'number', description: 'Umbral según el tipo (minutos, comidas, kcal). Vacío = el de siempre.' },
        periodo: { type: 'string', description: 'Periodo.', enum: ['dia', 'semana'] },
        meta: { type: 'integer', description: 'Veces por periodo.' },
        hora_objetivo: { type: 'string', description: 'HH:MM, solo para despertar.' },
        categoria: { type: 'string', description: 'Categoría.', enum: ['salud', 'trabajo', 'aprender', 'codigo', 'plata', 'otro'] },
      },
      required: ['titulo', 'tipo', 'periodo', 'meta'],
    },
    writes: true,
    summarize: (a) => `Reto nuevo: ${a.titulo} (${a.meta} por ${a.periodo === 'dia' ? 'día' : 'semana'}${a.hora_objetivo ? `, antes de ${a.hora_objetivo}` : ''})`,
    run: async (db, a) => ({
      id: await saveChallenge(db, null, {
        title: str(a, 'titulo')!,
        kind: str(a, 'tipo') as ChallengeKind,
        period: str(a, 'periodo') as ChallengePeriod,
        target: int(a, 'meta'),
        targetTime: time(a, 'hora_objetivo'),
        threshold: num(a, 'umbral'),
        category: (str(a, 'categoria', false) ?? 'otro') as ChallengeCategory,
      }),
    }),
  },
  // ─── Lo que faltaba para que Saiky haga todo lo de la app ──────────────────
  {
    name: 'crear_deuda',
    description: 'Crea una deuda nueva en Cartera (tarjeta, crédito, préstamo personal, compra a cuotas).',
    parameters: {
      type: 'object',
      properties: {
        nombre: { type: 'string', description: 'Nombre corto (ej. "Celular Claro").' },
        acreedor: { type: 'string', description: 'A quién se le debe (banco, tienda, persona).' },
        tipo: { type: 'string', description: 'Tipo.', enum: ['installments', 'credit_card', 'revolving', 'personal', 'loan'] },
        saldo: { type: 'integer', description: 'Lo que debe hoy, en pesos.' },
        monto_original: { type: 'integer', description: 'Monto inicial (si no lo sabe, igual al saldo).' },
        cuota: { type: 'integer', description: 'Cuota mensual en pesos, si tiene.' },
        dia_pago: { type: 'integer', description: 'Día del mes en que se paga (1–31).' },
        quien_paga: { type: 'string', description: 'me, stepfather, father u otro nombre. Por defecto me.' },
        notas: { type: 'string', description: 'Notas (interés, condiciones).' },
      },
      required: ['nombre', 'acreedor', 'tipo', 'saldo'],
    },
    writes: true,
    summarize: (a) => `Deuda nueva: ${a.nombre} con ${a.acreedor} · ${cop(Number(a.saldo))}`,
    run: async (db, a) => {
      const saldo = int(a, 'saldo');
      const dia = num(a, 'dia_pago');
      if (dia != null && (dia < 1 || dia > 31)) throw new ToolArgError('"dia_pago" va de 1 a 31.');
      return {
        id: await createDebt(db, {
          name: str(a, 'nombre')!,
          creditor: str(a, 'acreedor')!,
          kind: str(a, 'tipo') as DebtKind,
          originalAmount: a.monto_original != null ? int(a, 'monto_original') : saldo,
          balance: saldo,
          installment: a.cuota != null ? int(a, 'cuota') : null,
          dueDay: dia,
          interestNote: null,
          payer: str(a, 'quien_paga', false) ?? 'me',
          notes: str(a, 'notas', false),
        }),
      };
    },
  },
  {
    name: 'gestionar_evento',
    description: 'Marca un evento de la agenda como hecho (o lo desmarca), lo mueve de fecha/hora o lo renombra. Usa consultar_agenda para el id.',
    parameters: {
      type: 'object',
      properties: {
        evento_id: { type: 'integer', description: 'Id del evento.' },
        accion: { type: 'string', description: 'Qué hacer.', enum: ['hecho', 'mover', 'renombrar'] },
        fecha: { type: 'string', description: 'Nueva fecha YYYY-MM-DD (mover).' },
        hora: { type: 'string', description: 'Nueva hora HH:MM (mover).' },
        titulo: { type: 'string', description: 'Nuevo título (renombrar).' },
      },
      required: ['evento_id', 'accion'],
    },
    writes: true,
    summarize: (a) =>
      a.accion === 'hecho'
        ? `Evento #${a.evento_id} hecho / no hecho`
        : a.accion === 'mover'
          ? `Mover evento #${a.evento_id} a ${a.fecha ?? ''} ${a.hora ?? ''}`
          : `Renombrar evento #${a.evento_id}: ${a.titulo}`,
    run: async (db, a) => {
      const id = int(a, 'evento_id');
      if (str(a, 'accion') === 'hecho') {
        await toggleEvent(db, id);
      } else {
        const e = await db.getFirstAsync<{ title: string; date: string; time: string | null; end_time: string | null; activity: string | null; remind: number; notes: string | null }>(
          'SELECT * FROM events WHERE id = ?',
          id,
        );
        if (!e) throw new ToolArgError(`No existe el evento #${id}.`);
        await updateEvent(db, id, {
          title: str(a, 'titulo', false) ?? e.title,
          date: a.fecha ? date(a, 'fecha') : e.date,
          time: time(a, 'hora') ?? e.time,
          endTime: e.end_time,
          activity: e.activity,
          remind: !!e.remind,
          notes: e.notes,
        });
      }
      await syncReminders(db);
      return { ok: true };
    },
  },
  {
    name: 'agregar_bloque_rutina',
    description: 'Agrega un bloque fijo a la rutina semanal (ej. "gym lunes a viernes 5:00–6:30").',
    parameters: {
      type: 'object',
      properties: {
        titulo: { type: 'string', description: 'Qué es.' },
        dias: { type: 'string', description: 'Días de la semana como números separados por coma: 0=domingo, 1=lunes … 6=sábado.' },
        inicio: { type: 'string', description: 'HH:MM' },
        fin: { type: 'string', description: 'HH:MM (opcional).' },
        categoria: { type: 'string', description: 'Categoría.', enum: ACTIVITY_CATEGORIES },
      },
      required: ['titulo', 'dias', 'inicio'],
    },
    writes: true,
    summarize: (a) => `Rutina: ${a.titulo} · días ${a.dias} · ${a.inicio}${a.fin ? `–${a.fin}` : ''}`,
    run: async (db, a) => {
      const days = String(a.dias ?? '')
        .split(',')
        .map((x) => Number(x.trim()))
        .filter((n) => Number.isInteger(n) && n >= 0 && n <= 6);
      if (!days.length) throw new ToolArgError('"dias" debe tener números de 0 (domingo) a 6 (sábado).');
      await addRoutineBlock(db, { title: str(a, 'titulo')!, weekdays: days, startTime: time(a, 'inicio')!, endTime: time(a, 'fin'), category: str(a, 'categoria', false) });
      return { ok: true };
    },
  },
  {
    name: 'movimientos_detectados',
    description:
      'Lista los movimientos que el lector sacó de las notificaciones del banco y están esperando confirmación. Para confirmar uno, registra el gasto/compra/ingreso/pago con su notificacion_id; para descartarlo, ignorar_movimiento_detectado.',
    parameters: { type: 'object', properties: {}, required: [] },
    writes: false,
    summarize: () => 'Ver movimientos detectados',
    run: async (db) =>
      (await getPendingNotifications(db)).slice(0, 20).map((n) => ({
        notificacion_id: n.id,
        fecha: n.posted_at,
        app: n.parsed_source ?? n.package_name,
        tipo_probable: n.parsed_kind,
        monto: n.parsed_amount,
        comercio: n.parsed_merchant,
        texto: `${n.title ?? ''} ${n.text ?? ''}`.trim().slice(0, 160),
      })),
  },
  {
    name: 'ignorar_movimiento_detectado',
    description: 'Descarta un movimiento detectado que NO es real o ya estaba registrado (no toca saldos).',
    parameters: { type: 'object', properties: { notificacion_id: { type: 'integer', description: 'Id.' } }, required: ['notificacion_id'] },
    writes: true,
    summarize: (a) => `Ignorar movimiento detectado #${a.notificacion_id}`,
    run: async (db, a) => {
      await ignoreNotification(db, int(a, 'notificacion_id'));
      return { ok: true };
    },
  },
  {
    name: 'gestionar_reto',
    description: 'Pausa o reactiva un reto, o quita la última marca de hoy de un reto manual. Usa consultar_retos para el id.',
    parameters: {
      type: 'object',
      properties: {
        reto_id: { type: 'integer', description: 'Id.' },
        accion: { type: 'string', description: 'Qué hacer.', enum: ['pausar', 'reactivar', 'quitar_marca_hoy'] },
      },
      required: ['reto_id', 'accion'],
    },
    writes: true,
    summarize: (a) => `Reto #${a.reto_id}: ${String(a.accion).replace(/_/g, ' ')}`,
    run: async (db, a) => {
      const id = int(a, 'reto_id');
      const accion = str(a, 'accion');
      if (accion === 'quitar_marca_hoy') await undoLastCheck(db, id, toDateKey(new Date()));
      else await setChallengeActive(db, id, accion === 'reactivar');
      return { ok: true };
    },
  },
  {
    name: 'ajustar_limite',
    description: 'Cambia un límite: el tope mensual de gasto de una categoría (comida, salidas...) o la meta diaria de calorías.',
    parameters: {
      type: 'object',
      properties: {
        que: { type: 'string', description: 'Qué límite.', enum: [...EXPENSE_CATEGORIES.map((c) => `gasto_${c}`), 'calorias_diarias'] },
        valor: { type: 'integer', description: 'Pesos por mes (gasto) o kcal por día. 0 = quitar el límite.' },
      },
      required: ['que', 'valor'],
    },
    writes: true,
    summarize: (a) => (a.que === 'calorias_diarias' ? `Meta de calorías → ${a.valor} kcal/día` : `Límite de ${String(a.que).replace('gasto_', '')} → ${cop(Number(a.valor))}/mes`),
    run: async (db, a) => {
      const que = str(a, 'que')!;
      const valor = Number(a.valor);
      if (!Number.isSafeInteger(valor) || valor < 0) throw new ToolArgError('"valor" debe ser un entero de 0 o más.');
      await setSetting(db, que === 'calorias_diarias' ? 'kcal_goal' : `budget_${que.replace('gasto_', '')}`, String(valor));
      return { ok: true };
    },
  },
  {
    name: 'recordar',
    description:
      'Guarda algo que Deivid quiere que recuerdes siempre (gustos, personas, reglas, datos de su vida: "mi novia se llama…", "no me hables de X", "mi jefe es…"). Úsalo también cuando te corrija una preferencia.',
    parameters: {
      type: 'object',
      properties: { dato: { type: 'string', description: 'El dato en una frase corta, en tercera persona ("Deivid prefiere…").' } },
      required: ['dato'],
    },
    writes: true,
    summarize: (a) => `Recordar: ${a.dato}`,
    run: async (db, a) => ({ id: await addMemory(db, str(a, 'dato')!) }),
  },
  {
    name: 'olvidar',
    description: 'Borra un recuerdo guardado (el id viene en la lista de recuerdos de tus instrucciones).',
    parameters: { type: 'object', properties: { recuerdo_id: { type: 'integer', description: 'Id del recuerdo.' } }, required: ['recuerdo_id'] },
    writes: true,
    summarize: (a) => `Olvidar el recuerdo #${a.recuerdo_id}`,
    run: async (db, a) => {
      await deleteMemory(db, int(a, 'recuerdo_id'));
      return { ok: true };
    },
  },
  // ─── Sueño (pantallazo de Honor Health) y pagos del mes ─────────────────────
  {
    name: 'registrar_sueno',
    description:
      'Guarda una noche de sueño. Úsala cuando mande el pantallazo de "Dormir" de Honor Health (o diga a qué hora se durmió y despertó). Lee: fecha del día en que despertó, hora en que se quedó dormido, hora en que despertó, tiempo en cama, minutos de sueño profundo, liviano y REM, y veces que despertó.',
    parameters: {
      type: 'object',
      properties: {
        fecha: { type: 'string', description: 'YYYY-MM-DD del día en que despertó.' },
        dormido: { type: 'string', description: 'HH:MM en que se quedó dormido.' },
        desperto: { type: 'string', description: 'HH:MM en que despertó.' },
        en_cama_min: { type: 'number', description: 'Tiempo en cama en minutos (5 h 27 min = 327).' },
        profundo_min: { type: 'number', description: 'Sueño profundo en minutos.' },
        liviano_min: { type: 'number', description: 'Sueño liviano/ligero en minutos.' },
        rem_min: { type: 'number', description: 'Sueño REM en minutos.' },
        despertares: { type: 'number', description: 'Veces que despertó.' },
      },
      required: ['fecha'],
    },
    writes: true,
    summarize: (a) => `Sueño ${a.fecha}: ${a.dormido ?? '?'} → ${a.desperto ?? '?'}${a.en_cama_min ? ` (${hm(Number(a.en_cama_min))})` : ''}`,
    run: async (db, a) => {
      const log = await upsertSleep(db, {
        date: date(a, 'fecha'),
        sleptAt: time(a, 'dormido'),
        wokeAt: time(a, 'desperto'),
        inBedMin: num(a, 'en_cama_min'),
        deepMin: num(a, 'profundo_min'),
        lightMin: num(a, 'liviano_min'),
        remMin: num(a, 'rem_min'),
        awakeCount: num(a, 'despertares'),
      });
      const s = summarizeSleep(await getSleepLogs(db, 7));
      return { guardado: log, promedio_7_dias: hm(s.avgMin), noches_menos_de_6h: s.under6 };
    },
  },
  {
    name: 'consultar_sueno',
    description: 'Noches de sueño guardadas y promedios (duración, hora de acostarse y de despertar, % de sueño profundo, noches con menos de 6 h).',
    parameters: { type: 'object', properties: { dias: { type: 'number', description: 'Cuántos días hacia atrás (por defecto 14).' } }, required: [] },
    writes: false,
    summarize: () => 'Consultar sueño',
    run: async (db, a) => {
      const logs = await getSleepLogs(db, num(a, 'dias') ?? 14);
      const s = summarizeSleep(logs);
      return {
        resumen: { ...s, promedio: hm(s.avgMin) },
        noches: logs.map((l) => ({ fecha: l.date, dormido: l.slept_at?.slice(11, 16), desperto: l.woke_at?.slice(11, 16), en_cama: hm(l.in_bed_min), profundo_min: l.deep_min, rem_min: l.rem_min })),
      };
    },
  },
  {
    name: 'consultar_pagos_mes',
    description: 'Lista de pagos del mes (fijos como internet, gym, servicios, suscripciones, y cuotas de deudas) con cuáles ya pagó y cuánto falta. Úsala para "¿qué me falta pagar?" o para preguntarle si ya pagó algo.',
    parameters: { type: 'object', properties: { mes: { type: 'string', description: 'YYYY-MM. Por defecto el actual.' } }, required: [] },
    writes: false,
    summarize: (a) => `Pagos de ${a.mes ?? 'este mes'}`,
    run: async (db, a) => {
      const month = str(a, 'mes', false) ?? currentMonth();
      const bills = await getMonthBills(db, month);
      const pend = bills.filter((b) => !b.paid);
      return {
        mes: month,
        pagados: bills.filter((b) => b.paid).map((b) => b.name),
        pendientes: pend.map((b) => ({ nombre: b.name, monto: b.amountMinor, moneda: b.currency, dia: b.day, variable: b.variable })),
        total_pendiente_cop: pend.filter((b) => b.currency === 'COP').reduce((x, b) => x + b.amountMinor, 0),
      };
    },
  },
  {
    name: 'marcar_pago_fijo',
    description: 'Marca un pago fijo del mes como pagado (o lo desmarca). Solo marca la lista; si además quiere registrar el gasto, usa registrar_gasto. Las cuotas de deudas se marcan solas al registrar el pago con pago_deuda.',
    parameters: {
      type: 'object',
      properties: {
        nombre: { type: 'string', description: 'Nombre aproximado: internet, gym, agua, parqueadero...' },
        pagado: { type: 'boolean', description: 'true = pagado, false = desmarcar.' },
        mes: { type: 'string', description: 'YYYY-MM. Por defecto el actual.' },
        monto: { type: 'number', description: 'Lo que pagó de verdad, si fue distinto (pesos).' },
      },
      required: ['nombre'],
    },
    writes: true,
    summarize: (a) => `${a.pagado === false ? 'Desmarcar' : 'Pagado'}: ${a.nombre}`,
    run: async (db, a) => {
      const r = await findRecurring(db, str(a, 'nombre')!);
      if (!r) throw new ToolArgError(`No encontré el pago fijo "${a.nombre}". Usa consultar_pagos_mes para ver los nombres o crear_pago_fijo.`);
      await setBillPaid(db, r.id, str(a, 'mes', false) ?? currentMonth(), a.pagado !== false, num(a, 'monto'));
      return { ok: true, pago: r.name };
    },
  },
  {
    name: 'crear_pago_fijo',
    description: 'Agrega un pago que se repite (servicio, suscripción, arriendo, gym) a la lista mensual.',
    parameters: {
      type: 'object',
      properties: {
        nombre: { type: 'string', description: 'Nombre.' },
        monto: { type: 'number', description: 'Monto en pesos (o en dólares si moneda = USD).' },
        moneda: { type: 'string', enum: ['COP', 'USD'], description: 'Por defecto COP.' },
        dia: { type: 'number', description: 'Día del mes en que se paga.' },
        cada_meses: { type: 'number', description: 'Cada cuántos meses (por defecto 1).' },
        variable: { type: 'boolean', description: 'true si el monto cambia cada mes (agua, luz).' },
        categoria: { type: 'string', description: 'servicios, suscripciones, salud, transporte, vivienda...' },
        pagar_con: { type: 'string', description: 'bancolombia, tarjeta, falabella, efectivo. Por defecto bancolombia.' },
      },
      required: ['nombre', 'monto'],
    },
    writes: true,
    summarize: (a) => `Pago fijo: ${a.nombre} ${a.monto}${a.moneda === 'USD' ? ' USD' : ''}${a.dia ? ` · día ${a.dia}` : ''}`,
    run: async (db, a) => {
      const currency = a.moneda === 'USD' ? 'USD' : 'COP';
      const amount = num(a, 'monto') ?? 0;
      return {
        id: await addRecurring(db, {
          name: str(a, 'nombre')!,
          amountMinor: currency === 'USD' ? Math.round(amount * 100) : Math.round(amount),
          currency,
          day: num(a, 'dia'),
          everyMonths: num(a, 'cada_meses') ?? 1,
          variable: a.variable === true,
          category: str(a, 'categoria', false),
          payWith: str(a, 'pagar_con', false) ?? 'bancolombia',
        }),
      };
    },
  },
  // ─── Teléfono: alarmas, música, Spotify, Maps ───────────────────────────────
  {
    name: 'poner_alarma',
    description: 'Pone una alarma en la app Reloj del teléfono (suena aunque LiveOps esté cerrada). Para avisos dentro de LiveOps usa crear_evento con recordatorio.',
    parameters: {
      type: 'object',
      properties: {
        hora: { type: 'string', description: 'HH:MM en 24 horas.' },
        etiqueta: { type: 'string', description: 'Texto de la alarma (ej. "Gym").' },
        dias: { type: 'string', description: 'Opcional, para que se repita: lun,mar,mie,jue,vie,sab,dom separados por coma.' },
      },
      required: ['hora'],
    },
    writes: true,
    summarize: (a) => `Alarma ${a.hora}${a.etiqueta ? ` · ${a.etiqueta}` : ''}${a.dias ? ` · ${a.dias}` : ''}`,
    run: async (_db, a) => {
      const hhmm = time(a, 'hora')!;
      const map: Record<string, number> = { dom: 1, lun: 2, mar: 3, mie: 4, jue: 5, vie: 6, sab: 7 };
      const days = String(a.dias ?? '')
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .split(',')
        .map((d) => map[d.trim().slice(0, 3)])
        .filter(Boolean);
      const r = Phone.setAlarm(Number(hhmm.slice(0, 2)), Number(hhmm.slice(3)), str(a, 'etiqueta', false) ?? 'Saiky', days);
      if (r !== 'ok') throw new ToolArgError(r === 'sin_app_reloj' ? 'El teléfono no aceptó crear la alarma (no encontré la app Reloj).' : 'Esta versión de la app no puede crear alarmas.');
      return { ok: true, hora: hhmm };
    },
  },
  {
    name: 'controlar_musica',
    description: 'Controla la música que está sonando en el teléfono (Spotify, YouTube Music...): siguiente, anterior, pausa, reproducir, volumen o decir qué suena.',
    parameters: {
      type: 'object',
      properties: {
        accion: { type: 'string', description: 'Qué hacer.', enum: ['siguiente', 'anterior', 'pausa', 'reproducir', 'subir_volumen', 'bajar_volumen', 'que_suena'] },
      },
      required: ['accion'],
    },
    writes: true,
    summarize: (a) => `Música: ${String(a.accion).replace('_', ' ')}`,
    run: async (_db, a) => {
      const r = Phone.mediaControl(str(a, 'accion')!);
      if (!r.ok) {
        const why: Record<string, string> = {
          nada_sonando: 'No hay ninguna app de música abierta. Pídeme que abra Spotify primero.',
          sin_permiso_notificaciones: 'Para controlar la música necesito el acceso a notificaciones de LiveOps (Ajustes → Acceso a notificaciones).',
          no_soportado: 'Esta versión de la app no puede controlar la música.',
        };
        throw new ToolArgError(why[r.error ?? ''] ?? `No se pudo: ${r.error}`);
      }
      return r;
    },
  },
  {
    name: 'abrir_spotify',
    description: 'Abre Spotify buscando una canción, artista o playlist. Spotify no deja que otra app le dé play directo: queda abierta la búsqueda y él toca play (o luego controlar_musica → reproducir).',
    parameters: { type: 'object', properties: { busqueda: { type: 'string', description: 'Qué buscar. Vacío = solo abrir.' } }, required: [] },
    writes: true,
    summarize: (a) => (a.busqueda ? `Spotify: buscar "${a.busqueda}"` : 'Abrir Spotify'),
    run: async (_db, a) => {
      const q = str(a, 'busqueda', false);
      const url = q ? `spotify:search:${encodeURIComponent(q)}` : 'spotify:';
      try {
        await Linking.openURL(url);
      } catch {
        await Linking.openURL(`https://open.spotify.com/search/${encodeURIComponent(q ?? '')}`);
      }
      return { ok: true };
    },
  },
  {
    name: 'navegar_a',
    description: 'Abre Google Maps: con modo "ruta" arranca la navegación hacia el lugar; con "buscar" muestra el lugar o locales cercanos.',
    parameters: {
      type: 'object',
      properties: {
        lugar: { type: 'string', description: 'Dirección, nombre del local o "gasolinera cerca".' },
        modo: { type: 'string', description: 'Qué hacer.', enum: ['ruta', 'buscar'] },
        transporte: { type: 'string', description: 'Para ruta: moto, carro, caminando o transporte.', enum: ['moto', 'carro', 'caminando', 'transporte'] },
      },
      required: ['lugar'],
    },
    writes: true,
    summarize: (a) => `Maps: ${a.modo === 'buscar' ? 'buscar' : 'ruta a'} ${a.lugar}`,
    run: async (_db, a) => {
      const q = encodeURIComponent(str(a, 'lugar')!);
      const modo = str(a, 'modo', false) ?? 'ruta';
      const t = { moto: 'l', carro: 'd', caminando: 'w', transporte: 'r' }[str(a, 'transporte', false) ?? 'moto'] ?? 'l';
      const url = modo === 'buscar' ? `geo:0,0?q=${q}` : `google.navigation:q=${q}&mode=${t}`;
      try {
        await Linking.openURL(url);
      } catch {
        await Linking.openURL(`https://www.google.com/maps/search/?api=1&query=${q}`);
      }
      return { ok: true };
    },
  },
  {
    name: 'escribir_whatsapp',
    description:
      'Abre WhatsApp con el mensaje ya escrito para un contacto de su agenda ("escríbele a Steven que voy tarde"). WhatsApp no deja que otra app envíe sola: queda listo y él toca enviar. Escribe el mensaje como lo diría él, en primera persona.',
    parameters: {
      type: 'object',
      properties: {
        contacto: { type: 'string', description: 'Nombre como lo tiene guardado (o un número).' },
        mensaje: { type: 'string', description: 'Texto del mensaje.' },
      },
      required: ['contacto', 'mensaje'],
    },
    writes: true,
    summarize: (a) => `WhatsApp a ${a.contacto}: "${String(a.mensaje).slice(0, 60)}"`,
    run: async (_db, a) => {
      const c = await findPhone(str(a, 'contacto')!);
      await Linking.openURL(`https://wa.me/${c.number}?text=${encodeURIComponent(str(a, 'mensaje')!)}`);
      return { ok: true, para: c.name };
    },
  },
  {
    name: 'llamar',
    description: 'Abre el marcador con el número de un contacto listo para llamar (él toca el botón verde).',
    parameters: { type: 'object', properties: { contacto: { type: 'string', description: 'Nombre o número.' } }, required: ['contacto'] },
    writes: true,
    summarize: (a) => `Llamar a ${a.contacto}`,
    run: async (_db, a) => {
      const c = await findPhone(str(a, 'contacto')!);
      await Linking.openURL(`tel:+${c.number}`);
      return { ok: true, a: c.name };
    },
  },
  {
    name: 'datos_semana',
    description:
      'Números de la semana (lunes a hoy) contra la anterior: gasto por categoría, días de gym, sueño, comidas, despertares y retos. Úsala para el análisis semanal y para "¿cómo voy esta semana?".',
    parameters: { type: 'object', properties: {}, required: [] },
    writes: false,
    summarize: () => 'Datos de la semana',
    run: (db) => weekNumbers(db),
  },
  {
    name: 'registro_del_dia',
    description:
      'Todo lo que ya quedó guardado en una fecha: marcadores (levantada, gym, trabajo, casa), comidas, actividades y ejercicio, plata, agenda, retos, sueño y el diario. ÚSALA PRIMERO en el resumen del día, para no duplicar y para agregar solo lo que falta.',
    parameters: { type: 'object', properties: { fecha: { type: 'string', description: 'YYYY-MM-DD. Por defecto hoy.' } }, required: [] },
    writes: false,
    summarize: (a) => `Registro del ${a.fecha ?? 'día'}`,
    run: (db, a) => getDayRecord(db, str(a, 'fecha', false) ?? toDateKey(new Date())),
  },
  {
    name: 'guardar_diario',
    description: 'Guarda el resumen del día en el diario (lo que contó, en limpio y en primera persona) y cómo se sintió. Úsala al final del resumen del día.',
    parameters: {
      type: 'object',
      properties: {
        texto: { type: 'string', description: 'Resumen del día en limpio, en orden, primera persona.' },
        animo: { type: 'string', description: 'Cómo se sintió, si lo dijo.', enum: ['feliz', 'bien', 'normal', 'cansado', 'estresado', 'triste'] },
        fecha: { type: 'string', description: 'YYYY-MM-DD. Por defecto hoy.' },
      },
      required: ['texto'],
    },
    writes: true,
    summarize: (a) => `Diario: "${String(a.texto).slice(0, 60)}…"`,
    run: async (db, a) => {
      await saveJournal(db, str(a, 'fecha', false) ?? toDateKey(new Date()), str(a, 'texto')!, str(a, 'animo', false));
      return { ok: true };
    },
  },
  {
    name: 'buscar_en_mis_cosas',
    description:
      'Busca en TODO lo suyo: reseñas de la colección, metas y pasos, diario, lo que pidió recordar, agenda, retos, plata, comidas y actividades. Úsala cuando pregunte por algo que pasó o que dijo ("¿qué opiné de…?", "¿cuándo compré…?", "¿qué conté del lunes?"). Pasa 1–4 palabras clave, no la frase entera.',
    parameters: { type: 'object', properties: { palabras: { type: 'string', description: 'Palabras clave, ej. "fool night", "moto", "Geraldine".' } }, required: ['palabras'] },
    writes: false,
    summarize: (a) => `Buscar: ${a.palabras}`,
    run: async (db, a) => {
      const hits = await searchEverything(db, str(a, 'palabras')!);
      return hits.length ? { resultados: hits } : { resultados: [], nota: 'No encontré nada con esas palabras; prueba con otras.' };
    },
  },
  {
    name: 'estado_dieta_hoy',
    description:
      'Para el coach de dieta: lo que comió hoy (con hora y calorías), meta de calorías, lo que quemó en ejercicio, lo que le queda, peso actual y meta de peso. Úsala antes de sugerirle qué comer.',
    parameters: { type: 'object', properties: {}, required: [] },
    writes: false,
    summarize: () => 'Estado de la dieta hoy',
    run: async (db) => {
      const today = toDateKey(new Date());
      const [meals, kcal, burned, weight] = await Promise.all([
        getMealsForDate(db, today),
        getKcalGoal(db),
        getExerciseKcalForDate(db, today),
        db.getFirstAsync<{ weight_kg: number | null }>('SELECT weight_kg FROM body_metrics WHERE weight_kg IS NOT NULL ORDER BY measured_at DESC LIMIT 1'),
      ]);
      const eaten = meals.reduce((s, m) => s + (m.calories ?? 0), 0);
      return {
        hora: new Date().toTimeString().slice(0, 5),
        comidas: meals.map((m) => ({ hora: m.eaten_at.slice(11, 16), tipo: m.meal_type, que: m.description, kcal: m.calories })),
        meta_kcal: kcal.goal,
        comido_kcal: eaten,
        quemado_ejercicio_kcal: burned,
        le_quedan_kcal: kcal.goal + burned - eaten,
        peso_actual: weight?.weight_kg ?? null,
      };
    },
  },
  {
    name: 'registrar_animo',
    description: 'Guarda cómo se siente hoy (o el día que diga): "me siento cansado", "hoy estoy feliz".',
    parameters: {
      type: 'object',
      properties: {
        animo: { type: 'string', enum: ['feliz', 'bien', 'normal', 'cansado', 'estresado', 'triste'], description: 'Cómo se siente.' },
        fecha: { type: 'string', description: 'YYYY-MM-DD. Por defecto hoy.' },
      },
      required: ['animo'],
    },
    writes: true,
    summarize: (a) => `Ánimo: ${a.animo}`,
    run: async (db, a) => {
      const m = str(a, 'animo')!;
      if (!moodInfo(m)) throw new ToolArgError(`Ánimo no válido: ${m}`);
      await setMood(db, str(a, 'fecha', false) ?? toDateKey(new Date()), m as MoodKey);
      return { ok: true };
    },
  },
  {
    name: 'no_puedo',
    description:
      'Úsala SIEMPRE que te pidan algo que no puedes hacer con tus herramientas: deja anotado qué pidió y por qué no se pudo, para construirlo después. Luego explícale el porqué con claridad.',
    parameters: {
      type: 'object',
      properties: {
        pedido: { type: 'string', description: 'Lo que pidió, corto.' },
        motivo: {
          type: 'string',
          description: 'Por qué no: no_existe_aun (la app no tiene esa función), falta_permiso, falta_configuracion (clave, cuenta), limite_android, limite_de_otra_app, otro.',
          enum: ['no_existe_aun', 'falta_permiso', 'falta_configuracion', 'limite_android', 'limite_de_otra_app', 'otro'],
        },
        detalle: { type: 'string', description: 'Explicación corta del porqué.' },
      },
      required: ['pedido', 'motivo'],
    },
    writes: false,
    summarize: (a) => `No puedo: ${a.pedido}`,
    run: async (db, a) => ({ id: await addGap(db, str(a, 'pedido')!, str(a, 'motivo')!, str(a, 'detalle', false)) }),
  },
  {
    name: 'registrar_ejercicio',
    description:
      'Registra ejercicio con duración e intensidad; la app calcula las calorías quemadas con su tabla MET y el peso actual (escudo de calorías del día).',
    parameters: {
      type: 'object',
      properties: {
        ejercicio: { type: 'string', description: 'Tipo.', enum: EXERCISES.map((e) => e.key) },
        minutos: { type: 'integer', description: 'Duración en minutos.' },
        intensidad: { type: 'string', description: 'Intensidad.', enum: ['baja', 'media', 'alta'] },
        inicio: { type: 'string', description: 'HH:MM, opcional.' },
        fecha: { type: 'string', description: 'YYYY-MM-DD. Por defecto hoy.' },
      },
      required: ['ejercicio', 'minutos'],
    },
    writes: true,
    summarize: (a) => `Ejercicio: ${EXERCISES.find((e) => e.key === a.ejercicio)?.label ?? a.ejercicio} ${a.minutos} min (${a.intensidad ?? 'media'})`,
    run: async (db, a) => {
      const key = str(a, 'ejercicio')!;
      const ex = EXERCISES.find((e) => e.key === key);
      if (!ex) throw new ToolArgError(`Ejercicio no válido: ${key}`);
      const minutes = int(a, 'minutos');
      const intensity = (str(a, 'intensidad', false) ?? 'media') as Intensity;
      if (!['baja', 'media', 'alta'].includes(intensity)) throw new ToolArgError('Intensidad: baja, media o alta.');
      const d = a.fecha ? date(a, 'fecha') : toDateKey(new Date());
      const h = time(a, 'inicio') ?? nowLocalIso().slice(11, 16);
      const kcal = exerciseKcalFor(key, intensity, minutes, await getLatestWeight(db));
      await logExercise(db, { label: ex.label, minutes, kcal, startedAt: `${d} ${h}:00`, source: 'asistente' });
      return { kcal_quemadas: kcal };
    },
  },
  {
    name: 'registrar_marcador',
    description:
      'Marca un momento exacto del día: salió o llegó al trabajo, a casa o al gym, se despertó, se durmió, o comió. Con estos marcadores la app calcula cuánto le toma ir y volver del trabajo, la jornada y el gym.',
    parameters: {
      type: 'object',
      properties: {
        tipo: { type: 'string', description: 'Qué pasó.', enum: MARKER_KEYS },
        hora: { type: 'string', description: 'HH:MM.' },
        fecha: { type: 'string', description: 'YYYY-MM-DD. Por defecto hoy.' },
        nota: { type: 'string', description: 'Detalle opcional (para comidas: qué comió).' },
      },
      required: ['tipo', 'hora'],
    },
    writes: true,
    summarize: (a) => `Marcador ${a.hora}: ${markerLabel(String(a.tipo), (a.nota as string) ?? null)}`,
    run: async (db, a) => {
      const tipo = str(a, 'tipo')!;
      if (!MARKER_KEYS.includes(tipo)) throw new ToolArgError(`Tipo no válido: ${tipo}`);
      const d = a.fecha ? date(a, 'fecha') : toDateKey(new Date());
      const h = time(a, 'hora');
      if (!h) throw new ToolArgError('Falta "hora".');
      const id = await addMarker(db, `${d} ${h}:00`);
      await labelMarker(db, id, tipo, str(a, 'nota', false));
      return id;
    },
  },
  {
    name: 'registrar_actividad',
    description:
      'Registra algo que el usuario hizo, con hora de inicio y fin: jugar LoL, diarias de Genshin, estudiar, buscar trabajo, ver TikTok, etc. NO la uses para salir/llegar al trabajo, a casa o al gym, despertarse o dormirse: eso va con registrar_marcador (un marcador por cada momento).',
    parameters: {
      type: 'object',
      properties: {
        actividad: { type: 'string', description: 'Qué hizo, corto: "LoL", "Diarias de Genshin", "Estudiar".' },
        categoria: { type: 'string', description: 'Categoría.', enum: ACTIVITY_CATEGORIES },
        fecha: { type: 'string', description: 'YYYY-MM-DD. Por defecto hoy.' },
        inicio: { type: 'string', description: 'HH:MM.' },
        fin: { type: 'string', description: 'HH:MM. Si no lo sabe, omítelo.' },
        nota: { type: 'string', description: 'Detalle opcional.' },
      },
      required: ['actividad', 'categoria', 'inicio'],
    },
    writes: true,
    summarize: (a) => `${a.actividad} (${a.categoria}) ${a.inicio}${a.fin ? `–${a.fin}` : ''}`,
    run: (db, a) => {
      const cat = str(a, 'categoria')!;
      if (!ACTIVITY_CATEGORIES.includes(cat)) throw new ToolArgError(`Categoría no válida: ${cat}`);
      const d = a.fecha ? date(a, 'fecha') : toDateKey(new Date());
      const ini = time(a, 'inicio');
      if (!ini) throw new ToolArgError('Falta "inicio".');
      const fin = time(a, 'fin');
      return logPastActivity(db, {
        activity: str(a, 'actividad')!,
        category: cat,
        startedAt: `${d} ${ini}:00`,
        endedAt: fin ? `${d} ${fin}:00` : null,
        note: str(a, 'nota', false),
        source: 'asistente',
      });
    },
  },
  {
    name: 'registrar_gasto',
    description: 'Registra un gasto pagado desde Bancolombia (débito, transferencia, efectivo retirado).',
    parameters: {
      type: 'object',
      properties: {
        notificacion_id: { type: 'integer', description: 'Solo si confirma un movimiento detectado (de movimientos_detectados).' },
        monto: { type: 'integer', description: 'Pesos colombianos, entero.' },
        descripcion: { type: 'string', description: 'Qué fue.' },
        categoria: { type: 'string', description: 'Categoría.', enum: EXPENSE_CATEGORIES },
      },
      required: ['monto', 'categoria'],
    },
    writes: true,
    summarize: (a) => `Gasto de ${cop(Number(a.monto))} en ${a.categoria}${a.descripcion ? ` (${a.descripcion})` : ''}`,
    run: (db, a) =>
      addTransaction(db, {
        notificationId: num(a, 'notificacion_id'),
        source: a.notificacion_id != null ? 'notification' : 'manual',
        kind: 'expense',
        amount: int(a, 'monto'),
        affectsAccount: true,
        description: str(a, 'descripcion', false),
        category: str(a, 'categoria'),
      }),
  },
  {
    name: 'registrar_ingreso',
    description: 'Registra plata que entró a Bancolombia (quincena, prima, regalo).',
    parameters: {
      type: 'object',
      properties: {
        notificacion_id: { type: 'integer', description: 'Solo si confirma un movimiento detectado (de movimientos_detectados).' },
        monto: { type: 'integer', description: 'Pesos, entero.' },
        descripcion: { type: 'string', description: 'De dónde vino.' },
      },
      required: ['monto'],
    },
    writes: true,
    summarize: (a) => `Ingreso de ${cop(Number(a.monto))}${a.descripcion ? ` (${a.descripcion})` : ''}`,
    run: (db, a) =>
      addTransaction(db, {
        notificationId: num(a, 'notificacion_id'),
        source: a.notificacion_id != null ? 'notification' : 'manual',
        kind: 'income',
        amount: int(a, 'monto'),
        affectsAccount: true,
        description: str(a, 'descripcion', false),
        category: 'quincena',
      }),
  },
  {
    name: 'registrar_compra_tarjeta',
    description: 'Registra una compra con tarjeta de crédito (Rappi o Falabella): sube la deuda de la tarjeta.',
    parameters: {
      type: 'object',
      properties: {
        notificacion_id: { type: 'integer', description: 'Solo si confirma un movimiento detectado (de movimientos_detectados).' },
        tarjeta: { type: 'string', description: 'Nombre de la tarjeta, ej. "Falabella" o "Rappi".' },
        monto: { type: 'integer', description: 'Pesos, entero.' },
        descripcion: { type: 'string', description: 'Qué se compró.' },
        categoria: { type: 'string', description: 'Categoría.', enum: EXPENSE_CATEGORIES },
      },
      required: ['tarjeta', 'monto'],
    },
    writes: true,
    summarize: (a) => `Compra de ${cop(Number(a.monto))} con ${a.tarjeta}${a.descripcion ? ` (${a.descripcion})` : ''}`,
    run: async (db, a) => {
      const card = await findDebt(db, str(a, 'tarjeta')!, true);
      return addTransaction(db, {
        notificationId: num(a, 'notificacion_id'),
        source: a.notificacion_id != null ? 'notification' : 'manual',
        kind: 'card_purchase',
        amount: int(a, 'monto'),
        affectsAccount: false,
        debtId: card.id,
        description: str(a, 'descripcion', false),
        category: str(a, 'categoria', false),
      });
    },
  },
  {
    name: 'ajustar_saldo_deuda',
    description:
      'Corrige el saldo pendiente de una deuda al valor EXACTO que dice el usuario (ej. "lo que debo en Rappi ahora es 1.250.000"). ' +
      'No es un pago: para abonos usa registrar_pago_deuda. Usa listar_deudas si dudas del nombre.',
    parameters: {
      type: 'object',
      properties: {
        deuda: { type: 'string', description: 'Nombre o acreedor de la deuda (ej. "rappi").' },
        saldo: { type: 'integer', description: 'Saldo nuevo en pesos (0 si ya quedó en ceros).' },
      },
      required: ['deuda', 'saldo'],
    },
    writes: true,
    summarize: (a) => `Saldo de la deuda "${a.deuda}" → ${cop(Number(a.saldo))}`,
    run: async (db, a) => {
      const saldo = Number(a.saldo);
      if (!Number.isSafeInteger(saldo) || saldo < 0) throw new ToolArgError('"saldo" debe ser un entero en pesos (0 o más).');
      const d = await findDebt(db, str(a, 'deuda')!);
      await updateDebt(db, d.id, {
        name: d.name,
        creditor: d.creditor,
        kind: d.kind,
        originalAmount: Math.max(d.original_amount, saldo),
        balance: saldo,
        installment: d.installment,
        dueDay: d.due_day,
        interestNote: d.interest_note,
        payer: d.payer,
        notes: d.notes,
      });
      return { deuda: d.name, antes: d.balance, ahora: saldo, diferencia: saldo - d.balance };
    },
  },
  {
    name: 'ajustar_saldo_cuenta',
    description:
      'Corrige el saldo actual de la cuenta principal (Bancolombia) al valor EXACTO que dice el usuario (ej. "tengo 830 mil en Bancolombia"). No registra gasto ni ingreso: solo cuadra el saldo.',
    parameters: { type: 'object', properties: { saldo: { type: 'integer', description: 'Saldo en pesos.' } }, required: ['saldo'] },
    writes: true,
    summarize: (a) => `Saldo de la cuenta → ${cop(Number(a.saldo))}`,
    run: async (db, a) => {
      const saldo = Number(a.saldo);
      if (!Number.isSafeInteger(saldo)) throw new ToolArgError('"saldo" debe ser un entero en pesos.');
      const acc = await getMainAccount(db);
      if (!acc) throw new ToolArgError('No hay cuenta principal creada.');
      await setAccountBalance(db, acc.id, saldo);
      return { cuenta: acc.name, antes: acc.balance, ahora: saldo };
    },
  },
  {
    name: 'registrar_pago_deuda',
    description: 'Registra un pago o abono a una deuda. Por defecto sale de Bancolombia.',
    parameters: {
      type: 'object',
      properties: {
        notificacion_id: { type: 'integer', description: 'Solo si confirma un movimiento detectado (de movimientos_detectados).' },
        deuda: { type: 'string', description: 'Nombre de la deuda, ej. "Rappi", "Steven", "Claro celular 1".' },
        monto: { type: 'integer', description: 'Pesos, entero.' },
        desde_bancolombia: { type: 'boolean', description: 'false si lo pagó otra persona o salió de otra cuenta.' },
      },
      required: ['deuda', 'monto'],
    },
    writes: true,
    summarize: (a) => `Pago de ${cop(Number(a.monto))} a ${a.deuda}`,
    run: async (db, a) => {
      const debt = await findDebt(db, str(a, 'deuda')!);
      return addTransaction(db, {
        notificationId: num(a, 'notificacion_id'),
        source: a.notificacion_id != null ? 'notification' : 'manual',
        kind: 'debt_payment',
        amount: int(a, 'monto'),
        debtId: debt.id,
        affectsAccount: a.desde_bancolombia !== false,
        description: `Pago ${debt.name}`,
        category: 'deudas',
      });
    },
  },
  {
    name: 'crear_evento',
    description: 'Crea un evento en la agenda, con recordatorio opcional y medición de tiempo opcional.',
    parameters: {
      type: 'object',
      properties: {
        titulo: { type: 'string', description: 'Qué es.' },
        fecha: { type: 'string', description: 'YYYY-MM-DD' },
        hora: { type: 'string', description: 'HH:MM, opcional.' },
        hora_fin: { type: 'string', description: 'HH:MM, opcional.' },
        recordar: { type: 'boolean', description: 'Si se debe avisar a esa hora. Por defecto true.' },
        medir: { type: 'string', description: 'Actividad a cronometrar.', enum: Object.keys(ACTIVITY_LABEL) },
        notas: { type: 'string', description: 'Detalles.' },
      },
      required: ['titulo', 'fecha'],
    },
    writes: true,
    summarize: (a) => `Evento "${a.titulo}" el ${a.fecha}${a.hora ? ` a las ${a.hora}` : ''}`,
    run: async (db, a) => {
      const medir = str(a, 'medir', false);
      if (medir && !(medir in ACTIVITY_LABEL)) throw new ToolArgError(`"medir" no válido: ${medir}`);
      const r = await addEvent(db, {
        title: str(a, 'titulo')!,
        date: date(a, 'fecha'),
        time: time(a, 'hora'),
        endTime: time(a, 'hora_fin'),
        activity: medir,
        remind: a.recordar !== false,
        notes: str(a, 'notas', false),
      });
      await syncReminders(db);
      return r.lastInsertRowId;
    },
  },
  {
    name: 'registrar_comida',
    description: 'Registra algo que el usuario comió, con calorías aproximadas.',
    parameters: {
      type: 'object',
      properties: {
        descripcion: { type: 'string', description: 'Qué comió.' },
        calorias: { type: 'integer', description: 'Calorías aproximadas.' },
        tipo: { type: 'string', description: 'Tipo de comida.', enum: ['desayuno', 'almuerzo', 'cena', 'snack'] },
        hora: { type: 'string', description: 'HH:MM, por defecto ahora.' },
      },
      required: ['descripcion'],
    },
    writes: true,
    summarize: (a) => `Comida: ${a.descripcion}${a.calorias ? ` (~${a.calorias} kcal)` : ''}`,
    run: (db, a) => {
      const h = time(a, 'hora');
      const today = toDateKey(new Date());
      return addMeal(db, {
        eatenAt: h ? `${today} ${h}:00` : nowLocalIso(),
        mealType: str(a, 'tipo', false),
        description: str(a, 'descripcion'),
        calories: a.calorias == null ? null : int(a, 'calorias'),
        photoUri: null,
      });
    },
  },
  {
    name: 'registrar_medida_cuerpo',
    description: 'Registra peso (kg) y opcionalmente % de grasa y kg de músculo (ej. del análisis de Smart Fit).',
    parameters: {
      type: 'object',
      properties: {
        peso_kg: { type: 'number', description: 'Peso en kg.' },
        grasa_pct: { type: 'number', description: '% de grasa.' },
        musculo_kg: { type: 'number', description: 'Masa muscular en kg.' },
      },
      required: ['peso_kg'],
    },
    writes: true,
    summarize: (a) => `Medida: ${a.peso_kg} kg`,
    run: (db, a) =>
      addBodyMetric(db, { weightKg: num(a, 'peso_kg'), bodyFatPct: num(a, 'grasa_pct'), muscleKg: num(a, 'musculo_kg'), notes: null }),
  },
  {
    name: 'cronometro',
    description:
      'Cronómetro EN VIVO: solo cuando el usuario dice "empiezo ya" / "ya terminé" algo que está midiendo ahora mismo. Si cuenta que salió o llegó (al trabajo, a casa, al gym) o da una hora, NO uses esta: usa registrar_marcador.',
    parameters: {
      type: 'object',
      properties: {
        actividad: { type: 'string', description: 'Actividad.', enum: Object.keys(ACTIVITY_LABEL) },
        accion: { type: 'string', description: 'empezar o terminar', enum: ['empezar', 'terminar'] },
      },
      required: ['actividad', 'accion'],
    },
    writes: true,
    summarize: (a) => `${a.accion === 'empezar' ? 'Empezar' : 'Terminar'} ${ACTIVITY_LABEL[String(a.actividad)] ?? a.actividad}`,
    run: async (db, a) => {
      const act = str(a, 'actividad')!;
      if (!(act in ACTIVITY_LABEL)) throw new ToolArgError(`Actividad no válida: ${act}`);
      if (a.accion === 'empezar') return startActivity(db, act, null);
      const open = (await getOpenActivities(db)).find((o) => o.activity === act);
      if (!open) throw new ToolArgError(`No hay "${ACTIVITY_LABEL[act]}" en curso.`);
      return stopActivity(db, open.id);
    },
  },
];

export const TOOL_BY_NAME = new Map(TOOLS.map((t) => [t.name, t]));

/** Ejecuta una herramienta y devuelve siempre un resultado serializable (nunca lanza). */
export async function executeTool(
  db: SQLiteDatabase,
  name: string,
  args: Record<string, unknown>,
): Promise<{ ok: true; result: unknown } | { ok: false; error: string }> {
  const tool = TOOL_BY_NAME.get(name);
  if (!tool) return { ok: false, error: `Herramienta desconocida: ${name}` };
  try {
    return { ok: true, result: await tool.run(db, args) };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}
