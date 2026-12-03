import Ionicons from '@expo/vector-icons/Ionicons';
import { router } from 'expo-router';
import type { SQLiteDatabase } from 'expo-sqlite';
import { useEffect, useMemo, useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import {
  deleteRoutineBlock,
  getEventsForDate,
  getGoalFocus,
  getLogsForEvents,
  getMarkersAround,
  getOpenDebts,
  getRecurring,
  getRoutineForWeekday,
  getSetting,
  startActivity,
  stopActivity,
  toDateKey,
  toggleEvent,
  toggleGoalStep,
} from '@/db/repo';
import type { ActivityLog, CalendarEvent } from '@/db/types';
import { formatCop } from '@/domain/money';
import { formatShortDate, upcomingPayments, weekdayShort } from '@/domain/schedule';
import { computeSpans, markerIcon, markerLabel, SPANS, type MarkerRow } from '@/domain/markers';
import { formatMinutes, minutesBetween } from '@/domain/time';
import { Empty, Screen, SlashHeader } from '@/ui/components';
import { GOAL_CATEGORY } from '@/ui/goal-meta';
import { MarkerButton } from '@/ui/marker-button';
import { C, SKEW, T, UNSKEW } from '@/ui/theme';
import { useLoader } from '@/ui/use-loader';

type Item =
  | { kind: 'event'; key: string; time: string | null; end: string | null; title: string; event: CalendarEvent }
  | { kind: 'routine'; key: string; time: string | null; end: string | null; title: string; id: number }
  | { kind: 'marker'; key: string; time: string; end: null; title: string; marker: MarkerRow; span: string | null }
  | { kind: 'payment'; key: string; time: null; end: null; title: string; amount: number; debtId: number | null };

const pad = (n: number) => String(n).padStart(2, '0');

function buildDays(count: number): Date[] {
  const today = new Date();
  return Array.from({ length: count }, (_, i) => new Date(today.getFullYear(), today.getMonth(), today.getDate() + i - 1));
}

export default function HoyScreen() {
  const days = useMemo(() => buildDays(22), []);
  const [selected, setSelected] = useState(1); // índice 1 = hoy (0 = ayer)
  const day = days[selected];
  const dateKey = toDateKey(day);
  const isToday = selected === 1;

  // Reloj: refresca los cronómetros abiertos y la línea de "ahora".
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 30_000);
    return () => clearInterval(id);
  }, []);

  const { data, reload, db } = useLoader(
    async (database: SQLiteDatabase) => {
      const [routine, events, debts, recurring, trm, markers, goals] = await Promise.all([
        getRoutineForWeekday(database, day.getDay()),
        getEventsForDate(database, dateKey),
        getOpenDebts(database),
        getRecurring(database),
        getSetting(database, 'trm', '4000'),
        getMarkersAround(database, dateKey),
        getGoalFocus(database, dateKey),
      ]);
      const logs = await getLogsForEvents(
        database,
        events.map((e) => e.id),
      );
      const payments = upcomingPayments(debts, recurring, Number(trm) || 4000, day, 1);
      return { routine, events, payments, logs, markers, goals };
    },
    [dateKey],
  );

  const items: Item[] = useMemo(() => {
    if (!data) return [];
    // Marcadores del día: cada "llegada" muestra cuánto duró su tramo (ida, jornada, gym…).
    const spanLabel = new Map(SPANS.map((sp) => [sp.key, sp.label]));
    const spanByEnd = new Map(computeSpans(data.markers).map((sp) => [sp.toAt, sp]));
    const markers: Item[] = data.markers
      .filter((m) => m.at.slice(0, 10) === dateKey)
      .map((m) => {
        const sp = spanByEnd.get(m.at);
        return {
          kind: 'marker' as const,
          key: `m${m.id}`,
          time: m.at.slice(11, 16),
          end: null,
          title: markerLabel(m.kind, m.note),
          marker: m,
          span: sp ? `${spanLabel.get(sp.span)} · ${formatMinutes(sp.minutes)}` : null,
        };
      });
    const list: Item[] = [
      ...markers,
      ...data.events.map((e) => ({ kind: 'event' as const, key: `e${e.id}`, time: e.time, end: e.end_time, title: e.title, event: e })),
      ...data.routine.map((r) => ({ kind: 'routine' as const, key: `r${r.id}`, time: r.start_time, end: r.end_time, title: r.title, id: r.id })),
      ...data.payments.map((p, i) => ({
        kind: 'payment' as const,
        key: `p${i}`,
        time: null,
        end: null,
        title: p.label,
        amount: p.amount,
        debtId: p.kind === 'debt' ? p.refId : null,
      })),
    ];
    // Sin hora primero (todo el día), luego por hora.
    return list.sort((a, b) => (a.time ?? '00:00').localeCompare(b.time ?? '00:00'));
  }, [data, dateKey]);

  const logsByEvent = useMemo(() => {
    const map = new Map<number, ActivityLog>();
    for (const l of data?.logs ?? []) if (l.event_id != null) map.set(l.event_id, l);
    return map;
  }, [data]);

  const nowHHMM = `${pad(now.getHours())}:${pad(now.getMinutes())}`;
  const nowIndex = isToday ? items.findIndex((i) => i.time != null && i.time > nowHHMM) : -1;

  const onActivity = async (e: CalendarEvent) => {
    const log = logsByEvent.get(e.id);
    if (log && !log.ended_at) {
      await stopActivity(db, log.id);
      await toggleEventDoneIfNeeded(e);
    } else if (!log) {
      await startActivity(db, e.activity!, e.id);
    }
    await reload();
  };

  const toggleEventDoneIfNeeded = async (e: CalendarEvent) => {
    if (!e.done) await toggleEvent(db, e.id);
  };

  const title = isToday ? 'Hoy' : selected === 2 ? 'Mañana' : selected === 0 ? 'Ayer' : weekdayShort(day.getDay());

  return (
    <View style={{ flex: 1 }}>
    <Screen>
      <SlashHeader
        kicker={`Agenda · ${formatShortDate(day)}`}
        title={title}
        menu
        right={
          <Pressable
            onPress={() => router.push({ pathname: '/agenda-nuevo', params: { date: dateKey, weekday: String(day.getDay()) } })}
            hitSlop={12}
            accessibilityLabel="Agregar a la agenda">
            <Ionicons name="add-circle" size={34} color={C.acid} />
          </Pressable>
        }
      />

      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, paddingVertical: 4 }}>
        {days.map((d, i) => {
          const active = i === selected;
          return (
            <Pressable key={d.toISOString()} onPress={() => setSelected(i)}>
              <View style={[s.dayChip, active && s.dayChipActive]}>
                <View style={{ transform: [{ skewX: UNSKEW }], alignItems: 'center' }}>
                  <Text style={[T.label, { color: active ? C.text : C.dim, letterSpacing: 1 }]}>
                    {i === 1 ? 'Hoy' : weekdayShort(d.getDay())}
                  </Text>
                  <Text style={[T.num, { fontSize: 20, color: active ? C.text : C.text }]}>{d.getDate()}</Text>
                </View>
              </View>
            </Pressable>
          );
        })}
      </ScrollView>

      {/* Metas: el siguiente paso de cada meta activa (solo hoy) y las que vencen este día. */}
      {data && (data.goals.due.length > 0 || (isToday && data.goals.next.length > 0)) ? (
        <View style={s.goalsBox}>
          <Pressable onPress={() => router.push('/metas')} style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 6 }}>
            <Ionicons name="flag" size={14} color={C.acid} />
            <Text style={[T.label, { color: C.acid, flex: 1 }]}>Metas · siguiente paso</Text>
            <Ionicons name="chevron-forward" size={14} color={C.dim} />
          </Pressable>
          {data.goals.due.map((g) => (
            <Pressable key={`d${g.id}`} onPress={() => router.push({ pathname: '/metas/[id]', params: { id: String(g.id) } })} style={s.goalRow}>
              <Ionicons name={GOAL_CATEGORY[g.category]?.icon ?? 'flag'} size={18} color={C.amber} />
              <Text style={[T.body, { flex: 1 }]}>Hoy vence: {g.title}</Text>
            </Pressable>
          ))}
          {isToday
            ? data.goals.next.map((g) => (
                <Pressable
                  key={`n${g.step_id}`}
                  onPress={async () => {
                    await toggleGoalStep(db, g.step_id);
                    await reload();
                  }}
                  onLongPress={() => router.push({ pathname: '/metas/[id]', params: { id: String(g.goal_id) } })}
                  style={s.goalRow}>
                  <Ionicons name="ellipse-outline" size={20} color={GOAL_CATEGORY[g.category]?.color ?? C.acid} />
                  <View style={{ flex: 1 }}>
                    <Text style={T.body}>{g.step_title}</Text>
                    <Text style={[T.small, { fontSize: 11 }]}>{g.goal_title}</Text>
                  </View>
                </Pressable>
              ))
            : null}
          {isToday ? <Text style={[T.small, { fontSize: 10, marginTop: 2 }]}>Toca para marcarlo hecho · mantén para abrir la meta</Text> : null}
        </View>
      ) : null}

      {data && items.length === 0 ? (
        <Empty title="Día libre" body="Toca + para agregar un evento o una rutina que se repite cada semana." />
      ) : null}

      <View style={{ marginTop: 4 }}>
        {items.map((item, i) => (
          <View key={item.key}>
            {i === nowIndex ? <NowLine time={nowHHMM} /> : null}
            <TimelineRow
              item={item}
              log={item.kind === 'event' ? logsByEvent.get(item.event.id) : undefined}
              now={now}
              onPress={() => {
                if (item.kind === 'event') router.push({ pathname: '/agenda-nuevo', params: { id: String(item.event.id) } });
                else if (item.kind === 'payment' && item.debtId != null) router.push(`/deuda/${item.debtId}`);
                else if (item.kind === 'marker') router.push({ pathname: '/marcador', params: { id: String(item.marker.id) } });
                else if (item.kind === 'routine')
                  Alert.alert('Bloque de rutina', `"${item.title}" se repite cada ${weekdayShort(day.getDay())}.`, [
                    { text: 'Cerrar', style: 'cancel' },
                    {
                      text: 'Borrar',
                      style: 'destructive',
                      onPress: async () => {
                        await deleteRoutineBlock(db, item.id);
                        await reload();
                      },
                    },
                  ]);
              }}
              onToggle={async () => {
                if (item.kind !== 'event') return;
                await toggleEvent(db, item.event.id);
                await reload();
              }}
              onActivity={() => item.kind === 'event' && onActivity(item.event)}
            />
          </View>
        ))}
        {isToday && nowIndex === -1 && items.length > 0 ? <NowLine time={nowHHMM} /> : null}
      </View>
    </Screen>
    <MarkerButton />
    </View>
  );
}

