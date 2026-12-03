import Ionicons from '@expo/vector-icons/Ionicons';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Image, Pressable, ScrollView, Text, View } from 'react-native';

import { getCollections, getLibraryItem, saveLibraryItem, toDateKey } from '@/db/repo';
import { Btn, Chip, Field, Screen } from '@/ui/components';
import { Cover, formatRating, KIND_META } from '@/ui/cover';
import { persistPhoto, pickImage } from '@/ui/photos';
import { downloadPoster, posterSource, searchPosters, type PosterOption } from '@/ui/posters';
import { C, SKEW, T } from '@/ui/theme';

const STATUSES = [
  { value: 'terminado', label: 'Terminado' },
  { value: 'en_curso', label: 'En curso' },
  { value: 'pendiente', label: 'Pendiente' },
  { value: 'abandonado', label: 'Abandonado' },
];

export default function LibraryEditScreen() {
  const { id, collection: presetCollection } = useLocalSearchParams<{ id?: string; collection?: string }>();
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
  const [collection, setCollection] = useState(presetCollection ?? '');
  const [knownCollections, setKnownCollections] = useState<string[]>([]);
  const [posters, setPosters] = useState<PosterOption[] | null>(null);
  const [searching, setSearching] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    void getCollections(db).then(setKnownCollections);
  }, [db]);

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
      setCollection(i.collection ?? '');
    });
  }, [db, editingId]);

  const pick = async (source: 'camera' | 'library') => {
    const uri = await pickImage(source, [2, 3]);
    if (uri) {
      setCover(uri);
      setCoverIsNew(true);
    }
  };

  const findPosters = async () => {
    if (!title.trim()) return Alert.alert('Primero el título', 'Escribe el título y busco el póster oficial.');
    setSearching(true);
    setPosters(null);
    try {
      setPosters(await searchPosters(kind, title));
    } finally {
      setSearching(false);
    }
  };

  /** Nota = parte entera + décima. Con 10 no hay décimas. */
  const whole = rating == null ? null : Math.floor(rating + 1e-9);
  const tenth = rating == null ? 0 : Math.round((rating - Math.floor(rating + 1e-9)) * 10);
  const setWhole = (w: number) => setRating(rating != null && whole === w ? null : w === 10 ? 10 : w + tenth / 10);
  const setTenth = (t: number) => whole != null && whole < 10 && setRating(whole + t / 10);

  const save = async () => {
    if (!title.trim()) return Alert.alert('Falta el título', 'Ej: Dune: Parte Dos');
    if (finishedOn && !/^\d{4}-\d{2}-\d{2}$/.test(finishedOn)) return Alert.alert('Fecha inválida', 'Usa formato 2026-11-26');
    setSaving(true);
    try {
      // Póster de internet → se baja al teléfono. Foto propia nueva → se copia a la carpeta de la app.
      let coverUri = cover;
      if (cover?.startsWith('http')) {
        try {
          coverUri = await downloadPoster(cover);
        } catch {
          coverUri = cover; // sin internet: queda el enlace y la Colección lo baja después
        }
      } else if (cover && coverIsNew) coverUri = persistPhoto(cover, 'portadas');
      const savedId = await saveLibraryItem(db, editingId, {
        kind,
        title: title.trim(),
        status,
        rating,
        opinion: opinion.trim() || null,
        coverUri,
        finishedOn: status === 'terminado' && finishedOn ? finishedOn : null,
        collection: collection.trim() || null,
      });
      if (editingId == null) router.replace({ pathname: '/biblioteca/[id]', params: { id: String(savedId) } });
      else router.back();
    } catch (e) {
      Alert.alert('No se pudo guardar', e instanceof Error ? e.message : String(e));
    } finally {
      setSaving(false);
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
          <Text style={T.small}>Portada: el póster oficial o una foto tuya.</Text>
          <Btn label={searching ? 'Buscando…' : 'Buscar póster oficial'} icon={<Ionicons name="search" size={16} color={C.acidInk} />} onPress={findPosters} />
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

      {searching ? <ActivityIndicator color={C.acid} /> : null}
      {posters ? (
        posters.length === 0 ? (
          <Text style={T.small}>No encontré póster para &quot;{title}&quot;. Prueba con el título en inglés o usa una foto.</Text>
        ) : (
          <View style={{ gap: 6 }}>
            <Text style={T.label}>Toca el póster correcto</Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 10 }}>
              {posters.map((p) => (
                <Pressable
                  key={p.url}
                  onPress={() => {
                    setCover(p.url);
                    setCoverIsNew(false);
                    setPosters(null);
                  }}
                  style={{ width: 96, gap: 4 }}>
                  <Image source={posterSource(p.url)} style={{ width: 96, height: 144, borderWidth: 1, borderColor: C.line }} resizeMode="cover" />
                  <Text style={[T.small, { fontSize: 11, color: C.text }]} numberOfLines={2}>
                    {p.title}
                  </Text>
                  {p.subtitle ? (
                    <Text style={[T.small, { fontSize: 10 }]} numberOfLines={1}>
                      {p.subtitle}
                    </Text>
                  ) : null}
                </Pressable>
              ))}
            </ScrollView>
          </View>
        )
      ) : null}

      <View style={{ gap: 6 }}>
        <View style={{ flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between' }}>
          <Text style={T.label}>Nota (0.0 – 10.0)</Text>
          <Text style={[T.num, { fontSize: 30, color: rating != null ? (KIND_META[kind]?.color ?? C.acid) : C.faint }]}>{rating != null ? formatRating(rating) : '—'}</Text>
        </View>
        <View style={{ flexDirection: 'row', gap: 3 }}>
          {Array.from({ length: 11 }, (_, i) => (
            <Pressable key={i} onPress={() => setWhole(i)} style={{ flex: 1 }} hitSlop={4}>
              <View
                style={{
                  height: 30,
                  transform: [{ skewX: SKEW }],
                  backgroundColor: whole != null && i <= whole ? (KIND_META[kind]?.color ?? C.acid) : C.panelHi,
                  alignItems: 'center',
                  justifyContent: 'center',
                }}>
                <Text style={{ color: whole != null && i <= whole ? '#05050E' : C.faint, fontWeight: '900', fontSize: 11 }}>{i}</Text>
              </View>
            </Pressable>
          ))}
        </View>
        {whole != null && whole < 10 ? (
          <View style={{ flexDirection: 'row', gap: 3 }}>
            {Array.from({ length: 10 }, (_, t) => (
              <Pressable key={t} onPress={() => setTenth(t)} style={{ flex: 1 }} hitSlop={4}>
                <View style={{ height: 24, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: tenth === t ? (KIND_META[kind]?.color ?? C.acid) : C.line, backgroundColor: tenth === t ? C.panelHi : 'transparent' }}>
                  <Text style={{ color: tenth === t ? C.text : C.faint, fontWeight: '800', fontSize: 11 }}>.{t}</Text>
                </View>
              </Pressable>
            ))}
          </View>
        ) : null}
        <Text style={[T.small, { fontSize: 11 }]}>Toca el número entero y después la décima. Toca otra vez el mismo número para quitar la nota.</Text>
      </View>

      <View style={{ gap: 6 }}>
        <Field label="Colección (opcional)" value={collection} onChangeText={setCollection} placeholder="Ej: Maratón Hunger Games · Anime 2026" hint="Si la dejas vacía, se agrupa por el año en que la terminaste." />
        {knownCollections.length > 0 ? (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
            {knownCollections.map((c) => (
              <Chip key={c} label={c} selected={collection === c} onPress={() => setCollection(collection === c ? '' : c)} color={C.hot} />
            ))}
          </ScrollView>
        ) : null}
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

      <Btn label={saving ? 'Guardando…' : 'Guardar en la colección'} onPress={saving ? () => {} : save} />
    </Screen>
  );
}
