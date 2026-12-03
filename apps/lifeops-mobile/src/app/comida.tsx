import Ionicons from '@expo/vector-icons/Ionicons';
import { Directory, File, Paths } from 'expo-file-system';
import * as ImagePicker from 'expo-image-picker';
import { router, useLocalSearchParams } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useState } from 'react';
import { Alert, Image, Pressable, Text, View } from 'react-native';

import { addSpend, getSpentUsd, modelFor } from '@/ai/models';
import { AiError, DEFAULT_BUDGET_USD, estimateMeal, type MealEstimate } from '@/ai/openai';
import { countAction } from '@/ai/feedback-cadence';
import { endTrace, rateTrace, recordModelCall, startTrace } from '@/ai/telemetry';
import { addMeal, getExerciseKcalForDate, getKcalForDate, getKcalGoal, getSetting, nowLocalIso, setSetting, toDateKey } from '@/db/repo';
import { findFoods } from '@/domain/foods';
import { parseCopInput } from '@/domain/money';
import { Btn, Chip, Field, Screen } from '@/ui/components';
import { C, T } from '@/ui/theme';

const TYPES = [
  { value: 'desayuno', label: 'Desayuno' },
  { value: 'almuerzo', label: 'Almuerzo' },
  { value: 'cena', label: 'Cena' },
  { value: 'snack', label: 'Mecato' },
];

function guessType(hour: number): string {
  if (hour < 10) return 'desayuno';
  if (hour < 15) return 'almuerzo';
  if (hour >= 18) return 'cena';
  return 'snack';
}

/** Copia la foto a la carpeta privada de la app para que no se pierda si se borra de la galería. */
function persistPhoto(uri: string): string {
  const dir = new Directory(Paths.document, 'comidas');
  dir.create({ idempotent: true, intermediates: true });
  const target = new File(dir, `comida-${Date.now()}.jpg`);
  new File(uri).copySync(target);
  return target.uri;
}

