import Ionicons from '@expo/vector-icons/Ionicons';
import { router } from 'expo-router';
import type { SQLiteDatabase } from 'expo-sqlite';
import { useState } from 'react';
import { Alert, Image, Pressable, Text, View } from 'react-native';

import { deleteMeal, getExerciseKcalForDate, getKcalGoal, getMealsForDate, toDateKey } from '@/db/repo';
import { formatShortDate } from '@/domain/schedule';
import { Btn, HpBar, Panel, Screen, SlashHeader, Stat } from '@/ui/components';
import { C, T } from '@/ui/theme';
import { useLoader } from '@/ui/use-loader';

const MEAL_LABEL: Record<string, string> = {
  desayuno: 'Desayuno',
  almuerzo: 'Almuerzo',
  cena: 'Cena',
  snack: 'Mecato',
};

export default function DietaScreen() {
  const [offset, setOffset] = useState(0);
  const day = new Date();
  day.setDate(day.getDate() + offset);
  const dateKey = toDateKey(day);

  const { data, reload, db } = useLoader(
    async (database: SQLiteDatabase) => {
      const [meals, goal, shield] = await Promise.all([
        getMealsForDate(database, dateKey),
        getKcalGoal(database),
        getExerciseKcalForDate(database, dateKey),
      ]);
      return { meals, goal, shield };
    },
    [dateKey],
  );

  const totalKcal = data?.meals.reduce((s, m) => s + (m.calories ?? 0), 0) ?? 0;

  return (
    <Screen>
      <SlashHeader
        kicker={`Salud · ${formatShortDate(day)}`}
        title="Dieta"
        menu
        right={
          <Pressable onPress={() => router.push({ pathname: '/comida', params: { date: dateKey } })} hitSlop={12}>
            <Ionicons name="camera" size={30} color={C.acid} />
          </Pressable>
        }
      />

      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        <Pressable onPress={() => setOffset(offset - 1)} hitSlop={12}>
          <Ionicons name="chevron-back" size={24} color={C.dim} />
        </Pressable>
        <Text style={[T.label, { color: offset === 0 ? C.acid : C.dim }]}>
          {offset === 0 ? 'Hoy' : offset === -1 ? 'Ayer' : formatShortDate(day)}
        </Text>
        <Pressable onPress={() => setOffset(Math.min(0, offset + 1))} hitSlop={12} disabled={offset === 0}>
          <Ionicons name="chevron-forward" size={24} color={offset === 0 ? C.faint : C.dim} />
        </Pressable>
      </View>

      <Panel accent={C.acid}>
        <View style={{ flexDirection: 'row' }}>
          <View style={{ flex: 1 }}>
            <Stat
              label="Calorías del día"
              value={`${totalKcal.toLocaleString('es-CO')} kcal`}
              color={data && totalKcal > data.goal.goal ? C.magenta : C.acid}
              sub={data ? `meta ${data.goal.goal.toLocaleString('es-CO')}` : 'Aproximado'}
            />
          </View>
          <View style={{ flex: 1 }}>
            <Stat label="Comidas" value={String(data?.meals.length ?? 0)} />
          </View>
        </View>
        {data
          ? (() => {
              // El escudo (ejercicio del día) amplía la meta: lo quemado te da margen extra.
              const limit = data.goal.goal + data.shield;
              return (
                <View style={{ marginTop: 12, gap: 6 }}>
                  <HpBar
                    ratio={Math.min(1, totalKcal / limit)}
                    color={totalKcal > limit ? C.magenta : totalKcal > limit * 0.85 ? C.amber : C.acid}
                  />
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                    <Ionicons name="shield" size={14} color={C.cyan} />
                    <View style={{ flex: 1 }}>
                      <HpBar ratio={Math.min(1, data.shield / 800)} color={C.cyan} height={6} />
                    </View>
                    <Text style={[T.num, { color: C.cyan, fontSize: 13 }]}>+{data.shield.toLocaleString('es-CO')}</Text>
                  </View>
                  <Text style={[T.small, { fontSize: 12 }]}>
                    {totalKcal > limit
                      ? `Te pasaste por ${(totalKcal - limit).toLocaleString('es-CO')} kcal`
                      : `Te quedan ${(limit - totalKcal).toLocaleString('es-CO')} kcal`}
                    {data.shield > 0 ? ` · escudo de ejercicio +${data.shield}` : ''}
                    {data.goal.custom ? '' : ' · meta sugerida'}
                  </Text>
                </View>
              );
            })()
          : null}
      </Panel>

      {data?.meals.map((m) => (
        <Panel
          key={m.id}
          accent={C.hot}
          onPress={() =>
            Alert.alert('Comida', m.description ?? MEAL_LABEL[m.meal_type ?? ''] ?? 'Comida', [
              { text: 'Cerrar', style: 'cancel' },
              {
                text: 'Borrar',
                style: 'destructive',
                onPress: async () => {
                  await deleteMeal(db, m.id);
                  await reload();
                },
              },
            ])
          }>
          <View style={{ flexDirection: 'row', gap: 12 }}>
            {m.photo_uri ? (
              <Image source={{ uri: m.photo_uri }} style={{ width: 76, height: 76, borderRadius: 2 }} />
            ) : (
              <View style={{ width: 76, height: 76, backgroundColor: C.panelHi, alignItems: 'center', justifyContent: 'center' }}>
                <Ionicons name="restaurant-outline" size={26} color={C.faint} />
              </View>
            )}
            <View style={{ flex: 1, gap: 2 }}>
              <Text style={[T.label, { color: C.hot }]}>
                {m.eaten_at.slice(11, 16)} · {MEAL_LABEL[m.meal_type ?? ''] ?? 'Comida'}
              </Text>
              <Text style={T.body} numberOfLines={2}>
                {m.description ?? 'Sin descripción'}
              </Text>
              <Text style={[T.num, { color: C.acid }]}>{m.calories != null ? `~${m.calories} kcal` : 'kcal sin poner'}</Text>
            </View>
          </View>
        </Panel>
      ))}

      <Pressable onPress={() => router.push({ pathname: '/asistente', params: { tema: 'salud', pregunta: 'Coach: ¿qué me conviene comer ahora?', enviar: '1' } })}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, borderWidth: 1, borderColor: C.acid, padding: 14, backgroundColor: C.panel }}>
          <Ionicons name="nutrition" size={22} color={C.acid} />
          <View style={{ flex: 1 }}>
            <Text style={T.h2}>¿Qué como ahora?</Text>
            <Text style={T.small}>Coach: mira lo que llevas hoy y te da 2–3 opciones que te cuadran.</Text>
          </View>
          <Ionicons name="chevron-forward" size={20} color={C.dim} />
        </View>
      </Pressable>

      <Pressable onPress={() => router.push({ pathname: '/asistente', params: { tema: 'salud' } })}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, borderWidth: 1.5, borderColor: C.hot, padding: 14, backgroundColor: C.panel, boxShadow: '0 0 18px rgba(130,71,255,0.45)' }}>
          <Ionicons name="sparkles" size={22} color={C.acid} />
          <View style={{ flex: 1 }}>
            <Text style={T.h2}>Hablar con Saiky</Text>
            <Text style={T.small}>Cuéntale qué comiste o qué ejercicio hiciste; él calcula y registra.</Text>
          </View>
          <Ionicons name="chevron-forward" size={20} color={C.dim} />
        </View>
      </Pressable>

      <View style={{ flexDirection: 'row', gap: 10 }}>
        <Btn label="Comida" style={{ flex: 1 }} onPress={() => router.push({ pathname: '/comida', params: { date: dateKey } })} />
        <Btn
          label="Ejercicio"
          variant="ghost"
          style={{ flex: 1 }}
          icon={<Ionicons name="shield-outline" size={16} color={C.cyan} />}
          onPress={() => router.push({ pathname: '/ejercicio', params: { date: dateKey } })}
        />
      </View>

    </Screen>
  );
}
