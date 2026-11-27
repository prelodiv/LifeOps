import type { SQLiteDatabase } from 'expo-sqlite';

import { seedBodyOnce, seedDatabase, seedEventsOnce } from './seed';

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
}
