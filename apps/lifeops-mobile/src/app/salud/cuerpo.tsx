import * as DocumentPicker from 'expo-document-picker';
import { File } from 'expo-file-system';
import type { SQLiteDatabase } from 'expo-sqlite';
import { useState } from 'react';
import { ActivityIndicator, Alert, Pressable, Text, View } from 'react-native';

import { addSpend, getSpentUsd, modelFor } from '@/ai/models';
import { AiError, DEFAULT_BUDGET_USD, extractBodyReport, type BodyReport } from '@/ai/openai';
import { clock, endTrace, recordModelCall, startTrace } from '@/ai/telemetry';
import { addBodyMetric, deleteBodyMetric, getBodyMetricOn, getBodyMetrics, getGoals, getSetting, getStatsRaw } from '@/db/repo';
import type { BodyMetric } from '@/db/types';
import { baseMetrics, levelFromXp, titleFor, totalXp } from '@/domain/rpg';
import { emitDataChanged } from '@/notifications/bus';
import { BodyAvatar, goalShape, type BodyShape } from '@/ui/body-avatar';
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
const fmt = (n: number | null | undefined, d = 1) => (n == null ? '—' : n.toFixed(d).replace('.', ','));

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
    .slice(-8)
    .map((b) => ({ label: shortDate(b.measured_at), value: pick(b)! }));
}

const fatPctOf = (b: BodyMetric) => b.body_fat_pct ?? (b.fat_kg != null && b.weight_kg ? (b.fat_kg / b.weight_kg) * 100 : null);
const shapeOf = (b: BodyMetric): BodyShape | null =>
  b.weight_kg ? { weightKg: b.weight_kg, fatPct: fatPctOf(b), muscleKg: b.muscle_kg } : null;

async function loadBody(db: SQLiteDatabase) {
  const [metrics, goals, raw] = await Promise.all([getBodyMetrics(db, 24), getGoals(db), getStatsRaw(db)]);
  const weightGoal = goals.find((g) => g.tracking === 'peso' && g.status !== 'descartada' && g.target_value);
  const xp = totalXp(raw, baseMetrics(raw));
  const level = levelFromXp(xp).level;
  return { metrics, targetKg: weightGoal?.target_value ?? null, level, title: titleFor(level) };
}

type Picked = { uri: string; mime: string; name: string };

