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
import { ACTIVITY_LABEL, type Debt } from '@/db/types';
import { EXERCISES, exerciseKcalFor, type Intensity } from '@/domain/calories';
import { findFoods } from '@/domain/foods';
import { MARKER_KINDS, MEAL_MARKERS, markerLabel } from '@/domain/markers';
import { syncReminders } from '@/notifications/reminders';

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
        tipo: { type: 'string', description: 'Qué se borra.', enum: ['movimiento', 'marcador', 'actividad', 'comida'] },
        id: { type: 'integer', description: 'Id del registro (de listar_registros_recientes).' },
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
    description: 'Agrega una película, serie, libro, anime o juego a la Colección con nota (0.0 a 10.0, con un decimal) y opinión.',
    parameters: {
      type: 'object',
      properties: {
        tipo: { type: 'string', description: 'Tipo.', enum: ['pelicula', 'serie', 'libro', 'anime', 'juego', 'otro'] },
        titulo: { type: 'string', description: 'Título.' },
        estado: { type: 'string', description: 'Estado.', enum: ['terminado', 'en_curso', 'pendiente', 'abandonado'] },
        calificacion: { type: 'number', description: 'Nota de 0.0 a 10.0, un decimal (ej. 7 o 8.5).' },
        coleccion: { type: 'string', description: 'Colección opcional (ej. "Maratón Hunger Games"). Si no la dice, no la pongas: se agrupa por año.' },
        opinion: { type: 'string', description: 'La opinión del usuario, con sus palabras.' },
      },
      required: ['tipo', 'titulo'],
    },
    writes: true,
    summarize: (a) => `Colección: ${a.titulo}${a.calificacion != null ? ` (${Number(a.calificacion).toFixed(1)}/10)` : ''}`,
    run: (db, a) => {
      const rating = num(a, 'calificacion');
      if (rating != null && (rating < 0 || rating > 10)) throw new ToolArgError('La nota va de 0.0 a 10.0.');
      const estado = str(a, 'estado', false) ?? 'terminado';
      return saveLibraryItem(db, null, {
        kind: str(a, 'tipo')!,
        title: str(a, 'titulo')!,
        status: estado,
        rating,
        opinion: str(a, 'opinion', false),
        coverUri: null,
        finishedOn: estado === 'terminado' ? toDateKey(new Date()) : null,
        collection: str(a, 'coleccion', false),
      });
    },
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
        monto: { type: 'integer', description: 'Pesos, entero.' },
        descripcion: { type: 'string', description: 'De dónde vino.' },
      },
      required: ['monto'],
    },
    writes: true,
    summarize: (a) => `Ingreso de ${cop(Number(a.monto))}${a.descripcion ? ` (${a.descripcion})` : ''}`,
    run: (db, a) =>
      addTransaction(db, {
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
    name: 'registrar_pago_deuda',
    description: 'Registra un pago o abono a una deuda. Por defecto sale de Bancolombia.',
    parameters: {
      type: 'object',
      properties: {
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
