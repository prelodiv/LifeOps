export type DebtKind = 'installments' | 'credit_card' | 'revolving' | 'personal' | 'loan';
export type Payer = 'me' | 'stepfather' | 'father' | string;
export type TransactionKind = 'expense' | 'income' | 'debt_payment' | 'card_purchase';

export interface Account {
  id: number;
  name: string;
  balance: number;
}

export interface Debt {
  id: number;
  name: string;
  creditor: string;
  kind: DebtKind;
  original_amount: number;
  balance: number;
  installment: number | null;
  due_day: number | null;
  interest_note: string | null;
  payer: Payer;
  notes: string | null;
  created_at: string;
  closed_at: string | null;
}

export interface Transaction {
  id: number;
  occurred_at: string;
  kind: TransactionKind;
  amount: number;
  account_id: number | null;
  debt_id: number | null;
  description: string | null;
  category: string | null;
  source: string;
  notification_id: number | null;
}

export interface Recurring {
  id: number;
  name: string;
  amount_minor: number;
  currency: 'COP' | 'USD';
  day_of_month: number | null;
  every_months: number;
  variable: number;
  pay_with: string;
  category: string | null;
  active: number;
}

export interface CapturedNotification {
  id: number;
  dedupe_key: string;
  package_name: string;
  title: string | null;
  text: string | null;
  posted_at: string;
  parsed_amount: number | null;
  parsed_kind: string | null;
  parsed_source: string | null;
  parsed_merchant: string | null;
  status: 'pending' | 'confirmed' | 'ignored';
  transaction_id: number | null;
}

export interface RoutineBlock {
  id: number;
  title: string;
  weekday: number;
  start_time: string;
  end_time: string | null;
  category: string | null;
}

export interface CalendarEvent {
  id: number;
  title: string;
  date: string;
  time: string | null;
  end_time: string | null;
  activity: string | null;
  remind: number;
  notes: string | null;
  done: number;
}

export interface ActivityLog {
  id: number;
  activity: string;
  started_at: string;
  ended_at: string | null;
  event_id: number | null;
}

export interface Meal {
  id: number;
  eaten_at: string;
  meal_type: string | null;
  description: string | null;
  calories: number | null;
  photo_uri: string | null;
}

export interface BodyMetric {
  id: number;
  measured_at: string;
  weight_kg: number | null;
  body_fat_pct: number | null;
  muscle_kg: number | null;
  notes: string | null;
  fat_kg: number | null;
  lean_kg: number | null;
  water_l: number | null;
  bmi: number | null;
  visceral_fat: number | null;
  bmr_kcal: number | null;
  metabolic_age: number | null;
  source: string | null;
}

export interface ExerciseRoutine {
  id: number;
  name: string;
  weekday: number | null;
  content: string;
}

/** Actividades que se pueden cronometrar. La clave se guarda en la base; la etiqueta se muestra. */
export const ACTIVITY_LABEL: Record<string, string> = {
  ida_trabajo: 'Ida al trabajo',
  vuelta_trabajo: 'Vuelta a casa',
  trabajo: 'Trabajo',
  ida_gym: 'Ida al gym',
  gym: 'Entreno',
};

export const PAYER_LABEL: Record<string, string> = {
  me: 'Yo',
  stepfather: 'Padrastro',
  father: 'Papá',
};

export const KIND_LABEL: Record<DebtKind, string> = {
  installments: 'Cuotas',
  credit_card: 'Tarjeta de crédito',
  revolving: 'Tarjeta (pago total)',
  personal: 'Préstamo personal',
  loan: 'Crédito',
};
