import Ionicons from '@expo/vector-icons/Ionicons';
import { router, type Href } from 'expo-router';
import type { SQLiteDatabase } from 'expo-sqlite';
import { useState, type ComponentProps } from 'react';
import { Animated, Pressable, StyleSheet, Text, View, type LayoutChangeEvent } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';

import {
  countPendingNotifications,
  getEventsForDate,
  getGoals,
  getOpenDebts,
  getRoutineForWeekday,
  getStatsRaw,
  toDateKey,
} from '@/db/repo';
import { computeDayScore, scoreWord } from '@/domain/day-score';
import { formatCop } from '@/domain/money';
import { baseMetrics, levelFromXp, titleFor, totalXp } from '@/domain/rpg';
import { formatShortDate } from '@/domain/schedule';
import { MarkerButton } from '@/ui/marker-button';
import { C, glow, GRADIENT, SKEW, T, UNSKEW } from '@/ui/theme';
import { useLoader } from '@/ui/use-loader';

type IconName = ComponentProps<typeof Ionicons>['name'];

async function loadMenu(db: SQLiteDatabase) {
  const now = new Date();
  const [debts, pending, routine, events, raw, goals] = await Promise.all([
    getOpenDebts(db),
    countPendingNotifications(db),
    getRoutineForWeekday(db, now.getDay()),
    getEventsForDate(db, toDateKey(now)),
    getStatsRaw(db),
    getGoals(db),
  ]);
  const dayScore = (await computeDayScore(db, now).catch(() => null))?.score ?? null;
  const level = levelFromXp(totalXp(raw, baseMetrics(raw)));
  return {
    dayScore,
    level,
    myDebt: debts.filter((d) => d.payer === 'me').reduce((s, d) => s + d.balance, 0),
    pending,
    todayItems: routine.length + events.filter((e) => !e.done).length,
    nextGoal: goals.length
      ? `${goals.filter((g) => g.status === 'activa').length} activas · ${goals.filter((g) => g.status === 'lograda').length} logradas`
      : null,
  };
}

interface ModuleItem {
  key: string;
  title: string;
  sub: string;
  icon: IconName;
  href: Href;
  badge?: string;
}

// Rueda vertical: el módulo del centro se ve grande; los demás giran hacia atrás.
const ITEM_H = 92;

