import type { SQLiteDatabase } from 'expo-sqlite';

import { suggestedGoalKcal } from '@/domain/calories';
import { parseNotification } from '@/domain/notification-parser';

import type {
  Account,
  ActivityLog,
  BodyMetric,
  CalendarEvent,
  ExerciseRoutine,
  Meal,
  CapturedNotification,
  Debt,
  DebtKind,
  Recurring,
  RoutineBlock,
  Transaction,
  TransactionKind,
} from './types';

// ─── Lecturas ────────────────────────────────────────────────────────────────

export const getMainAccount = (db: SQLiteDatabase) =>
  db.getFirstAsync<Account>('SELECT * FROM accounts ORDER BY id LIMIT 1');

export const getOpenDebts = (db: SQLiteDatabase) =>
  db.getAllAsync<Debt>('SELECT * FROM debts WHERE closed_at IS NULL ORDER BY balance DESC');

export const getClosedDebts = (db: SQLiteDatabase) =>
  db.getAllAsync<Debt>('SELECT * FROM debts WHERE closed_at IS NOT NULL ORDER BY closed_at DESC');

export const getDebt = (db: SQLiteDatabase, id: number) =>
  db.getFirstAsync<Debt>('SELECT * FROM debts WHERE id = ?', id);

export const getDebtTransactions = (db: SQLiteDatabase, debtId: number) =>
  db.getAllAsync<Transaction>('SELECT * FROM transactions WHERE debt_id = ? ORDER BY occurred_at DESC, id DESC', debtId);

export const getRecentTransactions = (db: SQLiteDatabase, limit = 30) =>
  db.getAllAsync<Transaction & { debt_name: string | null }>(
    `SELECT t.*, d.name AS debt_name FROM transactions t
     LEFT JOIN debts d ON d.id = t.debt_id
     ORDER BY t.occurred_at DESC, t.id DESC LIMIT ?`,
    limit,
  );

export const getRecurring = (db: SQLiteDatabase) =>
  db.getAllAsync<Recurring>('SELECT * FROM recurring WHERE active = 1 ORDER BY category, name');

export async function getSetting(db: SQLiteDatabase, key: string, fallback: string): Promise<string> {
  const row = await db.getFirstAsync<{ value: string }>('SELECT value FROM settings WHERE key = ?', key);
  return row?.value ?? fallback;
}

export const setSetting = (db: SQLiteDatabase, key: string, value: string) =>
  db.runAsync('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', key, value);

/** Suma de lo que salió en el mes actual (gastos de cuenta + compras con tarjeta). */
export async function getMonthSpending(db: SQLiteDatabase): Promise<{ spent: number; income: number; paidDebts: number }> {
  const row = await db.getFirstAsync<{ spent: number | null; income: number | null; paid: number | null }>(
    `SELECT
       SUM(CASE WHEN kind IN ('expense','card_purchase') THEN amount END) AS spent,
       SUM(CASE WHEN kind = 'income' THEN amount END) AS income,
       SUM(CASE WHEN kind = 'debt_payment' THEN amount END) AS paid
     FROM transactions
     WHERE strftime('%Y-%m', occurred_at) = strftime('%Y-%m', 'now', 'localtime')`,
  );
  return { spent: row?.spent ?? 0, income: row?.income ?? 0, paidDebts: row?.paid ?? 0 };
}

/** Gasto del mes actual por categoría (gastos de cuenta + compras con tarjeta). */
export async function getMonthSpendingByCategory(db: SQLiteDatabase): Promise<Record<string, number>> {
  const rows = await db.getAllAsync<{ category: string | null; total: number }>(
    `SELECT category, SUM(amount) AS total FROM transactions
     WHERE kind IN ('expense','card_purchase')
       AND strftime('%Y-%m', occurred_at) = strftime('%Y-%m', 'now', 'localtime')
     GROUP BY category`,
  );
  return Object.fromEntries(rows.map((r) => [r.category ?? 'sin categoría', r.total]));
}

/** Límites mensuales que el usuario quiere respetar. Se guardan en settings como budget_<categoria>. */
export const BUDGET_CATEGORIES = ['comida', 'salidas'] as const;

export async function getBudgets(db: SQLiteDatabase): Promise<Record<string, number>> {
  const rows = await db.getAllAsync<{ key: string; value: string }>("SELECT key, value FROM settings WHERE key LIKE 'budget_%'");
  return Object.fromEntries(rows.map((r) => [r.key.replace('budget_', ''), Number(r.value) || 0]));
}

// ─── Movimientos ─────────────────────────────────────────────────────────────
// Cada movimiento cambia saldos. Por eso el INSERT y los UPDATE van en UNA transacción SQL:
// o se aplica todo, o no se aplica nada (atomicidad).

