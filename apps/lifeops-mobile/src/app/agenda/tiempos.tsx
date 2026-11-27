import Ionicons from '@expo/vector-icons/Ionicons';
import { router } from 'expo-router';
import type { SQLiteDatabase } from 'expo-sqlite';
import { Alert, Pressable, Text, View } from 'react-native';

import { deleteMarker, getRecentMarkers, toDateKey } from '@/db/repo';
import { computeSpans, markerIcon, markerLabel, spanStats, type SpanStats } from '@/domain/markers';
import { formatMinutes } from '@/domain/time';
import { Empty, Panel, Screen, SectionLabel, SlashHeader } from '@/ui/components';
import { MarkerButton } from '@/ui/marker-button';
import { C, glow, T } from '@/ui/theme';
import { useLoader } from '@/ui/use-loader';

async function loadTimes(db: SQLiteDatabase) {
  const markers = await getRecentMarkers(db, 45);
  return { markers, stats: spanStats(computeSpans(markers)) };
}

/** Barras de las últimas mediciones. La más reciente en color acento. */
function Bars({ st }: { st: SpanStats }) {
  const max = Math.max(...st.recent.map((r) => r.minutes), 1);
  return (
    <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 6, height: 64, marginTop: 12 }}>
      {st.recent.map((r, i) => {
        const last = i === st.recent.length - 1;
        return (
          <View key={r.fromAt} style={{ flex: 1, alignItems: 'center', gap: 3 }}>
            <View
              style={{
                width: '100%',
                height: Math.max(4, (r.minutes / max) * 50),
                backgroundColor: last ? C.acid : C.hot,
                boxShadow: last ? glow(C.acid, 10) : undefined,
              }}
            />
            <Text style={{ fontSize: 9, color: C.faint }}>{r.date.slice(8, 10)}</Text>
          </View>
        );
      })}
    </View>
  );
}

export default function TiemposScreen() {
  const { data, reload, db } = useLoader(loadTimes);
  const today = toDateKey(new Date()); // fecha local (toISOString daría la de UTC)
  const todays = data?.markers.filter((m) => m.at.slice(0, 10) === today || m.kind === 'pendiente') ?? [];
  const withData = data?.stats.filter((s) => s.count > 0) ?? [];

  return (
    <View style={{ flex: 1 }}>
      <Screen>
        <SlashHeader kicker="Agenda · marcadores" title="Tiempos" menu />
        <Text style={T.small}>
          Toca MARCAR cuando salgas, llegues o comas. La app guarda la hora exacta y calcula cuánto te toma cada cosa.
        </Text>

        {data && withData.length === 0 ? (
          <Empty title="Aún sin tiempos" body='Marca "Salí al trabajo" al salir y "Llegué al trabajo" al llegar. Desde el primer día ves la duración.' />
        ) : null}

        {withData.map((st) => (
          <Panel key={st.key} accent={C.hot}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline' }}>
              <Text style={T.h2}>{st.label}</Text>
              <Text style={[T.num, { color: C.acid, fontSize: 22 }]}>{formatMinutes(st.avg)}</Text>
            </View>
            <Text style={T.small}>
              promedio de {st.count} · mín {formatMinutes(st.min)} · máx {formatMinutes(st.max)}
              {st.last ? ` · última ${formatMinutes(st.last.minutes)}` : ''}
            </Text>
            {st.recent.length > 1 ? <Bars st={st} /> : null}
          </Panel>
        ))}

        <SectionLabel>Marcadores de hoy</SectionLabel>
        {todays.length === 0 ? <Text style={T.small}>Nada marcado hoy.</Text> : null}
        {todays.length > 0 ? (
          <Panel>
            {todays.map((m, i) => (
              <Pressable
                key={m.id}
                onPress={() => router.push({ pathname: '/marcador', params: { id: String(m.id) } })}
                onLongPress={() =>
                  Alert.alert('Borrar marcador', `¿Borrar "${markerLabel(m.kind, m.note)}" de las ${m.at.slice(11, 16)}?`, [
                    { text: 'Cancelar', style: 'cancel' },
                    {
                      text: 'Borrar',
                      style: 'destructive',
                      onPress: async () => {
                        await deleteMarker(db, m.id);
                        await reload();
                      },
                    },
                  ])
                }
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 12,
                  paddingVertical: 9,
                  borderTopWidth: i === 0 ? 0 : 1,
                  borderTopColor: C.line,
                }}>
                <Text style={[T.num, { color: C.acid, width: 62 }]} numberOfLines={1}>{m.at.slice(11, 16)}</Text>
                <Ionicons name={markerIcon(m.kind)} size={18} color={m.kind === 'pendiente' ? C.amber : C.dim} />
                <Text style={[T.body, { flex: 1 }, m.kind === 'pendiente' && { color: C.amber }]}>
                  {markerLabel(m.kind, m.note)}
                  {m.at.slice(0, 10) !== today ? ` · ${m.at.slice(5, 10)}` : ''}
                </Text>
              </Pressable>
            ))}
          </Panel>
        ) : null}
        <Text style={[T.small, { fontSize: 11, textAlign: 'center' }]}>Toca para editar · mantén presionado para borrar</Text>
      </Screen>
      <MarkerButton />
    </View>
  );
}
