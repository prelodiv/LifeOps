// Marcadores: un toque guarda la hora exacta; después se dice qué fue.
// Los tiempos salen de emparejar marcadores: "Salí al trabajo" → "Llegué al trabajo" = ida.

import type { ComponentProps } from 'react';
import type Ionicons from '@expo/vector-icons/Ionicons';

import { parseLocal } from './time';

type IconName = ComponentProps<typeof Ionicons>['name'];

export interface MarkerKind {
  key: string;
  label: string;
  icon: IconName;
}

export const MARKER_KINDS: MarkerKind[] = [
  { key: 'sali_trabajo', label: 'Salí al trabajo', icon: 'car-sport-outline' },
  { key: 'llegue_trabajo', label: 'Llegué al trabajo', icon: 'business-outline' },
  { key: 'sali_del_trabajo', label: 'Salí del trabajo', icon: 'exit-outline' },
  { key: 'llegue_casa', label: 'Llegué a casa', icon: 'home-outline' },
  { key: 'llegue_gym', label: 'Llegué al gym', icon: 'barbell-outline' },
  { key: 'termine_gym', label: 'Terminé el gym', icon: 'trophy-outline' },
  { key: 'desperte', label: 'Me desperté', icon: 'sunny-outline' },
  { key: 'dormir', label: 'Me fui a dormir', icon: 'moon-outline' },
];

export const MEAL_MARKERS: MarkerKind[] = [
  { key: 'comida_desayuno', label: 'Desayuno', icon: 'cafe-outline' },
  { key: 'comida_almuerzo', label: 'Almuerzo', icon: 'restaurant-outline' },
  { key: 'comida_cena', label: 'Cena', icon: 'pizza-outline' },
  { key: 'comida_snack', label: 'Mecato', icon: 'ice-cream-outline' },
  { key: 'comida', label: 'Comida', icon: 'fast-food-outline' },
];

const ALL = [...MARKER_KINDS, ...MEAL_MARKERS];

export function markerLabel(kind: string, note?: string | null): string {
  if (kind === 'pendiente') return 'Sin etiquetar';
  if (kind === 'otro') return note || 'Otro';
  return ALL.find((k) => k.key === kind)?.label ?? kind;
}

export function markerIcon(kind: string): IconName {
  if (kind === 'pendiente') return 'help-circle-outline';
  return ALL.find((k) => k.key === kind)?.icon ?? 'flag-outline';
}

/** Tramos que se miden. `from` → `to` dentro de un máximo de horas. */
export const SPANS = [
  { key: 'ida_trabajo', label: 'Ida al trabajo', from: 'sali_trabajo', to: 'llegue_trabajo', maxHours: 4 },
  { key: 'jornada', label: 'Jornada', from: 'llegue_trabajo', to: 'sali_del_trabajo', maxHours: 16 },
  { key: 'vuelta_casa', label: 'Vuelta a casa', from: 'sali_del_trabajo', to: 'llegue_casa', maxHours: 4 },
  { key: 'gym', label: 'Gym', from: 'llegue_gym', to: 'termine_gym', maxHours: 5 },
  { key: 'sueno', label: 'Sueño', from: 'dormir', to: 'desperte', maxHours: 14 },
] as const;

export interface MarkerRow {
  id: number;
  at: string;
  kind: string;
  note: string | null;
}

export interface SpanInstance {
  span: (typeof SPANS)[number]['key'];
  date: string; // día en que empezó
  minutes: number;
  fromAt: string;
  toAt: string;
}

/** Empareja cada "desde" con el siguiente "hasta" (si llega antes de otro "desde" y dentro del máximo). */
export function computeSpans(markers: MarkerRow[]): SpanInstance[] {
  const sorted = [...markers].sort((a, b) => a.at.localeCompare(b.at));
  const out: SpanInstance[] = [];
  for (const span of SPANS) {
    for (let i = 0; i < sorted.length; i++) {
      const start = sorted[i];
      if (start.kind !== span.from) continue;
      for (let j = i + 1; j < sorted.length; j++) {
        const m = sorted[j];
        if (m.kind === span.from) break; // otro inicio antes de cerrar: este queda sin pareja
        if (m.kind !== span.to) continue;
        const minutes = (parseLocal(m.at).getTime() - parseLocal(start.at).getTime()) / 60000;
        if (minutes > 0 && minutes <= span.maxHours * 60) {
          out.push({ span: span.key, date: start.at.slice(0, 10), minutes: Math.round(minutes), fromAt: start.at, toAt: m.at });
        }
        break;
      }
    }
  }
  return out;
}

export interface SpanStats {
  key: string;
  label: string;
  count: number;
  avg: number;
  min: number;
  max: number;
  last: SpanInstance | null;
  recent: SpanInstance[]; // últimos 10, del más viejo al más nuevo (para la gráfica)
}

export function spanStats(instances: SpanInstance[]): SpanStats[] {
  return SPANS.map((s) => {
    const list = instances.filter((i) => i.span === s.key).sort((a, b) => a.fromAt.localeCompare(b.fromAt));
    const mins = list.map((i) => i.minutes);
    return {
      key: s.key,
      label: s.label,
      count: list.length,
      avg: mins.length ? mins.reduce((a, b) => a + b, 0) / mins.length : 0,
      min: mins.length ? Math.min(...mins) : 0,
      max: mins.length ? Math.max(...mins) : 0,
      last: list.at(-1) ?? null,
      recent: list.slice(-10),
    };
  });
}
