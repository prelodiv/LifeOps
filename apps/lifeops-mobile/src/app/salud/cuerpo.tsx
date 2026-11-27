import type { SQLiteDatabase } from 'expo-sqlite';
import { useState } from 'react';
import { Alert, Text, View } from 'react-native';

import { addBodyMetric, getBodyMetrics } from '@/db/repo';
import type { BodyMetric } from '@/db/types';
import { Btn, Field, Panel, Screen, SectionLabel, SlashHeader, Stat } from '@/ui/components';
import { C, glow, T } from '@/ui/theme';
import { useLoader } from '@/ui/use-loader';

const HEIGHT_M = 1.82; // del informe de Smart Fit

/** "72,5" o "72.5" → 72.5 */
function parseDecimal(text: string): number | null {
  const v = Number(text.replace(',', '.').trim());
  return text.trim() && Number.isFinite(v) && v > 0 ? v : null;
}

const MONTHS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
const shortDate = (iso: string) => `${Number(iso.slice(8, 10))} ${MONTHS[Number(iso.slice(5, 7)) - 1]}`;

/** Gráfica de línea hecha con barras finas: suficiente y sin dependencias. */
function MiniChart({ points, color, unit }: { points: { label: string; value: number }[]; color: string; unit: string }) {
  if (points.length < 2) return null;
  const values = points.map((p) => p.value);
  const min = Math.min(...values);
  const max = Math.max(...values);
  const range = max - min || 1;
  return (
    <View style={{ marginTop: 14 }}>
      <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 8, height: 90 }}>
        {points.map((p, i) => {
          const last = i === points.length - 1;
          return (
            <View key={p.label + i} style={{ flex: 1, alignItems: 'center', gap: 4 }}>
              <Text style={{ fontSize: 10, color: last ? color : C.dim, fontWeight: '800' }}>{p.value.toFixed(1)}</Text>
              <View
                style={{
                  width: '70%',
                  height: 12 + ((p.value - min) / range) * 56,
                  backgroundColor: last ? color : C.hotDeep,
                  borderWidth: 1,
                  borderColor: color,
                  boxShadow: last ? glow(color, 12) : undefined,
                }}
              />
            </View>
          );
        })}
      </View>
      <View style={{ flexDirection: 'row', gap: 8, marginTop: 4 }}>
        {points.map((p, i) => (
          <Text key={p.label + i} style={{ flex: 1, textAlign: 'center', fontSize: 9, color: C.faint }}>
            {p.label}
          </Text>
        ))}
      </View>
      <Text style={[T.small, { fontSize: 11, marginTop: 4 }]}>en {unit}</Text>
    </View>
  );
}

function series(list: BodyMetric[], pick: (b: BodyMetric) => number | null) {
  return [...list]
    .reverse()
    .filter((b) => pick(b) != null)
    .map((b) => ({ label: shortDate(b.measured_at), value: pick(b)! }));
}

export default function CuerpoScreen() {
  const { data, reload, db } = useLoader((database: SQLiteDatabase) => getBodyMetrics(database, 12));
  const [weight, setWeight] = useState('');
  const [fat, setFat] = useState('');
  const [muscle, setMuscle] = useState('');

  const last = data?.[0];
  const first = data?.at(-1);
  const bmi = last?.weight_kg ? last.weight_kg / (HEIGHT_M * HEIGHT_M) : null;
  const fatKg = last?.weight_kg && last.body_fat_pct != null ? (last.weight_kg * last.body_fat_pct) / 100 : null;

  const save = async () => {
    const w = parseDecimal(weight);
    if (w == null) return Alert.alert('Falta el peso', 'Escribe tu peso en kg, ej: 102,8');
    await addBodyMetric(db, { weightKg: w, bodyFatPct: parseDecimal(fat), muscleKg: parseDecimal(muscle), notes: null });
    setWeight('');
    setFat('');
    setMuscle('');
    await reload();
  };

  return (
    <Screen>
      <SlashHeader kicker="Salud · composición corporal" title="Cuerpo" menu />

      {last ? (
        <Panel accent={C.acid}>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', rowGap: 14 }}>
            <View style={{ width: '50%' }}>
              <Stat
                label="Peso"
                value={`${last.weight_kg?.toFixed(1)} kg`}
                color={C.acid}
                sub={first && first !== last && first.weight_kg && last.weight_kg ? `${(last.weight_kg - first.weight_kg > 0 ? '+' : '') + (last.weight_kg - first.weight_kg).toFixed(1)} kg desde ${shortDate(first.measured_at)}` : shortDate(last.measured_at)}
              />
            </View>
            {last.body_fat_pct != null ? (
              <View style={{ width: '50%' }}>
                <Stat label="Grasa" value={`${last.body_fat_pct.toFixed(1)}%`} color={C.hot} sub={fatKg ? `${fatKg.toFixed(1)} kg` : undefined} />
              </View>
            ) : null}
            {last.muscle_kg != null ? (
              <View style={{ width: '50%' }}>
                <Stat label="Músculo esquelético" value={`${last.muscle_kg.toFixed(1)} kg`} color={C.cyan} />
              </View>
            ) : null}
            {bmi ? (
              <View style={{ width: '50%' }}>
                <Stat label="IMC" value={bmi.toFixed(1)} sub="Altura 182 cm" />
              </View>
            ) : null}
          </View>
          {last.notes ? <Text style={[T.small, { fontSize: 11, marginTop: 10 }]}>{last.notes}</Text> : null}
        </Panel>
      ) : null}

      {data && data.length > 1 ? (
        <>
          <SectionLabel>Peso</SectionLabel>
          <Panel accent={C.acid}>
            <MiniChart points={series(data, (b) => b.weight_kg)} color={C.acid} unit="kg" />
          </Panel>
          <SectionLabel>Grasa y músculo</SectionLabel>
          <Panel accent={C.hot}>
            <Text style={[T.label, { color: C.hot }]}>Grasa %</Text>
            <MiniChart points={series(data, (b) => b.body_fat_pct)} color={C.hot} unit="%" />
            <Text style={[T.label, { color: C.cyan, marginTop: 16 }]}>Músculo kg</Text>
            <MiniChart points={series(data, (b) => b.muscle_kg)} color={C.cyan} unit="kg" />
          </Panel>
        </>
      ) : null}

      <SectionLabel>Nueva medida</SectionLabel>
      <Panel>
        <View style={{ flexDirection: 'row', gap: 8 }}>
          <View style={{ flex: 1 }}>
            <Field label="Peso kg" value={weight} onChangeText={setWeight} keyboardType="decimal-pad" placeholder="102,8" />
          </View>
          <View style={{ flex: 1 }}>
            <Field label="Grasa %" value={fat} onChangeText={setFat} keyboardType="decimal-pad" placeholder="22" />
          </View>
          <View style={{ flex: 1 }}>
            <Field label="Músculo kg" value={muscle} onChangeText={setMuscle} keyboardType="decimal-pad" placeholder="46" />
          </View>
        </View>
        <Btn label="Guardar medida" variant="ghost" style={{ marginTop: 10 }} onPress={save} />
      </Panel>

      <Panel accent={C.hot}>
        <Text style={[T.label, { color: C.hot }]}>Próximamente</Text>
        <Text style={T.h2}>Tu avatar</Text>
        <Text style={T.small}>Una figura que cambia con tu peso y tus medidas. Cada registro de aquí la va a alimentar.</Text>
      </Panel>
    </Screen>
  );
}
