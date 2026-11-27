import type { SQLiteDatabase } from 'expo-sqlite';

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
