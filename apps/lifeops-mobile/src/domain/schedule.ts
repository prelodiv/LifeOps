import type { Debt, Recurring } from '@/db/types';

import { toCop } from './money';

export interface UpcomingPayment {
  date: Date;
  label: string;
  amount: number; // pesos
  kind: 'debt' | 'recurring';
  refId: number;
  estimated: boolean;
  othersPay: boolean; // la deuda la paga otra persona
}

/** Día de pago dentro de un mes: si el mes no tiene ese día (ej. 30 en febrero), usa el último. */
function dueDateIn(year: number, month: number, day: number): Date {
  const lastDay = new Date(year, month + 1, 0).getDate();
  return new Date(year, month, Math.min(day, lastDay));
}

function startOfDay(d: Date): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate());
}

/** Pagos que caen entre hoy y hoy + days. */
export function upcomingPayments(
  debts: Debt[],
  recurring: Recurring[],
  trm: number,
  from: Date,
  days: number,
): UpcomingPayment[] {
  const start = startOfDay(from);
  const end = new Date(start);
  end.setDate(end.getDate() + days);
  const result: UpcomingPayment[] = [];

  const months: [number, number][] = [];
  for (let i = 0; i <= Math.ceil(days / 28) + 1; i++) {
    const m = new Date(start.getFullYear(), start.getMonth() + i, 1);
    months.push([m.getFullYear(), m.getMonth()]);
  }

  for (const d of debts) {
    if (d.due_day == null || d.balance <= 0) continue;
    // Tarjeta de pago total: se paga el saldo completo. Las demás: la cuota (o el saldo si es menor).
    const amount = d.kind === 'revolving' ? d.balance : Math.min(d.installment ?? d.balance, d.balance);
    for (const [y, m] of months) {
      const date = dueDateIn(y, m, d.due_day);
      if (date >= start && date < end) {
        result.push({
          date,
          label: d.name,
          amount,
          kind: 'debt',
          refId: d.id,
          estimated: d.installment == null && d.kind !== 'revolving',
          othersPay: d.payer !== 'me',
        });
      }
    }
  }

  for (const r of recurring) {
    if (r.day_of_month == null) continue;
    for (const [y, m] of months) {
      // Cada every_months meses, contando desde enero.
      if (m % Math.max(1, r.every_months) !== 0) continue;
      const date = dueDateIn(y, m, r.day_of_month);
      if (date >= start && date < end) {
        result.push({
          date,
          label: r.name,
          amount: toCop(r.amount_minor, r.currency, trm),
          kind: 'recurring',
          refId: r.id,
          estimated: r.variable === 1 || r.currency === 'USD',
          othersPay: false,
        });
      }
    }
  }

  return result.sort((a, b) => a.date.getTime() - b.date.getTime());
}

/** Costo mensual promedio de los fijos, en pesos. */
export function monthlyFixedCost(recurring: Recurring[], trm: number): number {
  return recurring.reduce((sum, r) => sum + toCop(r.amount_minor, r.currency, trm) / Math.max(1, r.every_months), 0);
}

const WEEKDAYS = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'];
const MONTHS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];

export const weekdayShort = (i: number) => WEEKDAYS[i];
export const formatShortDate = (d: Date) => `${WEEKDAYS[d.getDay()]} ${d.getDate()} ${MONTHS[d.getMonth()]}`;

export function daysUntil(date: Date, from = new Date()): number {
  return Math.round((startOfDay(date).getTime() - startOfDay(from).getTime()) / 86_400_000);
}
