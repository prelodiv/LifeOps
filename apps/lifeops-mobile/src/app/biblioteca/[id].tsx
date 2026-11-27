import { router, Stack, useLocalSearchParams } from 'expo-router';
import type { SQLiteDatabase } from 'expo-sqlite';
import { Alert, Share, Text, View } from 'react-native';

import { deleteLibraryItem, getLibraryItem } from '@/db/repo';
import { Btn, Panel, Screen, Tag } from '@/ui/components';
import { Cover, KIND_META } from '@/ui/cover';
import { C, glow, SKEW, T } from '@/ui/theme';
import { useLoader } from '@/ui/use-loader';

const STATUS_LABEL: Record<string, string> = {
  pendiente: 'Pendiente',
  en_curso: 'En curso',
  terminado: 'Terminado',
  abandonado: 'Abandonado',
};

export default function LibraryDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const itemId = Number(id);
  const { data: item, db } = useLoader((database: SQLiteDatabase) => getLibraryItem(database, itemId), [itemId]);

  if (!item) return <Screen>{null}</Screen>;
  const meta = KIND_META[item.kind] ?? KIND_META.otro;

  /** Reseña en Markdown lista para pegar en el blog. */
  const share = () =>
    Share.share({
      message: [
        `# ${item.title}`,
        `*${meta.label}*${item.rating != null ? ` · **${item.rating}/10**` : ''}${item.finished_on ? ` · ${item.finished_on}` : ''}`,
        '',
        item.opinion ?? '',
      ].join('\n'),
    });

  const remove = () =>
    Alert.alert('Borrar', `¿Borrar "${item.title}" de la biblioteca?`, [
      { text: 'Cancelar', style: 'cancel' },
      {
        text: 'Borrar',
        style: 'destructive',
        onPress: async () => {
          await deleteLibraryItem(db as SQLiteDatabase, item.id);
          router.back();
        },
      },
    ]);

  return (
    <Screen>
      <Stack.Screen options={{ title: meta.label }} />
      <View style={{ alignItems: 'center', gap: 14, paddingTop: 6 }}>
        <Cover item={item} width={190} />
        <Text style={[T.h1, { textAlign: 'center', fontSize: 30 }]}>{item.title}</Text>
        <View style={{ flexDirection: 'row', gap: 8 }}>
          <Tag label={meta.label} color={meta.color} />
          <Tag label={STATUS_LABEL[item.status] ?? item.status} color={C.dim} />
          {item.finished_on ? <Tag label={item.finished_on} color={C.dim} /> : null}
        </View>
      </View>

      {item.rating != null ? (
        <View style={{ flexDirection: 'row', gap: 4, justifyContent: 'center', marginTop: 4 }}>
          {Array.from({ length: 10 }, (_, i) => (
            <View
              key={i}
              style={{
                width: 22,
                height: 14,
                transform: [{ skewX: SKEW }],
                backgroundColor: i < (item.rating ?? 0) ? meta.color : C.panelHi,
                boxShadow: i < (item.rating ?? 0) ? glow(`${meta.color}99`, 8) : undefined,
              }}
            />
          ))}
        </View>
      ) : null}

      <Panel accent={meta.color}>
        <Text style={[T.label, { color: meta.color, marginBottom: 8 }]}>Mi reseña</Text>
        <Text style={[T.body, { fontWeight: '500', lineHeight: 24 }]}>{item.opinion || 'Sin reseña todavía.'}</Text>
      </Panel>

      <Btn label="Editar" onPress={() => router.push({ pathname: '/biblioteca/editar', params: { id: String(item.id) } })} />
      <View style={{ flexDirection: 'row', gap: 10 }}>
        <Btn label="Compartir para el blog" variant="ghost" style={{ flex: 1 }} onPress={share} />
        <Btn label="Borrar" variant="ghost" style={{ flex: 1 }} onPress={remove} />
      </View>
    </Screen>
  );
}
