import Ionicons from '@expo/vector-icons/Ionicons';
import type { SQLiteDatabase } from 'expo-sqlite';
import type { ComponentProps } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { getStatsRaw, getUnlockedAchievements, getWeekSummary } from '@/db/repo';
import { checkAchievements } from '@/notifications/achievement-watch';
import { dailyBaseKcal, exerciseKcal } from '@/domain/calories';
import { formatCop } from '@/domain/money';
import { achievements, attributes, baseMetrics, levelFromXp, titleFor, totalXp } from '@/domain/rpg';
import { formatMinutes } from '@/domain/time';
import { HpBar, Panel, Screen, SectionLabel, SlashHeader } from '@/ui/components';
import { C, glow, SKEW, T, UNSKEW } from '@/ui/theme';
import { useLoader } from '@/ui/use-loader';

type IconName = ComponentProps<typeof Ionicons>['name'];

const CATEGORY_LABEL: Record<string, string> = {
  ejercicio: 'Ejercicio',
  estudio: 'Estudio',
  trabajo: 'Trabajo',
  transporte: 'Transporte',
  ocio: 'Ocio',
  redes: 'Redes',
  busqueda_empleo: 'Búsqueda de empleo',
  descanso: 'Descanso',
  hogar: 'Hogar',
  social: 'Social',
  otro: 'Otro',
};

async function loadStatus(db: SQLiteDatabase) {
  const [raw, week, unlockedRows] = await Promise.all([getStatsRaw(db), getWeekSummary(db), getUnlockedAchievements(db)]);
  const m = baseMetrics(raw);
  const list = achievements(raw, m);
  const fresh = (await checkAchievements(db)).map((a) => a.key);
  const unlockedAt = new Map(unlockedRows.map((r) => [r.key, r.unlocked_at]));
  const xp = totalXp(raw, m);

  // Calorías de los últimos 7 días: consumidas (comidas) vs quemadas (base + gym de ese día).
  const weight = raw.weightKg ?? 100;
  const gymByDay = new Map<string, number>();
  for (const s of m.spans.filter((x) => x.span === 'gym')) gymByDay.set(s.date, (gymByDay.get(s.date) ?? 0) + s.minutes);
  const days = Array.from({ length: 7 }, (_, i) => {
    const d = new Date();
    d.setDate(d.getDate() - (6 - i));
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    const eaten = raw.mealsByDay.find((x) => x.day === key)?.kcal ?? 0;
    const burned = dailyBaseKcal(weight) + exerciseKcal(weight, gymByDay.get(key) ?? 0);
    return { key, eaten, burned };
  });

  return { raw, m, week, list, fresh, unlockedAt, xp, level: levelFromXp(xp), attrs: attributes(raw, m), days };
}

function StatBar({ label, value, hint }: { label: string; value: number; hint: string }) {
  return (
    <View style={{ gap: 4 }}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline' }}>
        <Text style={[T.label, { color: C.text }]}>{label}</Text>
        <Text style={[T.num, { color: C.acid, fontSize: 18 }]}>{value}</Text>
      </View>
      <HpBar ratio={value / 99} color={value >= 60 ? C.acid : C.hot} height={8} />
      <Text style={[T.small, { fontSize: 11 }]}>{hint}</Text>
    </View>
  );
}

