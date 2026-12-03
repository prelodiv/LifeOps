import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useEffect, useState } from 'react';
import { Alert, Text, View } from 'react-native';

import { getGoal, getGoals, saveGoal, type GoalCategory, type GoalTracking } from '@/db/repo';
import { parseCopInput } from '@/domain/money';
import { Btn, Chip, Field, Screen } from '@/ui/components';
import { GOAL_CATEGORY, GOAL_TRACKING } from '@/ui/goal-meta';
import { C, T } from '@/ui/theme';

export default function GoalEditScreen() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const editingId = id ? Number(id) : null;
  const db = useSQLiteContext();

  const [title, setTitle] = useState('');
  const [category, setCategory] = useState<GoalCategory>('viaje');
  const [tracking, setTracking] = useState<GoalTracking>('ahorro');
  const [targetAmount, setTargetAmount] = useState('');
  const [startKg, setStartKg] = useState('');
  const [targetKg, setTargetKg] = useState('');
  const [horizon, setHorizon] = useState('');
  const [targetDate, setTargetDate] = useState('');
  const [why, setWhy] = useState('');
  const [notes, setNotes] = useState('');
  const [blockedBy, setBlockedBy] = useState<number | null>(null);
  const [steps, setSteps] = useState('');
  const [others, setOthers] = useState<{ id: number; title: string }[]>([]);

  useEffect(() => {
    void getGoals(db).then((all) => setOthers(all.filter((g) => g.id !== editingId && g.status !== 'lograda').map((g) => ({ id: g.id, title: g.title }))));
    if (editingId == null) return;
    void getGoal(db, editingId).then((g) => {
      if (!g) return;
      setTitle(g.title);
      setCategory(g.category);
      setTracking(g.tracking);
      setTargetAmount(g.target_amount ? String(g.target_amount) : '');
      setStartKg(g.start_value != null && g.tracking === 'peso' ? String(g.start_value) : '');
      setTargetKg(g.target_value != null ? String(g.target_value) : '');
      setHorizon(g.horizon ?? '');
      setTargetDate(g.target_date ?? '');
      setWhy(g.why ?? '');
      setNotes(g.notes ?? '');
      setBlockedBy(g.blocked_by);
    });
  }, [db, editingId]);

  const kg = (t: string) => (t.trim() ? Number(t.replace(',', '.')) : null);

  const save = async () => {
    if (!title.trim()) return Alert.alert('Falta el nombre', 'Ej: Viaje a Japón');
    if (targetDate && !/^\d{4}-\d{2}-\d{2}$/.test(targetDate)) return Alert.alert('Fecha inválida', 'Usa formato 2027-12-31');
    try {
      const savedId = await saveGoal(
        db,
        editingId,
        {
          title: title.trim(),
          category,
          tracking,
          targetAmount: tracking === 'ahorro' ? parseCopInput(targetAmount) : null,
          startValue: tracking === 'peso' ? kg(startKg) : null,
          targetValue: tracking === 'peso' ? kg(targetKg) : null,
          horizon: horizon.trim() || null,
          targetDate: targetDate || null,
          why: why.trim() || null,
          notes: notes.trim() || null,
          blockedBy,
        },
        steps.split('\n'),
      );
      if (editingId == null) router.replace({ pathname: '/metas/[id]', params: { id: String(savedId) } });
      else router.back();
    } catch (e) {
      Alert.alert('No se pudo guardar', e instanceof Error ? e.message : String(e));
    }
  };

  return (
    <Screen>
      <Stack.Screen options={{ title: editingId ? 'Editar meta' : 'Nueva meta' }} />

      <Field label="Meta" value={title} onChangeText={setTitle} placeholder="Viaje a Japón" />

      <Text style={T.label}>Tipo</Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        {(Object.keys(GOAL_CATEGORY) as GoalCategory[]).map((k) => (
          <Chip key={k} label={GOAL_CATEGORY[k].label} selected={category === k} onPress={() => setCategory(k)} color={GOAL_CATEGORY[k].color} />
        ))}
      </View>

      <Text style={T.label}>¿Cómo se mide?</Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        {(Object.keys(GOAL_TRACKING) as GoalTracking[]).map((k) => (
          <Chip key={k} label={GOAL_TRACKING[k].label} selected={tracking === k} onPress={() => setTracking(k)} color={C.hot} />
        ))}
      </View>
      <Text style={T.small}>{GOAL_TRACKING[tracking].hint}</Text>

      {tracking === 'ahorro' ? (
        <Field label="Monto objetivo (pesos)" value={targetAmount} onChangeText={setTargetAmount} keyboardType="number-pad" placeholder="28000000" />
      ) : null}
      {tracking === 'peso' ? (
        <View style={{ flexDirection: 'row', gap: 10 }}>
          <View style={{ flex: 1 }}>
            <Field label="Peso inicial (kg)" value={startKg} onChangeText={setStartKg} keyboardType="decimal-pad" placeholder="103" />
          </View>
          <View style={{ flex: 1 }}>
            <Field label="Peso meta (kg)" value={targetKg} onChangeText={setTargetKg} keyboardType="decimal-pad" placeholder="90" />
          </View>
        </View>
      ) : null}

      <View style={{ flexDirection: 'row', gap: 10 }}>
        <View style={{ flex: 1 }}>
          <Field label="Plazo" value={horizon} onChangeText={setHorizon} placeholder="2 años" />
        </View>
        <View style={{ flex: 1 }}>
          <Field label="Fecha (opcional)" value={targetDate} onChangeText={setTargetDate} placeholder="2028-06-30" />
        </View>
      </View>

      <Field label="Por qué la quiero" value={why} onChangeText={setWhy} multiline placeholder="Lo que me recuerda por qué vale la pena" />
      <Field label="Reglas o notas" value={notes} onChangeText={setNotes} multiline placeholder="Ej: una primero, no ambas a la vez" />

      {others.length > 0 ? (
        <>
          <Text style={T.label}>Depende de (opcional)</Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            {others.map((o) => (
              <Chip key={o.id} label={o.title} selected={blockedBy === o.id} onPress={() => setBlockedBy(blockedBy === o.id ? null : o.id)} color={C.amber} />
            ))}
          </View>
        </>
      ) : null}

      <Field
        label={editingId ? 'Agregar pasos (uno por línea)' : 'Pasos (uno por línea)'}
        value={steps}
        onChangeText={setSteps}
        multiline
        placeholder={'Sacar el pasaporte\nElegir fechas\nComprar tiquetes'}
        style={{ minHeight: 110, textAlignVertical: 'top', backgroundColor: C.panelHi, color: C.text, borderWidth: 1, borderColor: C.line, padding: 14, fontSize: 16 }}
      />

      <Btn label="Guardar meta" onPress={save} />
    </Screen>
  );
}
