import type { SQLiteDatabase } from 'expo-sqlite';

import { seedChallengesOnce } from './challenges';
import { seedBalancesOnce, seedBodyOnce, seedDatabase, seedEventsOnce, seedGoalsOnce, seedLibraryOnce, seedSleepOnce } from './seed';

// Migraciones versionadas con PRAGMA user_version.
// Regla: nunca editar una migración ya instalada en el teléfono; agregar la siguiente.
const MIGRATIONS: string[] = [
  // v1 — modelo inicial
  `
  CREATE TABLE accounts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    balance INTEGER NOT NULL DEFAULT 0
  );

  CREATE TABLE debts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    creditor TEXT NOT NULL,
    -- installments: cuotas fijas | credit_card: tarjeta con saldo que genera interés
    -- revolving: tarjeta que se paga completa cada mes | personal: préstamo de una persona | loan: crédito
    kind TEXT NOT NULL CHECK (kind IN ('installments','credit_card','revolving','personal','loan')),
    original_amount INTEGER NOT NULL,
    balance INTEGER NOT NULL,
    installment INTEGER,
    due_day INTEGER CHECK (due_day BETWEEN 1 AND 31),
    interest_note TEXT,
    payer TEXT NOT NULL DEFAULT 'me',
    notes TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now','localtime')),
    closed_at TEXT
  );

  CREATE TABLE transactions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    occurred_at TEXT NOT NULL,
    -- expense: sale de la cuenta | income: entra a la cuenta
    -- debt_payment: baja una deuda (y opcionalmente la cuenta) | card_purchase: sube la deuda de una tarjeta
    kind TEXT NOT NULL CHECK (kind IN ('expense','income','debt_payment','card_purchase')),
    amount INTEGER NOT NULL CHECK (amount > 0),
    account_id INTEGER REFERENCES accounts(id),
    debt_id INTEGER REFERENCES debts(id),
    description TEXT,
    category TEXT,
    source TEXT NOT NULL DEFAULT 'manual',
    notification_id INTEGER REFERENCES captured_notifications(id)
  );
  CREATE INDEX idx_transactions_date ON transactions(occurred_at);

  CREATE TABLE recurring (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    amount_minor INTEGER NOT NULL,
    currency TEXT NOT NULL DEFAULT 'COP' CHECK (currency IN ('COP','USD')),
    day_of_month INTEGER CHECK (day_of_month BETWEEN 1 AND 31),
    every_months INTEGER NOT NULL DEFAULT 1,
    variable INTEGER NOT NULL DEFAULT 0,
    pay_with TEXT NOT NULL DEFAULT 'bancolombia',
    category TEXT,
    active INTEGER NOT NULL DEFAULT 1
  );

  -- Notificaciones capturadas. dedupe_key UNIQUE = idempotencia:
  -- si Android entrega la misma notificación dos veces, la segunda se ignora.
  CREATE TABLE captured_notifications (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    dedupe_key TEXT NOT NULL UNIQUE,
    package_name TEXT NOT NULL,
    title TEXT,
    text TEXT,
    posted_at TEXT NOT NULL,
    parsed_amount INTEGER,
    parsed_kind TEXT,
    parsed_source TEXT,
    parsed_merchant TEXT,
    status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','confirmed','ignored')),
    transaction_id INTEGER
  );

  CREATE TABLE routine_blocks (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    title TEXT NOT NULL,
    weekday INTEGER NOT NULL CHECK (weekday BETWEEN 0 AND 6), -- 0 = domingo
    start_time TEXT NOT NULL, -- 'HH:MM'
    end_time TEXT,
    category TEXT
  );

  CREATE TABLE events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    title TEXT NOT NULL,
    date TEXT NOT NULL, -- 'YYYY-MM-DD'
    time TEXT,
    notes TEXT,
    done INTEGER NOT NULL DEFAULT 0
  );

  CREATE TABLE settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );
  `,
  // v2 — agenda completa: eventos con hora final y recordatorio, tiempos, comidas, peso, rutinas de ejercicio
  `
  ALTER TABLE events ADD COLUMN end_time TEXT;
  -- activity: si tiene valor, el evento muestra Empezar/Terminar y guarda cuánto duró (ej. 'ida_trabajo')
  ALTER TABLE events ADD COLUMN activity TEXT;
  ALTER TABLE events ADD COLUMN remind INTEGER NOT NULL DEFAULT 1;
  ALTER TABLE events ADD COLUMN notification_id TEXT;

  CREATE TABLE activity_logs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    activity TEXT NOT NULL,
    started_at TEXT NOT NULL,
    ended_at TEXT,
    event_id INTEGER REFERENCES events(id) ON DELETE SET NULL
  );
  CREATE INDEX idx_activity_logs ON activity_logs(activity, started_at);

  CREATE TABLE meals (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    eaten_at TEXT NOT NULL,
    meal_type TEXT,
    description TEXT,
    calories INTEGER,
    photo_uri TEXT
  );
  CREATE INDEX idx_meals_date ON meals(eaten_at);

  -- Peso y composición corporal (para cargar después los datos de Smart Fit)
  CREATE TABLE body_metrics (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    measured_at TEXT NOT NULL,
    weight_kg REAL,
    body_fat_pct REAL,
    muscle_kg REAL,
    notes TEXT
  );

  CREATE TABLE exercise_routines (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    weekday INTEGER CHECK (weekday BETWEEN 0 AND 6),
    content TEXT NOT NULL DEFAULT ''
  );
  `,
  // v3 — bitácora del día: actividades libres (LoL, Genshin, estudio...) con categoría, para analizar el tiempo
  `
  ALTER TABLE activity_logs ADD COLUMN category TEXT;
  ALTER TABLE activity_logs ADD COLUMN note TEXT;
  ALTER TABLE activity_logs ADD COLUMN source TEXT NOT NULL DEFAULT 'manual';
  `,
  // v4 — marcadores: un toque guarda la hora exacta; después se dice qué fue.
  // Los tiempos (ida al trabajo, jornada, vuelta, gym) se calculan emparejando marcadores.
  `
  CREATE TABLE markers (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    at TEXT NOT NULL,
    kind TEXT NOT NULL DEFAULT 'pendiente',
    note TEXT
  );
  CREATE INDEX idx_markers_at ON markers(at);

  -- El usuario prefiere marcar trabajo y comidas en vez de tenerlos agendados.
  DELETE FROM events WHERE date = '2026-11-27'
    AND title IN ('Desayuno', 'Almuerzo', 'Salir al trabajo', 'Trabajo', 'Volver a casa');
  `,
  // v5 — biblioteca (para el blog) y logros desbloqueados
  `
  CREATE TABLE library_items (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    kind TEXT NOT NULL CHECK (kind IN ('pelicula','serie','libro','juego','anime','otro')),
    title TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'terminado' CHECK (status IN ('pendiente','en_curso','terminado','abandonado')),
    rating INTEGER CHECK (rating BETWEEN 1 AND 10),
    opinion TEXT,
    cover_uri TEXT,
    finished_on TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
  );

  -- Logros: se calculan con los datos; aquí solo queda cuándo se desbloqueó cada uno.
  CREATE TABLE achievements (
    key TEXT PRIMARY KEY,
    unlocked_at TEXT NOT NULL
  );
  `,
  // v6 — calorías quemadas por ejercicio (el "escudo" del día)
  `
  ALTER TABLE activity_logs ADD COLUMN kcal INTEGER;
  `,
  // v7 — la biblioteca pasa a ser la Colección: nota decimal 0.0–10.0 y colección libre
  // (si no tiene, se agrupa por el año en que se terminó). SQLite no deja cambiar un CHECK,
  // así que se recrea la tabla copiando los datos (mismos ids).
  // Metas: viajes, moto, peso, deudas... con pasos y abonos de ahorro.
  `
  CREATE TABLE library_items_v7 (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    kind TEXT NOT NULL CHECK (kind IN ('pelicula','serie','libro','juego','anime','otro')),
    title TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'terminado' CHECK (status IN ('pendiente','en_curso','terminado','abandonado')),
    rating REAL CHECK (rating BETWEEN 0 AND 10),
    opinion TEXT,
    cover_uri TEXT,
    finished_on TEXT,
    collection TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
  );
  INSERT INTO library_items_v7 (id, kind, title, status, rating, opinion, cover_uri, finished_on, created_at)
    SELECT id, kind, title, status, rating, opinion, cover_uri, finished_on, created_at FROM library_items;
  DROP TABLE library_items;
  ALTER TABLE library_items_v7 RENAME TO library_items;

  CREATE TABLE goals (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    title TEXT NOT NULL,
    category TEXT NOT NULL DEFAULT 'otro' CHECK (category IN ('viaje','moto','cuerpo','deudas','trabajo','hogar','otro')),
    -- Cómo se mide el avance:
    --   ahorro: suma de abonos contra target_amount (pesos)
    --   peso:   última medida de body_metrics, de start_value a target_value (kg)
    --   deudas: saldo actual de Cartera contra start_value (pesos)
    --   pasos:  pasos hechos / pasos totales
    tracking TEXT NOT NULL DEFAULT 'pasos' CHECK (tracking IN ('ahorro','peso','deudas','pasos')),
    target_amount INTEGER,
    start_value REAL,
    target_value REAL,
    horizon TEXT,
    target_date TEXT,
    why TEXT,
    notes TEXT,
    status TEXT NOT NULL DEFAULT 'activa' CHECK (status IN ('activa','en_espera','lograda','descartada')),
    -- "Moto y Japón no se tocan hasta que exista el sueldo nuevo": una meta puede depender de otra.
    blocked_by INTEGER REFERENCES goals(id) ON DELETE SET NULL,
    sort INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (datetime('now','localtime')),
    achieved_at TEXT
  );

  CREATE TABLE goal_steps (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    goal_id INTEGER NOT NULL REFERENCES goals(id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    done INTEGER NOT NULL DEFAULT 0,
    done_at TEXT,
    sort INTEGER NOT NULL DEFAULT 0
  );

  -- Abonos al ahorro de una meta. Negativo = retiro. Es plata apartada: no mueve la cuenta de Cartera.
  CREATE TABLE goal_contributions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    goal_id INTEGER NOT NULL REFERENCES goals(id) ON DELETE CASCADE,
    amount INTEGER NOT NULL CHECK (amount <> 0),
    at TEXT NOT NULL,
    note TEXT
  );
  CREATE INDEX idx_goal_contributions ON goal_contributions(goal_id, at);
  `,
  // v8 — Observabilidad de Saiky (el agente). Modelo clásico de trazas:
  //   ai_traces       = una interacción completa (un mensaje del usuario, un dictado, una foto de comida)
  //   ai_model_calls  = cada llamada al modelo dentro de la traza (tokens, costo, latencia, error)
  //   ai_tool_calls   = cada herramienta que el modelo pidió (argumentos, decisión del usuario, resultado)
  // Con esto se responde: qué herramientas se usan, cuáles fallan o se rechazan, cuánto cuesta y cuánto tarda.
  `
  CREATE TABLE ai_traces (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    started_at TEXT NOT NULL,
    ended_at TEXT,
    channel TEXT NOT NULL CHECK (channel IN ('chat','voz','comida')),
    task TEXT,
    user_text TEXT,
    outcome TEXT NOT NULL DEFAULT 'en_curso' CHECK (outcome IN ('en_curso','ok','error','abandonada')),
    error TEXT,
    final_text TEXT,
    -- Feedback del usuario sobre la respuesta: 1 = 👍, -1 = 👎. Materia prima de los evals.
    rating INTEGER CHECK (rating IN (-1, 1)),
    rating_note TEXT,
    -- Feedback implícito: la app detecta sola que esta respuesta no sirvió, por lo que hizo el usuario DESPUÉS.
    --   repeticion: volvió a pedir casi lo mismo | frustracion: "no me entendiste", "lo hiciste mal"...
    --   correccion: borró o corrigió lo que esta traza registró
    signal TEXT CHECK (signal IN ('repeticion','frustracion','correccion')),
    signal_detail TEXT
  );
  CREATE INDEX idx_ai_traces_started ON ai_traces(started_at);

  CREATE TABLE ai_model_calls (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    trace_id INTEGER NOT NULL REFERENCES ai_traces(id) ON DELETE CASCADE,
    at TEXT NOT NULL,
    step INTEGER NOT NULL DEFAULT 0,
    model TEXT NOT NULL,
    tokens_in INTEGER NOT NULL DEFAULT 0,
    tokens_out INTEGER NOT NULL DEFAULT 0,
    audio_seconds INTEGER NOT NULL DEFAULT 0,
    cost_usd REAL NOT NULL DEFAULT 0,
    latency_ms INTEGER NOT NULL,
    ok INTEGER NOT NULL,
    error TEXT
  );
  CREATE INDEX idx_ai_model_calls_trace ON ai_model_calls(trace_id);

  CREATE TABLE ai_tool_calls (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    trace_id INTEGER NOT NULL REFERENCES ai_traces(id) ON DELETE CASCADE,
    at TEXT NOT NULL,
    step INTEGER NOT NULL DEFAULT 0,
    tool TEXT NOT NULL,
    args TEXT,
    writes INTEGER NOT NULL,
    -- auto: lectura ejecutada sola | aceptada / rechazada: escritura que el usuario confirmó o canceló
    decision TEXT NOT NULL CHECK (decision IN ('auto','aceptada','rechazada')),
    ok INTEGER,
    error TEXT,
    latency_ms INTEGER
  );
  CREATE INDEX idx_ai_tool_calls_tool ON ai_tool_calls(tool, at);

  -- Revisión estructurada que Saiky pide cada 7–8 acciones: califica el bloque de trazas [from, to].
  -- Escala 1–5 por dimensión; null = no aplica.
  CREATE TABLE ai_reviews (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    at TEXT NOT NULL,
    from_trace_id INTEGER,
    to_trace_id INTEGER,
    understood INTEGER CHECK (understood BETWEEN 1 AND 5),
    actions INTEGER CHECK (actions BETWEEN 1 AND 5),
    speed INTEGER CHECK (speed BETWEEN 1 AND 5),
    tone INTEGER CHECK (tone BETWEEN 1 AND 5),
    note TEXT
  );
  `,
  // v9: informe completo de bioimpedancia (PDF de Smart Fit leído con IA).
  `
  ALTER TABLE body_metrics ADD COLUMN fat_kg REAL;
  ALTER TABLE body_metrics ADD COLUMN lean_kg REAL;
  ALTER TABLE body_metrics ADD COLUMN water_l REAL;
  ALTER TABLE body_metrics ADD COLUMN bmi REAL;
  ALTER TABLE body_metrics ADD COLUMN visceral_fat REAL;
  ALTER TABLE body_metrics ADD COLUMN bmr_kcal INTEGER;
  ALTER TABLE body_metrics ADD COLUMN metabolic_age INTEGER;
  -- 'manual' | 'smartfit_pdf' | 'semilla'
  ALTER TABLE body_metrics ADD COLUMN source TEXT;
  `,
  // v10: retos propios (gym 5 veces por semana, levantarse a la hora, 1 hoja de vida al día...). Ver src/db/challenges.ts.
  `
  CREATE TABLE challenges (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    title TEXT NOT NULL,
    kind TEXT NOT NULL,
    period TEXT NOT NULL DEFAULT 'semana' CHECK (period IN ('dia','semana')),
    target INTEGER NOT NULL DEFAULT 1 CHECK (target > 0),
    target_time TEXT,
    -- Umbral según el tipo: minutos de estudio, comidas mínimas, límite de kcal...
    threshold REAL,
    category TEXT NOT NULL DEFAULT 'otro',
    active INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
  );

  CREATE TABLE challenge_checks (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    challenge_id INTEGER NOT NULL REFERENCES challenges(id) ON DELETE CASCADE,
    at TEXT NOT NULL,
    note TEXT
  );
  CREATE INDEX idx_challenge_checks ON challenge_checks(challenge_id, at);
  `,
  // v11: memoria de Saiky (lo que Deivid le pide recordar). Ver src/ai/memory.ts.
  `
  CREATE TABLE saiky_memory (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    fact TEXT NOT NULL,
    created_at TEXT NOT NULL
  );
  `,
  // v12: pedidos que Saiky no pudo hacer, con el motivo (backlog que sale del uso real).
  `
  CREATE TABLE saiky_gaps (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    at TEXT NOT NULL,
    request TEXT NOT NULL,
    reason TEXT NOT NULL,
    detail TEXT
  );
  `,
  // v13: noches de sueño (del pantallazo de Honor Health o de los marcadores) y pagos fijos marcados por mes.
  `
  CREATE TABLE sleep_logs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    date TEXT NOT NULL UNIQUE,          -- día en que se despertó (YYYY-MM-DD)
    slept_at TEXT,                      -- YYYY-MM-DD HH:MM:SS
    woke_at TEXT,
    in_bed_min INTEGER,
    deep_min INTEGER,
    light_min INTEGER,
    rem_min INTEGER,
    awake_count INTEGER,
    source TEXT NOT NULL DEFAULT 'honor',
    created_at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
  );
  CREATE TABLE bill_payments (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    recurring_id INTEGER NOT NULL REFERENCES recurring(id) ON DELETE CASCADE,
    month TEXT NOT NULL,                -- YYYY-MM
    paid_at TEXT NOT NULL,
    amount_minor INTEGER,
    UNIQUE (recurring_id, month)
  );
  `,
  // v14: diario — lo que Deivid cuenta de su día en el resumen de las 9 p. m.
  `
  CREATE TABLE day_journal (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    date TEXT NOT NULL UNIQUE,
    text TEXT NOT NULL,
    mood TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
  );
  `,
];

export async function migrateDbIfNeeded(db: SQLiteDatabase): Promise<void> {
  await db.execAsync('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');
  const row = await db.getFirstAsync<{ user_version: number }>('PRAGMA user_version');
  let version = row?.user_version ?? 0;
  const fresh = version === 0;

  while (version < MIGRATIONS.length) {
    await db.withTransactionAsync(async () => {
      await db.execAsync(MIGRATIONS[version]);
      await db.execAsync(`PRAGMA user_version = ${version + 1}`);
    });
    version += 1;
  }

  if (fresh) await seedDatabase(db);
  await seedEventsOnce(db);
  await seedBodyOnce(db);
  await seedGoalsOnce(db);
  await seedLibraryOnce(db);
  await seedChallengesOnce(db);
  await seedBalancesOnce(db);
  await seedSleepOnce(db);
}
