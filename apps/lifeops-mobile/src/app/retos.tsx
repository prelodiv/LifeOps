import Ionicons from '@expo/vector-icons/Ionicons';
import { router } from 'expo-router';
import { useState } from 'react';
import { Alert, Pressable, Text, View } from 'react-native';

import {
  checkChallenge,
  deleteChallenge,
  getChallengeViews,
  saveChallenge,
  setChallengeActive,
  undoLastCheck,
  type ChallengeCategory,
  type ChallengeKind,
  type ChallengePeriod,
  type ChallengeView,
  KIND_INFO,
} from '@/db/challenges';
import { nowLocalIso, toDateKey } from '@/db/repo';
import { emitDataChanged } from '@/notifications/bus';
import { Btn, Chip, Empty, Field, HpBar, Panel, Screen, SectionLabel, SlashHeader } from '@/ui/components';
import { C, T } from '@/ui/theme';
import { useLoader } from '@/ui/use-loader';

const CATEGORY: Record<ChallengeCategory, { label: string; color: string; icon: keyof typeof Ionicons.glyphMap }> = {
  salud: { label: 'Salud', color: C.acid, icon: 'barbell-outline' },
  trabajo: { label: 'Trabajo', color: C.amber, icon: 'briefcase-outline' },
  aprender: { label: 'Aprender', color: C.violet, icon: 'bulb-outline' },
  codigo: { label: 'Código', color: C.cyan, icon: 'code-slash-outline' },
  plata: { label: 'Plata', color: C.magenta, icon: 'cash-outline' },
  otro: { label: 'Otro', color: C.dim, icon: 'star-outline' },
};

function ChallengeCard({ c }: { c: ChallengeView }) {
  const cat = CATEGORY[c.category] ?? CATEGORY.otro;
  const color = c.met ? C.acid : cat.color;
  return (
    <Panel accent={color}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        <Ionicons name={c.met ? 'checkmark-circle' : cat.icon} size={26} color={color} />
        <View style={{ flex: 1 }}>
          <Text style={[T.h2, { fontSize: 16 }]}>{c.title}</Text>
          <Text style={[T.small, { fontSize: 12 }]}>
            {c.done}/{c.target} {c.periodLabel}
            {c.streak > 0 ? ` · 🔥 racha ${c.streak} ${c.period === 'dia' ? (c.streak === 1 ? 'día' : 'días') : c.streak === 1 ? 'semana' : 'semanas'}` : ''}
            {c.best > c.streak ? ` · mejor ${c.best}` : ''}
          </Text>
        </View>
      </View>
      <View style={{ marginTop: 10 }}>
        <HpBar ratio={Math.min(1, c.done / c.target)} color={color} height={8} />
      </View>
      {c.hint ? <Text style={[T.small, { fontSize: 12, marginTop: 6 }]}>{c.hint}</Text> : null}
      {c.kind !== 'manual' ? (
        <Text style={[T.small, { fontSize: 11, marginTop: 4, color: C.faint }]}>
          Se mide solo{c.target_time ? ` · antes de ${c.target_time}` : ''}
          {c.threshold != null && KIND_INFO[c.kind]?.threshold ? ` · ${KIND_INFO[c.kind].threshold!.label.toLowerCase()}: ${c.threshold}` : ''}
        </Text>
      ) : null}
    </Panel>
  );
}

