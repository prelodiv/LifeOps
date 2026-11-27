// Calorías quemadas aproximadas. Todo es estimado y así se muestra en pantalla.
//
// Gasto basal (Mifflin-St Jeor, hombre): 10·kg + 6,25·cm − 5·edad + 5
// Gasto del día sin ejercicio: basal × 1,2 (trabajo sentado)
// Ejercicio: MET × kg × horas (pesas ≈ 5 MET)

export const PROFILE = { heightCm: 182, age: 26, sex: 'm' as const };

export function basalKcal(weightKg: number): number {
  return Math.round(10 * weightKg + 6.25 * PROFILE.heightCm - 5 * PROFILE.age + 5);
}

export function dailyBaseKcal(weightKg: number): number {
  return Math.round(basalKcal(weightKg) * 1.2);
}

export function exerciseKcal(weightKg: number, minutes: number, met = 5): number {
  return Math.round(met * weightKg * (minutes / 60));
}

/** Meta sugerida para bajar grasa: gasto del día menos 500 kcal (≈ medio kilo por semana). Es una referencia, no una prescripción. */
export function suggestedGoalKcal(weightKg: number): number {
  return Math.round((dailyBaseKcal(weightKg) - 500) / 50) * 50;
}

// ─── Ejercicio (MET: gasto relativo al reposo; valores del Compendio de Actividades Físicas, redondeados) ───

export const EXERCISES: { key: string; label: string; met: Record<'baja' | 'media' | 'alta', number> }[] = [
  { key: 'correr', label: 'Correr', met: { baja: 7, media: 9.8, alta: 11.5 } },
  { key: 'caminar', label: 'Caminar', met: { baja: 2.8, media: 3.5, alta: 5 } },
  { key: 'pesas', label: 'Pesas', met: { baja: 3.5, media: 5, alta: 6 } },
  { key: 'bici', label: 'Bicicleta', met: { baja: 5.8, media: 7.5, alta: 10 } },
  { key: 'eliptica', label: 'Elíptica', met: { baja: 4.6, media: 5.5, alta: 7 } },
  { key: 'hiit', label: 'HIIT / funcional', met: { baja: 6, media: 8, alta: 10 } },
  { key: 'futbol', label: 'Fútbol', met: { baja: 6, media: 7, alta: 10 } },
  { key: 'natacion', label: 'Natación', met: { baja: 6, media: 8, alta: 10 } },
  { key: 'escaleras', label: 'Escaleras', met: { baja: 4, media: 8, alta: 9 } },
  { key: 'baile', label: 'Baile', met: { baja: 4.5, media: 6, alta: 7.5 } },
];

export type Intensity = 'baja' | 'media' | 'alta';

/** Calorías aproximadas de un ejercicio con el peso actual. */
export function exerciseKcalFor(key: string, intensity: Intensity, minutes: number, weightKg: number): number {
  const ex = EXERCISES.find((e) => e.key === key) ?? EXERCISES[2];
  return exerciseKcal(weightKg, minutes, ex.met[intensity]);
}
