import type { SQLiteDatabase } from 'expo-sqlite';

import { nowLocalIso } from './repo';

/**
 * Pagos del mes: los fijos (internet, gym, servicios, suscripciones) y las cuotas de las deudas,
 * con quién ya se pagó. Es la "hoja de Excel" de cada mes.
 */
export interface MonthBill {
  key: string; // r:<id> (pago fijo) | d:<id> (cuota de deuda)
  refId: number;
  kind: 'fijo' | 'deuda';
  name: string;
  amountMinor: number;
  currency: 'COP' | 'USD';
  day: number | null;
  variable: boolean;
  category: string | null;
  paid: boolean;
  paidAt: string | null;
}

const monthIndex = (month: string) => Number(month.slice(0, 4)) * 12 + Number(month.slice(5, 7)) - 1;

export const currentMonth = () => nowLocalIso().slice(0, 7);

export function shiftMonth(month: string, delta: number): string {
  const i = monthIndex(month) + delta;
  return `${Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, '0')}`;
}

export async function getMonthBills(db: SQLiteDatabase, month: string): Promise<MonthBill[]> {
  const fixed = await db.getAllAsync<{
    id: number;
    name: string;
    amount_minor: number;
    currency: 'COP' | 'USD';
    day_of_month: number | null;
    every_months: number;
    variable: number;
    category: string | null;
    paid_at: string | null;
  }>(
    `SELECT r.*, b.paid_at FROM recurring r
     LEFT JOIN bill_payments b ON b.recurring_id = r.id AND b.month = ?
     WHERE r.active = 1`,
    month,
  );
  // Cada N meses: toca en los meses múltiplos de N (diciembre, febrero... para cada 2).
  const due = fixed.filter((r) => r.every_months <= 1 || monthIndex(month) % r.every_months === 0);
  // Cuotas de deudas abiertas: se dan por pagadas si hay un pago a esa deuda en el mes.
  const debts = await db.getAllAsync<{ id: number; name: string; installment: number | null; due_day: number | null; paid_at: string | null }>(
    `SELECT d.id, d.name, d.installment, d.due_day,
       (SELECT MAX(t.occurred_at) FROM transactions t WHERE t.debt_id = d.id AND substr(t.occurred_at, 1, 7) = ?) AS paid_at
     FROM debts d WHERE d.closed_at IS NULL AND d.payer = 'me' AND d.balance > 0`,
    month,
  );
  const bills: MonthBill[] = [
    ...due.map((r) => ({
      key: `r:${r.id}`,
      refId: r.id,
      kind: 'fijo' as const,
      name: r.name,
      amountMinor: r.amount_minor,
      currency: r.currency,
      day: r.day_of_month,
      variable: !!r.variable,
      category: r.category,
      paid: !!r.paid_at,
      paidAt: r.paid_at,
    })),
    ...debts.map((d) => ({
      key: `d:${d.id}`,
      refId: d.id,
      kind: 'deuda' as const,
      name: `Cuota ${d.name}`,
      amountMinor: d.installment ?? 0,
      currency: 'COP' as const,
      day: d.due_day,
      variable: d.installment == null,
      category: 'deudas',
      paid: !!d.paid_at,
      paidAt: d.paid_at,
    })),
  ];
  return bills.sort((a, b) => Number(a.paid) - Number(b.paid) || (a.day ?? 99) - (b.day ?? 99) || a.name.localeCompare(b.name));
}

export async function setBillPaid(db: SQLiteDatabase, recurringId: number, month: string, paid: boolean, amountMinor: number | null = null) {
  if (paid) {
    await db.runAsync(
      `INSERT INTO bill_payments (recurring_id, month, paid_at, amount_minor) VALUES (?, ?, ?, ?)
       ON CONFLICT(recurring_id, month) DO UPDATE SET paid_at = excluded.paid_at, amount_minor = COALESCE(excluded.amount_minor, amount_minor)`,
      recurringId,
      month,
      nowLocalIso(),
      amountMinor,
    );
  } else {
    await db.runAsync('DELETE FROM bill_payments WHERE recurring_id = ? AND month = ?', recurringId, month);
  }
}

export async function addRecurring(
  db: SQLiteDatabase,
  r: { name: string; amountMinor: number; currency: 'COP' | 'USD'; day: number | null; everyMonths: number; variable: boolean; category: string | null; payWith: string },
) {
  const res = await db.runAsync(
    'INSERT INTO recurring (name, amount_minor, currency, day_of_month, every_months, variable, pay_with, category) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
    r.name,
    r.amountMinor,
    r.currency,
    r.day,
    r.everyMonths,
    r.variable ? 1 : 0,
    r.payWith,
    r.category,
  );
  return res.lastInsertRowId;
}

/** Busca un pago fijo por nombre aproximado ("internet", "gym"). */
export async function findRecurring(db: SQLiteDatabase, name: string) {
  const all = await db.getAllAsync<{ id: number; name: string; amount_minor: number; currency: string }>(
    'SELECT id, name, amount_minor, currency FROM recurring WHERE active = 1',
  );
  const n = name.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  const norm = (x: string) => x.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  return all.find((r) => norm(r.name) === n) ?? all.find((r) => norm(r.name).includes(n) || n.includes(norm(r.name).split(' ')[0]));
}
