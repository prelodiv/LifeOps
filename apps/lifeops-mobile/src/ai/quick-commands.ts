// Comandos rápidos de Saiky: el "camino rápido" del orquestador.
//
// Antes de llamar al modelo, un router de reglas mira si el mensaje es un comando simple y obvio
// ("me levanté a las 4 y media", "llegué al trabajo", "Saiky, me voy a dormir"). Si lo es, la app
// lo ejecuta sola: es instantáneo, cuesta $0 y no se equivoca de herramienta.
// Si el mensaje trae algo más (plata, comida, varias cosas), NO se toca y va a la IA como siempre.
//
// Patrón: router determinista + LLM de respaldo (lo barato y seguro primero, la IA para lo ambiguo).

import { normalize } from './implicit-feedback';

export interface QuickCommand {
  kind: string; // tipo de marcador (src/domain/markers.ts)
  at: Date;
  timeSaid: boolean; // true si dijo la hora; false = ahora
  /** Detalle para el marcador: "Pecho" si dijo "hoy toca pecho". */
  note: string | null;
}

/** "hoy toca pecho", "día de pierna", "voy a hacer espalda" → nota del marcador del gym. */
const MUSCLE =
  /\b(?:toca|tocan|dia de|voy a hacer|vamos con|hoy es|hago)\s+(pecho|espalda|pierna|piernas|brazo|brazos|hombro|hombros|biceps|triceps|gluteo|gluteos|abdomen|core|cardio|full ?body|torso|empuje|jalon)\b/;

/** "Hola Saiky", "oye saiky", y lo que el dictado suele entender en vez de Saiky. */
const WAKE = /^(hola|oye|hey|ey|ok)?\s*(saiky|saiki|saiqui|sayki|saik[iy]|psyki|psiki|zaiki)\b[\s,]*/;

const INTENTS: { kind: string; re: RegExp; evening?: boolean }[] = [
  { kind: 'desperte', re: /\bme (levante|desperte|acabo de (levantar|despertar))\b/ },
  { kind: 'dormir', re: /\bme (fui a dormir|acoste|voy a (dormir|acostar)|estoy acostando)\b|\ba dormir\b/, evening: true },
  { kind: 'sali_trabajo', re: /\b(sali|voy|me fui|arranque) (para|pa|pal|hacia|al|rumbo al) (el )?(trabajo|camello|oficina)\b/ },
  { kind: 'llegue_trabajo', re: /\b(llegue|ya llegue|ya estoy|estoy) (al|en el|a la) (trabajo|camello|oficina)\b/ },
  { kind: 'sali_del_trabajo', re: /\b(sali|ya sali|me fui) (del|de la) (trabajo|camello|oficina)\b|\btermine (la )?jornada\b/, evening: true },
  { kind: 'llegue_casa', re: /\b(llegue|ya llegue|ya estoy|estoy) (a|en) (la )?casa\b/, evening: true },
  { kind: 'llegue_gym', re: /\b(llegue|ya llegue|ya estoy|estoy|estoy llegando|voy llegando|llegando|entre) (al|en el) (gym|gimnasio)\b/ },
  { kind: 'termine_gym', re: /\b(termine|acabe|sali del) (el )?(gym|gimnasio|entreno|entrenamiento)\b/ },
];

/** Palabras que indican que el mensaje trae más que un marcador: eso va a la IA. */
const NOT_SIMPLE = /\b(mil|lucas|palo|pesos|pague|gaste|compre|comi|almorce|desayune|cene|y luego|despues|tambien|pero|porque|cuanto|que tal|recuerdame|ayer)\b/;

const NUMBERS: Record<string, number> = {
  una: 1, uno: 1, dos: 2, tres: 3, cuatro: 4, cinco: 5, seis: 6, siete: 7, ocho: 8, nueve: 9, diez: 10, once: 11, doce: 12,
};

/** Hora dicha en el mensaje: "a las 4:30", "a las 4 y media", "a las cinco y cuarto", "hace 10 minutos". */
function parseTime(t: string, now: Date, evening: boolean): { at: Date; said: boolean } {
  const ago = t.match(/\bhace (\d+|un|una|media) (minutos?|min|horas?|hora)\b/);
  if (ago) {
    const n = ago[1] === 'media' ? 0.5 : ago[1] === 'un' || ago[1] === 'una' ? 1 : Number(ago[1]);
    const mins = /hora/.test(ago[2]) ? n * 60 : n;
    return { at: new Date(now.getTime() - mins * 60_000), said: true };
  }
  const m = t.match(/\ba la(?:s)? (\d{1,2}|una|uno|dos|tres|cuatro|cinco|seis|siete|ocho|nueve|diez|once|doce)(?::(\d{2})| y (media|cuarto|\d{1,2}))?(?: (de la )?(manana|tarde|noche|am|pm))?/);
  if (!m) return { at: now, said: false };
  let h = /^\d+$/.test(m[1]) ? Number(m[1]) : NUMBERS[m[1]];
  const min = m[2] ? Number(m[2]) : m[3] === 'media' ? 30 : m[3] === 'cuarto' ? 15 : m[3] ? Number(m[3]) : 0;
  const part = m[5];
  if (h > 23 || min > 59) return { at: now, said: false };
  if (part === 'tarde' || part === 'noche' || part === 'pm') {
    if (h < 12) h += 12;
  } else if (!part && evening && h >= 5 && h < 12) {
    h += 12; // "llegué a la casa a las 7" = 19:00; "me dormí a las 10" = 22:00
  }
  if (h === 24) h = 0;
  const at = new Date(now.getFullYear(), now.getMonth(), now.getDate(), h, min, 0);
  // Si queda en el futuro, fue ayer ("me dormí a las 10" dicho a las 5 a. m.).
  if (at.getTime() > now.getTime() + 5 * 60_000) at.setDate(at.getDate() - 1);
  return { at, said: true };
}

/** Devuelve el comando si el mensaje es SOLO un marcador; si no, null (va a la IA). */
export function parseQuickCommand(text: string, now = new Date()): QuickCommand | null {
  const t = normalize(text).replace(WAKE, '').trim();
  if (!t || t.split(' ').length > 16 || NOT_SIMPLE.test(t)) return null;
  const hits = INTENTS.filter((i) => i.re.test(t));
  if (hits.length !== 1) return null; // ninguno o varios: que decida la IA
  const { at, said } = parseTime(t, now, !!hits[0].evening);
  const muscle = hits[0].kind.includes('gym') ? t.match(MUSCLE)?.[1] : undefined;
  const note = muscle ? muscle.charAt(0).toUpperCase() + muscle.slice(1) : null;
  return { kind: hits[0].kind, at, timeSaid: said, note };
}
