import { router, type Href } from 'expo-router';
import type { SQLiteDatabase } from 'expo-sqlite';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';

import {
  countPendingNotifications,
  getEventsForDate,
  getOpenDebts,
  getRoutineForWeekday,
  getStatsRaw,
  toDateKey,
} from '@/db/repo';
import { formatCop } from '@/domain/money';
import { baseMetrics, levelFromXp, titleFor, totalXp } from '@/domain/rpg';
import { formatShortDate } from '@/domain/schedule';
import { MarkerButton } from '@/ui/marker-button';
import { C, glow, GRADIENT, SKEW, T, UNSKEW } from '@/ui/theme';
import { useLoader } from '@/ui/use-loader';

async function loadMenu(db: SQLiteDatabase) {
  const now = new Date();
  const [debts, pending, routine, events, raw] = await Promise.all([
    getOpenDebts(db),
    countPendingNotifications(db),
    getRoutineForWeekday(db, now.getDay()),
    getEventsForDate(db, toDateKey(now)),
    getStatsRaw(db),
  ]);
  const level = levelFromXp(totalXp(raw, baseMetrics(raw)));
  return {
    level,
    myDebt: debts.filter((d) => d.payer === 'me').reduce((s, d) => s + d.balance, 0),
    pending,
    todayItems: routine.length + events.filter((e) => !e.done).length,
  };
}

interface ModuleItem {
  index: string;
  title: string;
  sub: string;
  href?: Href;
  badge?: string;
  tilt: string;
  offset: number;
}

function MenuItem({ item }: { item: ModuleItem }) {
  const locked = !item.href;
  return (
    <Pressable
      disabled={locked}
      onPress={() => item.href && router.push(item.href)}
      style={{ marginLeft: item.offset, transform: [{ rotate: item.tilt }] }}>
      {({ pressed }) => (
        <View style={[s.item, pressed && { backgroundColor: C.hot, borderColor: C.hot }, locked && s.itemLocked]}>
          <View style={{ transform: [{ skewX: UNSKEW }], flexDirection: 'row', alignItems: 'center', gap: 14 }}>
            <Text style={[s.itemIndex, pressed && { color: C.text }, locked && { color: C.faint }]}>{item.index}</Text>
            <View style={{ flex: 1 }}>
              <Text style={[s.itemTitle, locked && { color: C.faint }]}>{item.title}</Text>
              <Text style={[s.itemSub, pressed && { color: C.text }]}>{item.sub}</Text>
            </View>
            {item.badge ? (
              <View style={s.badge}>
                <Text style={s.badgeText}>{item.badge}</Text>
              </View>
            ) : null}
          </View>
        </View>
      )}
    </Pressable>
  );
}

