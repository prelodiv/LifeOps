// Identidad visual de LiveOps: "El Sistema".
// Noche azul profunda, morados eléctricos y un azul brillante como acento propio.
// Los nombres de rol (hot, violet...) se mantienen para no tocar todas las pantallas:
//   hot    = color de marca (morado eléctrico): franjas, deudas, bordes destacados
//   violet = azul eléctrico: agenda y rutina
export const C = {
  bg: '#05050E',
  panel: '#0C0C1F',
  panelHi: '#15152F',
  line: '#26264D',
  text: '#F4F3FF',
  dim: '#9C98CC',
  faint: '#4F4B7E',
  acid: '#3DB4FF', // acento (azul eléctrico): acción, progreso, lo que es tuyo
  acidInk: '#001220', // texto sobre el acento
  hot: '#8247FF', // marca: morado eléctrico
  hotDeep: '#1E0E52', // fondo de franjas grandes
  magenta: '#E048FF', // alertas fuertes (te pasaste del límite, deuda grande)
  violet: '#A47BFF', // lavanda: agenda y rutina
  cyan: '#9EDCFF', // azul hielo: ingresos, información
  amber: '#FFB547', // advertencias, estimados
};

export const SIZE_COLOR = (balance: number) =>
  balance >= 5_000_000 ? C.magenta : balance >= 2_000_000 ? C.hot : balance >= 1_000_000 ? C.violet : C.cyan;

export const SKEW = '-12deg';
export const UNSKEW = '12deg';

export const T = {
  hero: { fontSize: 44, fontWeight: '900' as const, fontStyle: 'italic' as const, letterSpacing: -1.5, color: C.text },
  h1: { fontSize: 36, fontWeight: '900' as const, fontStyle: 'italic' as const, letterSpacing: -1, color: C.text },
  h2: { fontSize: 19, fontWeight: '900' as const, fontStyle: 'italic' as const, color: C.text },
  label: {
    fontSize: 11,
    fontWeight: '900' as const,
    letterSpacing: 2.5,
    textTransform: 'uppercase' as const,
    color: C.dim,
  },
  body: { fontSize: 15, color: C.text, fontWeight: '600' as const },
  small: { fontSize: 13, color: C.dim },
  num: { fontWeight: '900' as const, fontStyle: 'italic' as const, fontVariant: ['tabular-nums' as const] },
};

/** Resplandor tipo "fuego azul": sombra de color sin desplazamiento. */
export const glow = (color: string, radius = 16) => `0 0 ${radius}px ${color}`;

/** Fondos con degradado oscuro: morado profundo → azul noche. */
export const GRADIENT = {
  panel: 'linear-gradient(135deg, #15124A 0%, #0C0C1F 55%, #0A0F2E 100%)',
  band: 'linear-gradient(90deg, #2A0F7A 0%, #5B2BE0 50%, #3A148F 100%)',
  screen: 'linear-gradient(180deg, #0D0730 0%, #05050E 45%, #08061A 100%)',
};
