import Ionicons from '@expo/vector-icons/Ionicons';
import { Directory, File, Paths } from 'expo-file-system';
import * as ImagePicker from 'expo-image-picker';
import { router, useLocalSearchParams } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useState } from 'react';
import { Alert, Image, Pressable, Text, View } from 'react-native';

import { addSpend, getSpentUsd, modelFor } from '@/ai/models';
import { AiError, DEFAULT_BUDGET_USD, estimateMealFromPhoto } from '@/ai/openai';
import { addMeal, getExerciseKcalForDate, getKcalForDate, getKcalGoal, getSetting, nowLocalIso, toDateKey } from '@/db/repo';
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
    if (!photoB64) return Alert.alert('Sin foto', 'Toma la foto primero.');
    setEstimating(true);
    try {
      const budget = Number(await getSetting(db, 'ai_budget_usd', String(DEFAULT_BUDGET_USD))) || DEFAULT_BUDGET_USD;
      if ((await getSpentUsd(db)) >= budget) throw new AiError(`Llegaste al tope de US$${budget}.`);
      const model = await modelFor(db, 'vision');
      const { result, usage } = await estimateMealFromPhoto(model, photoB64, description);
      await addSpend(db, model, usage);
      if (!result) return Alert.alert('No pude estimar', 'Escribe qué es y usa las sugerencias.');
      if (!description.trim()) setDescription(result.descripcion);
      setCalories(String(result.calorias));
    } catch (e) {
      Alert.alert('No se pudo estimar', e instanceof Error ? e.message : String(e));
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

      {photoB64 ? (
        <Btn label={estimating ? 'Estimando…' : 'Estimar calorías con IA (foto)'} variant="ghost" onPress={estimate} />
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
