import Ionicons from '@expo/vector-icons/Ionicons';
import { router } from 'expo-router';
import type { SQLiteDatabase } from 'expo-sqlite';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';

import { getLibrary, itemYear, type LibraryItem } from '@/db/repo';
import { Chip, Empty, Panel, Screen, SlashHeader } from '@/ui/components';
import { Cover, formatRating, KIND_META } from '@/ui/cover';
import { cachePosters } from '@/ui/posters';
import { C, glow, T } from '@/ui/theme';
import { useLoader } from '@/ui/use-loader';

const PER_SHELF = 3;
const NO_COLLECTION = '__sin__';

/** Plural en español para el conteo: "1 película", "3 series". */
const PLURAL: Record<string, [string, string]> = {
  pelicula: ['película', 'películas'],
  serie: ['serie', 'series'],
  libro: ['libro', 'libros'],
  anime: ['anime', 'animes'],
  juego: ['juego', 'juegos'],
  otro: ['otra', 'otras'],
};

function chunk<T>(list: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size));
  return out;
}

function daysLeftInYear(now = new Date()): number {
  const end = new Date(now.getFullYear(), 11, 31);
  return Math.max(0, Math.round((end.getTime() - new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()) / 86_400_000));
}

export default function ColeccionScreen() {
  const currentYear = String(new Date().getFullYear());
  const [mode, setMode] = useState<'anio' | 'coleccion'>('anio');
  const [year, setYear] = useState(currentYear);
  const [collection, setCollection] = useState<string | null>(null);
  const [kind, setKind] = useState<string | null>(null);
  const { width } = useWindowDimensions();
  const coverWidth = (width - 36 - 2 * 18) / PER_SHELF;
  const { data, db, reload } = useLoader((database: SQLiteDatabase) => getLibrary(database), []);
  const items = useMemo(() => data ?? [], [data]);

  // Los pósters que llegaron como enlace (carga inicial, IA) se bajan al teléfono una sola vez.
  const caching = useRef(false);
  useEffect(() => {
    if (caching.current || !items.some((i) => i.cover_uri?.startsWith('http'))) return;
    caching.current = true;
    void cachePosters(db as SQLiteDatabase, items).then((changed) => {
      caching.current = false;
      if (changed) void reload();
    });
  }, [db, items, reload]);

  const years = useMemo(() => [...new Set([currentYear, ...items.map(itemYear)])].sort().reverse(), [items, currentYear]);
  const collections = useMemo(() => [...new Set(items.map((i) => i.collection).filter((c): c is string => !!c))], [items]);

  // Primero el grupo (año o colección), después el tipo.
  const inGroup = items.filter((i) =>
    mode === 'anio' ? itemYear(i) === year : collection == null ? true : collection === NO_COLLECTION ? !i.collection : i.collection === collection,
  );
  const visible = kind ? inGroup.filter((i) => i.kind === kind) : inGroup;

  const finished = inGroup.filter((i) => i.status === 'terminado');
  const byKind = Object.keys(KIND_META)
    .map((k) => ({ k, n: finished.filter((i) => i.kind === k).length }))
    .filter((x) => x.n > 0);
  const rated = finished.filter((i) => i.rating != null);
  const avg = rated.length ? rated.reduce((s, i) => s + (i.rating ?? 0), 0) / rated.length : null;
  const best = rated.length ? rated.reduce((a, b) => ((b.rating ?? 0) > (a.rating ?? 0) ? b : a)) : null;

  const inProgress = visible.filter((i) => i.status === 'en_curso');
  const rest = visible.filter((i) => i.status !== 'en_curso');

  const groupName = mode === 'anio' ? year : collection == null ? 'Todo' : collection === NO_COLLECTION ? 'Sin colección' : collection;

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
        kicker={`Colección · ${items.length} obra${items.length === 1 ? '' : 's'}`}
        title="Colección"
        menu
        right={
          <Pressable
            onPress={() => router.push({ pathname: '/biblioteca/editar', params: mode === 'coleccion' && collection && collection !== NO_COLLECTION ? { collection } : {} })}
            hitSlop={12}
            accessibilityLabel="Agregar">
            <Ionicons name="add-circle" size={34} color={C.acid} />
          </Pressable>
        }
      />

      <View style={{ flexDirection: 'row', gap: 8 }}>
        <Chip label="Por año" selected={mode === 'anio'} onPress={() => setMode('anio')} color={C.hot} />
        <Chip label="Por colección" selected={mode === 'coleccion'} onPress={() => setMode('coleccion')} color={C.hot} />
      </View>

      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
        {mode === 'anio' ? (
          years.map((y) => <Chip key={y} label={y} selected={year === y} onPress={() => setYear(y)} />)
        ) : (
          <>
            <Chip label="Todo" selected={collection == null} onPress={() => setCollection(null)} />
            {collections.map((c) => (
              <Chip key={c} label={c} selected={collection === c} onPress={() => setCollection(c)} />
            ))}
            <Chip label="Sin colección" selected={collection === NO_COLLECTION} onPress={() => setCollection(NO_COLLECTION)} />
          </>
        )}
      </ScrollView>

      {/* Resumen del grupo: "¿cuántas películas y series vi este año?" */}
      <Panel accent={C.hot}>
        <Text style={[T.label, { color: C.acid }]}>{mode === 'anio' ? `Tu ${groupName}` : groupName}</Text>
        <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 10, marginTop: 4 }}>
          <Text style={[T.num, { fontSize: 44, color: C.text }]}>{finished.length}</Text>
          <Text style={[T.body, { color: C.dim, marginBottom: 9 }]}>terminada{finished.length === 1 ? '' : 's'}</Text>
          {avg != null ? (
            <View style={{ marginLeft: 'auto', alignItems: 'flex-end' }}>
              <Text style={T.label}>Promedio</Text>
              <Text style={[T.num, { fontSize: 26, color: C.acid }]}>{formatRating(avg)}</Text>
            </View>
          ) : null}
        </View>
        {byKind.length > 0 ? (
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 14, marginTop: 8 }}>
            {byKind.map(({ k, n }) => (
              <View key={k} style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                <Ionicons name={KIND_META[k].icon} size={16} color={KIND_META[k].color} />
                <Text style={[T.body, { color: KIND_META[k].color }]}>
                  {n} {PLURAL[k][n === 1 ? 0 : 1]}
                </Text>
              </View>
            ))}
          </View>
        ) : null}
        {best ? (
          <Text style={[T.small, { marginTop: 8 }]}>
            La mejor: <Text style={{ color: C.text, fontWeight: '800' }}>{best.title}</Text> · {formatRating(best.rating ?? 0)}
          </Text>
        ) : null}
        {mode === 'anio' && year === currentYear ? (
          <Text style={[T.small, { marginTop: 4 }]}>Quedan {daysLeftInYear()} días del año.</Text>
        ) : null}
      </Panel>

      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
        <Chip label="Todo" selected={kind == null} onPress={() => setKind(null)} />
        {Object.entries(KIND_META).map(([k, m]) => (
          <Chip key={k} label={m.label} selected={kind === k} onPress={() => setKind(k)} color={m.color} />
        ))}
      </ScrollView>

      {data && visible.length === 0 ? (
        <Empty title="Estantería vacía" body="Agrega la última película, serie o libro que terminaste, con tu nota y tu opinión." />
      ) : null}

      {inProgress.length > 0 ? (
        <>
          <Text style={[T.label, { color: C.acid, marginTop: 6 }]}>En curso</Text>
          {chunk(inProgress, PER_SHELF).map((row, i) => (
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
