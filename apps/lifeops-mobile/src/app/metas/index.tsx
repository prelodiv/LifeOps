import Ionicons from '@expo/vector-icons/Ionicons';
import { router } from 'expo-router';
import type { SQLiteDatabase } from 'expo-sqlite';
import { Pressable, Text, View } from 'react-native';

import { getGoals, type GoalView } from '@/db/repo';
import { Empty, HpBar, Panel, Screen, SectionLabel, SlashHeader } from '@/ui/components';
import { GOAL_CATEGORY } from '@/ui/goal-meta';
import { C, T } from '@/ui/theme';
import { useLoader } from '@/ui/use-loader';

function GoalCard({ goal }: { goal: GoalView }) {
  const cat = GOAL_CATEGORY[goal.category] ?? GOAL_CATEGORY.otro;
  const waiting = goal.status === 'en_espera';
  return (
    <Panel accent={waiting ? C.faint : cat.color} onPress={() => router.push({ pathname: '/metas/[id]', params: { id: String(goal.id) } })}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        <Ionicons name={cat.icon} size={26} color={waiting ? C.dim : cat.color} />
        <View style={{ flex: 1 }}>
          <Text style={[T.h2, { fontSize: 17, color: waiting ? C.dim : C.text }]}>{goal.title}</Text>
          <Text style={[T.small, { fontSize: 12 }]}>
            {[cat.label, goal.horizon].filter(Boolean).join(' · ')}
          </Text>
        </View>
        <Text style={[T.num, { fontSize: 22, color: waiting ? C.dim : cat.color }]}>{Math.round(goal.progress.ratio * 100)}%</Text>
      </View>
      <View style={{ marginTop: 10 }}>
        <HpBar ratio={goal.progress.ratio} color={waiting ? C.faint : cat.color} height={8} />
      </View>
      <Text style={[T.small, { marginTop: 6, color: C.text }]}>{goal.progress.label}</Text>
      {waiting && goal.blockedByTitle ? (
        <Text style={[T.small, { fontSize: 12, marginTop: 2 }]}>⏳ Depende de: {goal.blockedByTitle}</Text>
      ) : (
        <Text style={[T.small, { fontSize: 12, marginTop: 2 }]}>{goal.progress.remaining}</Text>
      )}
    </Panel>
  );
}

export default function MetasScreen() {
  const { data } = useLoader((db: SQLiteDatabase) => getGoals(db), []);
  const goals = data ?? [];
  const active = goals.filter((g) => g.status === 'activa');
  const waiting = goals.filter((g) => g.status === 'en_espera');
  const achieved = goals.filter((g) => g.status === 'lograda');

  return (
    <Screen>
      <SlashHeader
        kicker={`Metas · ${active.length} activa${active.length === 1 ? '' : 's'} · ${achieved.length} lograda${achieved.length === 1 ? '' : 's'}`}
        title="Metas"
        menu
        right={
          <Pressable onPress={() => router.push('/metas/editar')} hitSlop={12} accessibilityLabel="Nueva meta">
            <Ionicons name="add-circle" size={34} color={C.acid} />
          </Pressable>
        }
      />

      {data && goals.length === 0 ? <Empty title="Sin metas todavía" body="Un viaje, una moto, un peso, cero deudas… Agrégala con el +." /> : null}

      {active.length > 0 ? <SectionLabel>Ahora</SectionLabel> : null}
      {active.map((g) => (
        <GoalCard key={g.id} goal={g} />
      ))}

      {waiting.length > 0 ? <SectionLabel>En espera · una cosa a la vez</SectionLabel> : null}
      {waiting.map((g) => (
        <GoalCard key={g.id} goal={g} />
      ))}

      {achieved.length > 0 ? <SectionLabel>Logradas</SectionLabel> : null}
      {achieved.map((g) => (
        <GoalCard key={g.id} goal={g} />
      ))}
    </Screen>
  );
}
