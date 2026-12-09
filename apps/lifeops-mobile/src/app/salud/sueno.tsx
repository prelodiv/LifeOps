import Ionicons from '@expo/vector-icons/Ionicons';
import { router } from 'expo-router';
import type { SQLiteDatabase } from 'expo-sqlite';
import { Alert, Pressable, Text, View } from 'react-native';

import { deleteSleep, getSleepLogs, hm, summarizeSleep, type SleepLog } from '@/db/sleep';
import { emitDataChanged } from '@/notifications/bus';
import { Empty, Panel, Screen, SectionLabel, SlashHeader, Stat } from '@/ui/components';
import { C, T } from '@/ui/theme';
import { useLoader } from '@/ui/use-loader';

const GOAL_MIN = 7 * 60;
const MONTHS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
const shortDate = (iso: string) => `${Number(iso.slice(8, 10))} ${MONTHS[Number(iso.slice(5, 7)) - 1]}`;

async function load(db: SQLiteDatabase) {
  const logs = await getSleepLogs(db, 30);
  return { logs, week: summarizeSleep(logs.slice(0, 7)), month: summarizeSleep(logs) };
}

/** Barra de una noche: profundo, liviano y REM apilados; la altura es el tiempo en cama. */
function NightBar({ l, max }: { l: SleepLog; max: number }) {
  const total = l.in_bed_min ?? 0;
  const h = (min: number) => (120 * min) / max;
  const parts =
    l.deep_min != null && l.light_min != null && l.rem_min != null
      ? [
          { m: l.rem_min, c: C.amber },
          { m: l.light_min, c: C.magenta },
          { m: l.deep_min, c: C.violet },
        ]
      : [{ m: total, c: C.hot }];
  return (
    <View style={{ alignItems: 'center', gap: 4, width: 30 }}>
      <View style={{ height: 120, justifyContent: 'flex-end' }}>
        {parts.map((p, i) => (
          <View key={i} style={{ width: 18, height: h(p.m), backgroundColor: p.c }} />
        ))}
      </View>
      <Text style={[T.small, { fontSize: 9 }]}>{l.date.slice(8, 10)}</Text>
    </View>
  );
}

export default function SuenoScreen() {
  const { data, db } = useLoader(load);
  const logs = data?.logs ?? [];
  const last = logs[0];
  const recent = logs.slice(0, 14).reverse();
  const max = Math.max(GOAL_MIN + 60, ...recent.map((l) => l.in_bed_min ?? 0));

  return (
    <Screen>
      <SlashHeader kicker="Salud" title="Sueño" menu />

      <Pressable onPress={() => router.push({ pathname: '/asistente', params: { tema: 'salud' } })}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, borderWidth: 1.5, borderColor: C.hot, padding: 14, backgroundColor: C.panel }}>
          <Ionicons name="camera" size={22} color={C.acid} />
          <View style={{ flex: 1 }}>
            <Text style={T.h2}>Pásale el pantallazo a Saiky</Text>
            <Text style={T.small}>En Honor Health → Dormir, toma pantallazo y mándaselo con 📷. Él lo lee y guarda la noche.</Text>
          </View>
          <Ionicons name="chevron-forward" size={20} color={C.dim} />
        </View>
      </Pressable>

      {logs.length === 0 ? (
        <Empty title="Sin noches todavía" body="Mándale a Saiky el pantallazo de tu sueño, o dile «me dormí a la 1 y me desperté a las 7»." />
      ) : (
        <>
          {last ? (
            <Panel accent={(last.in_bed_min ?? 0) < 360 ? C.magenta : C.acid}>
              <Text style={T.label}>Última noche · {shortDate(last.date)}</Text>
              <Text style={[T.h1, { marginTop: 4 }]}>{hm(last.in_bed_min)}</Text>
              <Text style={T.small}>
                {last.slept_at?.slice(11, 16) ?? '?'} → {last.woke_at?.slice(11, 16) ?? '?'}
                {last.deep_min != null ? `  ·  profundo ${hm(last.deep_min)} · REM ${hm(last.rem_min)}` : ''}
                {last.awake_count != null ? `  ·  despertó ${last.awake_count}` : ''}
              </Text>
            </Panel>
          ) : null}

          <SectionLabel>Últimas 2 semanas</SectionLabel>
          <Panel>
            <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 2 }}>
              {recent.map((l) => (
                <NightBar key={l.id} l={l} max={max} />
              ))}
            </View>
            <View style={{ flexDirection: 'row', gap: 12, marginTop: 8, flexWrap: 'wrap' }}>
              <Text style={[T.small, { color: C.violet }]}>■ profundo</Text>
              <Text style={[T.small, { color: C.magenta }]}>■ liviano</Text>
              <Text style={[T.small, { color: C.amber }]}>■ REM</Text>
              <Text style={T.small}>meta 7 h</Text>
            </View>
          </Panel>

          <SectionLabel>Promedios</SectionLabel>
          <Panel>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', rowGap: 14 }}>
              <View style={{ width: '50%' }}>
                <Stat label="7 días" value={hm(data?.week.avgMin)} color={(data?.week.avgMin ?? 0) < 360 ? C.magenta : C.text} />
              </View>
              <View style={{ width: '50%' }}>
                <Stat label="30 días" value={hm(data?.month.avgMin)} />
              </View>
              <View style={{ width: '50%' }}>
                <Stat label="Te acuestas" value={data?.month.avgBedtime ?? '—'} sub="promedio" />
              </View>
              <View style={{ width: '50%' }}>
                <Stat label="Te levantas" value={data?.month.avgWake ?? '—'} sub="promedio" />
              </View>
              <View style={{ width: '50%' }}>
                <Stat label="Profundo" value={data?.month.avgDeepPct != null ? `${data.month.avgDeepPct}%` : '—'} sub="normal 20–60%" />
              </View>
              <View style={{ width: '50%' }}>
                <Stat label="Menos de 6 h" value={`${data?.month.under6 ?? 0} de ${data?.month.nights ?? 0}`} sub="noches del mes" />
              </View>
            </View>
          </Panel>

          <SectionLabel>Noches</SectionLabel>
          {logs.map((l) => (
            <Pressable
              key={l.id}
              onLongPress={() =>
                Alert.alert('Borrar noche', `¿Borrar la noche del ${shortDate(l.date)}?`, [
                  { text: 'No' },
                  {
                    text: 'Borrar',
                    style: 'destructive',
                    onPress: () => void deleteSleep(db, l.id).then(emitDataChanged),
                  },
                ])
              }>
              <View style={{ flexDirection: 'row', paddingVertical: 8, borderBottomWidth: 1, borderColor: C.line }}>
                <Text style={[T.body, { width: 64 }]}>{shortDate(l.date)}</Text>
                <Text style={[T.small, { flex: 1 }]}>
                  {l.slept_at?.slice(11, 16) ?? '?'} → {l.woke_at?.slice(11, 16) ?? '?'}
                </Text>
                <Text style={[T.num, { color: (l.in_bed_min ?? 0) < 360 ? C.magenta : C.text }]}>{hm(l.in_bed_min)}</Text>
              </View>
            </Pressable>
          ))}
          <Text style={[T.small, { fontSize: 11 }]}>Mantén presionada una noche para borrarla.</Text>
        </>
      )}
    </Screen>
  );
}