export default function MainMenu() {
  const insets = useSafeAreaInsets();
  const { data } = useLoader(loadMenu);
  const [scrollY] = useState(() => new Animated.Value(0));
  const [wheelH, setWheelH] = useState(0);
  const [centered, setCentered] = useState(0);
  const [scroller, setScroller] = useState<{ scrollTo: (o: { y: number; animated: boolean }) => void } | null>(null);
  const today = new Date();

  const items: ModuleItem[] = [
    {
      key: 'hoy',
      title: 'Hoy',
      sub: data?.dayScore != null ? `${data.dayScore}/100 · ${scoreWord(data.dayScore)}` : 'Tu día en un número',
      icon: 'today-outline',
      href: '/hoy',
    },
    {
      key: 'cartera',
      title: 'Cartera',
      sub: data ? `Debes ${formatCop(data.myDebt)}` : 'Deudas · saldo',
      icon: 'wallet-outline',
      href: '/cartera',
      badge: data && data.pending > 0 ? `${data.pending}` : undefined,
    },
    {
      key: 'agenda',
      title: 'Agenda',
      sub: data ? `${data.todayItems} cosa${data.todayItems === 1 ? '' : 's'} hoy` : 'Rutina · tiempos',
      icon: 'calendar-outline',
      href: '/agenda',
    },
    { key: 'salud', title: 'Salud', sub: 'Dieta · cuerpo', icon: 'pulse-outline', href: '/salud' },
    { key: 'sistema', title: 'Saiky', sub: 'Cuéntale tu día', icon: 'sparkles-outline', href: '/asistente' },
    { key: 'laboratorio', title: 'Laboratorio', sub: 'Saiky · métricas y feedback', icon: 'analytics-outline', href: '/laboratorio' },
    {
      key: 'metas',
      title: 'Metas',
      sub: data?.nextGoal ? data.nextGoal : 'Viajes · moto · peso',
      icon: 'flag-outline',
      href: '/metas',
    },
    { key: 'retos', title: 'Retos', sub: 'Gym · hoja de vida · código', icon: 'flame-outline', href: '/retos' },
    { key: 'biblioteca', title: 'Colección', sub: 'Pelis · series · libros', icon: 'film-outline', href: '/biblioteca' },
    {
      key: 'status',
      title: 'Status',
      sub: data ? `Nivel ${data.level.level} · ${titleFor(data.level.level)}` : 'Nivel y logros',
      icon: 'trophy-outline',
      href: '/status',
    },
    { key: 'pomodoro', title: 'Pomodoro', sub: 'Enfoque y estudio', icon: 'timer-outline', href: '/pomodoro' },
    { key: 'ajustes', title: 'Ajustes', sub: 'Saldo · IA · límites', icon: 'settings-outline', href: '/ajustes' },
  ];

  const pad = Math.max(0, (wheelH - ITEM_H) / 2);

  const onPressItem = (i: number) => {
    if (i === centered) router.push(items[i].href);
    else scroller?.scrollTo({ y: i * ITEM_H, animated: true });
  };

  const onLayout = (e: LayoutChangeEvent) => setWheelH(e.nativeEvent.layout.height);

  return (
    <SafeAreaView style={s.screen} edges={['top', 'bottom']}>
      <View style={s.decor} pointerEvents="none">
        <View style={s.band} />
        <View style={s.bandThin} />
      </View>

      <View style={{ paddingHorizontal: 22, paddingTop: 14 }}>
        <Text style={[T.label, { color: C.acid }]}>{formatShortDate(today)}</Text>
        <View style={{ flexDirection: 'row', alignItems: 'flex-end', marginTop: 4 }}>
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

      <Text style={[T.label, s.hint]}>Desliza ↕ · toca el del centro para entrar</Text>
      <View style={{ flex: 1, marginBottom: insets.bottom > 0 ? 70 : 80 }} onLayout={onLayout}>
        {/* Marco del elemento seleccionado: queda fijo en el centro. */}
        {wheelH > 0 ? (
          <View pointerEvents="none" style={[s.selector, { top: pad - 6, height: ITEM_H + 12 }]}>
            <View style={s.selectorEdgeLeft} />
            <View style={s.selectorEdgeRight} />
          </View>
        ) : null}

        {wheelH > 0 ? (
          <Animated.ScrollView
            ref={(r: unknown) => setScroller((prev) => prev ?? (r as typeof scroller))}
            showsVerticalScrollIndicator={false}
            snapToInterval={ITEM_H}
            decelerationRate="fast"
            contentContainerStyle={{ paddingTop: pad, paddingBottom: pad }}
            scrollEventThrottle={16}
            onScroll={Animated.event([{ nativeEvent: { contentOffset: { y: scrollY } } }], { useNativeDriver: true })}
            onMomentumScrollEnd={(e) => setCentered(Math.round(e.nativeEvent.contentOffset.y / ITEM_H))}>
            {items.map((item, i) => {
              const at = i * ITEM_H;
              const range = [at - 2 * ITEM_H, at - ITEM_H, at, at + ITEM_H, at + 2 * ITEM_H];
              const scale = scrollY.interpolate({ inputRange: range, outputRange: [0.7, 0.82, 1, 0.82, 0.7], extrapolate: 'clamp' });
              const opacity = scrollY.interpolate({ inputRange: range, outputRange: [0.18, 0.45, 1, 0.45, 0.18], extrapolate: 'clamp' });
              const rotateX = scrollY.interpolate({ inputRange: range, outputRange: ['-50deg', '-28deg', '0deg', '28deg', '50deg'], extrapolate: 'clamp' });
              const translateX = scrollY.interpolate({ inputRange: range, outputRange: [-34, -14, 0, -14, -34], extrapolate: 'clamp' });
              return (
                <Animated.View
                  key={item.key}
                  style={{ height: ITEM_H, justifyContent: 'center', opacity, transform: [{ perspective: 700 }, { translateX }, { rotateX }, { scale }] }}>
                  <Pressable onPress={() => onPressItem(i)}>
                    {({ pressed }) => (
                      <View style={[s.item, i === centered && s.itemCentered, pressed && { backgroundColor: C.hot }]}>
                        <View style={s.itemInner}>
                          <Text style={[s.itemIndex, i === centered && { textShadowColor: C.acid, textShadowRadius: 14 }]}>
                            {String(i + 1).padStart(2, '0')}
                          </Text>
                          <View style={{ flex: 1 }}>
                            <Text style={s.itemTitle} numberOfLines={1}>
                              {item.title}
                            </Text>
                            <Text style={s.itemSub} numberOfLines={1}>
                              {item.sub}
                            </Text>
                          </View>
                          {item.badge ? (
                            <View style={s.badge}>
                              <Text style={s.badgeText}>{item.badge}</Text>
                            </View>
                          ) : (
                            <Ionicons name={item.icon} size={26} color={i === centered ? C.acid : C.faint} />
                          )}
                        </View>
                      </View>
                    )}
                  </Pressable>
                </Animated.View>
              );
            })}
          </Animated.ScrollView>
        ) : null}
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
    top: '42%',
    left: -140,
    right: -140,
    height: 150,
    backgroundColor: C.hotDeep,
    experimental_backgroundImage: GRADIENT.band,
    boxShadow: glow('rgba(130,71,255,0.7)', 40),
    opacity: 0.55,
    transform: [{ rotate: '-14deg' }],
  },
  bandThin: {
    position: 'absolute',
    top: '66%',
    left: -140,
    right: -140,
    height: 6,
    backgroundColor: C.acid,
    boxShadow: glow(C.acid, 16),
    opacity: 0.7,
    transform: [{ rotate: '-14deg' }],
  },
  brandLive: { fontSize: 50, fontWeight: '900', fontStyle: 'italic', color: C.text, letterSpacing: -2, textShadowColor: C.hot, textShadowRadius: 22 },
  brandOps: { fontSize: 50, fontWeight: '900', fontStyle: 'italic', color: C.acid, letterSpacing: -2, textShadowColor: C.acid, textShadowRadius: 18 },
  brandUnderline: {
    height: 7,
    width: 190,
    backgroundColor: C.hot,
    experimental_backgroundImage: GRADIENT.band,
    boxShadow: glow(C.hot, 18),
    transform: [{ skewX: SKEW }],
    marginTop: -2,
  },
  levelChip: { marginTop: 14, alignSelf: 'flex-start', gap: 6 },
  levelText: { color: C.text, fontWeight: '900', fontStyle: 'italic', letterSpacing: 1.5, fontSize: 13, textShadowColor: C.acid, textShadowRadius: 10 },
  levelTrack: { width: 170, height: 5, backgroundColor: C.panelHi, transform: [{ skewX: SKEW }] },
  levelFill: { height: '100%', backgroundColor: C.acid, boxShadow: glow(C.acid, 10) },
  selector: { position: 'absolute', left: 14, right: 14 },
  selectorEdgeLeft: { position: 'absolute', left: 0, top: 0, bottom: 0, width: 4, backgroundColor: C.acid, boxShadow: glow(C.acid, 14), transform: [{ skewX: SKEW }] },
  selectorEdgeRight: { position: 'absolute', right: 0, top: 0, bottom: 0, width: 4, backgroundColor: C.acid, boxShadow: glow(C.acid, 14), transform: [{ skewX: SKEW }] },
  item: {
    marginHorizontal: 34,
    backgroundColor: C.panel,
    experimental_backgroundImage: GRADIENT.panel,
    borderWidth: 1.5,
    borderColor: C.line,
    paddingVertical: 12,
    paddingHorizontal: 18,
    transform: [{ skewX: SKEW }],
  },
  itemCentered: { borderColor: '#C9B8FF', borderWidth: 2, boxShadow: glow('rgba(130,71,255,0.7)', 26) },
  itemInner: { transform: [{ skewX: UNSKEW }], flexDirection: 'row', alignItems: 'center', gap: 14 },
  itemIndex: { fontSize: 26, fontWeight: '900', fontStyle: 'italic', color: C.acid },
  itemTitle: { fontSize: 28, fontWeight: '900', fontStyle: 'italic', color: C.text, textTransform: 'uppercase', letterSpacing: -1 },
  itemSub: { fontSize: 12, fontWeight: '800', color: C.dim, letterSpacing: 1, textTransform: 'uppercase' },
  badge: { backgroundColor: C.acid, minWidth: 28, height: 28, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 6 },
  badgeText: { fontSize: 13, fontWeight: '900', color: C.acidInk },
  hint: { marginLeft: 24, marginTop: 18, color: C.faint, fontSize: 10 },
});
