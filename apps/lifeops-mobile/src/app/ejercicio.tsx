import { router, useLocalSearchParams } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useEffect, useState } from 'react';
import { Alert, Text, View } from 'react-native';

import { getLatestWeight, logExercise, nowLocalIso, toDateKey } from '@/db/repo';
import { EXERCISES, exerciseKcalFor, type Intensity } from '@/domain/calories';
import { parseCopInput } from '@/domain/money';
import { Btn, Chip, Field, Panel, Screen } from '@/ui/components';
import { C, T } from '@/ui/theme';

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

/** Registrar ejercicio: las calorías salen de la tabla MET local × tu peso × minutos (sin IA, gratis). */
export default function EjercicioScreen() {
  const params = useLocalSearchParams<{ date?: string }>();
  const db = useSQLiteContext();
  const [key, setKey] = useState('pesas');
  const [intensity, setIntensity] = useState<Intensity>('media');
  const [minutes, setMinutes] = useState('60');
  const [start, setStart] = useState(nowLocalIso().slice(11, 16));
  const [weight, setWeight] = useState(100);

  useEffect(() => {
    void getLatestWeight(db).then(setWeight);
  }, [db]);

  const mins = parseCopInput(minutes) ?? 0;
  const kcal = exerciseKcalFor(key, intensity, mins, weight);

  const save = async () => {
    if (mins <= 0 || mins > 600) return Alert.alert('Minutos inválidos', 'Escribe cuánto duró, ej: 45');
    if (!TIME.test(start)) return Alert.alert('Hora inválida', 'Usa formato 05:10');
    const label = EXERCISES.find((e) => e.key === key)?.label ?? key;
    await logExercise(db, { label, minutes: mins, kcal, startedAt: `${params.date ?? toDateKey(new Date())} ${start}:00`, source: 'manual' });
    router.back();
  };

  return (
    <Screen>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        {EXERCISES.map((e) => (
          <Chip key={e.key} label={e.label} selected={key === e.key} onPress={() => setKey(e.key)} color={C.cyan} />
        ))}
      </View>
      <View style={{ flexDirection: 'row', gap: 8 }}>
        {(['baja', 'media', 'alta'] as Intensity[]).map((i) => (
          <Chip key={i} label={`Intensidad ${i}`} selected={intensity === i} onPress={() => setIntensity(i)} />
        ))}
      </View>
      <View style={{ flexDirection: 'row', gap: 12 }}>
        <View style={{ flex: 1 }}>
          <Field label="Minutos" value={minutes} onChangeText={setMinutes} keyboardType="number-pad" />
        </View>
        <View style={{ flex: 1 }}>
          <Field label="Empezó" value={start} onChangeText={setStart} keyboardType="numbers-and-punctuation" placeholder="05:10" />
        </View>
      </View>

      <Panel accent={C.cyan}>
        <Text style={[T.label, { color: C.cyan }]}>Escudo de calorías</Text>
        <Text style={[T.hero, { color: C.cyan }]}>+{kcal.toLocaleString('es-CO')}</Text>
        <Text style={T.small}>Aproximado con tu peso ({weight.toFixed(1)} kg). Se suma a tu meta de hoy.</Text>
      </Panel>

      <Btn label="Guardar ejercicio" onPress={save} />
    </Screen>
  );
}
