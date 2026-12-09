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

/** Módulo Cartera: todo lo del dinero. */
export default function CarteraLayout() {
  // Deja espacio para los botones de navegación de Android.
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
          borderTopColor: C.hot,
          borderTopWidth: 2,
          boxShadow: '0 -6px 22px rgba(130,71,255,0.45)',
          height: 64 + insets.bottom,
          paddingTop: 6,
          paddingBottom: insets.bottom + 6,
        },
        tabBarLabelStyle: { fontWeight: '900', fontStyle: 'italic', letterSpacing: 1, textTransform: 'uppercase', fontSize: 10 },
      }}>
      <Tabs.Screen name="index" options={{ title: 'Resumen', tabBarIcon: (p: IconProps) => <TabIcon name="pulse" {...p} /> }} />
      <Tabs.Screen name="deudas" options={{ title: 'Deudas', tabBarIcon: (p: IconProps) => <TabIcon name="flame-outline" {...p} /> }} />
      <Tabs.Screen name="pagos" options={{ title: 'Pagos', tabBarIcon: (p: IconProps) => <TabIcon name="calendar-outline" {...p} /> }} />
      <Tabs.Screen
        name="confirmar"
        options={{ title: 'Confirmar', tabBarIcon: (p: IconProps) => <TabIcon name="flash-outline" {...p} /> }}
      />
      <Tabs.Screen
        name="movimientos"
        options={{ title: 'Historial', tabBarIcon: (p: IconProps) => <TabIcon name="list-outline" {...p} /> }}
      />
    </Tabs>
  );
}
