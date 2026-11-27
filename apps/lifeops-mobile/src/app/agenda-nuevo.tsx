import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useEffect, useState } from 'react';
import { Alert, Text, View } from 'react-native';

import { addEvent, addRoutineBlock, deleteEvent, getEvent, updateEvent, type EventInput } from '@/db/repo';
import { ACTIVITY_LABEL } from '@/db/types';
import { weekdayShort } from '@/domain/schedule';
import { syncReminders } from '@/notifications/reminders';
import { Btn, Chip, Field, Screen } from '@/ui/components';
import { C, T } from '@/ui/theme';

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
// Lunes primero, como se piensa una semana de rutina.
const WEEK_ORDER = [1, 2, 3, 4, 5, 6, 0];

/** Acepta "6", "630", "6:30", "18:00" y devuelve "HH:MM". */
function normalizeTime(text: string): string | null {
  const t = text.trim();
  if (!t) return null;
  const digits = t.replace(/[^\d]/g, '');
  let hh: string;
  let mm: string;
  if (t.includes(':')) [hh, mm] = t.split(':');
  else if (digits.length <= 2) [hh, mm] = [digits, '00'];
  else [hh, mm] = [digits.slice(0, -2), digits.slice(-2)];
  const out = `${hh.padStart(2, '0')}:${(mm ?? '00').padStart(2, '0')}`;
  return TIME.test(out) ? out : null;
}

export default function AgendaNuevoScreen() {
  const params = useLocalSearchParams<{ date?: string; weekday?: string; id?: string; mode?: 'routine' | 'event' }>();
  const editingId = params.id ? Number(params.id) : null;
  const db = useSQLiteContext();

  const [mode, setMode] = useState<'routine' | 'event'>(editingId ? 'event' : (params.mode ?? 'event'));
  const [title, setTitle] = useState('');
  const [weekdays, setWeekdays] = useState<number[]>(params.weekday ? [Number(params.weekday)] : []);
  const [start, setStart] = useState('');
  const [end, setEnd] = useState('');
  const [date, setDate] = useState(params.date ?? '');
  const [activity, setActivity] = useState<string | null>(null);
  const [remind, setRemind] = useState(true);
  const [notes, setNotes] = useState('');

  useEffect(() => {
    if (editingId == null) return;
    void getEvent(db, editingId).then((e) => {
      if (!e) return;
      setTitle(e.title);
      setDate(e.date);
      setStart(e.time ?? '');
      setEnd(e.end_time ?? '');
      setActivity(e.activity);
      setRemind(e.remind === 1);
      setNotes(e.notes ?? '');
    });
  }, [db, editingId]);

  const toggleDay = (d: number) => setWeekdays((prev) => (prev.includes(d) ? prev.filter((x) => x !== d) : [...prev, d]));

  const save = async () => {
    if (!title.trim()) return Alert.alert('Falta el título', 'Ej: Gym, Estudiar Java, Trabajo');
    const startTime = normalizeTime(start);
    const endTime = end ? normalizeTime(end) : null;
    if (start && !startTime) return Alert.alert('Hora inválida', 'Usa formato 6:30 o 18:00');
    if (end && !endTime) return Alert.alert('Hora final inválida', 'Usa formato 18:30');

    try {
      if (mode === 'routine') {
        if (weekdays.length === 0) return Alert.alert('Elige los días', '¿Qué días se repite?');
        if (!startTime) return Alert.alert('Falta la hora', 'Un bloque de rutina necesita hora de inicio.');
        await addRoutineBlock(db, { title: title.trim(), weekdays, startTime, endTime, category: null });
      } else {
        if (!DATE.test(date)) return Alert.alert('Fecha inválida', 'Usa formato 2026-12-10');
        const input: EventInput = {
          title: title.trim(),
          date,
          time: startTime,
          endTime,
          activity,
          remind,
          notes: notes.trim() || null,
        };
        if (editingId == null) await addEvent(db, input);
        else await updateEvent(db, editingId, input);
        await syncReminders(db);
      }
      router.back();
    } catch (e) {
      Alert.alert('No se pudo guardar', e instanceof Error ? e.message : String(e));
    }
  };

  const remove = () =>
    Alert.alert('Borrar evento', `¿Borrar "${title}"?`, [
      { text: 'Cancelar', style: 'cancel' },
      {
        text: 'Borrar',
        style: 'destructive',
        onPress: async () => {
          if (editingId == null) return;
          await deleteEvent(db, editingId);
          await syncReminders(db);
          router.back();
        },
      },
    ]);

  return (
    <Screen>
      <Stack.Screen options={{ title: editingId ? 'Editar evento' : 'Agenda' }} />

      {editingId == null ? (
        <View style={{ flexDirection: 'row', gap: 8 }}>
          <Chip label="Evento de un día" selected={mode === 'event'} onPress={() => setMode('event')} color={C.cyan} />
          <Chip label="Rutina semanal" selected={mode === 'routine'} onPress={() => setMode('routine')} color={C.violet} />
        </View>
      ) : null}

      <Field label="Título" value={title} onChangeText={setTitle} placeholder={mode === 'routine' ? 'Gym' : 'Salir al trabajo'} />

      {mode === 'routine' ? (
        <View style={{ gap: 6 }}>
          <Text style={T.label}>Días</Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            {WEEK_ORDER.map((d) => (
              <Chip key={d} label={weekdayShort(d)} selected={weekdays.includes(d)} onPress={() => toggleDay(d)} color={C.violet} />
            ))}
          </View>
        </View>
      ) : (
        <Field label="Fecha" value={date} onChangeText={setDate} placeholder="2026-12-10" />
      )}

      <View style={{ flexDirection: 'row', gap: 12 }}>
        <View style={{ flex: 1 }}>
          <Field label="Empieza" value={start} onChangeText={setStart} placeholder="6:30" keyboardType="numbers-and-punctuation" />
        </View>
        <View style={{ flex: 1 }}>
          <Field label="Termina (opcional)" value={end} onChangeText={setEnd} placeholder="8:00" keyboardType="numbers-and-punctuation" />
        </View>
      </View>

      {mode === 'event' ? (
        <>
          <View style={{ gap: 6 }}>
            <Text style={T.label}>Medir tiempo (opcional)</Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
              <Chip label="No medir" selected={activity == null} onPress={() => setActivity(null)} color={C.violet} />
              {Object.entries(ACTIVITY_LABEL).map(([key, label]) => (
                <Chip key={key} label={label} selected={activity === key} onPress={() => setActivity(key)} color={C.violet} />
              ))}
            </View>
          </View>
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <Chip label="Recordarme" selected={remind} onPress={() => setRemind(true)} />
            <Chip label="Sin recordatorio" selected={!remind} onPress={() => setRemind(false)} />
          </View>
          <Field label="Notas" value={notes} onChangeText={setNotes} placeholder="Llevar la ropa del gym" multiline />
        </>
      ) : null}

      <Btn label="Guardar" onPress={save} />
      {editingId != null ? <Btn label="Borrar evento" variant="danger" onPress={remove} /> : null}
    </Screen>
  );
}
