import Ionicons from '@expo/vector-icons/Ionicons';
import { router } from 'expo-router';
import type { SQLiteDatabase } from 'expo-sqlite';
import { Alert, Pressable, Text, View } from 'react-native';

import { deleteRoutineBlock, getAllRoutineBlocks, getExerciseRoutines } from '@/db/repo';
import { weekdayShort } from '@/domain/schedule';
import { Btn, Empty, Panel, Screen, SectionLabel, SlashHeader } from '@/ui/components';
import { C, T } from '@/ui/theme';
import { useLoader } from '@/ui/use-loader';

const WEEK_ORDER = [1, 2, 3, 4, 5, 6, 0];

async function loadRoutines(db: SQLiteDatabase) {
  const [blocks, exercise] = await Promise.all([getAllRoutineBlocks(db), getExerciseRoutines(db)]);
  return { blocks, exercise };
}

export default function RutinasScreen() {
  const { data, reload, db } = useLoader(loadRoutines);
  const today = new Date().getDay();

  return (
    <Screen>
      <SlashHeader kicker="Agenda · lo que se repite" title="Rutinas" menu />

      <SectionLabel
        right={
          <Pressable onPress={() => router.push({ pathname: '/rutina-ejercicio' })} hitSlop={10}>
            <Ionicons name="add-circle" size={26} color={C.acid} />
          </Pressable>
        }>
        Ejercicio
      </SectionLabel>
      {data && data.exercise.length === 0 ? (
        <Panel accent={C.acid} onPress={() => router.push({ pathname: '/rutina-ejercicio' })}>
          <Text style={T.h2}>Crea tu primera rutina</Text>
          <Text style={T.small}>Ej: &quot;Pierna&quot; los lunes, con tus ejercicios, series y repeticiones.</Text>
        </Panel>
      ) : null}
      {data?.exercise.map((r) => (
        <Panel
          key={r.id}
          accent={r.weekday === today ? C.acid : C.hot}
          onPress={() => router.push({ pathname: '/rutina-ejercicio', params: { id: String(r.id) } })}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline' }}>
            <Text style={T.h2}>{r.name}</Text>
            <Text style={[T.label, { color: r.weekday === today ? C.acid : C.dim }]}>
              {r.weekday == null ? 'Cualquier día' : r.weekday === today ? 'Hoy' : weekdayShort(r.weekday)}
            </Text>
          </View>
          {r.content ? (
            <Text style={[T.small, { marginTop: 6, lineHeight: 20 }]} numberOfLines={r.weekday === today ? undefined : 4}>
              {r.content}
            </Text>
          ) : null}
        </Panel>
      ))}

      <SectionLabel
        right={
          <Pressable onPress={() => router.push({ pathname: '/agenda-nuevo', params: { mode: 'routine' } })} hitSlop={10}>
            <Ionicons name="add-circle" size={26} color={C.acid} />
          </Pressable>
        }>
        Semana
      </SectionLabel>
      {data && data.blocks.length === 0 ? (
        <Empty title="Semana vacía" body="Agrega bloques que se repiten: trabajo, gym, estudio. Aparecen solos en Hoy." />
      ) : null}
      {WEEK_ORDER.map((d) => {
        const blocks = data?.blocks.filter((b) => b.weekday === d) ?? [];
        if (blocks.length === 0) return null;
        return (
          <Panel key={d} accent={d === today ? C.acid : C.violet}>
            <Text style={[T.label, { color: d === today ? C.acid : C.dim, marginBottom: 6 }]}>
              {weekdayShort(d)}
              {d === today ? ' · hoy' : ''}
            </Text>
            {blocks.map((b) => (
              <Pressable
                key={b.id}
                onLongPress={() =>
                  Alert.alert('Borrar bloque', `¿Borrar "${b.title}" del ${weekdayShort(d)}?`, [
                    { text: 'Cancelar', style: 'cancel' },
                    {
                      text: 'Borrar',
                      style: 'destructive',
                      onPress: async () => {
                        await deleteRoutineBlock(db, b.id);
                        await reload();
                      },
                    },
                  ])
                }
                style={{ flexDirection: 'row', gap: 12, paddingVertical: 5 }}>
                <Text style={[T.num, { color: C.violet, width: 96 }]}>
                  {b.start_time}
                  {b.end_time ? `–${b.end_time}` : ''}
                </Text>
                <Text style={[T.body, { flex: 1 }]}>{b.title}</Text>
              </Pressable>
            ))}
          </Panel>
        );
      })}
      {data && data.blocks.length > 0 ? (
        <Text style={[T.small, { fontSize: 11, textAlign: 'center' }]}>Mantén presionado un bloque para borrarlo</Text>
      ) : null}
      <Btn label="Agregar bloque semanal" variant="ghost" onPress={() => router.push({ pathname: '/agenda-nuevo', params: { mode: 'routine' } })} />
    </Screen>
  );
}
