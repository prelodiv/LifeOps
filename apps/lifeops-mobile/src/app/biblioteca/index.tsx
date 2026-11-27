import Ionicons from '@expo/vector-icons/Ionicons';
import { router } from 'expo-router';
import type { SQLiteDatabase } from 'expo-sqlite';
import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';

import { getLibrary, type LibraryItem } from '@/db/repo';
import { Chip, Empty, Screen, SlashHeader } from '@/ui/components';
import { Cover, KIND_META } from '@/ui/cover';
import { C, glow, T } from '@/ui/theme';
import { useLoader } from '@/ui/use-loader';

const PER_SHELF = 3;

function chunk<T>(list: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size));
  return out;
}

export default function BibliotecaScreen() {
  const [kind, setKind] = useState<string | null>(null);
  const { width } = useWindowDimensions();
  const coverWidth = (width - 36 - 2 * 18) / PER_SHELF;
  const { data } = useLoader((db: SQLiteDatabase) => getLibrary(db, kind), [kind]);

  const items = data ?? [];
  const rated = items.filter((i) => i.rating != null);
  const avg = rated.length ? rated.reduce((s, i) => s + (i.rating ?? 0), 0) / rated.length : null;
  const reading = items.filter((i) => i.status === 'en_curso');
  const rest = items.filter((i) => i.status !== 'en_curso');

  const Shelf = ({ row }: { row: LibraryItem[] }) => (
    <View style={{ marginBottom: 26 }}>
      <View style={{ flexDirection: 'row', gap: 18, alignItems: 'flex-end', paddingHorizontal: 2 }}>
        {row.map((item) => (
          <Pressable key={item.id} onPress={() => router.push({ pathname: '/biblioteca/[id]', params: { id: String(item.id) } })}>
            {({ pressed }) => (
              <View style={{ transform: [{ translateY: pressed ? -6 : 0 }, { scale: pressed ? 1.03 : 1 }] }}>
                <Cover item={item} width={coverWidth} />
              </View>
            )}
          </Pressable>
        ))}
      </View>
      <View style={s.shelf} />
      <View style={s.shelfShadow} />
    </View>
  );

  return (
    <Screen>
      <SlashHeader
        kicker={`Biblioteca · ${items.length} obra${items.length === 1 ? '' : 's'}${avg ? ` · promedio ${avg.toFixed(1)}` : ''}`}
        title="Biblioteca"
        menu
        right={
          <Pressable onPress={() => router.push('/biblioteca/editar')} hitSlop={12} accessibilityLabel="Agregar">
            <Ionicons name="add-circle" size={34} color={C.acid} />
          </Pressable>
        }
      />

      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
        <Chip label="Todo" selected={kind == null} onPress={() => setKind(null)} />
        {Object.entries(KIND_META).map(([k, m]) => (
          <Chip key={k} label={m.label} selected={kind === k} onPress={() => setKind(k)} color={m.color} />
        ))}
      </ScrollView>

      {data && items.length === 0 ? (
        <Empty title="Estantería vacía" body="Agrega la última película, serie o libro que terminaste, con tu calificación y tu opinión." />
      ) : null}

      {reading.length > 0 ? (
        <>
          <Text style={[T.label, { color: C.acid, marginTop: 6 }]}>En curso</Text>
          {chunk(reading, PER_SHELF).map((row, i) => (
            <Shelf key={`r${i}`} row={row} />
          ))}
        </>
      ) : null}

      {rest.length > 0 ? (
        <>
          <Text style={[T.label, { marginTop: 6 }]}>Estantería</Text>
          {chunk(rest, PER_SHELF).map((row, i) => (
            <Shelf key={`s${i}`} row={row} />
          ))}
        </>
      ) : null}
    </Screen>
  );
}

const s = StyleSheet.create({
  shelf: {
    height: 10,
    marginTop: -2,
    marginHorizontal: -8,
    backgroundColor: '#2A1A6E',
    experimental_backgroundImage: 'linear-gradient(180deg, #5B2BE0 0%, #2A1466 100%)',
    boxShadow: glow('rgba(130,71,255,0.7)', 18),
  },
  shelfShadow: { height: 14, marginHorizontal: -8, experimental_backgroundImage: 'linear-gradient(180deg, rgba(130,71,255,0.25) 0%, rgba(0,0,0,0) 100%)' },
});