export default function RetosScreen() {
  const { data, reload, db } = useLoader((database) => getChallengeViews(database, new Date(), false));
  const [adding, setAdding] = useState(false);
  const [title, setTitle] = useState('');
  const [kind, setKind] = useState<ChallengeKind>('manual');
  const [period, setPeriod] = useState<ChallengePeriod>('dia');
  const [target, setTarget] = useState('1');
  const [time, setTime] = useState('04:30');
  const [threshold, setThreshold] = useState('');
  const [category, setCategory] = useState<ChallengeCategory>('otro');

  const list = data ?? [];
  const active = list.filter((c) => c.active);
  const paused = list.filter((c) => !c.active);
  const today = toDateKey(new Date());

  const refresh = async () => {
    emitDataChanged();
    await reload();
  };

  const mark = async (c: ChallengeView) => {
    await checkChallenge(db, c.id, null, nowLocalIso());
    await refresh();
  };

  const manage = (c: ChallengeView) =>
    Alert.alert(c.title, undefined, [
      ...(c.kind === 'manual' && c.done > 0
        ? [{ text: 'Quitar la última marca de hoy', onPress: () => void undoLastCheck(db, c.id, today).then(refresh) }]
        : []),
      { text: c.active ? 'Pausar' : 'Reactivar', onPress: () => void setChallengeActive(db, c.id, !c.active).then(refresh) },
      {
        text: 'Borrar',
        style: 'destructive' as const,
        onPress: () =>
          Alert.alert('¿Borrar el reto?', 'Se pierde su historial. Si solo quieres descansar de él, mejor pausarlo.', [
            { text: 'Cancelar', style: 'cancel' },
            { text: 'Borrar', style: 'destructive', onPress: () => void deleteChallenge(db, c.id).then(refresh) },
          ]),
      },
      { text: 'Cerrar', style: 'cancel' as const },
    ]);

  const create = async () => {
    try {
      await saveChallenge(db, null, {
        title,
        kind,
        period: kind === 'manual' ? period : 'semana',
        target: Number(target),
        targetTime: KIND_INFO[kind].usesTime ? time.trim().padStart(5, '0') : null,
        threshold: threshold.trim() ? Number(threshold.replace(',', '.')) : null,
        category,
      });
      setAdding(false);
      setTitle('');
      setTarget('1');
      await refresh();
    } catch (e) {
      Alert.alert('Falta algo', e instanceof Error ? e.message : String(e));
    }
  };

  const metToday = active.filter((c) => c.met).length;

  return (
    <Screen>
      <SlashHeader
        kicker={`Retos · ${metToday}/${active.length} cumplidos en su periodo`}
        title="Retos"
        menu
        right={
          <Pressable onPress={() => setAdding((v) => !v)} hitSlop={12} accessibilityLabel="Nuevo reto">
            <Ionicons name={adding ? 'close-circle' : 'add-circle'} size={34} color={C.acid} />
          </Pressable>
        }
      />

      {adding ? (
        <Panel accent={C.acid}>
          <Field label="Reto" value={title} onChangeText={setTitle} placeholder="Leer 20 páginas" />
          <Text style={[T.label, { marginTop: 10 }]}>Cómo se mide</Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            {(Object.keys(KIND_INFO) as ChallengeKind[]).map((k) => (
              <Chip
                key={k}
                label={KIND_INFO[k].label}
                selected={kind === k}
                onPress={() => {
                  setKind(k);
                  setThreshold(KIND_INFO[k].threshold ? String(KIND_INFO[k].threshold!.default) : '');
                }}
              />
            ))}
          </View>
          <Text style={[T.small, { fontSize: 12, marginTop: 6 }]}>{KIND_INFO[kind].measures}</Text>
          {kind === 'manual' ? (
            <>
              <Text style={[T.label, { marginTop: 10 }]}>Periodo</Text>
              <View style={{ flexDirection: 'row', gap: 8 }}>
                <Chip label="Cada día" selected={period === 'dia'} onPress={() => setPeriod('dia')} />
                <Chip label="Cada semana" selected={period === 'semana'} onPress={() => setPeriod('semana')} />
              </View>
              <Text style={[T.label, { marginTop: 10 }]}>Categoría</Text>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                {(Object.keys(CATEGORY) as ChallengeCategory[]).map((k) => (
                  <Chip key={k} label={CATEGORY[k].label} selected={category === k} onPress={() => setCategory(k)} color={CATEGORY[k].color} />
                ))}
              </View>
            </>
          ) : null}
          <View style={{ flexDirection: 'row', gap: 8, marginTop: 10 }}>
            <View style={{ flex: 1 }}>
              <Field
                label={kind === 'manual' ? (period === 'dia' ? 'Veces al día' : 'Veces por semana') : 'Días por semana'}
                value={target}
                onChangeText={setTarget}
                keyboardType="number-pad"
              />
            </View>
            {KIND_INFO[kind].usesTime ? (
              <View style={{ flex: 1 }}>
                <Field label="A más tardar (HH:MM)" value={time} onChangeText={setTime} placeholder="04:30" />
              </View>
            ) : null}
            {KIND_INFO[kind].threshold ? (
              <View style={{ flex: 1 }}>
                <Field label={KIND_INFO[kind].threshold!.label} value={threshold} onChangeText={setThreshold} keyboardType="number-pad" />
              </View>
            ) : null}
          </View>
          <Btn label="Crear reto" style={{ marginTop: 10 }} onPress={() => void create()} />
        </Panel>
      ) : null}

      {data && list.length === 0 ? <Empty title="Sin retos" body="Ponte uno con el +: gym 5 veces por semana, 1 hoja de vida al día…" /> : null}

      {active.length > 0 ? <SectionLabel>Activos</SectionLabel> : null}
      {active.map((c) => (
        <Pressable key={c.id} onLongPress={() => manage(c)}>
          <ChallengeCard c={c} />
          {c.kind === 'manual' ? (
            <View style={{ marginTop: -6, marginBottom: 6 }}>
              <Btn label={c.met ? `Hecho ✓ · marcar otra vez` : 'Lo hice hoy'} variant={c.met ? 'ghost' : 'primary'} onPress={() => void mark(c)} />
            </View>
          ) : null}
        </Pressable>
      ))}
      {active.length > 0 ? (
        <Text style={[T.small, { fontSize: 11 }]}>
          Mantén presionado un reto para pausarlo, borrarlo o quitar una marca. También puedes decirle a Saiky: &quot;ya mandé la hoja de vida&quot; o
          &quot;dame el reto de código de hoy&quot;.
        </Text>
      ) : null}
      {active.some((c) => c.category === 'codigo') ? (
        <Btn label="Pedirle a Saiky el reto de código de hoy" variant="ghost" onPress={() => router.push({ pathname: '/asistente', params: { pregunta: 'Dame el reto de código de hoy' } })} />
      ) : null}

      {paused.length > 0 ? <SectionLabel>En pausa</SectionLabel> : null}
      {paused.map((c) => (
        <Pressable key={c.id} onLongPress={() => manage(c)} style={{ opacity: 0.5 }}>
          <ChallengeCard c={c} />
        </Pressable>
      ))}
    </Screen>
  );
}
