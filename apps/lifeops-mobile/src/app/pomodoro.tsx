import Ionicons from '@expo/vector-icons/Ionicons';
import * as Notifications from 'expo-notifications';
import { useSQLiteContext } from 'expo-sqlite';
import { useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { logPastActivity, nowLocalIso } from '@/db/repo';
import { emitDataChanged } from '@/notifications/bus';
import { Chip, Field, SlashHeader } from '@/ui/components';
import { C, glow, GRADIENT, SKEW, T, UNSKEW } from '@/ui/theme';

const PRESETS = [
  { label: '25 / 5', focus: 25, rest: 5 },
  { label: '50 / 10', focus: 50, rest: 10 },
  { label: '15 / 3', focus: 15, rest: 3 },
];

type Phase = 'idle' | 'focus' | 'rest';
const pad = (n: number) => String(n).padStart(2, '0');

/**
 * Pomodoro: el tiempo se calcula con la hora de fin (no con un contador), así no se desfasa
 * si el teléfono bloquea la pantalla. Al terminar el enfoque se guarda como actividad "estudio".
 */
export default function PomodoroScreen() {
  const db = useSQLiteContext();
  const [preset, setPreset] = useState(PRESETS[0]);
  const [topic, setTopic] = useState('');
  const [phase, setPhase] = useState<Phase>('idle');
  const [endsAt, setEndsAt] = useState<number | null>(null);
  const [startedAt, setStartedAt] = useState<string | null>(null);
  const [done, setDone] = useState(0);
  const [now, setNow] = useState(() => Date.now());
  const notifId = useRef<string | null>(null);
  const phaseRef = useRef<Phase>('idle');
  const endsRef = useRef<number | null>(null);
  const onEndRef = useRef<() => void>(() => {});

  useEffect(() => {
    if (phase === 'idle') return;
    const id = setInterval(() => {
      const t = Date.now();
      setNow(t);
      if (endsRef.current != null && t >= endsRef.current) {
        endsRef.current = null;
        onEndRef.current();
      }
    }, 500);
    return () => clearInterval(id);
  }, [phase]);

  const scheduleEnd = async (seconds: number, title: string, body: string) => {
    if (notifId.current) await Notifications.cancelScheduledNotificationAsync(notifId.current);
    notifId.current = await Notifications.scheduleNotificationAsync({
      content: { title, body },
      trigger: {
        type: Notifications.SchedulableTriggerInputTypes.DATE,
        date: new Date(Date.now() + seconds * 1000),
        channelId: 'recordatorios',
      },
    });
  };

  const startFocus = async () => {
    const end = Date.now() + preset.focus * 60_000;
    phaseRef.current = 'focus';
    endsRef.current = end;
    setPhase('focus');
    setEndsAt(end);
    setStartedAt(nowLocalIso());
    setNow(Date.now());
    await scheduleEnd(preset.focus * 60, '🍅 Pomodoro terminado', 'Toma tu descanso. Ya quedó registrado.');
  };

  const finishFocus = async (completed: boolean) => {
    if (startedAt) {
      await logPastActivity(db, {
        activity: completed ? 'Pomodoro' : 'Estudio',
        category: 'estudio',
        startedAt,
        endedAt: nowLocalIso(),
        note: topic.trim() || null,
        source: 'pomodoro',
      });
      emitDataChanged();
    }
    if (completed) setDone((d) => d + 1);
  };

  const startRest = async () => {
    const end = Date.now() + preset.rest * 60_000;
    phaseRef.current = 'rest';
    endsRef.current = end;
    setPhase('rest');
    setEndsAt(end);
    setNow(Date.now());
    await scheduleEnd(preset.rest * 60, 'Descanso terminado', 'De vuelta al enfoque.');
  };

  const stop = async () => {
    if (phase === 'focus') await finishFocus(false);
    if (notifId.current) await Notifications.cancelScheduledNotificationAsync(notifId.current);
    notifId.current = null;
    phaseRef.current = 'idle';
    endsRef.current = null;
    setPhase('idle');
    setEndsAt(null);
    setStartedAt(null);
  };

  const remaining = endsAt ? Math.max(0, Math.round((endsAt - now) / 1000)) : preset.focus * 60;

  // Qué hacer cuando el tiempo llega a 0 (lo llama el intervalo). Se actualiza después de cada render.
  useEffect(() => {
    onEndRef.current = () => {
      if (phaseRef.current === 'focus') {
        void finishFocus(true).then(startRest);
      } else {
        phaseRef.current = 'idle';
        setPhase('idle');
        setEndsAt(null);
      }
    };
  });

  const total = (phase === 'rest' ? preset.rest : preset.focus) * 60;
  const progress = phase === 'idle' ? 0 : 1 - remaining / total;
  const color = phase === 'rest' ? C.violet : C.acid;

  return (
    <SafeAreaView style={s.screen} edges={['top', 'bottom']}>
      <View style={{ padding: 18, flex: 1, gap: 16 }}>
        <SlashHeader kicker={`Estudio · ${done} pomodoro${done === 1 ? '' : 's'} hoy en esta sesión`} title="Pomodoro" menu />

        {phase === 'idle' ? (
          <>
            <View style={{ flexDirection: 'row', gap: 8 }}>
              {PRESETS.map((p) => (
                <Chip key={p.label} label={p.label} selected={preset === p} onPress={() => setPreset(p)} />
              ))}
            </View>
            <Field label="¿Qué vas a estudiar?" value={topic} onChangeText={setTopic} placeholder="Spring Boot, inglés, entrevista..." />
          </>
        ) : (
          <Text style={[T.label, { color, textAlign: 'center' }]}>{phase === 'focus' ? `Enfoque · ${topic || 'estudio'}` : 'Descanso'}</Text>
        )}

        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 18 }}>
          <View style={[s.dial, { borderColor: color, boxShadow: glow(color === C.acid ? 'rgba(61,180,255,0.6)' : 'rgba(164,123,255,0.6)', 40) }]}>
            <Text style={[s.time, { textShadowColor: color }]}>
              {pad(Math.floor(remaining / 60))}:{pad(remaining % 60)}
            </Text>
          </View>
          <View style={{ width: '80%', height: 8, backgroundColor: C.panelHi, transform: [{ skewX: SKEW }] }}>
            <View style={{ width: `${progress * 100}%`, height: '100%', backgroundColor: color, boxShadow: glow(color, 10) }} />
          </View>
        </View>

        <View style={{ flexDirection: 'row', gap: 12 }}>
          {phase === 'idle' ? (
            <Pressable onPress={startFocus} style={{ flex: 1 }}>
              <View style={[s.btn, { backgroundColor: C.acid, borderColor: C.acid, boxShadow: glow('rgba(61,180,255,0.5)', 18) }]}>
                <View style={s.btnInner}>
                  <Ionicons name="play" size={20} color={C.acidInk} />
                  <Text style={[s.btnText, { color: C.acidInk }]}>Empezar</Text>
                </View>
              </View>
            </Pressable>
          ) : (
            <Pressable onPress={stop} style={{ flex: 1 }}>
              <View style={s.btn}>
                <View style={s.btnInner}>
                  <Ionicons name="stop" size={20} color={C.text} />
                  <Text style={s.btnText}>{phase === 'focus' ? 'Parar (guarda lo estudiado)' : 'Terminar descanso'}</Text>
                </View>
              </View>
            </Pressable>
          )}
        </View>
      </View>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: C.bg, experimental_backgroundImage: GRADIENT.screen },
  dial: {
    width: 250,
    height: 250,
    borderRadius: 125,
    borderWidth: 4,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: C.panel,
  },
  time: { fontSize: 64, fontWeight: '900', fontStyle: 'italic', color: C.text, textShadowRadius: 22, fontVariant: ['tabular-nums'] },
  btn: { borderWidth: 2, borderColor: C.text, paddingVertical: 15, transform: [{ skewX: SKEW }] },
  btnInner: { flexDirection: 'row', gap: 8, alignItems: 'center', justifyContent: 'center', transform: [{ skewX: UNSKEW }] },
  btnText: { color: C.text, fontWeight: '900', fontStyle: 'italic', textTransform: 'uppercase', letterSpacing: 1 },
});
