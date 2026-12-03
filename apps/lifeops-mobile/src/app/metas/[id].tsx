import Ionicons from '@expo/vector-icons/Ionicons';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import type { SQLiteDatabase } from 'expo-sqlite';
import { useState } from 'react';
import { Alert, Pressable, Text, View } from 'react-native';

import {
  addGoalContribution,
  addGoalStep,
  deleteGoal,
  deleteGoalContribution,
  deleteGoalStep,
  getGoalDetail,
  setGoalStatus,
  toggleGoalStep,
  type GoalStatus,
} from '@/db/repo';
import { formatCop, parseCopInput } from '@/domain/money';
import { Btn, Field, HpBar, Panel, Screen, SectionLabel, Tag } from '@/ui/components';
import { GOAL_CATEGORY, GOAL_STATUS } from '@/ui/goal-meta';
import { C, T } from '@/ui/theme';
import { useLoader } from '@/ui/use-loader';

export default function GoalDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const goalId = Number(id);
  const { data, db, reload } = useLoader((database: SQLiteDatabase) => getGoalDetail(database, goalId), [goalId]);
  const [newStep, setNewStep] = useState('');
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');

  if (!data) return <Screen>{null}</Screen>;
  const { goal, steps, contributions } = data;
  const cat = GOAL_CATEGORY[goal.category] ?? GOAL_CATEGORY.otro;
  const database = db as SQLiteDatabase;

  const run = async (fn: () => Promise<unknown>) => {
    try {
      await fn();
      await reload();
    } catch (e) {
      Alert.alert('No se pudo', e instanceof Error ? e.message : String(e));
    }
  };

  const contribute = (sign: 1 | -1) => {
    const value = parseCopInput(amount);
    if (!value) return Alert.alert('Falta el monto', 'Ej: 500000');
    void run(async () => {
      await addGoalContribution(database, goal.id, sign * value, note.trim() || null);
      setAmount('');
      setNote('');
    });
  };

  const changeStatus = (status: GoalStatus) => void run(() => setGoalStatus(database, goal.id, status));

  const remove = () =>
    Alert.alert('Borrar meta', `¿Borrar "${goal.title}" con sus pasos y abonos?`, [
      { text: 'Cancelar', style: 'cancel' },
      {
        text: 'Borrar',
        style: 'destructive',
        onPress: async () => {
          await deleteGoal(database, goal.id);
          router.back();
        },
      },
    ]);

  return (
    <Screen>
      <Stack.Screen options={{ title: cat.label }} />

      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        <Ionicons name={cat.icon} size={40} color={cat.color} />
        <View style={{ flex: 1 }}>
          <Text style={[T.h1, { fontSize: 28 }]}>{goal.title}</Text>
          <View style={{ flexDirection: 'row', gap: 8, marginTop: 6, flexWrap: 'wrap' }}>
            <Tag label={GOAL_STATUS[goal.status]} color={goal.status === 'lograda' ? C.acid : goal.status === 'activa' ? cat.color : C.dim} />
            {goal.horizon ? <Tag label={goal.horizon} color={C.dim} /> : null}
            {goal.target_date ? <Tag label={goal.target_date} color={C.dim} /> : null}
          </View>
        </View>
      </View>

      <Panel accent={cat.color}>
        <View style={{ flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between' }}>
          <Text style={[T.num, { fontSize: 44, color: cat.color }]}>{Math.round(goal.progress.ratio * 100)}%</Text>
          <Text style={[T.small, { color: C.text, textAlign: 'right', flex: 1, marginLeft: 12, marginBottom: 8 }]}>{goal.progress.label}</Text>
        </View>
        <HpBar ratio={goal.progress.ratio} color={cat.color} height={12} />
        <Text style={[T.small, { marginTop: 8 }]}>{goal.progress.remaining}</Text>
        {goal.status === 'en_espera' && goal.blockedByTitle ? (
          <Text style={[T.small, { marginTop: 4, color: C.amber }]}>⏳ Depende de: {goal.blockedByTitle}</Text>
        ) : null}
      </Panel>

      {goal.why ? (
        <Panel accent={C.hot}>
          <Text style={[T.label, { color: C.hot, marginBottom: 6 }]}>Por qué</Text>
          <Text style={[T.body, { lineHeight: 22 }]}>{goal.why}</Text>
          {goal.notes ? <Text style={[T.small, { marginTop: 8, lineHeight: 19 }]}>{goal.notes}</Text> : null}
        </Panel>
      ) : goal.notes ? (
        <Text style={T.small}>{goal.notes}</Text>
      ) : null}

      {goal.tracking === 'ahorro' ? (
        <>
          <SectionLabel>Abonos</SectionLabel>
          <Field label="Monto" value={amount} onChangeText={setAmount} keyboardType="number-pad" placeholder="500000" />
          <Field label="Nota (opcional)" value={note} onChangeText={setNote} placeholder="Prima de diciembre" />
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <Btn label="Abonar" style={{ flex: 1 }} onPress={() => contribute(1)} />
            <Btn label="Retirar" variant="ghost" style={{ flex: 1 }} onPress={() => contribute(-1)} />
          </View>
          {contributions.map((c) => (
            <Pressable
              key={c.id}
              onLongPress={() =>
                Alert.alert('Borrar abono', `¿Borrar ${formatCop(Math.abs(c.amount))}?`, [
                  { text: 'Cancelar', style: 'cancel' },
                  { text: 'Borrar', style: 'destructive', onPress: () => void run(() => deleteGoalContribution(database, c.id)) },
                ])
              }
              style={{ flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 6, borderBottomWidth: 1, borderColor: C.line }}>
              <View>
                <Text style={T.body}>{c.note ?? (c.amount > 0 ? 'Abono' : 'Retiro')}</Text>
                <Text style={[T.small, { fontSize: 11 }]}>{c.at.slice(0, 10)}</Text>
              </View>
              <Text style={[T.num, { fontSize: 16, color: c.amount > 0 ? C.acid : C.magenta }]}>
                {c.amount > 0 ? '+' : '−'}
                {formatCop(Math.abs(c.amount))}
              </Text>
            </Pressable>
          ))}
        </>
      ) : null}

      <SectionLabel>{`Pasos · ${goal.stepsDone}/${goal.stepsTotal}`}</SectionLabel>
      {steps.map((st) => (
        <Pressable
          key={st.id}
          onPress={() => void run(() => toggleGoalStep(database, st.id))}
          onLongPress={() =>
            Alert.alert('Borrar paso', st.title, [
              { text: 'Cancelar', style: 'cancel' },
              { text: 'Borrar', style: 'destructive', onPress: () => void run(() => deleteGoalStep(database, st.id)) },
            ])
          }
          style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 8 }}>
          <Ionicons name={st.done ? 'checkmark-circle' : 'ellipse-outline'} size={24} color={st.done ? cat.color : C.faint} />
          <Text style={[T.body, { flex: 1, color: st.done ? C.dim : C.text, textDecorationLine: st.done ? 'line-through' : 'none' }]}>{st.title}</Text>
        </Pressable>
      ))}
      <View style={{ flexDirection: 'row', gap: 10, alignItems: 'flex-end' }}>
        <View style={{ flex: 1 }}>
          <Field label="Nuevo paso" value={newStep} onChangeText={setNewStep} placeholder="Sacar el pasaporte" />
        </View>
        <Btn
          label="Agregar"
          variant="ghost"
          onPress={() => {
            if (!newStep.trim()) return;
            void run(async () => {
              await addGoalStep(database, goal.id, newStep);
              setNewStep('');
            });
          }}
        />
      </View>
      <Text style={[T.small, { fontSize: 11 }]}>Toca un paso para marcarlo. Mantén presionado para borrarlo.</Text>

      <SectionLabel>Estado</SectionLabel>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
        {goal.status !== 'lograda' ? <Btn label="¡La logré!" onPress={() => changeStatus('lograda')} /> : null}
        {goal.status !== 'activa' ? <Btn label="Activar" variant="ghost" onPress={() => changeStatus('activa')} /> : null}
        {goal.status === 'activa' ? <Btn label="Poner en espera" variant="ghost" onPress={() => changeStatus('en_espera')} /> : null}
      </View>
      <View style={{ flexDirection: 'row', gap: 10 }}>
        <Btn label="Editar" variant="ghost" style={{ flex: 1 }} onPress={() => router.push({ pathname: '/metas/editar', params: { id: String(goal.id) } })} />
        <Btn label="Borrar" variant="ghost" style={{ flex: 1 }} onPress={remove} />
      </View>
    </Screen>
  );
}
