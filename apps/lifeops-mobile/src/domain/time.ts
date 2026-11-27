const pad = (n: number) => String(n).padStart(2, '0');

/** "2026-11-27 05:10:00" (hora local guardada en SQLite) → Date */
export function parseLocal(iso: string): Date {
  return new Date(iso.replace(' ', 'T'));
}

export function minutesBetween(fromIso: string, to: Date | string): number {
  const a = parseLocal(fromIso);
  const b = typeof to === 'string' ? parseLocal(to) : to;
  return Math.max(0, Math.round((b.getTime() - a.getTime()) / 60000));
}

export function formatMinutes(m: number): string {
  const total = Math.round(m);
  if (total < 60) return `${total} min`;
  return `${Math.floor(total / 60)} h ${pad(total % 60)}`;
}

export const hhmm = (d: Date) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;
