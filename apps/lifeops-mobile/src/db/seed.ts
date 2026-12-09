import type { SQLiteDatabase } from 'expo-sqlite';

import { upsertSleep } from './sleep';

import { seedData } from './seed-data.private';

/** Carga los datos iniciales una sola vez, cuando la base se crea por primera vez. */
export async function seedDatabase(db: SQLiteDatabase): Promise<void> {
  await db.withTransactionAsync(async () => {
    await db.runAsync('INSERT INTO accounts (name, balance) VALUES (?, ?)', seedData.account.name, seedData.account.balance);

    for (const d of seedData.debts) {
      await db.runAsync(
        `INSERT INTO debts (name, creditor, kind, original_amount, balance, installment, due_day, interest_note, payer, notes)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        d.name,
        d.creditor,
        d.kind,
        d.originalAmount,
        d.balance,
        d.installment ?? null,
        d.dueDay ?? null,
        d.interestNote ?? null,
        d.payer ?? 'me',
        d.notes ?? null,
      );
    }

    for (const r of seedData.recurring) {
      await db.runAsync(
        `INSERT INTO recurring (name, amount_minor, currency, day_of_month, every_months, variable, pay_with, category)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        r.name,
        r.amountMinor,
        r.currency,
        r.dayOfMonth ?? null,
        r.everyMonths ?? 1,
        r.variable ? 1 : 0,
        r.payWith,
        r.category,
      );
    }

    for (const [key, value] of Object.entries(seedData.settings)) {
      await db.runAsync('INSERT INTO settings (key, value) VALUES (?, ?)', key, value);
    }
  });
}

/** Carga eventos del archivo de datos una sola vez por lote, también en bases ya existentes. */
/** Cuadra saldos (cuenta principal y deudas) al valor que dijo Deivid. Una vez por lote. */
export async function seedBalancesOnce(db: SQLiteDatabase): Promise<void> {
  const batch = seedData.balancesBatch;
  if (!batch || !seedData.balances) return;
  const done = await db.getFirstAsync<{ value: string }>("SELECT value FROM settings WHERE key = 'seeded_balances'");
  if (done?.value === batch) return;
  await db.withTransactionAsync(async () => {
    const b = seedData.balances!;
    if (b.account != null) await db.runAsync('UPDATE accounts SET balance = ? WHERE id = (SELECT id FROM accounts ORDER BY id LIMIT 1)', b.account);
    for (const d of b.debts ?? []) {
      if (d.interestNote) {
        await db.runAsync(
          `UPDATE debts SET interest_note = ? WHERE id = (SELECT id FROM debts WHERE closed_at IS NULL AND (lower(name) = lower(?) OR lower(creditor) LIKE '%' || lower(?) || '%') ORDER BY id LIMIT 1)`,
          d.interestNote,
          d.name,
          d.name,
        );
      }
      if (d.balance == null) continue;
      await db.runAsync(
        `UPDATE debts SET balance = ?, original_amount = MAX(original_amount, ?)
         WHERE id = (SELECT id FROM debts WHERE closed_at IS NULL AND (lower(name) = lower(?) OR lower(creditor) LIKE '%' || lower(?) || '%') ORDER BY id LIMIT 1)`,
        d.balance,
        d.balance,
        d.name,
        d.name,
      );
    }
    await db.runAsync(
      "INSERT INTO settings (key, value) VALUES ('seeded_balances', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
      batch,
    );
  });
}

/** Noches de sueño de los pantallazos de Honor Health. Una vez por lote. */
export async function seedSleepOnce(db: SQLiteDatabase): Promise<void> {
  const batch = seedData.sleepBatch;
  if (!batch || !seedData.sleep) return;
  const done = await db.getFirstAsync<{ value: string }>("SELECT value FROM settings WHERE key = 'seeded_sleep'");
  if (done?.value === batch) return;
  for (const n of seedData.sleep) {
    await upsertSleep(db, {
      date: n.date,
      sleptAt: n.sleptAt,
      wokeAt: n.wokeAt,
      inBedMin: n.inBedMin,
      deepMin: n.deepMin ?? null,
      lightMin: n.lightMin ?? null,
      remMin: n.remMin ?? null,
      awakeCount: n.awakeCount ?? null,
    });
  }
  await db.runAsync("INSERT INTO settings (key, value) VALUES ('seeded_sleep', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value", batch);
}

export async function seedEventsOnce(db: SQLiteDatabase): Promise<void> {
  const batch = seedData.eventsBatch;
  if (!batch || !seedData.events?.length) return;
  const done = await db.getFirstAsync<{ value: string }>("SELECT value FROM settings WHERE key = 'seeded_events'");
  if (done?.value === batch) return;

  await db.withTransactionAsync(async () => {
    for (const e of seedData.events ?? []) {
      await db.runAsync(
        'INSERT INTO events (title, date, time, end_time, activity, remind, notes) VALUES (?, ?, ?, ?, ?, ?, ?)',
        e.title,
        e.date,
        e.time ?? null,
        e.endTime ?? null,
        e.activity ?? null,
        e.remind === false ? 0 : 1,
        e.notes ?? null,
      );
    }
    await db.runAsync(
      "INSERT INTO settings (key, value) VALUES ('seeded_events', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
      batch,
    );
  });
}