export default function StatusScreen() {
  const { data } = useLoader(loadStatus);
  if (!data) return <Screen>{null}</Screen>;
  const { level, xp, attrs, list, week, days, m } = data;
  const unlocked = list.filter((a) => a.unlocked);
  const locked = list.filter((a) => !a.unlocked);
  const hours = Object.entries(week.horas_por_categoria);
  const maxHours = Math.max(...hours.map(([, h]) => h), 1);
  const maxKcal = Math.max(...days.map((d) => Math.max(d.eaten, d.burned)), 1);

  return (
    <Screen>
      <SlashHeader kicker="LiveOps · tu perfil" title="Status" menu />

      <View style={s.levelCard}>
        <View style={{ transform: [{ skewX: UNSKEW }], gap: 6 }}>
          <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 14 }}>
            <View>
              <Text style={[T.label, { color: C.acid }]}>Nivel</Text>
              <Text style={s.level}>{level.level}</Text>
            </View>
            <View style={{ flex: 1, paddingBottom: 10 }}>
              <Text style={[T.h2, { fontSize: 22 }]}>{titleFor(level.level)}</Text>
              <Text style={T.small}>{xp.toLocaleString('es-CO')} XP en total</Text>
            </View>
          </View>
          <HpBar ratio={level.into / level.needed} color={C.acid} height={12} />
          <Text style={[T.small, { fontSize: 12 }]}>
            {level.into} / {level.needed} XP para el nivel {level.level + 1}
          </Text>
        </View>
      </View>

      {data.fresh.length > 0 ? (
        <Panel accent={C.acid}>
          <Text style={[T.label, { color: C.acid }]}>¡Logro desbloqueado!</Text>
          {data.fresh.map((k) => (
            <Text key={k} style={T.h2}>
              {list.find((a) => a.key === k)?.title}
            </Text>
          ))}
        </Panel>
      ) : null}

      <SectionLabel>Atributos</SectionLabel>
      <Panel accent={C.hot}>
        <View style={{ gap: 14 }}>
          {attrs.map((a) => (
            <StatBar key={a.key} label={a.label} value={a.value} hint={a.hint} />
          ))}
        </View>
      </Panel>

      <SectionLabel>Últimos 90 días</SectionLabel>
      <View style={{ flexDirection: 'row', gap: 10 }}>
        {[
          { label: 'Gym', value: String(m.gymSessions), sub: formatMinutes(m.gymMinutes) },
          { label: 'Estudio', value: formatMinutes(m.studyMinutes), sub: `${m.pomodoros} pomodoros` },
          { label: 'Racha', value: `${m.streak} d`, sub: 'gym seguidos' },
        ].map((x) => (
          <View key={x.label} style={s.mini}>
            <Text style={[T.label, { fontSize: 10 }]}>{x.label}</Text>
            <Text style={[T.num, { color: C.text, fontSize: 20 }]}>{x.value}</Text>
            <Text style={[T.small, { fontSize: 11 }]}>{x.sub}</Text>
          </View>
        ))}
      </View>
      <View style={{ flexDirection: 'row', gap: 10 }}>
        {[
          { label: 'Abonado', value: formatCop(data.raw.debtPaid), sub: 'a deudas' },
          { label: 'Sueño', value: m.sleepAvg ? formatMinutes(m.sleepAvg) : '—', sub: 'promedio' },
        ].map((x) => (
          <View key={x.label} style={s.mini}>
            <Text style={[T.label, { fontSize: 10 }]}>{x.label}</Text>
            <Text style={[T.num, { color: C.text, fontSize: 18 }]}>{x.value}</Text>
            <Text style={[T.small, { fontSize: 11 }]}>{x.sub}</Text>
          </View>
        ))}
      </View>

      <SectionLabel>Calorías · 7 días</SectionLabel>
      <Panel accent={C.acid}>
        <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 6, height: 110 }}>
          {days.map((d) => (
            <View key={d.key} style={{ flex: 1, alignItems: 'center', gap: 3 }}>
              <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 2, height: 90 }}>
                <View style={{ width: 8, height: Math.max(2, (d.eaten / maxKcal) * 88), backgroundColor: C.acid, boxShadow: glow(C.acid, 6) }} />
                <View style={{ width: 8, height: Math.max(2, (d.burned / maxKcal) * 88), backgroundColor: C.hot }} />
              </View>
              <Text style={{ fontSize: 9, color: C.faint }}>{d.key.slice(8)}</Text>
            </View>
          ))}
        </View>
        <View style={{ flexDirection: 'row', gap: 14, marginTop: 8 }}>
          <Text style={[T.small, { color: C.acid, fontSize: 12 }]}>■ consumidas (comidas registradas)</Text>
          <Text style={[T.small, { color: C.hot, fontSize: 12 }]}>■ quemadas</Text>
        </View>
        <Text style={[T.small, { fontSize: 11, marginTop: 4 }]}>
          Quemadas ≈ {days[6].burned.toLocaleString('es-CO')} kcal/día con tu peso actual. Es un estimado (Mifflin-St Jeor × 1,2 + gym).
        </Text>
      </Panel>

      {hours.length > 0 ? (
        <>
          <SectionLabel>Tu tiempo · 7 días</SectionLabel>
          <Panel accent={C.violet}>
            <View style={{ gap: 10 }}>
              {hours.map(([cat, h]) => (
                <View key={cat} style={{ gap: 4 }}>
                  <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                    <Text style={T.body}>{CATEGORY_LABEL[cat] ?? cat}</Text>
                    <Text style={[T.num, { color: C.violet }]}>{h} h</Text>
                  </View>
                  <HpBar ratio={h / maxHours} color={C.violet} height={6} />
                </View>
              ))}
            </View>
          </Panel>
        </>
      ) : null}

      <SectionLabel>{`Logros · ${unlocked.length}/${list.length}`}</SectionLabel>
      <View style={s.grid}>
        {[...unlocked, ...locked].map((a) => (
          <View key={a.key} style={[s.badge, a.unlocked ? s.badgeOn : null]}>
            <View style={{ transform: [{ skewX: UNSKEW }], alignItems: 'center', gap: 4 }}>
              <Ionicons name={(a.unlocked ? a.icon : 'lock-closed') as IconName} size={24} color={a.unlocked ? C.acid : C.faint} />
              <Text style={[s.badgeTitle, !a.unlocked && { color: C.faint }]} numberOfLines={1}>
                {a.title}
              </Text>
              <Text style={s.badgeDesc} numberOfLines={2}>
                {a.description}
              </Text>
              {!a.unlocked && a.progress ? <Text style={[s.badgeDesc, { color: C.hot }]}>{a.progress}</Text> : null}
              {a.unlocked && data.unlockedAt.get(a.key) ? (
                <Text style={[s.badgeDesc, { color: C.acid }]}>{data.unlockedAt.get(a.key)!.slice(0, 10)}</Text>
              ) : null}
            </View>
          </View>
        ))}
      </View>
    </Screen>
  );
}

