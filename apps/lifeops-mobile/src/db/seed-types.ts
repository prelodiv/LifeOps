import type { Currency } from '@/domain/money';

import type { DebtKind, Payer } from './types';

export interface SeedData {
  account: { name: string; balance: number };
  debts: {
    name: string;
    creditor: string;
    kind: DebtKind;
    originalAmount: number;
    balance: number;
    installment?: number;
    dueDay?: number;
    interestNote?: string;
    payer?: Payer;
    notes?: string;
  }[];
  recurring: {
    name: string;
    amountMinor: number;
    currency: Currency;
    dayOfMonth?: number;
    everyMonths?: number;
    variable?: boolean;
    payWith: string;
    category: string;
  }[];
  settings: Record<string, string>;
  /** Eventos que se cargan una sola vez por lote (si cambia eventsBatch, se carga el lote nuevo). */
  eventsBatch?: string;
  events?: {
    title: string;
    date: string; // YYYY-MM-DD
    time?: string; // HH:MM
    endTime?: string;
    activity?: string;
    remind?: boolean;
    notes?: string;
  }[];
  /** Medidas corporales históricas (ej. Smart Fit). Se cargan una vez por lote. */
  bodyBatch?: string;
  body?: { date: string; weightKg: number; fatKg?: number; leanKg?: number; muscleKg?: number; waterL?: number; bmi?: number }[];
}