/** Carga medidas corporales históricas una vez por lote. Grasa % = masa grasa / peso. */
export async function seedBodyOnce(db: SQLiteDatabase): Promise<void> {
  const batch = seedData.bodyBatch;
  if (!batch || !seedData.body?.length) return;
  const done = await db.getFirstAsync<{ value: string }>("SELECT value FROM settings WHERE key = 'seeded_body'");
  if (done?.value === batch) return;
  await db.withTransactionAsync(async () => {
    for (const b of seedData.body ?? []) {
      const fatPct = b.fatKg != null ? Math.round((b.fatKg / b.weightKg) * 1000) / 10 : null;
      const extra = [
        b.leanKg != null ? `libre de grasa ${b.leanKg} kg` : null,
        b.waterL != null ? `agua ${b.waterL} L` : null,
        b.bmi != null ? `IMC ${b.bmi}` : null,
      ]
        .filter(Boolean)
        .join(' · ');
      await db.runAsync(
        'INSERT INTO body_metrics (measured_at, weight_kg, body_fat_pct, muscle_kg, notes) VALUES (?, ?, ?, ?, ?)',
        `${b.date} 08:00:00`,
        b.weightKg,
        fatPct,
        b.muscleKg ?? null,
        extra ? `Smart Fit · ${extra}` : 'Smart Fit',
      );
    }
    await db.runAsync(
      "INSERT INTO settings (key, value) VALUES ('seeded_body', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
      batch,
    );
  });
}

/** Carga las metas una vez por lote. Primero inserta todas y después resuelve de cuál depende cada una. */
export async function seedGoalsOnce(db: SQLiteDatabase): Promise<void> {
  const batch = seedData.goalsBatch;
  if (!batch || !seedData.goals?.length) return;
  const done = await db.getFirstAsync<{ value: string }>("SELECT value FROM settings WHERE key = 'seeded_goals'");
  if (done?.value === batch) return;
  await db.withTransactionAsync(async () => {
    const ids = new Map<string, number>();
    for (const [i, g] of seedData.goals!.entries()) {
      const r = await db.runAsync(
        `INSERT INTO goals (title, category, tracking, target_amount, start_value, target_value, horizon, target_date, why, notes, status, sort)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        g.title,
        g.category,
        g.tracking,
        g.targetAmount ?? null,
        g.startValue ?? null,
        g.targetValue ?? null,
        g.horizon ?? null,
        g.targetDate ?? null,
        g.why ?? null,
        g.notes ?? null,
        g.status ?? 'activa',
        i,
      );
      ids.set(g.key, r.lastInsertRowId);
      for (const [j, step] of (g.steps ?? []).entries()) {
        await db.runAsync('INSERT INTO goal_steps (goal_id, title, sort) VALUES (?, ?, ?)', r.lastInsertRowId, step, j);
      }
    }
    for (const g of seedData.goals!) {
      if (g.blockedBy && ids.has(g.blockedBy)) {
        await db.runAsync('UPDATE goals SET blocked_by = ? WHERE id = ?', ids.get(g.blockedBy)!, ids.get(g.key)!);
      }
    }
    await db.runAsync(
      "INSERT INTO settings (key, value) VALUES ('seeded_goals', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
      batch,
    );
  });
}

/** Carga obras de la colección una vez por lote. Los pósters de internet se descargan después (ver cachePosters). */
export async function seedLibraryOnce(db: SQLiteDatabase): Promise<void> {
  const batch = seedData.libraryBatch;
  if (!batch || !seedData.library?.length) return;
  const done = await db.getFirstAsync<{ value: string }>("SELECT value FROM settings WHERE key = 'seeded_library'");
  if (done?.value === batch) return;
  await db.withTransactionAsync(async () => {
    for (const l of seedData.library ?? []) {
      // Idempotente por título y tipo: si ya la agregó a mano, no se duplica.
      const exists = await db.getFirstAsync<{ id: number; cover_uri: string | null }>(
        'SELECT id, cover_uri FROM library_items WHERE kind = ? AND lower(title) = lower(?)',
        l.kind,
        l.title,
      );
      if (exists) {
        // Ya estaba: solo se le pone el póster si no tenía (la app lo descarga al abrir la Colección).
        if (!exists.cover_uri && l.coverUrl) await db.runAsync('UPDATE library_items SET cover_uri = ? WHERE id = ?', l.coverUrl, exists.id);
        continue;
      }
      await db.runAsync(
        'INSERT INTO library_items (kind, title, status, rating, opinion, cover_uri, finished_on, collection) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
        l.kind,
        l.title,
        l.status ?? 'terminado',
        l.rating ?? null,
        l.opinion ?? null,
        l.coverUrl ?? null,
        l.finishedOn ?? null,
        l.collection ?? null,
      );
    }
    await db.runAsync(
      "INSERT INTO settings (key, value) VALUES ('seeded_library', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
      batch,
    );
  });
}