const s = StyleSheet.create({
  levelCard: {
    padding: 18,
    borderWidth: 2,
    borderColor: C.hot,
    backgroundColor: C.panel,
    experimental_backgroundImage: 'linear-gradient(135deg, #2A0F7A 0%, #0C0C1F 60%)',
    boxShadow: glow('rgba(130,71,255,0.6)', 24),
    transform: [{ skewX: SKEW }],
  },
  level: { fontSize: 64, fontWeight: '900', fontStyle: 'italic', color: C.text, lineHeight: 68, textShadowColor: C.hot, textShadowRadius: 20 },
  mini: { flex: 1, backgroundColor: C.panel, borderWidth: 1, borderColor: C.line, padding: 12, gap: 2 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', rowGap: 10 },
  badge: {
    width: '48%',
    minHeight: 118,
    backgroundColor: '#09091A',
    borderWidth: 1,
    borderColor: C.line,
    padding: 12,
    justifyContent: 'center',
    transform: [{ skewX: SKEW }],
  },
  badgeOn: { borderColor: C.acid, backgroundColor: C.panel, boxShadow: glow('rgba(61,180,255,0.4)', 14) },
  badgeTitle: { color: C.text, fontWeight: '900', fontStyle: 'italic', fontSize: 14, textAlign: 'center' },
  badgeDesc: { color: C.dim, fontSize: 11, textAlign: 'center' },
});
