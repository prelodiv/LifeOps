// Precios de OpenAI en US$ (página oficial, nov–dic 2026). Solo para estimar el gasto.
// Viven aparte para que cualquier módulo los use sin dependencias circulares.

/** Por millón de tokens. */
export const PRICES: Record<string, { input: number; output: number }> = {
  'gpt-6-luna': { input: 0.1, output: 0.5 },
  'gpt-5.6-luna': { input: 0.2, output: 1.2 },
  'gpt-5.4-mini': { input: 0.75, output: 4.5 },
};

/** Transcripción, por minuto de audio. */
export const TRANSCRIBE_PRICE_PER_MIN: Record<string, number> = {
  'gpt-transcribe': 0.0045,
  'gpt-4o-mini-transcribe': 0.003,
  'whisper-1': 0.006,
};
