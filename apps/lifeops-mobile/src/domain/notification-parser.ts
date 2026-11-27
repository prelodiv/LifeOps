// Interpreta el texto de una notificación bancaria SIN IA: reglas fijas.
// Es gratis, funciona sin internet y siempre da el mismo resultado.
// Si una notificación no encaja, queda en "Por confirmar" para que el usuario la clasifique a mano.

export type SuggestedKind = 'expense' | 'income' | 'card_purchase' | 'unknown';
export type SuggestedSource = 'bancolombia' | 'rappi' | 'falabella' | 'nequi' | 'other';

export interface ParsedNotification {
  amount: number | null; // pesos enteros
  kind: SuggestedKind;
  source: SuggestedSource;
  merchant: string | null;
}

/**
 * Convierte un monto escrito por un banco a pesos enteros.
 * Formatos que maneja: "1.234.567", "1.234.567,89", "1,234,567.89", "120000", "45.000,00".
 */
export function parseAmountToken(token: string): number | null {
  const t = token.trim();
  if (!/\d/.test(t)) return null;

  const lastDot = t.lastIndexOf('.');
  const lastComma = t.lastIndexOf(',');
  const lastSep = Math.max(lastDot, lastComma);

  let integerPart = t;
  if (lastSep !== -1) {
    const decimals = t.length - lastSep - 1;
    // Si después del último separador hay 1 o 2 dígitos, ese separador es decimal.
    if (decimals === 1 || decimals === 2) integerPart = t.slice(0, lastSep);
  }
  const digits = integerPart.replace(/[^\d]/g, '');
  if (!digits) return null;
  const value = Number(digits);
  return Number.isSafeInteger(value) ? value : null;
}

const AMOUNT_REGEX = /(?:\$|COP)\s?([\d][\d.,]*)/i;

const INCOME_WORDS = /(recibiste|te (?:enviaron|consignaron|transfirieron)|abono a tu cuenta|consignaci[oó]n|ingreso|n[oó]mina|pago de n[oó]mina)/i;
const EXPENSE_WORDS = /(compra|compraste|pagaste|pago|retiro|retiraste|transferiste|enviaste|d[eé]bito|cargo)/i;

function detectSource(packageName: string, text: string): SuggestedSource {
  const haystack = `${packageName} ${text}`.toLowerCase();
  if (haystack.includes('rappi')) return 'rappi';
  if (haystack.includes('falabella') || haystack.includes('cmr')) return 'falabella';
  if (haystack.includes('nequi')) return 'nequi';
  if (haystack.includes('bancolombia') || haystack.includes('todo1')) return 'bancolombia';
  return 'other';
}

function detectMerchant(text: string): string | null {
  // "Compraste $45.900 en EXITO LAURELES con..." / "Tu compra en OpenAI por $..." → comercio
  const store = text.match(/\ben\s+([A-Za-z0-9ÁÉÍÓÚÑáéíóúñ*.&' -]{2,40}?)(?:\s+(?:el|a las|con|desde|por|fue|\d{2}[/:-])|[.,]|$)/);
  if (store && !/^tu cuenta/i.test(store[1])) return store[1].trim();
  if (/c[oó]digo\s+qr/i.test(text)) return 'Pago QR';
  // "Recibiste una transferencia por $X de EMPRESA SAS en tu cuenta" → quien envía
  const from = text.match(/\bde\s+([A-ZÁÉÍÓÚÑ0-9][A-ZÁÉÍÓÚÑ0-9 .&-]{2,40}?)(?:\s+(?:en|el|a las)\b|[.,]|$)/);
  if (from) return from[1].trim();
  if (/transfer/i.test(text)) return 'Transferencia';
  return null;
}

export function parseNotification(packageName: string, title: string, text: string): ParsedNotification {
  const full = `${title} ${text}`;
  const amountMatch = full.match(AMOUNT_REGEX);
  const amount = amountMatch ? parseAmountToken(amountMatch[1]) : null;
  const source = detectSource(packageName, full);

  let kind: SuggestedKind = 'unknown';
  if (INCOME_WORDS.test(full)) kind = 'income';
  else if (EXPENSE_WORDS.test(full)) kind = source === 'rappi' || source === 'falabella' ? 'card_purchase' : 'expense';

  return { amount, kind, source, merchant: detectMerchant(full) };
}
