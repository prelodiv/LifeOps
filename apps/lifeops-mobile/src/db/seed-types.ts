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
  /** Metas iniciales. `key` sirve solo para que una meta diga de cuál depende (blockedBy). */
  goalsBatch?: string;
  goals?: {
    key: string;
    title: string;
    category: 'viaje' | 'moto' | 'cuerpo' | 'deudas' | 'trabajo' | 'hogar' | 'otro';
    tracking: 'ahorro' | 'peso' | 'deudas' | 'pasos';
    targetAmount?: number;
    startValue?: number;
    targetValue?: number;
    horizon?: string;
    targetDate?: string;
    why?: string;
    notes?: string;
    status?: 'activa' | 'en_espera';
    blockedBy?: string;
    steps?: string[];
  }[];
  /** Obras de la colección que se cargan una vez por lote. coverUrl puede ser de internet. */
  libraryBatch?: string;
  library?: {
    kind: 'pelicula' | 'serie' | 'libro' | 'juego' | 'anime' | 'otro';
    title: string;
    status?: 'terminado' | 'en_curso' | 'pendiente' | 'abandonado';
    rating?: number;
    opinion?: string;
    coverUrl?: string;
    finishedOn?: string;
    collection?: string;
  }[];
  /** Ajuste de saldos que Deivid pide a mano: se aplica UNA vez por lote (no es un pago ni un gasto). */
  balancesBatch?: string;
  balances?: { account?: number; debts?: { name: string; balance?: number; interestNote?: string }[] };
  /** Noches leídas de Honor Health (una vez por lote). */
  sleepBatch?: string;
  sleep?: { date: string; sleptAt: string; wokeAt: string; inBedMin: number; deepMin?: number; lightMin?: number; remMin?: number; awakeCount?: number }[];
}