function NowLine({ time }: { time: string }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginVertical: 6 }}>
      <Text style={[T.num, { color: C.acid, width: 64, fontSize: 13 }]} numberOfLines={1}>{time}</Text>
      <View style={{ flex: 1, height: 2, backgroundColor: C.acid }} />
      <Text style={[T.label, { color: C.acid }]}>Ahora</Text>
    </View>
  );
}

function TimelineRow({
  item,
  log,
  now,
  onPress,
  onToggle,
  onActivity,
}: {
  item: Item;
  log?: ActivityLog;
  now: Date;
  onPress: () => void;
  onToggle: () => void;
  onActivity: () => void;
}) {
  const color = item.kind === 'payment' ? C.magenta : item.kind === 'routine' ? C.violet : item.kind === 'marker' ? C.acid : C.hot;
  const done = item.kind === 'event' && item.event.done === 1;
  const activity = item.kind === 'event' ? item.event.activity : null;

  return (
    <View style={{ flexDirection: 'row', gap: 8 }}>
      <View style={{ width: 64, alignItems: 'flex-start', paddingTop: 14 }}>
        <Text style={[T.num, { color: item.time ? C.text : C.dim, fontSize: 14 }]} numberOfLines={1}>{item.time ?? 'Día'}</Text>
        {item.end ? <Text style={[T.small, { fontSize: 11 }]}>{item.end}</Text> : null}
      </View>
      <View style={{ alignItems: 'center', width: 14 }}>
        <View style={{ width: 2, flex: 1, backgroundColor: C.line }} />
        <View style={[s.dot, { backgroundColor: done ? C.acid : color }]} />
        <View style={{ width: 2, flex: 1, backgroundColor: C.line }} />
      </View>
      <Pressable onPress={onPress} style={({ pressed }) => [{ flex: 1, marginVertical: 5, opacity: pressed ? 0.7 : 1 }]}>
        <View style={[s.card, { borderLeftColor: done ? C.acid : color }, done && { opacity: 0.55 }]}>
          <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 10 }}>
            <View style={{ flex: 1 }}>
              <Text style={[T.body, done && { textDecorationLine: 'line-through', color: C.dim }]}>{item.title}</Text>
              {item.kind === 'payment' ? (
                <Text style={[T.num, { color: C.magenta, fontSize: 14 }]}>{formatCop(item.amount)}</Text>
              ) : null}
              {item.kind === 'routine' ? <Text style={[T.small, { fontSize: 11 }]}>Rutina semanal</Text> : null}
              {item.kind === 'marker' ? (
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                  <Ionicons name={markerIcon(item.marker.kind)} size={13} color={C.dim} />
                  <Text style={[T.small, { fontSize: 11 }]}>{item.span ?? 'Marcador'}</Text>
                </View>
              ) : null}
              {item.kind === 'event' && item.event.notes ? (
                <Text style={[T.small, { fontSize: 12 }]} numberOfLines={2}>
                  {item.event.notes}
                </Text>
              ) : null}
            </View>
            {item.kind === 'event' && !activity ? (
              <Pressable onPress={onToggle} hitSlop={10}>
                <Ionicons name={done ? 'checkbox' : 'square-outline'} size={24} color={done ? C.acid : C.dim} />
              </Pressable>
            ) : null}
          </View>

          {activity ? (
            log?.ended_at ? (
              <Text style={[T.num, { color: C.acid, marginTop: 8 }]}>✓ {formatMinutes(minutesBetween(log.started_at, log.ended_at))}</Text>
            ) : (
              <Pressable onPress={onActivity} style={{ marginTop: 10, alignSelf: 'flex-start' }}>
                <View style={[s.actBtn, log ? { backgroundColor: C.acid, borderColor: C.acid } : null]}>
                  <Text style={[s.actText, log ? { color: C.acidInk } : null]}>
                    {log ? `Terminar · ${formatMinutes(minutesBetween(log.started_at, now))}` : 'Empezar'}
                  </Text>
                </View>
              </Pressable>
            )
          ) : null}
        </View>
      </Pressable>
    </View>
  );
}

const s = StyleSheet.create({
  goalsBox: { borderWidth: 1, borderColor: C.line, backgroundColor: C.panel, padding: 12, gap: 4 },
  goalRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 6 },
  dayChip: {
    width: 52,
    paddingVertical: 10,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: C.line,
    backgroundColor: C.panel,
    transform: [{ skewX: SKEW }],
  },
  dayChipActive: { borderColor: C.hot, backgroundColor: C.hot },
  dot: { width: 12, height: 12, transform: [{ rotate: '45deg' }] },
  card: {
    backgroundColor: C.panel,
    borderWidth: 1,
    borderColor: C.line,
    borderLeftWidth: 4,
    padding: 12,
  },
  actBtn: {
    borderWidth: 1.5,
    borderColor: C.acid,
    paddingHorizontal: 14,
    paddingVertical: 7,
    transform: [{ skewX: SKEW }],
  },
  actText: { color: C.acid, fontWeight: '900', fontStyle: 'italic', textTransform: 'uppercase', letterSpacing: 1, fontSize: 13 },
});
