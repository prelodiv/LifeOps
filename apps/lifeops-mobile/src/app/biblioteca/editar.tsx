import Ionicons from '@expo/vector-icons/Ionicons';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useEffect, useState } from 'react';
import { Alert, Pressable, Text, View } from 'react-native';

import { getLibraryItem, saveLibraryItem, toDateKey } from '@/db/repo';
import { Btn, Chip, Field, Screen } from '@/ui/components';
import { Cover, KIND_META } from '@/ui/cover';
import { persistPhoto, pickImage } from '@/ui/photos';
import { C, SKEW, T } from '@/ui/theme';

const STATUSES = [
  { value: 'terminado', label: 'Terminado' },
  { value: 'en_curso', label: 'En curso' },
  { value: 'pendiente', label: 'Pendiente' },
  { value: 'abandonado', label: 'Abandonado' },
];

export default function LibraryEditScreen() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const editingId = id ? Number(id) : null;
  const db = useSQLiteContext();

  const [kind, setKind] = useState('pelicula');
  const [title, setTitle] = useState('');
  const [status, setStatus] = useState('terminado');
  const [rating, setRating] = useState<number | null>(null);
  const [opinion, setOpinion] = useState('');
  const [cover, setCover] = useState<string | null>(null);
  const [coverIsNew, setCoverIsNew] = useState(false);
  const [finishedOn, setFinishedOn] = useState(toDateKey(new Date()));

  useEffect(() => {
    if (editingId == null) return;
    void getLibraryItem(db, editingId).then((i) => {
      if (!i) return;
      setKind(i.kind);
      setTitle(i.title);
      setStatus(i.status);
      setRating(i.rating);
      setOpinion(i.opinion ?? '');
      setCover(i.cover_uri);
      setFinishedOn(i.finished_on ?? '');
    });
  }, [db, editingId]);

  const pick = async (source: 'camera' | 'library') => {
    const uri = await pickImage(source, [2, 3]);
    if (uri) {
      setCover(uri);
      setCoverIsNew(true);
    }
  };

  const save = async () => {
    if (!title.trim()) return Alert.alert('Falta el título', 'Ej: Dune: Parte Dos');
    if (finishedOn && !/^\d{4}-\d{2}-\d{2}$/.test(finishedOn)) return Alert.alert('Fecha inválida', 'Usa formato 2026-11-26');
    try {
      const savedId = await saveLibraryItem(db, editingId, {
        kind,
        title: title.trim(),
        status,
        rating,
        opinion: opinion.trim() || null,
        coverUri: cover && coverIsNew ? persistPhoto(cover, 'portadas') : cover,
        finishedOn: status === 'terminado' && finishedOn ? finishedOn : null,
      });
      if (editingId == null) router.replace({ pathname: '/biblioteca/[id]', params: { id: String(savedId) } });
      else router.back();
    } catch (e) {
      Alert.alert('No se pudo guardar', e instanceof Error ? e.message : String(e));
    }
  };

  return (
    <Screen>
      <Stack.Screen options={{ title: editingId ? 'Editar' : 'Nueva obra' }} />

      <View style={{ flexDirection: 'row', gap: 16, alignItems: 'center' }}>
        <Pressable onPress={() => pick('library')}>
          <Cover item={{ title: title || 'Título', kind, cover_uri: cover, rating, status }} width={110} />
        </Pressable>
        <View style={{ flex: 1, gap: 10 }}>
          <Text style={T.small}>Portada: foto del póster, el libro o una captura.</Text>
          <Btn label="Galería" variant="ghost" icon={<Ionicons name="images-outline" size={16} color={C.text} />} onPress={() => pick('library')} />
          <Btn label="Cámara" variant="ghost" icon={<Ionicons name="camera-outline" size={16} color={C.text} />} onPress={() => pick('camera')} />
        </View>
      </View>

      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        {Object.entries(KIND_META).map(([k, m]) => (
          <Chip key={k} label={m.label} selected={kind === k} onPress={() => setKind(k)} color={m.color} />
        ))}
      </View>

      <Field label="Título" value={title} onChangeText={setTitle} placeholder="Dune: Parte Dos" />

      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        {STATUSES.map((st) => (
          <Chip key={st.value} label={st.label} selected={status === st.value} onPress={() => setStatus(st.value)} color={C.violet} />
        ))}
      </View>

      <View style={{ gap: 6 }}>
        <Text style={T.label}>Calificación {rating != null ? `· ${rating}/10` : ''}</Text>
        <View style={{ flexDirection: 'row', gap: 4 }}>
          {Array.from({ length: 10 }, (_, i) => (
            <Pressable key={i} onPress={() => setRating(rating === i + 1 ? null : i + 1)} style={{ flex: 1 }} hitSlop={4}>
              <View
                style={{
                  height: 28,
                  transform: [{ skewX: SKEW }],
                  backgroundColor: rating != null && i < rating ? (KIND_META[kind]?.color ?? C.acid) : C.panelHi,
                  alignItems: 'center',
                  justifyContent: 'center',
                }}>
                <Text style={{ color: rating != null && i < rating ? '#05050E' : C.faint, fontWeight: '900', fontSize: 11 }}>{i + 1}</Text>
              </View>
            </Pressable>
          ))}
        </View>
      </View>

      {status === 'terminado' ? <Field label="Terminado el" value={finishedOn} onChangeText={setFinishedOn} placeholder="2026-11-26" /> : null}

      <Field
        label="Mi reseña"
        value={opinion}
        onChangeText={setOpinion}
        multiline
        placeholder="Qué me gustó, qué no, a quién se la recomendaría…"
        style={{ minHeight: 160, textAlignVertical: 'top', backgroundColor: C.panelHi, color: C.text, borderWidth: 1, borderColor: C.line, padding: 14, fontSize: 16 }}
      />

      <Btn label="Guardar en la biblioteca" onPress={save} />
    </Screen>
  );
}