export default function MainMenu() {
  const insets = useSafeAreaInsets();
  const { data } = useLoader(loadMenu);
  const today = new Date();

  const items: ModuleItem[] = [
    {
      index: '01',
      title: 'Cartera',
      sub: data ? `Debes ${formatCop(data.myDebt)}` : 'Deudas · saldo · gastos',
      href: '/cartera',
      badge: data && data.pending > 0 ? `${data.pending} por confirmar` : undefined,
      tilt: '-2deg',
      offset: 0,
    },
    {
      index: '02',
      title: 'Agenda',
      sub: data ? `${data.todayItems} cosa${data.todayItems === 1 ? '' : 's'} hoy · tiempos` : 'Rutina · tiempos',
      href: '/agenda',
      tilt: '1.5deg',
      offset: 28,
    },
    { index: '03', title: 'Salud', sub: 'Dieta · cuerpo', href: '/salud', tilt: '-1deg', offset: 8 },
    { index: '04', title: 'Biblioteca', sub: 'Pelis · series · libros', href: '/biblioteca', tilt: '1.5deg', offset: 34 },
    { index: '05', title: 'Sistema', sub: 'Cuéntale tu día', href: '/asistente', tilt: '-1.5deg', offset: 12 },
  ];

  return (
    <SafeAreaView style={s.screen} edges={['top', 'bottom']}>
      <View style={s.decor} pointerEvents="none">
        <View style={s.band} />
        <View style={s.bandThin} />
        <Text style={s.ghost}>LIVEOPS</Text>
      </View>

      <View style={{ paddingHorizontal: 22, paddingTop: 18 }}>
        <Text style={[T.label, { color: C.acid }]}>{formatShortDate(today)}</Text>
        <View style={{ flexDirection: 'row', alignItems: 'flex-end', marginTop: 6 }}>
          <Text style={s.brandLive}>LIVE</Text>
          <Text style={s.brandOps}>OPS</Text>
        </View>
        <View style={s.brandUnderline} />
        {data ? (
          <Pressable onPress={() => router.push('/status')} style={s.levelChip} hitSlop={8}>
            <Text style={s.levelText}>
              NV {data.level.level} · {titleFor(data.level.level)}
            </Text>
            <View style={s.levelTrack}>
              <View style={[s.levelFill, { width: `${(data.level.into / data.level.needed) * 100}%` }]} />
            </View>
          </Pressable>
        ) : null}
      </View>

      <View style={s.menu}>
        {items.map((item) => (
          <MenuItem key={item.index} item={item} />
        ))}
      </View>

      <View style={s.quickRow}>
        <Pressable onPress={() => router.push('/status')} hitSlop={10}>
          <Text style={[T.label, { color: C.acid }]}>Status</Text>
        </Pressable>
        <Pressable onPress={() => router.push('/pomodoro')} hitSlop={10}>
          <Text style={[T.label, { color: C.dim }]}>Pomodoro</Text>
        </Pressable>
        <Pressable onPress={() => router.push('/ajustes')} hitSlop={10}>
          <Text style={[T.label, { color: C.dim }]}>Ajustes</Text>
        </Pressable>
      </View>
      <MarkerButton bottom={insets.bottom + 10} />
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: C.bg, overflow: 'hidden', experimental_backgroundImage: GRADIENT.screen },
  decor: { ...StyleSheet.absoluteFill },
  band: {
    position: 'absolute',
    top: '38%',
    left: -120,
    right: -120,
    height: 170,
    backgroundColor: C.hotDeep,
    experimental_backgroundImage: GRADIENT.band,
    boxShadow: glow('rgba(130,71,255,0.8)', 40),
    opacity: 0.85,
    transform: [{ rotate: '-18deg' }],
  },
  bandThin: {
    position: 'absolute',
    top: '62%',
    left: -120,
    right: -120,
    height: 10,
    backgroundColor: C.acid,
    boxShadow: glow(C.acid, 18),
    transform: [{ rotate: '-18deg' }],
  },
  ghost: {
    position: 'absolute',
    bottom: 40,
    right: -30,
    fontSize: 120,
    fontWeight: '900',
    fontStyle: 'italic',
    color: '#FFFFFF08',
    transform: [{ rotate: '-8deg' }],
  },
  brandLive: { fontSize: 58, fontWeight: '900', fontStyle: 'italic', color: C.text, letterSpacing: -2, textShadowColor: C.hot, textShadowRadius: 22 },
  brandOps: { fontSize: 58, fontWeight: '900', fontStyle: 'italic', color: C.acid, letterSpacing: -2, textShadowColor: C.acid, textShadowRadius: 18 },
  brandUnderline: {
    height: 8,
    width: 210,
    backgroundColor: C.hot,
    experimental_backgroundImage: GRADIENT.band,
    boxShadow: glow(C.hot, 18),
    transform: [{ skewX: SKEW }],
    marginTop: -4,
  },
  menu: { flex: 1, justifyContent: 'center', gap: 13, paddingHorizontal: 18, paddingBottom: 8 },
  item: {
    backgroundColor: C.panel,
    experimental_backgroundImage: GRADIENT.panel,
    borderWidth: 2,
    borderColor: '#C9B8FF',
    boxShadow: glow('rgba(130,71,255,0.6)', 22),
    paddingVertical: 11,
    paddingHorizontal: 18,
    marginRight: 30,
    transform: [{ skewX: SKEW }],
  },
  itemLocked: { borderColor: C.line, backgroundColor: '#08081A', boxShadow: 'none', experimental_backgroundImage: 'none' },
  itemIndex: { fontSize: 26, fontWeight: '900', fontStyle: 'italic', color: C.acid, textShadowColor: C.acid, textShadowRadius: 12 },
  itemTitle: { fontSize: 28, fontWeight: '900', fontStyle: 'italic', color: C.text, textTransform: 'uppercase', letterSpacing: -1 },
  itemSub: { fontSize: 13, fontWeight: '800', color: C.dim, letterSpacing: 1, textTransform: 'uppercase' },
  badge: { backgroundColor: C.acid, paddingHorizontal: 8, paddingVertical: 4 },
  badgeText: { fontSize: 11, fontWeight: '900', color: C.acidInk, textTransform: 'uppercase' },
  quickRow: { flexDirection: 'row', gap: 22, marginLeft: 24, marginBottom: 18, paddingVertical: 6 },
  levelChip: { marginTop: 12, alignSelf: 'flex-start', gap: 5 },
  levelText: { color: C.text, fontWeight: '900', fontStyle: 'italic', letterSpacing: 1.5, fontSize: 13, textShadowColor: C.acid, textShadowRadius: 10 },
  levelTrack: { width: 170, height: 5, backgroundColor: C.panelHi, transform: [{ skewX: SKEW }] },
  levelFill: { height: '100%', backgroundColor: C.acid, boxShadow: glow(C.acid, 10) },
});
