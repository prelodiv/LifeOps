import Ionicons from '@expo/vector-icons/Ionicons';
import { router, type Href } from 'expo-router';
import type { ComponentProps } from 'react';
import { Pressable, Text, View } from 'react-native';

import { getMoodOn, MOODS, setMood } from '@/db/journal';
import { toDateKey } from '@/db/repo';
import { computeDayScore, scoreWord, type ScorePart } from '@/domain/day-score';
import { emitDataChanged } from '@/notifications/bus';
import { HpBar, Panel, Screen, SectionLabel, SlashHeader } from '@/ui/components';
import { C, T } from '@/ui/theme';
import { useLoader } from '@/ui/use-loader';

type IconName = ComponentProps<typeof Ionicons>['name'];

const PART_UI: Record<ScorePart['key'], { icon: IconName; href: Href }> = {
  sueno: { icon: 'moon-outline', href: '/salud/sueno' },
  gym: { icon: 'barbell-outline', href: '/retos' },
  comida: { icon: 'restaurant-outline', href: '/salud' },
  plata: { icon: 'wallet-outline', href: '/cartera' },
  retos: { icon: 'flame-outline', href: '/retos' },
};

const scoreColor = (s: number | null) => (s == null ? C.dim : s >= 65 ? C.acid : s >= 40 ? C.amber : C.magenta);

/** "Hoy": un número para el día y qué falta para cerrarlo bien. */
export default function HoyScreen() {
  const { data, db, reload } = useLoader(async (database) => ({
    ...(await computeDayScore(database)),
    mood: await getMoodOn(database, toDateKey(new Date())),
  }));
  const pickMood = async (key: (typeof MOODS)[number]['key']) => {
    await setMood(db, toDateKey(new Date()), key);
    await reload();
    emitDataChanged();
  };
  const score = data?.score ?? null;
  const todos = data?.parts.filter((p) => p.todo) ?? [];

  return (
    <Screen>
      <SlashHeader kicker={new Date().toLocaleDateString('es-CO', { weekday: 'long', day: 'numeric', month: 'long' })} title="Hoy" menu />

      <Panel accent={scoreColor(score)}>
        <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 12 }}>
          <Text style={[T.h1, { fontSize: 64, lineHeight: 68, color: scoreColor(score) }]}>{score ?? '—'}</Text>
          <View style={{ paddingBottom: 10 }}>
            <Text style={T.h2}>{scoreWord(score)}</Text>
            <Text style={T.small}>de 100</Text>
          </View>
        </View>
        <View style={{ marginTop: 10 }}>
          <HpBar ratio={(score ?? 0) / 100} color={scoreColor(score)} />
        </View>
      </Panel>

      <SectionLabel>¿Cómo te sientes hoy?</SectionLabel>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
        {MOODS.map((m) => (
          <Pressable key={m.key} onPress={() => void pickMood(m.key)} hitSlop={6}>
            <View
              style={{
                alignItems: 'center',
                padding: 6,
                borderWidth: 1.5,
                borderColor: data?.mood === m.key ? C.acid : 'transparent',
                opacity: data?.mood && data.mood !== m.key ? 0.45 : 1,
              }}>
              <Text style={{ fontSize: 28 }}>{m.emoji}</Text>
              <Text style={[T.small, { fontSize: 10 }]}>{m.label}</Text>
            </View>
          </Pressable>
        ))}
      </View>

      <SectionLabel>Cómo va</SectionLabel>
      {data?.parts.map((p) => (
        <Pressable key={p.key} onPress={() => router.push(PART_UI[p.key].href)}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10, borderBottomWidth: 1, borderColor: C.line }}>
            <Ionicons name={PART_UI[p.key].icon} size={22} color={p.points >= p.max ? C.acid : C.dim} />
            <View style={{ flex: 1, gap: 4 }}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                <Text style={[T.body, { fontSize: 15 }]}>{p.label}</Text>
                <Text style={[T.num, { color: p.points >= p.max ? C.acid : C.text }]}>
                  {p.points}/{p.max}
                </Text>
              </View>
              <HpBar ratio={p.points / p.max} height={6} color={p.points >= p.max ? C.acid : C.hot} />
              <Text style={[T.small, { fontSize: 11 }]}>{p.detail}</Text>
            </View>
          </View>
        </Pressable>
      ))}

      {todos.length > 0 || (data?.pendingBills ?? 0) > 0 ? (
        <>
          <SectionLabel>Para cerrar bien el día</SectionLabel>
          <Panel accent={C.amber}>
            {todos.map((p) => (
              <Text key={p.key} style={[T.body, { fontSize: 14, paddingVertical: 4 }]}>
                • {p.todo}
              </Text>
            ))}
            {data && data.pendingBills > 0 ? (
              <Pressable onPress={() => router.push('/cartera/pagos')}>
                <Text style={[T.body, { fontSize: 14, paddingVertical: 4, color: C.amber }]}>
                  • {data.pendingBills} pago{data.pendingBills === 1 ? '' : 's'} del mes ya vencido{data.pendingBills === 1 ? '' : 's'} sin marcar
                </Text>
              </Pressable>
            ) : null}
          </Panel>
        </>
      ) : null}

      <Pressable onPress={() => router.push({ pathname: '/asistente', params: { diario: '1' } })}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, borderWidth: 1, borderColor: C.line, padding: 14, backgroundColor: C.panel }}>
          <Ionicons name="book" size={22} color={C.acid} />
          <View style={{ flex: 1 }}>
            <Text style={T.h2}>Resumen del día</Text>
            <Text style={T.small}>Cuéntale a Saiky tu día de corrido y ella llena lo que falte. Te lo pide sola a las 9 p. m.</Text>
          </View>
          <Ionicons name="mic" size={20} color={C.dim} />
        </View>
      </Pressable>

      <Pressable onPress={() => router.push({ pathname: '/asistente', params: { semana: '1' } })}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, borderWidth: 1, borderColor: C.line, padding: 14, backgroundColor: C.panel }}>
          <Ionicons name="analytics" size={22} color={C.violet} />
          <View style={{ flex: 1 }}>
            <Text style={T.h2}>Análisis de la semana</Text>
            <Text style={T.small}>Saiky cruza sueño, plata, gym y retos. Te llega solo los domingos a las 7 p. m.</Text>
          </View>
          <Ionicons name="chevron-forward" size={20} color={C.dim} />
        </View>
      </Pressable>

      <Pressable onPress={() => router.push('/asistente')}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, borderWidth: 1.5, borderColor: C.hot, padding: 14, backgroundColor: C.panel }}>
          <Ionicons name="sparkles" size={22} color={C.acid} />
          <View style={{ flex: 1 }}>
            <Text style={T.h2}>Cuéntale a Saiky</Text>
            <Text style={T.small}>Lo que hiciste, comiste o gastaste: él lo registra y el puntaje sube.</Text>
          </View>
          <Ionicons name="chevron-forward" size={20} color={C.dim} />
        </View>
      </Pressable>
    </Screen>
  );
}