export interface NewTransaction {
  kind: TransactionKind;
  amount: number;
  /** Si es true, el movimiento también afecta la cuenta principal (Bancolombia). */
  affectsAccount: boolean;
  debtId?: number | null;
  description?: string | null;
  category?: string | null;
  occurredAt?: string;
  source?: 'manual' | 'notification';
  notificationId?: number | null;
}

/** Efecto de un movimiento sobre la cuenta y la deuda. Reversar = aplicar el efecto con signo contrario. */
function effectOf(kind: TransactionKind, amount: number, affectsAccount: boolean) {
  switch (kind) {
    case 'income':
      return { account: amount, debt: 0 };
    case 'expense':
      return { account: -amount, debt: 0 };
    case 'debt_payment':
      return { account: affectsAccount ? -amount : 0, debt: -amount };
    case 'card_purchase':
      return { account: 0, debt: amount };
  }
}

async function applyEffect(
  db: SQLiteDatabase,
  accountId: number | null,
  debtId: number | null,
  effect: { account: number; debt: number },
) {
  if (accountId != null && effect.account !== 0) {
    await db.runAsync('UPDATE accounts SET balance = balance + ? WHERE id = ?', effect.account, accountId);
  }
  if (debtId != null && effect.debt !== 0) {
    await db.runAsync('UPDATE debts SET balance = balance + ? WHERE id = ?', effect.debt, debtId);
    // Deuda pagada: si el saldo llega a 0 se cierra; si un reverso lo revive, se reabre.
    // Las tarjetas (credit_card, revolving) nunca se cierran solas: quedar en 0 es su estado normal.
    await db.runAsync(
      `UPDATE debts SET closed_at = CASE
         WHEN balance <= 0 AND closed_at IS NULL AND kind IN ('installments','personal','loan')
           THEN datetime('now','localtime')
         WHEN balance > 0 THEN NULL
         ELSE closed_at END
       WHERE id = ?`,
      debtId,
    );
  }
}

