// Dinero SIEMPRE como entero.
// COP: pesos enteros (el peso no usa centavos en la práctica).
// USD: centavos (40 USD = 4000). Así nunca hay errores de punto flotante.

export type Currency = 'COP' | 'USD';

const copFormatter = new Intl.NumberFormat('es-CO', { maximumFractionDigits: 0 });

export function formatCop(pesos: number): string {
  const sign = pesos < 0 ? '-' : '';
  return `${sign}$${copFormatter.format(Math.abs(Math.round(pesos)))}`;
}

export function formatMoney(amountMinor: number, currency: Currency): string {
  if (currency === 'USD') return `US$${(amountMinor / 100).toFixed(2)}`;
  return formatCop(amountMinor);
}

/** Convierte cualquier monto a pesos usando la TRM (pesos por dólar). */
export function toCop(amountMinor: number, currency: Currency, trm: number): number {
  return currency === 'USD' ? Math.round((amountMinor / 100) * trm) : amountMinor;
}

/**
 * Lee lo que el usuario escribe en un campo de pesos: "200.000", "200000", "$ 1.743.521".
 * Devuelve null si no hay un número válido.
 */
export function parseCopInput(text: string): number | null {
  const digits = text.replace(/[^\d]/g, '');
  if (!digits) return null;
  const value = Number(digits);
  return Number.isSafeInteger(value) ? value : null;
}
