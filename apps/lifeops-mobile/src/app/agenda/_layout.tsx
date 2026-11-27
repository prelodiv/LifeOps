import Ionicons from '@expo/vector-icons/Ionicons';
import { Tabs } from 'expo-router';
import type { ComponentProps } from 'react';
import type { ColorValue } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { C } from '@/ui/theme';

type IconName = ComponentProps<typeof Ionicons>['name'];

function TabIcon({ name, color, focused }: { name: IconName; color: ColorValue; focused: boolean }) {
  return <Ionicons name={name} size={focused ? 26 : 22} color={String(color)} />;
}

type IconProps = { color: ColorValue; focused: boolean };

/** Módulo Agenda: el día, las rutinas y los tiempos. */
export default function AgendaLayout() {
  const insets = useSafeAreaInsets();
  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        animation: 'shift',
        tabBarActiveTintColor: C.acid,
        tabBarInactiveTintColor: C.faint,
        tabBarStyle: {
          backgroundColor: '#070716',
          borderTopColor: C.violet,
          borderTopWidth: 2,
          boxShadow: '0 -6px 22px rgba(130,71,255,0.45)',
          height: 64 + insets.bottom,
          paddingTop: 6,
          paddingBottom: insets.bottom + 6,
        },
        tabBarLabelStyle: { fontWeight: '900', fontStyle: 'italic', letterSpacing: 1, textTransform: 'uppercase', fontSize: 10 },
      }}>
      <Tabs.Screen name="index" options={{ title: 'Hoy', tabBarIcon: (p: IconProps) => <TabIcon name="today-outline" {...p} /> }} />
      <Tabs.Screen name="rutinas" options={{ title: 'Rutinas', tabBarIcon: (p: IconProps) => <TabIcon name="barbell-outline" {...p} /> }} />
      <Tabs.Screen name="tiempos" options={{ title: 'Tiempos', tabBarIcon: (p: IconProps) => <TabIcon name="stopwatch-outline" {...p} /> }} />
    </Tabs>
  );
}