export default function ComidaScreen() {
  const params = useLocalSearchParams<{ date?: string }>();
  const db = useSQLiteContext();
  const now = new Date();

  const [photo, setPhoto] = useState<string | null>(null);
  const [photoB64, setPhotoB64] = useState<string | null>(null);
  const [estimating, setEstimating] = useState(false);
  const [added, setAdded] = useState<string[]>([]);
  const [type, setType] = useState(guessType(now.getHours()));
  const [description, setDescription] = useState('');
  const [calories, setCalories] = useState('');
  const [context, setContext] = useState('');
  const [estimateInfo, setEstimateInfo] = useState<MealEstimate | null>(null);

  const pick = async (source: 'camera' | 'library') => {
    try {
      if (source === 'camera') {
        const perm = await ImagePicker.requestCameraPermissionsAsync();
        if (!perm.granted) return Alert.alert('Sin cámara', 'Dale permiso de cámara a LiveOps en Ajustes.');
      }
      const options: ImagePicker.ImagePickerOptions = { mediaTypes: ['images'], quality: 0.4, allowsEditing: true, aspect: [1, 1], base64: true };
      const result = source === 'camera' ? await ImagePicker.launchCameraAsync(options) : await ImagePicker.launchImageLibraryAsync(options);
      if (!result.canceled) {
        setPhoto(result.assets[0].uri);
        setPhotoB64(result.assets[0].base64 ?? null);
      }
    } catch (e) {
      Alert.alert('No se pudo abrir', e instanceof Error ? e.message : String(e));
    }
  };

  const suggestions = findFoods(description);

  /** Suma una porción de la tabla local (gratis, sin IA). */
  const addFood = (name: string, kcal: number) => {
    setCalories(String((parseCopInput(calories) ?? 0) + kcal));
    setAdded((prev) => [...prev, name]);
  };

  const estimate = async () => {
    if (!photoB64 && !description.trim() && !context.trim())
      return Alert.alert('Falta algo', 'Toma una foto o escribe qué comiste para que la IA calcule.');
    setEstimating(true);
    const trace = await startTrace(db, 'comida', [description, context].filter((x) => x.trim()).join(' · ') || (photoB64 ? '(solo foto)' : null), photoB64 ? 'foto' : 'texto');
    const t0 = Date.now();
    let usedModel = 'vision';
    try {
      const budget = Number(await getSetting(db, 'ai_budget_usd', String(DEFAULT_BUDGET_USD))) || DEFAULT_BUDGET_USD;
      if ((await getSpentUsd(db)) >= budget) throw new AiError(`Llegaste al tope de US$${budget}.`);
      const model = await modelFor(db, 'vision');
      usedModel = model;
      const typeLabel = TYPES.find((t) => t.value === type)?.label ?? null;
      const { result, usage } = await estimateMeal(model, { photoB64, description, context, mealType: typeLabel });
      await addSpend(db, model, usage);
      await recordModelCall(db, trace, { step: 0, model, usage, latencyMs: Date.now() - t0, ok: true });
      await endTrace(db, trace, result ? 'ok' : 'error', {
        finalText: result ? `${result.descripcion} · ${result.calorias} kcal (${result.confianza})` : null,
        error: result ? null : 'Respuesta sin estimación',
      });
      if (!result) return Alert.alert('No pude estimar', 'Escribe qué es y usa las sugerencias.');
      if (!description.trim()) setDescription(result.descripcion);
      setCalories(String(result.calorias));
      setEstimateInfo(result);
      const kind = await countAction(db);
      if (kind === 'quick' && trace != null) {
        Alert.alert('⚡ ¿Cómo lo hice?', `${result.descripcion} · ${result.calorias} kcal`, [
          { text: 'Ahora no', style: 'cancel' },
          { text: 'Power down', onPress: () => void rateTrace(db, trace, -1) },
          { text: 'Power up', onPress: () => void rateTrace(db, trace, 1) },
        ]);
      } else if (kind === 'review') {
        await setSetting(db, 'saiky_review_pending', '1');
      }
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      await recordModelCall(db, trace, { step: 0, model: usedModel, latencyMs: Date.now() - t0, ok: false, error: msg });
      await endTrace(db, trace, 'error', { error: msg });
      Alert.alert('No se pudo estimar', msg);
    } finally {
      setEstimating(false);
    }
  };

  const save = async () => {
    if (!photo && !description.trim()) return Alert.alert('Falta algo', 'Toma una foto o escribe qué comiste.');
    try {
      const date = params.date ?? toDateKey(now);
      const time = nowLocalIso().slice(11);
      await addMeal(db, {
        eatenAt: `${date} ${time}`,
        mealType: type,
        description: description.trim() || null,
        calories: parseCopInput(calories),
        photoUri: photo ? persistPhoto(photo) : null,
      });
      const [total, { goal: base }, shield] = await Promise.all([getKcalForDate(db, date), getKcalGoal(db), getExerciseKcalForDate(db, date)]);
      const goal = base + shield; // el ejercicio del día amplía la meta
      if (total > goal) {
        Alert.alert('Te pasaste de calorías', `Hoy vas en ${total.toLocaleString('es-CO')} kcal y tu meta es ${goal.toLocaleString('es-CO')}.`, [
          { text: 'Entendido', onPress: () => router.back() },
        ]);
      } else if (total > goal * 0.85) {
        Alert.alert('Cerca de la meta', `Vas en ${total.toLocaleString('es-CO')} de ${goal.toLocaleString('es-CO')} kcal. Te quedan ${(goal - total).toLocaleString('es-CO')}.`, [
          { text: 'Ok', onPress: () => router.back() },
        ]);
      } else {
        router.back();
      }
    } catch (e) {
      Alert.alert('No se pudo guardar', e instanceof Error ? e.message : String(e));
    }
  };

  return (
    <Screen>
      {photo ? (
        <Pressable onPress={() => pick('camera')}>
          <Image source={{ uri: photo }} style={{ width: '100%', aspectRatio: 1 }} />
        </Pressable>
      ) : (
        <View style={{ flexDirection: 'row', gap: 10 }}>
          <Pressable onPress={() => pick('camera')} style={{ flex: 1 }}>
            <View style={{ aspectRatio: 1, backgroundColor: C.panel, borderWidth: 2, borderColor: C.acid, alignItems: 'center', justifyContent: 'center', gap: 8 }}>
              <Ionicons name="camera" size={40} color={C.acid} />
              <Text style={[T.label, { color: C.acid }]}>Tomar foto</Text>
            </View>
          </Pressable>
          <Pressable onPress={() => pick('library')} style={{ flex: 1 }}>
            <View style={{ aspectRatio: 1, backgroundColor: C.panel, borderWidth: 1, borderColor: C.line, alignItems: 'center', justifyContent: 'center', gap: 8 }}>
              <Ionicons name="images-outline" size={36} color={C.dim} />
              <Text style={T.label}>Galería</Text>
            </View>
          </Pressable>
        </View>
      )}

      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        {TYPES.map((t) => (
          <Chip key={t.value} label={t.label} selected={type === t.value} onPress={() => setType(t.value)} color={C.hot} />
        ))}
      </View>

      <Field label="¿Qué comiste?" value={description} onChangeText={setDescription} placeholder="Arroz, pollo, ensalada" />
      {suggestions.length > 0 ? (
        <View style={{ gap: 6 }}>
          <Text style={[T.label, { fontSize: 10 }]}>Toca para sumar (tabla local, gratis)</Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            {suggestions.map((f) => (
              <Pressable key={f.name} onPress={() => addFood(f.name, f.kcal)}>
                <View style={{ borderWidth: 1, borderColor: C.line, backgroundColor: C.panel, paddingHorizontal: 10, paddingVertical: 6 }}>
                  <Text style={[T.small, { color: C.text, fontSize: 12 }]}>
                    {f.name} · {f.portion} · <Text style={{ color: C.acid, fontWeight: '900' }}>{f.kcal}</Text>
                  </Text>
                </View>
              </Pressable>
            ))}
          </View>
          {added.length > 0 ? <Text style={[T.small, { fontSize: 11 }]}>Sumado: {added.join(' + ')}</Text> : null}
        </View>
      ) : null}

      <Field
        label="Contexto para la IA (opcional)"
        value={context}
        onChangeText={setContext}
        multiline
        placeholder="Me comí la mitad · sin arroz · frito en bastante aceite · con una Coca-Cola"
        hint="Lo que escribas aquí manda sobre lo que se ve en la foto."
        style={{ minHeight: 70, textAlignVertical: 'top', backgroundColor: C.panelHi, color: C.text, borderWidth: 1, borderColor: C.line, padding: 12, fontSize: 15 }}
      />
      <Btn
        label={estimating ? 'Estimando…' : photoB64 ? 'Calcular calorías con IA (foto + contexto)' : 'Calcular calorías con IA (texto)'}
        variant="ghost"
        onPress={estimating ? () => {} : estimate}
      />
      {estimateInfo ? (
        <View style={{ borderWidth: 1, borderColor: C.line, backgroundColor: C.panel, padding: 12, gap: 4 }}>
          <Text style={[T.label, { color: C.acid }]}>Desglose de la IA · confianza {estimateInfo.confianza}</Text>
          {estimateInfo.items.map((it, i) => (
            <View key={i} style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 8 }}>
              <Text style={[T.small, { color: C.text, flex: 1 }]}>
                {it.nombre} · {it.porcion}
              </Text>
              <Text style={[T.small, { color: C.acid, fontWeight: '900' }]}>{it.kcal}</Text>
            </View>
          ))}
          {estimateInfo.supuestos ? <Text style={[T.small, { fontSize: 11, marginTop: 4 }]}>Supuse: {estimateInfo.supuestos}</Text> : null}
        </View>
      ) : null}

      <Field
        label="Calorías aproximadas"
        value={calories}
        onChangeText={setCalories}
        keyboardType="number-pad"
        placeholder="650"
        hint="Un estimado está bien. Usa las sugerencias o la IA con la foto."
      />
      <Btn label="Guardar" onPress={save} />
    </Screen>
  );
}
