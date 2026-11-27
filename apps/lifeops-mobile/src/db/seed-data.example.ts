// Plantilla PÚBLICA de datos iniciales.
// Copia este archivo como `seed-data.private.ts` (ignorado por Git) y pon ahí tus datos reales.
import type { SeedData } from './seed-types';

export const seedData: SeedData = {
  account: { name: 'Banco', balance: 0 },
  debts: [
    {
      name: 'Tarjeta de ejemplo',
      creditor: 'Banco',
      kind: 'credit_card',
      originalAmount: 1_000_000,
      balance: 1_000_000,
      dueDay: 10,
    },
  ],
  recurring: [
    { name: 'Internet', amountMinor: 100_000, currency: 'COP', dayOfMonth: 5, payWith: 'banco', category: 'servicios' },
  ],
  settings: { trm: '4000', monthly_income: '0', paydays: '15,30' },
};
