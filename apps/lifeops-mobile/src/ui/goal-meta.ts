import type Ionicons from '@expo/vector-icons/Ionicons';
import type { ComponentProps } from 'react';

import type { GoalCategory, GoalStatus, GoalTracking } from '@/db/repo';

type IconName = ComponentProps<typeof Ionicons>['name'];

export const GOAL_CATEGORY: Record<GoalCategory, { label: string; icon: IconName; color: string }> = {
  viaje: { label: 'Viaje', icon: 'airplane', color: '#3DB4FF' },
  moto: { label: 'Moto', icon: 'bicycle', color: '#E048FF' },
  cuerpo: { label: 'Cuerpo', icon: 'barbell', color: '#5CE1C6' },
  deudas: { label: 'Deudas', icon: 'wallet', color: '#8247FF' },
  trabajo: { label: 'Trabajo', icon: 'briefcase', color: '#FFB547' },
  hogar: { label: 'Hogar', icon: 'home', color: '#A47BFF' },
  otro: { label: 'Otra', icon: 'flag', color: '#9C98CC' },
};

export const GOAL_TRACKING: Record<GoalTracking, { label: string; hint: string }> = {
  pasos: { label: 'Pasos', hint: 'Avanza con una lista de pasos que vas marcando.' },
  ahorro: { label: 'Ahorro', hint: 'Avanza con abonos en pesos hasta el monto objetivo. Es plata apartada: no mueve tu cuenta.' },
  peso: { label: 'Peso', hint: 'Avanza solo con tu última medida de Salud → Cuerpo.' },
  deudas: { label: 'Deudas', hint: 'Avanza solo con lo que pagas en Cartera.' },
};

export const GOAL_STATUS: Record<GoalStatus, string> = {
  activa: 'Activa',
  en_espera: 'En espera',
  lograda: 'Lograda',
  descartada: 'Descartada',
};
