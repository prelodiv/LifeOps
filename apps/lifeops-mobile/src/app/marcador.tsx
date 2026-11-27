import Ionicons from '@expo/vector-icons/Ionicons';
import { router, useLocalSearchParams } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useEffect, useState } from 'react';
import { Alert, Pressable, StyleSheet, Text, View } from 'react-native';

import { deleteMarker, getMarker, labelMarker, moveMarker, toLocalIso } from '@/db/repo';
import { MARKER_KINDS, MEAL_MARKERS, type MarkerKind } from '@/domain/markers';
import { parseLocal } from '@/domain/time';
import { Btn, Field, Screen, SectionLabel } from '@/ui/components';
import { C, glow, SKEW, T, UNSKEW } from '@/ui/theme';

const pad = (n: number) => String(n).padStart(2, '0');

/** "8:10", "08:10" o "810" → "08:10". null si no es una hora válida. */
function normalizeHour(v: string): string | null {
  const m = v.trim().match(/^(\d{1,2})[:.h]?(\d{2})$/);
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  return h <= 23 && min <= 59 ? `${pad(h)}:${pad(min)}` : null;
}

export default function MarcadorScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const markerId = Number(id);
  const db = useSQLiteContext();
  const [at, setAt] = useState<string | null>(null);
  const [kind, setKind] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const [hourText, setHourText] = useState('');

  useEffect(() => {
    void getMarker(db, markerId).then((m) => {
      if (!m) return;
      setAt(m.at);
      setHourText(m.at.slice(11, 16));
      if (m.kind !== 'pendiente') setKind(m.kind);
      setNote(m.note ?? '');
    });
  }, [db, markerId]);

  const shift = async (minutes: number) => {
    if (!at) return;
    const d = parseLocal(at);
    d.setMinutes(d.getMinutes() + minutes);
    const next = toLocalIso(d);
    await moveMarker(db, markerId, next);
    setAt(next);
    setHourText(next.slice(11, 16));
  };

  const save = async (chosen = kind) => {
    if (!chosen) return Alert.alert('¿Qué fue?', 'Elige una opción o escribe en "Otro".');
    if (chosen === 'otro' && !note.trim()) return Alert.alert('Escribe qué fue', 'Ej: Salí a cine, Empecé a estudiar');
    // Hora escrita a mano: permite marcar después ("salí a las 8:10") sin tocar -5 muchas veces.
    const hour = normalizeHour(hourText);
    if (!hour) return Alert.alert('Hora no válida', 'Escríbela como 08:10 (24 horas).');
    if (at && hour !== at.slice(11, 16)) await moveMarker(db, markerId, `${at.slice(0, 10)} ${hour}:00`);
    await labelMarker(db, markerId, chosen, note.trim() || null);
    router.back();
  };

  const remove = async () => {
    await deleteMarker(db, markerId);
    router.back();
  };

  const time = at ? parseLocal(at) : null;

  const Option = ({ k }: { k: MarkerKind }) => {
    const selected = kind === k.key;
    return (
      <Pressable onPress={() => setKind(k.key)} style={{ width: '48%' }}>
        <View style={[s.option, selected && s.optionOn]}>
          <View style={{ transform: [{ skewX: UNSKEW }], flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <Ionicons name={k.icon} size={18} color={selected ? C.acidInk : C.acid} />
            <Text style={[s.optionText, selected && { color: C.acidInk }]} numberOfLines={1}>
              {k.label}
            </Text>
          </View>
        </View>
      </Pressable>
    );
  };

  return (
    <Screen>
      <View style={{ alignItems: 'center', gap: 4 }}>
        <Text style={[T.label, { color: C.acid }]}>Marcado</Text>
        <Text style={s.time}>{time ? `${pad(time.getHours())}:${pad(time.getMinutes())}` : '--:--'}</Text>
        <View style={{ flexDirection: 'row', gap: 10 }}>
          {[-15, -5, 5].map((m) => (
            <Pressable key={m} onPress={() => shift(m)} hitSlop={6}>
              <View style={s.shift}>
                <Text style={[T.label, { color: C.text }]}>{m > 0 ? `+${m}` : m} min</Text>
              </View>
            </Pressable>
          ))}
        </View>
      </View>

      <Field
        label="Hora exacta (si fue antes, escríbela)"
        value={hourText}
        onChangeText={setHourText}
        placeholder="08:10"
        keyboardType="numbers-and-punctuation"
        maxLength={5}
      />

      <SectionLabel>¿Qué fue?</SectionLabel>
      <View style={s.grid}>
        {MARKER_KINDS.map((k) => (
          <Option key={k.key} k={k} />
        ))}
      </View>

      <SectionLabel>Comida</SectionLabel>
      <View style={s.grid}>
        {MEAL_MARKERS.map((k) => (
          <Option key={k.key} k={k} />
        ))}
      </View>

      <Pressable onPress={() => setKind('otro')}>
        <View style={[s.option, kind === 'otro' && s.optionOn, { alignSelf: 'flex-start' }]}>
          <Text style={[s.optionText, { transform: [{ skewX: UNSKEW }] }, kind === 'otro' && { color: C.acidInk }]}>Otro</Text>
        </View>
      </Pressable>
      <Field
        label={kind?.startsWith('comida') ? 'Qué comiste (opcional)' : kind === 'otro' ? 'Qué fue' : 'Nota (opcional)'}
        value={note}
        onChangeText={setNote}
        placeholder={kind?.startsWith('comida') ? 'Arroz con pollo' : 'Empecé a estudiar'}
      />

      <Btn label="Guardar" onPress={() => save()} />
      <View style={{ flexDirection: 'row', gap: 10 }}>
        <Btn label="Etiquetar después" variant="ghost" style={{ flex: 1 }} onPress={() => router.back()} />
        <Btn label="Borrar" variant="ghost" style={{ flex: 1 }} onPress={remove} />
      </View>
    </Screen>
  );
}

const s = StyleSheet.create({
  time: { fontSize: 72, fontWeight: '900', fontStyle: 'italic', color: C.text, textShadowColor: C.acid, textShadowRadius: 24 },
  shift: { borderWidth: 1, borderColor: C.line, paddingHorizontal: 12, paddingVertical: 6, transform: [{ skewX: SKEW }] },
  grid: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', rowGap: 10 },
  option: {
    borderWidth: 1.5,
    borderColor: C.line,
    backgroundColor: C.panel,
    paddingVertical: 13,
    paddingHorizontal: 12,
    transform: [{ skewX: SKEW }],
  },
  optionOn: { backgroundColor: C.acid, borderColor: C.acid, boxShadow: glow(C.acid, 16) },
  optionText: { color: C.text, fontWeight: '800', fontSize: 14, flexShrink: 1 },
});
