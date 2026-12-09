import { DarkTheme, Stack, ThemeProvider } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { SQLiteProvider } from 'expo-sqlite';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';

import { migrateDbIfNeeded } from '@/db/schema';
import { AchievementWatch } from '@/notifications/achievement-watch';
import { DailyJobs } from '@/notifications/daily-jobs';
import { OpenOnTap } from '@/notifications/open-on-tap';
import { NotificationSync } from '@/notifications/sync';
import { C } from '@/ui/theme';

SplashScreen.preventAutoHideAsync();

const theme = {
  ...DarkTheme,
  colors: { ...DarkTheme.colors, background: C.bg, card: C.bg, text: C.text, border: C.line, primary: C.acid },
};

function HideSplash() {
  useEffect(() => {
    void SplashScreen.hideAsync();
  }, []);
  return null;
}

export default function RootLayout() {
  return (
    <ThemeProvider value={theme}>
      <StatusBar style="light" />
      <SQLiteProvider databaseName="lifeops.db" onInit={migrateDbIfNeeded}>
        <HideSplash />
        <NotificationSync />
        <DailyJobs />
        <OpenOnTap />
        <AchievementWatch />
        <Stack
          screenOptions={{
            headerStyle: { backgroundColor: C.bg },
            headerTintColor: C.text,
            headerTitleStyle: { fontWeight: '900' },
            contentStyle: { backgroundColor: C.bg },
            headerShadowVisible: false,
            animation: 'slide_from_right',
          }}>
          <Stack.Screen name="index" options={{ headerShown: false, animation: 'fade' }} />
          <Stack.Screen name="cartera" options={{ headerShown: false }} />
          <Stack.Screen name="agenda" options={{ headerShown: false }} />
          <Stack.Screen name="salud" options={{ headerShown: false }} />
          <Stack.Screen name="asistente" options={{ headerShown: false }} />
          <Stack.Screen name="deuda/[id]" options={{ title: '' }} />
          <Stack.Screen name="deuda/editar" options={{ animation: 'slide_from_bottom', title: 'Deuda', presentation: 'modal' }} />
          <Stack.Screen name="movimiento" options={{ animation: 'slide_from_bottom', title: 'Movimiento', presentation: 'modal' }} />
          <Stack.Screen name="agenda-nuevo" options={{ animation: 'slide_from_bottom', title: 'Agenda', presentation: 'modal' }} />
          <Stack.Screen name="comida" options={{ animation: 'slide_from_bottom', title: 'Comida', presentation: 'modal' }} />
          <Stack.Screen name="rutina-ejercicio" options={{ animation: 'slide_from_bottom', title: 'Rutina', presentation: 'modal' }} />
          <Stack.Screen name="status" options={{ headerShown: false }} />
          <Stack.Screen name="pomodoro" options={{ headerShown: false }} />
          <Stack.Screen name="biblioteca/index" options={{ headerShown: false }} />
          <Stack.Screen name="biblioteca/[id]" options={{ title: '' }} />
          <Stack.Screen name="biblioteca/editar" options={{ animation: 'slide_from_bottom', title: 'Colección', presentation: 'modal' }} />
          <Stack.Screen name="laboratorio" options={{ headerShown: false }} />
          <Stack.Screen name="retos" options={{ headerShown: false }} />
          <Stack.Screen name="metas/index" options={{ headerShown: false }} />
          <Stack.Screen name="metas/[id]" options={{ title: '' }} />
          <Stack.Screen name="metas/editar" options={{ animation: 'slide_from_bottom', title: 'Meta', presentation: 'modal' }} />
          <Stack.Screen name="ejercicio" options={{ animation: 'slide_from_bottom', title: 'Ejercicio', presentation: 'modal' }} />
          <Stack.Screen name="marcador" options={{ animation: 'slide_from_bottom', title: 'Marcador', presentation: 'modal' }} />
          <Stack.Screen name="ajustes" options={{ animation: 'slide_from_bottom', title: 'Ajustes', presentation: 'modal' }} />
        </Stack>
      </SQLiteProvider>
    </ThemeProvider>
  );
}
