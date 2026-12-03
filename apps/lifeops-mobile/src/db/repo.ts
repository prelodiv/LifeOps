import { getChallengeStats } from './challenges';
import type { SQLiteDatabase } from 'expo-sqlite';

import { suggestedGoalKcal } from '@/domain/calories';
import { parseNotification } from '@/domain/notification-parser';
import { formatCop } from '@/domain/money';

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
  const [firstWeight, goalSteps, goalMoney, goalsDone, watched, opinions, saiky] = await Promise.all([
    db.getFirstAsync<{ weight_kg: number | null }>('SELECT weight_kg FROM body_metrics WHERE weight_kg IS NOT NULL ORDER BY measured_at ASC LIMIT 1'),
    db.getFirstAsync<{ n: number }>('SELECT COUNT(*) AS n FROM goal_steps WHERE done = 1'),
    db.getFirstAsync<{ n: number; total: number | null }>('SELECT COUNT(*) AS n, SUM(amount) AS total FROM goal_contributions WHERE amount > 0'),
    db.getFirstAsync<{ n: number }>("SELECT COUNT(*) AS n FROM goals WHERE status = 'lograda'"),
    db.getFirstAsync<{ n: number }>(
      "SELECT COUNT(*) AS n FROM library_items WHERE status = 'terminado' AND kind IN ('pelicula','serie','anime') AND substr(COALESCE(finished_on, created_at), 1, 4) = strftime('%Y','now','localtime')",
    ),
    db.getFirstAsync<{ n: number }>("SELECT COUNT(*) AS n FROM library_items WHERE opinion IS NOT NULL AND length(opinion) >= 40"),
    db.getFirstAsync<{ n: number }>("SELECT COUNT(*) AS n FROM ai_traces WHERE outcome = 'ok'"),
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
    firstWeightKg: firstWeight?.weight_kg ?? null,
    goalStepsDone: goalSteps?.n ?? 0,
    goalContributions: goalMoney?.n ?? 0,
    goalSaved: goalMoney?.total ?? 0,
    goalsAchieved: goalsDone?.n ?? 0,
    watchedThisYear: watched?.n ?? 0,
    reviewsWithOpinion: opinions?.n ?? 0,
    saikyOk: saiky?.n ?? 0,
    challenges: await getChallengeStats(db),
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

// ─── Colección (antes Biblioteca) ────────────────────────────────────────────

export interface LibraryItem {
  id: number;
  kind: string;
  title: string;
  status: string;
  /** Nota de 0.0 a 10.0 (un decimal). */
  rating: number | null;
  opinion: string | null;
  /** Ruta local (file://) o, mientras no se ha descargado, la URL del póster. */
  cover_uri: string | null;
  finished_on: string | null;
  /** Colección libre ("Maratón Hunger Games"). Si es null, la obra se agrupa por año. */
  collection: string | null;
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
  collection: string | null;
}

/** Redondea a un decimal y valida el rango 0.0–10.0. */
export function normalizeRating(value: number | null): number | null {
  if (value == null) return null;
  if (!Number.isFinite(value) || value < 0 || value > 10) throw new Error('La nota va de 0.0 a 10.0.');
  return Math.round(value * 10) / 10;
}

/** Año de la obra: cuándo se terminó o, si no, cuándo se agregó. */
export const itemYear = (i: Pick<LibraryItem, 'finished_on' | 'created_at'>) => (i.finished_on ?? i.created_at).slice(0, 4);

export const getLibrary = (db: SQLiteDatabase) =>
  db.getAllAsync<LibraryItem>('SELECT * FROM library_items ORDER BY COALESCE(finished_on, created_at) DESC, id DESC');

export const getLibraryItem = (db: SQLiteDatabase, id: number) =>
  db.getFirstAsync<LibraryItem>('SELECT * FROM library_items WHERE id = ?', id);

export const getCollections = async (db: SQLiteDatabase) =>
  (
    await db.getAllAsync<{ collection: string }>(
      'SELECT collection FROM library_items WHERE collection IS NOT NULL GROUP BY collection ORDER BY MAX(created_at) DESC',
    )
  ).map((r) => r.collection);

export async function saveLibraryItem(db: SQLiteDatabase, id: number | null, i: LibraryInput): Promise<number> {
  const rating = normalizeRating(i.rating);
  const collection = i.collection?.trim() || null;
  if (id == null) {
    const r = await db.runAsync(
      'INSERT INTO library_items (kind, title, status, rating, opinion, cover_uri, finished_on, collection) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
      i.kind,
      i.title,
      i.status,
      rating,
      i.opinion,
      i.coverUri,
      i.finishedOn,
      collection,
    );
    return r.lastInsertRowId;
  }
  await db.runAsync(
    'UPDATE library_items SET kind = ?, title = ?, status = ?, rating = ?, opinion = ?, cover_uri = ?, finished_on = ?, collection = ? WHERE id = ?',
    i.kind,
    i.title,
    i.status,
    rating,
    i.opinion,
    i.coverUri,
    i.finishedOn,
    collection,
    id,
  );
  return id;
}

export const setLibraryCover = (db: SQLiteDatabase, id: number, uri: string) =>
  db.runAsync('UPDATE library_items SET cover_uri = ? WHERE id = ?', uri, id);

export const deleteLibraryItem = (db: SQLiteDatabase, id: number) => db.runAsync('DELETE FROM library_items WHERE id = ?', id);

/** Conteo por tipo de lo terminado en un año: "¿cuántas películas vi en 2026?". */
export async function getYearSummary(db: SQLiteDatabase, year: string) {
  const rows = await db.getAllAsync<{ kind: string; n: number; avg: number | null }>(
    `SELECT kind, COUNT(*) AS n, AVG(rating) AS avg FROM library_items
     WHERE status = 'terminado' AND substr(COALESCE(finished_on, created_at), 1, 4) = ?
     GROUP BY kind ORDER BY n DESC`,
    year,
  );
  return rows;
}

// ─── Metas ───────────────────────────────────────────────────────────────────

export type GoalCategory = 'viaje' | 'moto' | 'cuerpo' | 'deudas' | 'trabajo' | 'hogar' | 'otro';
export type GoalTracking = 'ahorro' | 'peso' | 'deudas' | 'pasos';
export type GoalStatus = 'activa' | 'en_espera' | 'lograda' | 'descartada';

export interface Goal {
  id: number;
  title: string;
  category: GoalCategory;
  tracking: GoalTracking;
  target_amount: number | null;
  start_value: number | null;
  target_value: number | null;
  horizon: string | null;
  target_date: string | null;
  why: string | null;
  notes: string | null;
  status: GoalStatus;
  blocked_by: number | null;
  sort: number;
  created_at: string;
  achieved_at: string | null;
}

export interface GoalStep {
  id: number;
  goal_id: number;
  title: string;
  done: number;
  done_at: string | null;
  sort: number;
}

export interface GoalContribution {
  id: number;
  goal_id: number;
  amount: number;
  at: string;
  note: string | null;
}

/** Avance calculado de una meta: ratio 0–1 más los números para mostrar. */
export interface GoalProgress {
  ratio: number;
  current: number;
  target: number;
  /** Texto corto: "$3.000.000 de $28.000.000", "103,4 → 90 kg", "2 de 7 pasos". */
  label: string;
  /** Lo que falta, en palabras. */
  remaining: string;
}

export interface GoalView extends Goal {
  progress: GoalProgress;
  stepsDone: number;
  stepsTotal: number;
  blockedByTitle: string | null;
}

const clamp01 = (x: number) => Math.min(1, Math.max(0, x));
const fmtKg = (kg: number) => `${kg.toFixed(1).replace('.', ',').replace(',0', '')} kg`;

function computeProgress(
  g: Goal,
  ctx: { saved: number; stepsDone: number; stepsTotal: number; weight: number | null; myDebt: number; myOriginalDebt: number },
): GoalProgress {
  switch (g.tracking) {
    case 'ahorro': {
      const target = g.target_amount ?? 0;
      return {
        ratio: target > 0 ? clamp01(ctx.saved / target) : 0,
        current: ctx.saved,
        target,
        label: `${formatCop(ctx.saved)} de ${formatCop(target)}`,
        remaining: target > ctx.saved ? `Faltan ${formatCop(target - ctx.saved)}` : '¡Ahorro completo!',
      };
    }
    case 'peso': {
      const start = g.start_value ?? ctx.weight ?? 0;
      const target = g.target_value ?? start;
      const now = ctx.weight ?? start;
      const total = start - target;
      return {
        ratio: total !== 0 ? clamp01((start - now) / total) : 0,
        current: now,
        target,
        label: `${fmtKg(start)} → ${fmtKg(now)} · meta ${fmtKg(target)}`,
        remaining: now > target ? `Faltan ${fmtKg(now - target)}` : '¡Meta de peso lograda!',
      };
    }
    case 'deudas': {
      // Sin punto de partida propio, se mide igual que Cartera: saldo actual contra los montos originales.
      const start = g.start_value ?? ctx.myOriginalDebt;
      return {
        ratio: start > 0 ? clamp01(1 - ctx.myDebt / start) : 0,
        current: ctx.myDebt,
        target: 0,
        label: `Debes ${formatCop(ctx.myDebt)}`,
        remaining: ctx.myDebt > 0 ? `Pagado ${formatCop(Math.max(0, start - ctx.myDebt))} de ${formatCop(start)}` : '¡Sin deudas!',
      };
    }
    default:
      return {
        ratio: ctx.stepsTotal > 0 ? ctx.stepsDone / ctx.stepsTotal : 0,
        current: ctx.stepsDone,
        target: ctx.stepsTotal,
        label: `${ctx.stepsDone} de ${ctx.stepsTotal} pasos`,
        remaining: ctx.stepsTotal - ctx.stepsDone > 0 ? `Faltan ${ctx.stepsTotal - ctx.stepsDone} pasos` : ctx.stepsTotal ? '¡Todos los pasos hechos!' : 'Agrega pasos',
      };
  }
}

async function goalContext(db: SQLiteDatabase) {
  const [weight, debts, saved, steps] = await Promise.all([
    db.getFirstAsync<{ weight_kg: number | null }>('SELECT weight_kg FROM body_metrics WHERE weight_kg IS NOT NULL ORDER BY measured_at DESC LIMIT 1'),
    db.getAllAsync<{ balance: number; original_amount: number }>("SELECT balance, original_amount FROM debts WHERE closed_at IS NULL AND payer = 'me'"),
    db.getAllAsync<{ goal_id: number; total: number }>('SELECT goal_id, SUM(amount) AS total FROM goal_contributions GROUP BY goal_id'),
    db.getAllAsync<{ goal_id: number; done: number; total: number }>('SELECT goal_id, SUM(done) AS done, COUNT(*) AS total FROM goal_steps GROUP BY goal_id'),
  ]);
  return {
    weight: weight?.weight_kg ?? null,
    myDebt: debts.reduce((s, d) => s + d.balance, 0),
    myOriginalDebt: debts.reduce((s, d) => s + Math.max(d.original_amount, d.balance), 0),
    saved: new Map(saved.map((r) => [r.goal_id, r.total])),
    steps: new Map(steps.map((r) => [r.goal_id, r])),
  };
}

function toView(g: Goal, ctx: Awaited<ReturnType<typeof goalContext>>, titles: Map<number, string>): GoalView {
  const st = ctx.steps.get(g.id);
  const stepsDone = st?.done ?? 0;
  const stepsTotal = st?.total ?? 0;
  return {
    ...g,
    stepsDone,
    stepsTotal,
    blockedByTitle: g.blocked_by != null ? (titles.get(g.blocked_by) ?? null) : null,
    progress: computeProgress(g, { ...ctx, saved: ctx.saved.get(g.id) ?? 0, stepsDone, stepsTotal }),
  };
}

export async function getGoals(db: SQLiteDatabase): Promise<GoalView[]> {
  const [goals, ctx] = await Promise.all([db.getAllAsync<Goal>('SELECT * FROM goals ORDER BY sort, id'), goalContext(db)]);
  const titles = new Map(goals.map((g) => [g.id, g.title]));
  return goals.map((g) => toView(g, ctx, titles));
}

export async function getGoalDetail(db: SQLiteDatabase, id: number) {
  const goal = await db.getFirstAsync<Goal>('SELECT * FROM goals WHERE id = ?', id);
  if (!goal) return null;
  const [ctx, steps, contributions, blocker] = await Promise.all([
    goalContext(db),
    db.getAllAsync<GoalStep>('SELECT * FROM goal_steps WHERE goal_id = ? ORDER BY sort, id', id),
    db.getAllAsync<GoalContribution>('SELECT * FROM goal_contributions WHERE goal_id = ? ORDER BY at DESC, id DESC', id),
    goal.blocked_by != null ? db.getFirstAsync<{ id: number; title: string }>('SELECT id, title FROM goals WHERE id = ?', goal.blocked_by) : null,
  ]);
  const titles = new Map<number, string>(blocker ? [[blocker.id, blocker.title]] : []);
  return { goal: toView(goal, ctx, titles), steps, contributions };
}

export interface GoalInput {
  title: string;
  category: GoalCategory;
  tracking: GoalTracking;
  targetAmount: number | null;
  startValue: number | null;
  targetValue: number | null;
  horizon: string | null;
  targetDate: string | null;
  why: string | null;
  notes: string | null;
  blockedBy: number | null;
}

export async function saveGoal(db: SQLiteDatabase, id: number | null, g: GoalInput, newSteps: string[] = []): Promise<number> {
  if (g.tracking === 'ahorro' && !(g.targetAmount && g.targetAmount > 0)) throw new Error('Una meta de ahorro necesita el monto objetivo.');
  if (g.tracking === 'peso' && g.targetValue == null) throw new Error('Una meta de peso necesita el peso objetivo.');
  if (id != null && g.blockedBy === id) throw new Error('Una meta no puede depender de sí misma.');
  let goalId = id;
  await db.withTransactionAsync(async () => {
    const values = [
      g.title,
      g.category,
      g.tracking,
      g.targetAmount,
      g.startValue,
      g.targetValue,
      g.horizon,
      g.targetDate,
      g.why,
      g.notes,
      g.blockedBy,
    ] as const;
    if (goalId == null) {
      const max = await db.getFirstAsync<{ m: number | null }>('SELECT MAX(sort) AS m FROM goals');
      const r = await db.runAsync(
        `INSERT INTO goals (title, category, tracking, target_amount, start_value, target_value, horizon, target_date, why, notes, blocked_by, status, sort)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        ...values,
        g.blockedBy != null ? 'en_espera' : 'activa',
        (max?.m ?? 0) + 1,
      );
      goalId = r.lastInsertRowId;
    } else {
      await db.runAsync(
        `UPDATE goals SET title = ?, category = ?, tracking = ?, target_amount = ?, start_value = ?, target_value = ?, horizon = ?,
         target_date = ?, why = ?, notes = ?, blocked_by = ? WHERE id = ?`,
        ...values,
        goalId,
      );
    }
    for (const step of newSteps.map((x) => x.trim()).filter(Boolean)) {
      await db.runAsync('INSERT INTO goal_steps (goal_id, title, sort) VALUES (?, ?, (SELECT COALESCE(MAX(sort), -1) + 1 FROM goal_steps WHERE goal_id = ?))', goalId, step, goalId);
    }
  });
  return goalId!;
}

/**
 * Lo que las metas piden HOY: el siguiente paso pendiente de cada meta activa,
 * y las metas cuya fecha objetivo es ese día. Se muestra arriba en Agenda → Hoy.
 */
export async function getGoalFocus(db: SQLiteDatabase, dateKey: string) {
  const [next, due] = await Promise.all([
    db.getAllAsync<{ goal_id: number; goal_title: string; category: GoalCategory; step_id: number; step_title: string }>(
      `SELECT g.id AS goal_id, g.title AS goal_title, g.category, s.id AS step_id, s.title AS step_title
       FROM goals g
       JOIN goal_steps s ON s.id = (SELECT id FROM goal_steps WHERE goal_id = g.id AND done = 0 ORDER BY sort, id LIMIT 1)
       WHERE g.status = 'activa'
       ORDER BY g.sort, g.id`,
    ),
    db.getAllAsync<{ id: number; title: string; category: GoalCategory }>(
      "SELECT id, title, category FROM goals WHERE target_date = ? AND status IN ('activa','en_espera')",
      dateKey,
    ),
  ]);
  return { next, due };
}

export const getGoal = (db: SQLiteDatabase, id: number) => db.getFirstAsync<Goal>('SELECT * FROM goals WHERE id = ?', id);

export const setGoalStatus = (db: SQLiteDatabase, id: number, status: GoalStatus) =>
  db.runAsync(
    "UPDATE goals SET status = ?, achieved_at = CASE WHEN ? = 'lograda' THEN datetime('now','localtime') ELSE NULL END WHERE id = ?",
    status,
    status,
    id,
  );

export const deleteGoal = (db: SQLiteDatabase, id: number) => db.runAsync('DELETE FROM goals WHERE id = ?', id);

export const addGoalStep = (db: SQLiteDatabase, goalId: number, title: string) =>
  db.runAsync(
    'INSERT INTO goal_steps (goal_id, title, sort) VALUES (?, ?, (SELECT COALESCE(MAX(sort), -1) + 1 FROM goal_steps WHERE goal_id = ?))',
    goalId,
    title.trim(),
    goalId,
  );

export const toggleGoalStep = (db: SQLiteDatabase, stepId: number) =>
  db.runAsync(
    "UPDATE goal_steps SET done = 1 - done, done_at = CASE WHEN done = 0 THEN datetime('now','localtime') ELSE NULL END WHERE id = ?",
    stepId,
  );

export const deleteGoalStep = (db: SQLiteDatabase, stepId: number) => db.runAsync('DELETE FROM goal_steps WHERE id = ?', stepId);

/** Abono (positivo) o retiro (negativo) al ahorro de una meta. Pesos enteros. */
export async function addGoalContribution(db: SQLiteDatabase, goalId: number, amount: number, note: string | null) {
  if (!Number.isSafeInteger(amount) || amount === 0) throw new Error('El abono debe ser un monto entero distinto de cero.');
  const goal = await db.getFirstAsync<{ tracking: string }>('SELECT tracking FROM goals WHERE id = ?', goalId);
  if (!goal) throw new Error('La meta no existe.');
  if (goal.tracking !== 'ahorro') throw new Error('Solo las metas de ahorro reciben abonos.');
  if (amount < 0) {
    const saved = await db.getFirstAsync<{ t: number | null }>('SELECT SUM(amount) AS t FROM goal_contributions WHERE goal_id = ?', goalId);
    if ((saved?.t ?? 0) + amount < 0) throw new Error('No puedes retirar más de lo ahorrado.');
  }
  return db.runAsync('INSERT INTO goal_contributions (goal_id, amount, at, note) VALUES (?, ?, ?, ?)', goalId, amount, nowLocalIso(), note);
}

export const deleteGoalContribution = (db: SQLiteDatabase, id: number) => db.runAsync('DELETE FROM goal_contributions WHERE id = ?', id);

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

export interface BodyMetricInput {
  weightKg: number | null;
  bodyFatPct: number | null;
  muscleKg: number | null;
  notes: string | null;
  /** Por defecto, ahora. Los informes de Smart Fit traen su propia fecha. */
  measuredAt?: string;
  fatKg?: number | null;
  leanKg?: number | null;
  waterL?: number | null;
  bmi?: number | null;
  visceralFat?: number | null;
  bmrKcal?: number | null;
  metabolicAge?: number | null;
  source?: string;
}

export const addBodyMetric = (db: SQLiteDatabase, b: BodyMetricInput) =>
  db.runAsync(
    `INSERT INTO body_metrics (measured_at, weight_kg, body_fat_pct, muscle_kg, notes, fat_kg, lean_kg, water_l, bmi, visceral_fat, bmr_kcal, metabolic_age, source)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    b.measuredAt ?? nowLocalIso(),
    b.weightKg,
    b.bodyFatPct,
    b.muscleKg,
    b.notes,
    b.fatKg ?? null,
    b.leanKg ?? null,
    b.waterL ?? null,
    b.bmi ?? null,
    b.visceralFat ?? null,
    b.bmrKcal ?? null,
    b.metabolicAge ?? null,
    b.source ?? 'manual',
  );

/** ¿Ya hay una medida ese día? (para no guardar dos veces el mismo informe). */
export const getBodyMetricOn = (db: SQLiteDatabase, dateKey: string) =>
  db.getFirstAsync<BodyMetric>('SELECT * FROM body_metrics WHERE substr(measured_at, 1, 10) = ? ORDER BY measured_at DESC', dateKey);

export const deleteBodyMetric = (db: SQLiteDatabase, id: number) => db.runAsync('DELETE FROM body_metrics WHERE id = ?', id);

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