export default function CuerpoScreen() {
  const { data, reload, db } = useLoader(loadBody);
  const [weight, setWeight] = useState('');
  const [fat, setFat] = useState('');
  const [muscle, setMuscle] = useState('');
  const [reading, setReading] = useState(false);
  const [report, setReport] = useState<BodyReport | null>(null);
  const [view, setView] = useState<'inicio' | 'hoy' | 'meta'>('hoy');

  const list = data?.metrics ?? [];
  const last = list[0];
  const first = list.at(-1);
  const bmi = last?.weight_kg ? last.weight_kg / (HEIGHT_M * HEIGHT_M) : null;
  const lastFatPct = last ? fatPctOf(last) : null;
  const fatKg = last?.fat_kg ?? (last?.weight_kg && lastFatPct != null ? (last.weight_kg * lastFatPct) / 100 : null);

  const nowShape = last ? shapeOf(last) : null;
  const firstShape = first && first !== last ? shapeOf(first) : null;
  const targetKg = data?.targetKg ?? 90;
  const metaShape = nowShape ? goalShape(nowShape, targetKg) : null;
  const toGo = nowShape ? nowShape.weightKg - targetKg : null;

  const save = async () => {
    const w = parseDecimal(weight);
    if (w == null) return Alert.alert('Falta el peso', 'Escribe tu peso en kg, ej: 102,8');
    await addBodyMetric(db, { weightKg: w, bodyFatPct: parseDecimal(fat), muscleKg: parseDecimal(muscle), notes: null });
    setWeight('');
    setFat('');
    setMuscle('');
    emitDataChanged();
    await reload();
  };

  /** Sube el informe de Smart Fit (PDF o foto) y la IA saca las medidas. Se guarda solo si él confirma. */
  const pickReport = async () => {
    const res = await DocumentPicker.getDocumentAsync({ type: ['application/pdf', 'image/*'], copyToCacheDirectory: true });
    if (res.canceled || !res.assets?.[0]) return;
    const a = res.assets[0];
    if ((a.size ?? 0) > 15_000_000) return Alert.alert('Muy pesado', 'El archivo pasa de 15 MB. Prueba con una captura del informe.');
    await readReport({ uri: a.uri, mime: a.mimeType ?? '', name: a.name ?? 'informe' });
  };

  const readReport = async (file: Picked) => {
    setReading(true);
    setReport(null);
    const trace = await startTrace(db, 'chat', `Informe Smart Fit: ${file.name}`, 'smartfit');
    const t0 = clock();
    let model = 'vision';
    try {
      const budget = Number(await getSetting(db, 'ai_budget_usd', String(DEFAULT_BUDGET_USD))) || DEFAULT_BUDGET_USD;
      if ((await getSpentUsd(db)) >= budget) throw new AiError(`Llegaste al tope de US$${budget}.`);
      model = await modelFor(db, 'vision');
      const base64 = await new File(file.uri).base64();
      const { result, usage } = await extractBodyReport(model, { base64, mime: file.mime, name: file.name });
      await addSpend(db, model, usage);
      await recordModelCall(db, trace, { step: 0, model, usage, latencyMs: clock() - t0, ok: true });
      if (!result || !result.es_informe_corporal || result.peso_kg == null) {
        await endTrace(db, trace, 'error', { error: result ? 'No parece un informe corporal' : 'Respuesta sin datos' });
        return Alert.alert('No pude leerlo', 'No encontré un informe de composición corporal con peso. Prueba con el PDF original o una foto más nítida.');
      }
      await endTrace(db, trace, 'ok', { finalText: `${result.fecha ?? 'sin fecha'} · ${result.peso_kg} kg · grasa ${result.grasa_pct ?? '—'}%` });
      setReport(result);
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      await recordModelCall(db, trace, { step: 0, model, latencyMs: clock() - t0, ok: false, error: msg });
      await endTrace(db, trace, 'error', { error: msg });
      Alert.alert('No se pudo leer el informe', msg);
    } finally {
      setReading(false);
    }
  };

  const saveReport = async (replaceId?: number) => {
    const r = report;
    if (!r) return;
    const day = r.fecha && /^\d{4}-\d{2}-\d{2}$/.test(r.fecha) ? r.fecha : null;
    if (day && replaceId == null) {
      const existing = await getBodyMetricOn(db, day);
      if (existing) {
        return Alert.alert('Ya hay una medida ese día', `El ${shortDate(day)} ya tienes ${fmt(existing.weight_kg)} kg. ¿La reemplazo con la del informe?`, [
          { text: 'Cancelar', style: 'cancel' },
          { text: 'Guardar las dos', onPress: () => void saveReport(-1) },
          { text: 'Reemplazar', style: 'destructive', onPress: () => void saveReport(existing.id) },
        ]);
      }
    }
    if (replaceId != null && replaceId > 0) await deleteBodyMetric(db, replaceId);
    await addBodyMetric(db, {
      measuredAt: day ? `${day} 07:00:00` : undefined,
      weightKg: r.peso_kg,
      bodyFatPct: r.grasa_pct ?? (r.grasa_kg != null && r.peso_kg ? Math.round((r.grasa_kg / r.peso_kg) * 1000) / 10 : null),
      muscleKg: r.musculo_esqueletico_kg,
      fatKg: r.grasa_kg,
      leanKg: r.masa_libre_grasa_kg,
      waterL: r.agua_l,
      bmi: r.imc,
      visceralFat: r.grasa_visceral,
      bmrKcal: r.metabolismo_basal_kcal != null ? Math.round(r.metabolismo_basal_kcal) : null,
      metabolicAge: r.edad_metabolica != null ? Math.round(r.edad_metabolica) : null,
      notes: r.observaciones || 'Informe de Smart Fit',
      source: 'smartfit_pdf',
    });
    setReport(null);
    emitDataChanged();
    await reload();
  };

  const avatarShape = view === 'inicio' ? firstShape : view === 'meta' ? metaShape : nowShape;

  return (
    <Screen>
      <SlashHeader kicker="Salud · composición corporal" title="Cuerpo" menu />

      {nowShape && avatarShape ? (
        <Panel accent={C.hot}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start' }}>
            <View>
              <Text style={[T.label, { color: C.hot }]}>Tu avatar</Text>
              <Text style={T.h2}>
                Nivel {data?.level} · {data?.title}
              </Text>
            </View>
            {toGo != null && toGo > 0 ? (
              <Text style={{ color: C.acid, fontWeight: '900', fontSize: 12, textAlign: 'right' }}>
                {fmt(toGo)} kg{'\n'}para la meta
              </Text>
            ) : null}
          </View>

          <View style={{ alignItems: 'center', marginTop: 14 }}>
            <BodyAvatar
              shape={avatarShape}
              color={view === 'meta' ? C.violet : view === 'inicio' ? C.dim : C.acid}
              scale={1.05}
              label={`${fmt(avatarShape.weightKg)} kg${avatarShape.fatPct != null ? ` · ${fmt(avatarShape.fatPct)}% grasa` : ''}`}
              sub={
                view === 'inicio' && first
                  ? `Así arrancaste (${shortDate(first.measured_at)})`
                  : view === 'meta'
                    ? `Meta ${fmt(targetKg, 0)} kg conservando tu músculo`
                    : last
                      ? `Hoy · medida del ${shortDate(last.measured_at)}`
                      : undefined
              }
            />
          </View>

          <View style={{ flexDirection: 'row', gap: 8, marginTop: 14 }}>
            {(
              [
                ['inicio', 'Inicio', !!firstShape],
                ['hoy', 'Hoy', true],
                ['meta', 'Meta', true],
              ] as const
            ).map(([key, label, enabled]) =>
              enabled ? (
                <Pressable
                  key={key}
                  onPress={() => setView(key)}
                  style={{
                    flex: 1,
                    paddingVertical: 8,
                    borderWidth: 1,
                    borderColor: view === key ? C.acid : C.line,
                    backgroundColor: view === key ? C.hotDeep : 'transparent',
                    alignItems: 'center',
                  }}
                >
                  <Text style={{ color: view === key ? C.acid : C.dim, fontWeight: '900', fontSize: 12 }}>{label}</Text>
                </Pressable>
              ) : null,
            )}
          </View>
          <Text style={[T.small, { fontSize: 11, marginTop: 8 }]}>
            La silueta sale de tu peso, tu grasa y tu músculo reales. Cada medida nueva o informe de Smart Fit la cambia.
          </Text>
        </Panel>
      ) : null}

      <SectionLabel>Smart Fit</SectionLabel>
      <Panel accent={C.acid}>
        {report ? (
          <View style={{ gap: 10 }}>
            <Text style={[T.label, { color: C.acid }]}>Lo que leí del informe{report.fecha ? ` · ${shortDate(report.fecha)}` : ''}</Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', rowGap: 10 }}>
              {(
                [
                  ['Peso', report.peso_kg, 'kg'],
                  ['Grasa', report.grasa_pct, '%'],
                  ['Masa grasa', report.grasa_kg, 'kg'],
                  ['Músculo esq.', report.musculo_esqueletico_kg, 'kg'],
                  ['Masa magra', report.masa_libre_grasa_kg, 'kg'],
                  ['Agua', report.agua_l, 'L'],
                  ['IMC', report.imc, ''],
                  ['Grasa visceral', report.grasa_visceral, ''],
                  ['Metab. basal', report.metabolismo_basal_kcal, 'kcal'],
                  ['Edad metab.', report.edad_metabolica, 'años'],
                ] as const
              )
                .filter(([, v]) => v != null)
                .map(([label, v, unit]) => (
                  <View key={label} style={{ width: '50%' }}>
                    <Text style={{ color: C.dim, fontSize: 11, fontWeight: '700' }}>{label}</Text>
                    <Text style={{ color: C.text, fontSize: 16, fontWeight: '900' }}>
                      {fmt(v as number, unit === 'kcal' || unit === 'años' ? 0 : 1)} {unit}
                    </Text>
                  </View>
                ))}
            </View>
            {report.observaciones ? <Text style={[T.small, { fontSize: 12 }]}>{report.observaciones}</Text> : null}
            {!report.fecha ? <Text style={[T.small, { color: C.amber, fontSize: 11 }]}>No encontré la fecha: se guarda con la de hoy.</Text> : null}
            <View style={{ flexDirection: 'row', gap: 8 }}>
              <Btn label="Descartar" variant="ghost" style={{ flex: 1 }} onPress={() => setReport(null)} />
              <Btn label="Guardar medida" style={{ flex: 1 }} onPress={() => void saveReport()} />
            </View>
          </View>
        ) : reading ? (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 6 }}>
            <ActivityIndicator color={C.acid} />
            <Text style={T.small}>Leyendo el informe con IA…</Text>
          </View>
        ) : (
          <View style={{ gap: 8 }}>
            <Text style={T.small}>
              Sube el PDF de la bioimpedancia (o una foto del informe). La IA saca peso, grasa, músculo, agua, grasa visceral y
              metabolismo; tú revisas y guardas.
            </Text>
            <Btn label="Subir informe de Smart Fit" onPress={() => void pickReport()} />
          </View>
        )}
      </Panel>

      {last ? (
        <Panel accent={C.acid}>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', rowGap: 14 }}>
            <View style={{ width: '50%' }}>
              <Stat
                label="Peso"
                value={`${fmt(last.weight_kg)} kg`}
                color={C.acid}
                sub={
                  first && first !== last && first.weight_kg && last.weight_kg
                    ? `${(last.weight_kg - first.weight_kg > 0 ? '+' : '') + fmt(last.weight_kg - first.weight_kg)} kg desde ${shortDate(first.measured_at)}`
                    : shortDate(last.measured_at)
                }
              />
            </View>
            {lastFatPct != null ? (
              <View style={{ width: '50%' }}>
                <Stat label="Grasa" value={`${fmt(lastFatPct)}%`} color={C.hot} sub={fatKg ? `${fmt(fatKg)} kg` : undefined} />
              </View>
            ) : null}
            {last.muscle_kg != null ? (
              <View style={{ width: '50%' }}>
                <Stat label="Músculo esquelético" value={`${fmt(last.muscle_kg)} kg`} color={C.cyan} />
              </View>
            ) : null}
            {bmi ? (
              <View style={{ width: '50%' }}>
                <Stat label="IMC" value={fmt(last.bmi ?? bmi)} sub="Altura 182 cm" />
              </View>
            ) : null}
            {last.water_l != null ? (
              <View style={{ width: '50%' }}>
                <Stat label="Agua" value={`${fmt(last.water_l)} L`} color={C.cyan} />
              </View>
            ) : null}
            {last.visceral_fat != null ? (
              <View style={{ width: '50%' }}>
                <Stat label="Grasa visceral" value={fmt(last.visceral_fat)} color={C.magenta} />
              </View>
            ) : null}
            {last.bmr_kcal != null ? (
              <View style={{ width: '50%' }}>
                <Stat label="Metabolismo basal" value={`${last.bmr_kcal} kcal`} />
              </View>
            ) : null}
            {last.metabolic_age != null ? (
              <View style={{ width: '50%' }}>
                <Stat label="Edad metabólica" value={`${last.metabolic_age} años`} />
              </View>
            ) : null}
          </View>
          {last.notes ? <Text style={[T.small, { fontSize: 11, marginTop: 10 }]}>{last.notes}</Text> : null}
        </Panel>
      ) : null}

      {list.length > 1 ? (
        <>
          <SectionLabel>Peso</SectionLabel>
          <Panel accent={C.acid}>
            <MiniChart points={series(list, (b) => b.weight_kg)} color={C.acid} unit="kg" />
          </Panel>
          <SectionLabel>Grasa y músculo</SectionLabel>
          <Panel accent={C.hot}>
            <Text style={[T.label, { color: C.hot }]}>Grasa %</Text>
            <MiniChart points={series(list, fatPctOf)} color={C.hot} unit="%" />
            <Text style={[T.label, { color: C.cyan, marginTop: 16 }]}>Músculo kg</Text>
            <MiniChart points={series(list, (b) => b.muscle_kg)} color={C.cyan} unit="kg" />
          </Panel>
        </>
      ) : null}

      <SectionLabel>Medida a mano</SectionLabel>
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
    </Screen>
  );
}
