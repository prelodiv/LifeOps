import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useEffect, useState } from 'react';
import { Alert, Text, View } from 'react-native';

import { deleteExerciseRoutine, getExerciseRoutine, saveExerciseRoutine } from '@/db/repo';
import { weekdayShort } from '@/domain/schedule';
import { Btn, Chip, Field, Screen } from '@/ui/components';
import { C, T } from '@/ui/theme';

const WEEK_ORDER = [1, 2, 3, 4, 5, 6, 0];

export default function RutinaEjercicioScreen() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const editingId = id ? Number(id) : null;
  const db = useSQLiteContext();

  const [name, setName] = useState('');
  const [weekday, setWeekday] = useState<number | null>(null);
  const [content, setContent] = useState('');

  useEffect(() => {
    if (editingId == null) return;
    void getExerciseRoutine(db, editingId).then((r) => {
      if (!r) return;
      setName(r.name);
      setWeekday(r.weekday);
      setContent(r.content);
    });
  }, [db, editingId]);

  const save = async () => {
    if (!name.trim()) return Alert.alert('Falta el nombre', 'Ej: Pierna, Pecho y tríceps, Full body');
    await saveExerciseRoutine(db, editingId, { name: name.trim(), weekday, content: content.trim() });
    router.back();
  };

  const remove = () =>
    Alert.alert('Borrar rutina', `¿Borrar "${name}"?`, [
      { text: 'Cancelar', style: 'cancel' },
      {
        text: 'Borrar',
        style: 'destructive',
        onPress: async () => {
          if (editingId == null) return;
          await deleteExerciseRoutine(db, editingId);
          router.back();
        },
      },
    ]);

  return (
    <Screen>
      <Stack.Screen options={{ title: editingId ? 'Editar rutina' : 'Nueva rutina' }} />
      <Field label="Nombre" value={name} onChangeText={setName} placeholder="Pierna" />
      <View style={{ gap: 6 }}>
        <Text style={T.label}>Día</Text>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          <Chip label="Cualquiera" selected={weekday == null} onPress={() => setWeekday(null)} color={C.violet} />
          {WEEK_ORDER.map((d) => (
            <Chip key={d} label={weekdayShort(d)} selected={weekday === d} onPress={() => setWeekday(d)} color={C.violet} />
          ))}
        </View>
      </View>
      <Field
        label="Ejercicios"
        value={content}
        onChangeText={setContent}
        multiline
        placeholder={'Sentadilla 4x10\nPrensa 4x12\nExtensión de cuádriceps 3x15'}
        style={{ minHeight: 180, textAlignVertical: 'top', backgroundColor: C.panelHi, color: C.text, borderWidth: 1, borderColor: C.line, padding: 14, fontSize: 16 }}
        hint="Un ejercicio por línea."
      />
      <Btn label="Guardar" onPress={save} />
      {editingId != null ? <Btn label="Borrar rutina" variant="danger" onPress={remove} /> : null}
    </Screen>
  );
}