export async function addTransaction(db: SQLiteDatabase, tx: NewTransaction): Promise<number> {
  if (!Number.isSafeInteger(tx.amount) || tx.amount <= 0) throw new Error('El monto debe ser mayor que cero.');
  if ((tx.kind === 'debt_payment' || tx.kind === 'card_purchase') && tx.debtId == null) {
    throw new Error('Este movimiento necesita una deuda.');
  }

  let newId = 0;
  await db.withTransactionAsync(async () => {
    const account = await getMainAccount(db);
    const usesAccount = tx.kind === 'income' || tx.kind === 'expense' || tx.affectsAccount;
    const accountId = usesAccount && account ? account.id : null;

    const result = await db.runAsync(
      `INSERT INTO transactions (occurred_at, kind, amount, account_id, debt_id, description, category, source, notification_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      tx.occurredAt ?? nowLocalIso(),
      tx.kind,
      tx.amount,
      accountId,
      tx.debtId ?? null,
      tx.description ?? null,
      tx.category ?? null,
      tx.source ?? 'manual',
      tx.notificationId ?? null,
    );
    newId = result.lastInsertRowId;

    await applyEffect(db, accountId, tx.debtId ?? null, effectOf(tx.kind, tx.amount, accountId != null));

    if (tx.notificationId != null) {
      await db.runAsync(
        "UPDATE captured_notifications SET status = 'confirmed', transaction_id = ? WHERE id = ?",
        newId,
        tx.notificationId,
      );
    }
  });
  return newId;
}

/** Borra un movimiento y deshace su efecto sobre los saldos. */
export async function deleteTransaction(db: SQLiteDatabase, id: number): Promise<void> {
  await db.withTransactionAsync(async () => {
    const tx = await db.getFirstAsync<Transaction>('SELECT * FROM transactions WHERE id = ?', id);
    if (!tx) return;
    const effect = effectOf(tx.kind, tx.amount, tx.account_id != null);
    await applyEffect(db, tx.account_id, tx.debt_id, { account: -effect.account, debt: -effect.debt });
    await db.runAsync('DELETE FROM transactions WHERE id = ?', id);
    if (tx.notification_id != null) {
      await db.runAsync(
        "UPDATE captured_notifications SET status = 'pending', transaction_id = NULL WHERE id = ?",
        tx.notification_id,
      );
    }
  });
}

/** Corrige el saldo real del banco sin inventar un movimiento. */
export const setAccountBalance = (db: SQLiteDatabase, accountId: number, balance: number) =>
  db.runAsync('UPDATE accounts SET balance = ? WHERE id = ?', balance, accountId);

// ─── Deudas ──────────────────────────────────────────────────────────────────

export interface NewDebt {
  name: string;
  creditor: string;
  kind: DebtKind;
  originalAmount: number;
  balance: number;
  installment: number | null;
  dueDay: number | null;
  interestNote: string | null;
  payer: string;
  notes: string | null;
}

export async function createDebt(db: SQLiteDatabase, d: NewDebt): Promise<number> {
  const result = await db.runAsync(
    `INSERT INTO debts (name, creditor, kind, original_amount, balance, installment, due_day, interest_note, payer, notes)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    d.name,
    d.creditor,
    d.kind,
    d.originalAmount,
    d.balance,
    d.installment,
    d.dueDay,
    d.interestNote,
    d.payer,
    d.notes,
  );
  return result.lastInsertRowId;
}

export async function updateDebt(db: SQLiteDatabase, id: number, d: NewDebt): Promise<void> {
  await db.runAsync(
    `UPDATE debts SET name = ?, creditor = ?, kind = ?, original_amount = ?, balance = ?, installment = ?,
       due_day = ?, interest_note = ?, payer = ?, notes = ?,
       closed_at = CASE WHEN ? <= 0 AND ? IN ('installments','personal','loan')
         THEN COALESCE(closed_at, datetime('now','localtime')) ELSE NULL END
     WHERE id = ?`,
    d.name,
    d.creditor,
    d.kind,
    d.originalAmount,
    d.balance,
    d.installment,
    d.dueDay,
    d.interestNote,
    d.payer,
    d.notes,
    d.balance,
    d.kind,
    id,
  );
}

export async function deleteDebt(db: SQLiteDatabase, id: number): Promise<void> {
  await db.withTransactionAsync(async () => {
    await db.runAsync('UPDATE transactions SET debt_id = NULL WHERE debt_id = ?', id);
    await db.runAsync('DELETE FROM debts WHERE id = ?', id);
  });
}

// ─── Notificaciones capturadas ───────────────────────────────────────────────

export interface RawNotification {
  key: string;
  packageName: string;
  title: string;
  text: string;
  postedAt: number; // epoch ms
}

/** Guarda notificaciones crudas. INSERT OR IGNORE + dedupe_key UNIQUE = idempotente. */
export async function ingestNotifications(db: SQLiteDatabase, items: RawNotification[]): Promise<number> {
  let inserted = 0;
  for (const n of items) {
    const parsed = parseNotification(n.packageName, n.title, n.text);
    const result = await db.runAsync(
      `INSERT OR IGNORE INTO captured_notifications
         (dedupe_key, package_name, title, text, posted_at, parsed_amount, parsed_kind, parsed_source, parsed_merchant)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      `${n.packageName}|${n.title}|${n.text}|${Math.floor(n.postedAt / 60000)}`,
      n.packageName,
      n.title,
      n.text,
      toLocalIso(new Date(n.postedAt)),
      parsed.amount,
      parsed.kind,
      parsed.source,
      parsed.merchant,
    );
    inserted += result.changes;
    if (result.changes > 0) await autoApplyIfEnabled(db, result.lastInsertRowId, parsed);
  }
  return inserted;
}

/**
 * Si el usuario activó "aplicar automáticamente", convierte la notificación en movimiento sin pasar
 * por Confirmar. Solo cuando el lector está seguro: hay monto y se sabe qué tipo es (y qué tarjeta).
 */
async function autoApplyIfEnabled(
  db: SQLiteDatabase,
  notificationId: number,
  parsed: { amount: number | null; kind: string; source: string; merchant: string | null },
) {
  const enabled = (await db.getFirstAsync<{ value: string }>("SELECT value FROM settings WHERE key = 'auto_apply'"))?.value === '1';
  if (!enabled || !parsed.amount || parsed.kind === 'unknown') return;
  try {
    if (parsed.kind === 'card_purchase') {
      const card = (await getOpenDebts(db)).find(
        (d) =>
          (d.kind === 'credit_card' || d.kind === 'revolving') &&
          (d.name.toLowerCase().includes(parsed.source) || d.creditor.toLowerCase().includes(parsed.source)),
      );
      if (!card) return;
      await addTransaction(db, {
        kind: 'card_purchase',
        amount: parsed.amount,
        affectsAccount: false,
        debtId: card.id,
        description: parsed.merchant,
        source: 'notification',
        notificationId,
      });
    } else if (parsed.kind === 'expense' || parsed.kind === 'income') {
      if (parsed.source !== 'bancolombia') return;
      await addTransaction(db, {
        kind: parsed.kind,
        amount: parsed.amount,
        affectsAccount: true,
        description: parsed.merchant,
        source: 'notification',
        notificationId,
      });
    }
  } catch {
    // Si algo falla, la notificación queda en Confirmar como siempre.
  }
}

export const getPendingNotifications = (db: SQLiteDatabase) =>
  db.getAllAsync<CapturedNotification>(
    "SELECT * FROM captured_notifications WHERE status = 'pending' ORDER BY posted_at DESC",
  );

export const countPendingNotifications = async (db: SQLiteDatabase) =>
  (await db.getFirstAsync<{ n: number }>("SELECT COUNT(*) AS n FROM captured_notifications WHERE status = 'pending'"))?.n ??
  0;

export const ignoreNotification = (db: SQLiteDatabase, id: number) =>
  db.runAsync("UPDATE captured_notifications SET status = 'ignored' WHERE id = ?", id);

// ─── Agenda ──────────────────────────────────────────────────────────────────

export const getRoutineForWeekday = (db: SQLiteDatabase, weekday: number) =>
  db.getAllAsync<RoutineBlock>('SELECT * FROM routine_blocks WHERE weekday = ? ORDER BY start_time', weekday);

export const getEventsForDate = (db: SQLiteDatabase, date: string) =>
  db.getAllAsync<CalendarEvent>('SELECT * FROM events WHERE date = ? ORDER BY time IS NULL, time', date);

export async function addRoutineBlock(
  db: SQLiteDatabase,
  b: { title: string; weekdays: number[]; startTime: string; endTime: string | null; category: string | null },
) {
  await db.withTransactionAsync(async () => {
    for (const weekday of b.weekdays) {
      await db.runAsync(
        'INSERT INTO routine_blocks (title, weekday, start_time, end_time, category) VALUES (?, ?, ?, ?, ?)',
        b.title,
        weekday,
        b.startTime,
        b.endTime,
        b.category,
      );
    }
  });
}

export const deleteRoutineBlock = (db: SQLiteDatabase, id: number) =>
  db.runAsync('DELETE FROM routine_blocks WHERE id = ?', id);

export interface EventInput {
  title: string;
  date: string;
  time: string | null;
  endTime: string | null;
  activity: string | null;
  remind: boolean;
  notes: string | null;
}

export const addEvent = (db: SQLiteDatabase, e: EventInput) =>
  db.runAsync(
    'INSERT INTO events (title, date, time, end_time, activity, remind, notes) VALUES (?, ?, ?, ?, ?, ?, ?)',
    e.title,
    e.date,
    e.time,
    e.endTime,
    e.activity,
    e.remind ? 1 : 0,
    e.notes,
  );

export const updateEvent = (db: SQLiteDatabase, id: number, e: EventInput) =>
  db.runAsync(
    'UPDATE events SET title = ?, date = ?, time = ?, end_time = ?, activity = ?, remind = ?, notes = ? WHERE id = ?',
    e.title,
    e.date,
    e.time,
    e.endTime,
    e.activity,
    e.remind ? 1 : 0,
    e.notes,
    id,
  );

export const getEvent = (db: SQLiteDatabase, id: number) =>
  db.getFirstAsync<CalendarEvent>('SELECT * FROM events WHERE id = ?', id);

/** Eventos con hora y recordatorio activo entre dos fechas (YYYY-MM-DD, inclusive). */
export const getRemindableEvents = (db: SQLiteDatabase, from: string, to: string) =>
  db.getAllAsync<CalendarEvent>(
    'SELECT * FROM events WHERE remind = 1 AND time IS NOT NULL AND date BETWEEN ? AND ? ORDER BY date, time',
    from,
    to,
  );

export const countEventsForDate = async (db: SQLiteDatabase, date: string) =>
  (await db.getFirstAsync<{ n: number }>('SELECT COUNT(*) AS n FROM events WHERE date = ? AND done = 0', date))?.n ?? 0;

// ─── Tiempos (cronómetro de actividades) ─────────────────────────────────────

/** Empieza a medir una actividad. Si ya había una abierta de la misma actividad, la devuelve (idempotente). */
export async function startActivity(db: SQLiteDatabase, activity: string, eventId: number | null): Promise<number> {
  const open = await db.getFirstAsync<ActivityLog>(
    'SELECT * FROM activity_logs WHERE activity = ? AND ended_at IS NULL ORDER BY id DESC LIMIT 1',
    activity,
  );
  if (open) return open.id;
  const r = await db.runAsync(
    'INSERT INTO activity_logs (activity, started_at, event_id) VALUES (?, ?, ?)',
    activity,
    nowLocalIso(),
    eventId,
  );
  return r.lastInsertRowId;
}

/** Registra una actividad que ya pasó, con hora de inicio y fin (lo que se cuenta al final del día). */
export const logPastActivity = (
  db: SQLiteDatabase,
  a: { activity: string; category: string; startedAt: string; endedAt: string | null; note: string | null; source: string },
) =>
  db.runAsync(
    'INSERT INTO activity_logs (activity, category, started_at, ended_at, note, source) VALUES (?, ?, ?, ?, ?, ?)',
    a.activity,
    a.category,
    a.startedAt,
    a.endedAt,
    a.note,
    a.source,
  );

/** Resumen de los últimos 7 días: tiempo por categoría, comidas, gasto. */
export async function getWeekSummary(db: SQLiteDatabase) {
  const time = await db.getAllAsync<{ category: string | null; minutes: number }>(
    `SELECT COALESCE(category, activity) AS category,
            SUM((julianday(ended_at) - julianday(started_at)) * 1440) AS minutes
     FROM activity_logs
     WHERE ended_at IS NOT NULL AND started_at >= datetime('now', 'localtime', '-7 days')
     GROUP BY 1 ORDER BY minutes DESC`,
  );
  const meals = await db.getFirstAsync<{ days: number; kcal: number | null }>(
    `SELECT COUNT(DISTINCT substr(eaten_at, 1, 10)) AS days, SUM(calories) AS kcal
     FROM meals WHERE eaten_at >= datetime('now', 'localtime', '-7 days')`,
  );
  const money = await db.getAllAsync<{ category: string | null; total: number }>(
    `SELECT category, SUM(amount) AS total FROM transactions
     WHERE kind IN ('expense','card_purchase') AND occurred_at >= datetime('now', 'localtime', '-7 days')
     GROUP BY category ORDER BY total DESC`,
  );
  return {
    horas_por_categoria: Object.fromEntries(time.map((t) => [t.category ?? 'otro', Math.round((t.minutes / 60) * 10) / 10])),
    kcal_promedio_dia: meals?.days ? Math.round((meals.kcal ?? 0) / meals.days) : null,
    gasto_por_categoria: Object.fromEntries(money.map((m) => [m.category ?? 'sin categoría', m.total])),
  };
}

export const stopActivity = (db: SQLiteDatabase, logId: number) =>
  db.runAsync('UPDATE activity_logs SET ended_at = ? WHERE id = ? AND ended_at IS NULL', nowLocalIso(), logId);

export const deleteActivityLog = (db: SQLiteDatabase, logId: number) =>
  db.runAsync('DELETE FROM activity_logs WHERE id = ?', logId);

export const getOpenActivities = (db: SQLiteDatabase) =>
  db.getAllAsync<ActivityLog>('SELECT * FROM activity_logs WHERE ended_at IS NULL ORDER BY started_at');

export const getLogsForEvents = (db: SQLiteDatabase, eventIds: number[]) =>
  eventIds.length === 0
    ? Promise.resolve([] as ActivityLog[])
    : db.getAllAsync<ActivityLog>(
        `SELECT * FROM activity_logs WHERE event_id IN (${eventIds.map(() => '?').join(',')}) ORDER BY id`,
        ...eventIds,
      );

export interface ActivityStats {
  activity: string;
  count: number;
  avgMinutes: number;
  lastMinutes: number | null;
}

/** Promedio de duración por actividad en los últimos 30 días. */
export async function getActivityStats(db: SQLiteDatabase): Promise<ActivityStats[]> {
  const rows = await db.getAllAsync<{ activity: string; count: number; avg: number }>(
    `SELECT activity, COUNT(*) AS count,
            AVG((julianday(ended_at) - julianday(started_at)) * 1440) AS avg
     FROM activity_logs
     WHERE ended_at IS NOT NULL AND started_at >= datetime('now', 'localtime', '-30 days')
     GROUP BY activity`,
  );
  const result: ActivityStats[] = [];
  for (const r of rows) {
    const last = await db.getFirstAsync<{ m: number }>(
      `SELECT (julianday(ended_at) - julianday(started_at)) * 1440 AS m FROM activity_logs
       WHERE activity = ? AND ended_at IS NOT NULL ORDER BY ended_at DESC LIMIT 1`,
      r.activity,
    );
    result.push({ activity: r.activity, count: r.count, avgMinutes: r.avg, lastMinutes: last?.m ?? null });
  }
  return result;
}

export const getRecentLogs = (db: SQLiteDatabase, limit = 20) =>
  db.getAllAsync<ActivityLog>(
    'SELECT * FROM activity_logs WHERE ended_at IS NOT NULL ORDER BY started_at DESC LIMIT ?',
    limit,
  );

// ─── Marcadores ──────────────────────────────────────────────────────────────

/** Guarda la hora exacta del toque. La etiqueta se pone después (o queda "pendiente"). */
export async function addMarker(db: SQLiteDatabase, at = nowLocalIso(), kind = 'pendiente', note: string | null = null) {
  const r = await db.runAsync('INSERT INTO markers (at, kind, note) VALUES (?, ?, ?)', at, kind, note);
  return r.lastInsertRowId;
}

/**
 * Etiqueta un marcador. Si es una comida, también crea la comida en Dieta (con la misma hora),
 * en la misma transacción para que no quede una sin la otra.
 */
export async function labelMarker(db: SQLiteDatabase, id: number, kind: string, note: string | null) {
  await db.withTransactionAsync(async () => {
    await db.runAsync('UPDATE markers SET kind = ?, note = ? WHERE id = ?', kind, note, id);
    if (kind.startsWith('comida')) {
      const m = await db.getFirstAsync<{ at: string }>('SELECT at FROM markers WHERE id = ?', id);
      const type = kind === 'comida' ? null : kind.replace('comida_', '');
      if (m) await addMeal(db, { eatenAt: m.at, mealType: type, description: note, calories: null, photoUri: null });
    }
  });
}

export const moveMarker = (db: SQLiteDatabase, id: number, at: string) => db.runAsync('UPDATE markers SET at = ? WHERE id = ?', at, id);

export const deleteMarker = (db: SQLiteDatabase, id: number) => db.runAsync('DELETE FROM markers WHERE id = ?', id);

export const getMarker = (db: SQLiteDatabase, id: number) =>
  db.getFirstAsync<{ id: number; at: string; kind: string; note: string | null }>('SELECT * FROM markers WHERE id = ?', id);

/** Marcadores de los últimos `days` días, del más nuevo al más viejo. */
export const getRecentMarkers = (db: SQLiteDatabase, days = 45) =>
  db.getAllAsync<{ id: number; at: string; kind: string; note: string | null }>(
    "SELECT * FROM markers WHERE at >= datetime('now', 'localtime', ?) ORDER BY at DESC",
    `-${days} days`,
  );

/** Marcadores de un día (YYYY-MM-DD) más el día anterior, para poder cerrar tramos que cruzan la medianoche. */
export const getMarkersAround = (db: SQLiteDatabase, dateKey: string) =>
  db.getAllAsync<{ id: number; at: string; kind: string; note: string | null }>(
    "SELECT * FROM markers WHERE at >= date(?, '-1 day') AND at < date(?, '+1 day') ORDER BY at",
    dateKey,
    dateKey,
  );

// ─── Estadísticas y logros ───────────────────────────────────────────────────

/** Datos crudos para Status: el cálculo de XP, atributos y logros vive en domain/rpg.ts. */
export async function getStatsRaw(db: SQLiteDatabase) {
  const [markers, logs, debtPaid, closedDebts, meals, mealsByDay, bodyCount, confirmed, library, foodSpent, foodLimit, weight] =
    await Promise.all([
      db.getAllAsync<{ id: number; at: string; kind: string; note: string | null }>(
        "SELECT * FROM markers WHERE at >= datetime('now','localtime','-90 days') ORDER BY at",
      ),
      db.getAllAsync<{ activity: string; category: string | null; started_at: string; ended_at: string }>(
        "SELECT activity, category, started_at, ended_at FROM activity_logs WHERE ended_at IS NOT NULL AND started_at >= datetime('now','localtime','-90 days')",
      ),
      db.getFirstAsync<{ total: number | null }>("SELECT SUM(amount) AS total FROM transactions WHERE kind = 'debt_payment'"),
      db.getFirstAsync<{ n: number }>("SELECT COUNT(*) AS n FROM debts WHERE closed_at IS NOT NULL"),
      db.getFirstAsync<{ n: number; photos: number }>(
        'SELECT COUNT(*) AS n, SUM(CASE WHEN photo_uri IS NOT NULL THEN 1 ELSE 0 END) AS photos FROM meals',
      ),
      db.getAllAsync<{ day: string; kcal: number | null }>(
        "SELECT substr(eaten_at,1,10) AS day, SUM(calories) AS kcal FROM meals WHERE eaten_at >= datetime('now','localtime','-7 days') GROUP BY day ORDER BY day",
      ),
      db.getFirstAsync<{ n: number }>('SELECT COUNT(*) AS n FROM body_metrics'),
      db.getFirstAsync<{ n: number }>("SELECT COUNT(*) AS n FROM captured_notifications WHERE status = 'confirmed'"),
      db.getFirstAsync<{ n: number }>('SELECT COUNT(*) AS n FROM library_items'),
      db.getFirstAsync<{ total: number | null }>(
        "SELECT SUM(amount) AS total FROM transactions WHERE category = 'comida' AND kind IN ('expense','card_purchase') AND strftime('%Y-%m', occurred_at) = strftime('%Y-%m','now','localtime')",
      ),
      db.getFirstAsync<{ value: string }>("SELECT value FROM settings WHERE key = 'budget_comida'"),
      db.getFirstAsync<{ weight_kg: number | null }>('SELECT weight_kg FROM body_metrics WHERE weight_kg IS NOT NULL ORDER BY measured_at DESC LIMIT 1'),
    ]);
  return {
    markers,
    logs,
    debtPaid: debtPaid?.total ?? 0,
    closedDebts: closedDebts?.n ?? 0,
    meals: meals?.n ?? 0,
    mealPhotos: meals?.photos ?? 0,
    mealsByDay,
    bodyCount: bodyCount?.n ?? 0,
    confirmedNotifications: confirmed?.n ?? 0,
    libraryCount: library?.n ?? 0,
    foodSpent: foodSpent?.total ?? 0,
    foodLimit: Number(foodLimit?.value ?? 0),
    weightKg: weight?.weight_kg ?? null,
  };
}

export type StatsRaw = Awaited<ReturnType<typeof getStatsRaw>>;

/** Guarda logros nuevos y devuelve cuáles se acaban de desbloquear. */
export async function syncAchievements(db: SQLiteDatabase, unlockedKeys: string[]): Promise<string[]> {
  const known = new Set((await db.getAllAsync<{ key: string }>('SELECT key FROM achievements')).map((r) => r.key));
  const fresh = unlockedKeys.filter((k) => !known.has(k));
  for (const k of fresh) await db.runAsync('INSERT OR IGNORE INTO achievements (key, unlocked_at) VALUES (?, ?)', k, nowLocalIso());
  return fresh;
}

export const getUnlockedAchievements = (db: SQLiteDatabase) =>
  db.getAllAsync<{ key: string; unlocked_at: string }>('SELECT * FROM achievements ORDER BY unlocked_at DESC');

// ─── Biblioteca ──────────────────────────────────────────────────────────────

export interface LibraryItem {
  id: number;
  kind: string;
  title: string;
  status: string;
  rating: number | null;
  opinion: string | null;
  cover_uri: string | null;
  finished_on: string | null;
  created_at: string;
}

export interface LibraryInput {
  kind: string;
  title: string;
  status: string;
  rating: number | null;
  opinion: string | null;
  coverUri: string | null;
  finishedOn: string | null;
}

export const getLibrary = (db: SQLiteDatabase, kind: string | null) =>
  kind
    ? db.getAllAsync<LibraryItem>('SELECT * FROM library_items WHERE kind = ? ORDER BY COALESCE(finished_on, created_at) DESC', kind)
    : db.getAllAsync<LibraryItem>('SELECT * FROM library_items ORDER BY COALESCE(finished_on, created_at) DESC');

export const getLibraryItem = (db: SQLiteDatabase, id: number) =>
  db.getFirstAsync<LibraryItem>('SELECT * FROM library_items WHERE id = ?', id);

export async function saveLibraryItem(db: SQLiteDatabase, id: number | null, i: LibraryInput): Promise<number> {
  if (id == null) {
    const r = await db.runAsync(
      'INSERT INTO library_items (kind, title, status, rating, opinion, cover_uri, finished_on) VALUES (?, ?, ?, ?, ?, ?, ?)',
      i.kind,
      i.title,
      i.status,
      i.rating,
      i.opinion,
      i.coverUri,
      i.finishedOn,
    );
    return r.lastInsertRowId;
  }
  await db.runAsync(
    'UPDATE library_items SET kind = ?, title = ?, status = ?, rating = ?, opinion = ?, cover_uri = ?, finished_on = ? WHERE id = ?',
    i.kind,
    i.title,
    i.status,
    i.rating,
    i.opinion,
    i.coverUri,
    i.finishedOn,
    id,
  );
  return id;
}

export const deleteLibraryItem = (db: SQLiteDatabase, id: number) => db.runAsync('DELETE FROM library_items WHERE id = ?', id);

// ─── Meta de calorías ────────────────────────────────────────────────────────

/** Meta diaria: la que puso el usuario en Ajustes o, si no hay, la sugerida con su último peso. */
export async function getKcalGoal(db: SQLiteDatabase): Promise<{ goal: number; custom: boolean; suggested: number }> {
  const w = await db.getFirstAsync<{ weight_kg: number | null }>(
    'SELECT weight_kg FROM body_metrics WHERE weight_kg IS NOT NULL ORDER BY measured_at DESC LIMIT 1',
  );
  const suggested = suggestedGoalKcal(w?.weight_kg ?? 100);
  const custom = Number(await getSetting(db, 'kcal_goal', '0'));
  return { goal: custom > 0 ? custom : suggested, custom: custom > 0, suggested };
}

/** Registra ejercicio con sus calorías: suma a Fuerza y al "escudo" de calorías del día. */
export async function logExercise(
  db: SQLiteDatabase,
  e: { label: string; minutes: number; kcal: number; startedAt: string; source: string },
) {
  const start = new Date(e.startedAt.replace(' ', 'T'));
  const end = new Date(start.getTime() + e.minutes * 60_000);
  return db.runAsync(
    'INSERT INTO activity_logs (activity, category, started_at, ended_at, kcal, source) VALUES (?, ?, ?, ?, ?, ?)',
    e.label,
    'ejercicio',
    e.startedAt,
    toLocalIso(end),
    e.kcal,
    e.source,
  );
}

/** Calorías de ejercicio de un día: el escudo que amplía la meta. */
export const getExerciseKcalForDate = async (db: SQLiteDatabase, date: string) =>
  (await db.getFirstAsync<{ kcal: number | null }>('SELECT SUM(kcal) AS kcal FROM activity_logs WHERE substr(started_at, 1, 10) = ?', date))
    ?.kcal ?? 0;

export const getLatestWeight = async (db: SQLiteDatabase) =>
  (await db.getFirstAsync<{ weight_kg: number | null }>(
    'SELECT weight_kg FROM body_metrics WHERE weight_kg IS NOT NULL ORDER BY measured_at DESC LIMIT 1',
  ))?.weight_kg ?? 100;

export const getKcalForDate = async (db: SQLiteDatabase, date: string) =>
  (await db.getFirstAsync<{ kcal: number | null }>('SELECT SUM(calories) AS kcal FROM meals WHERE substr(eaten_at, 1, 10) = ?', date))
    ?.kcal ?? 0;

// ─── Dieta y cuerpo ──────────────────────────────────────────────────────────

export const addMeal = (
  db: SQLiteDatabase,
  m: { eatenAt: string; mealType: string | null; description: string | null; calories: number | null; photoUri: string | null },
) =>
  db.runAsync(
    'INSERT INTO meals (eaten_at, meal_type, description, calories, photo_uri) VALUES (?, ?, ?, ?, ?)',
    m.eatenAt,
    m.mealType,
    m.description,
    m.calories,
    m.photoUri,
  );

export const getMealsForDate = (db: SQLiteDatabase, date: string) =>
  db.getAllAsync<Meal>('SELECT * FROM meals WHERE substr(eaten_at, 1, 10) = ? ORDER BY eaten_at', date);

export const deleteMeal = (db: SQLiteDatabase, id: number) => db.runAsync('DELETE FROM meals WHERE id = ?', id);

export const addBodyMetric = (
  db: SQLiteDatabase,
  b: { weightKg: number | null; bodyFatPct: number | null; muscleKg: number | null; notes: string | null },
) =>
  db.runAsync(
    'INSERT INTO body_metrics (measured_at, weight_kg, body_fat_pct, muscle_kg, notes) VALUES (?, ?, ?, ?, ?)',
    nowLocalIso(),
    b.weightKg,
    b.bodyFatPct,
    b.muscleKg,
    b.notes,
  );

export const getBodyMetrics = (db: SQLiteDatabase, limit = 10) =>
  db.getAllAsync<BodyMetric>('SELECT * FROM body_metrics ORDER BY measured_at DESC LIMIT ?', limit);

// ─── Rutinas de ejercicio ────────────────────────────────────────────────────

export const getExerciseRoutines = (db: SQLiteDatabase) =>
  db.getAllAsync<ExerciseRoutine>('SELECT * FROM exercise_routines ORDER BY weekday IS NULL, weekday, name');

export const getExerciseRoutine = (db: SQLiteDatabase, id: number) =>
  db.getFirstAsync<ExerciseRoutine>('SELECT * FROM exercise_routines WHERE id = ?', id);

export async function saveExerciseRoutine(
  db: SQLiteDatabase,
  id: number | null,
  r: { name: string; weekday: number | null; content: string },
) {
  if (id == null) {
    await db.runAsync('INSERT INTO exercise_routines (name, weekday, content) VALUES (?, ?, ?)', r.name, r.weekday, r.content);
  } else {
    await db.runAsync(
      'UPDATE exercise_routines SET name = ?, weekday = ?, content = ? WHERE id = ?',
      r.name,
      r.weekday,
      r.content,
      id,
    );
  }
}

export const deleteExerciseRoutine = (db: SQLiteDatabase, id: number) =>
  db.runAsync('DELETE FROM exercise_routines WHERE id = ?', id);

export const getAllRoutineBlocks = (db: SQLiteDatabase) =>
  db.getAllAsync<RoutineBlock>('SELECT * FROM routine_blocks ORDER BY weekday, start_time');


export const toggleEvent = (db: SQLiteDatabase, id: number) =>
  db.runAsync('UPDATE events SET done = 1 - done WHERE id = ?', id);

export const deleteEvent = (db: SQLiteDatabase, id: number) => db.runAsync('DELETE FROM events WHERE id = ?', id);

// ─── Fechas ──────────────────────────────────────────────────────────────────

const pad = (n: number) => String(n).padStart(2, '0');

export function toLocalIso(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

export const nowLocalIso = () => toLocalIso(new Date());

export function toDateKey(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}
