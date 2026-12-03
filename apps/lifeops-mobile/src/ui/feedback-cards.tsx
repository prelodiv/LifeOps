import Ionicons from '@expo/vector-icons/Ionicons';
import { useState } from 'react';
import { Pressable, Text, TextInput, View } from 'react-native';

import type { ReviewInput } from '@/ai/feedback-cadence';

import { C, SKEW, T } from './theme';

/** Feedback rápido cada 3–4 acciones: ⚡ Power up / Power down sobre la última respuesta. */
export function QuickFeedbackCard({ onRate, onSkip }: { onRate: (r: 1 | -1) => void; onSkip: () => void }) {
  return (
    <View style={{ borderWidth: 2, borderColor: C.hot, backgroundColor: C.panel, padding: 14, gap: 10 }}>
      <Text style={[T.label, { color: C.hot }]}>⚡ ¿Cómo lo hice en lo último?</Text>
      <View style={{ flexDirection: 'row', gap: 10 }}>
        <PowerButton up onPress={() => onRate(1)} />
        <PowerButton up={false} onPress={() => onRate(-1)} />
      </View>
      <Pressable onPress={onSkip} hitSlop={8} style={{ alignSelf: 'center' }}>
        <Text style={[T.small, { fontSize: 11 }]}>Ahora no</Text>
      </Pressable>
    </View>
  );
}

function PowerButton({ up, onPress }: { up: boolean; onPress: () => void }) {
  const color = up ? C.acid : C.magenta;
  return (
    <Pressable onPress={onPress} style={{ flex: 1 }}>
      {({ pressed }) => (
        <View
          style={{
            borderWidth: 2,
            borderColor: color,
            paddingVertical: 12,
            alignItems: 'center',
            gap: 4,
            transform: [{ skewX: SKEW }, { scale: pressed ? 0.95 : 1 }],
            backgroundColor: pressed ? `${color}33` : 'transparent',
          }}>
          <Ionicons name={up ? 'flash' : 'flash-off'} size={26} color={color} />
          <Text style={{ color, fontWeight: '900', fontStyle: 'italic', letterSpacing: 1 }}>{up ? 'POWER UP' : 'POWER DOWN'}</Text>
        </View>
      )}
    </Pressable>
  );
}

const DIMENSIONS: { key: keyof Omit<ReviewInput, 'note'>; label: string }[] = [
  { key: 'understood', label: '¿Entendió lo que le pedí?' },
  { key: 'actions', label: '¿Las acciones quedaron bien registradas?' },
  { key: 'speed', label: '¿Fue rápido?' },
  { key: 'tone', label: '¿Me gustó cómo me habló?' },
];

/** Revisión estructurada cada 7–8 acciones. */
export function ReviewCard({ onSubmit, onSkip }: { onSubmit: (r: ReviewInput) => void; onSkip: () => void }) {
  const [values, setValues] = useState<Record<string, number | null>>({ understood: null, actions: null, speed: null, tone: null });
  const [note, setNote] = useState('');
  const complete = DIMENSIONS.every((d) => values[d.key] != null);

  return (
    <View style={{ borderWidth: 2, borderColor: C.acid, backgroundColor: C.panel, padding: 14, gap: 12 }}>
      <Text style={[T.label, { color: C.acid }]}>Revisión de Saiky · últimas acciones</Text>
      <Text style={[T.small, { fontSize: 12 }]}>1 = muy mal · 5 = perfecto. Esto me dice qué mejorar primero.</Text>
      {DIMENSIONS.map((d) => (
        <View key={d.key} style={{ gap: 6 }}>
          <Text style={[T.body, { fontSize: 14 }]}>{d.label}</Text>
          <View style={{ flexDirection: 'row', gap: 6 }}>
            {[1, 2, 3, 4, 5].map((n) => {
              const on = values[d.key] === n;
              return (
                <Pressable key={n} onPress={() => setValues((v) => ({ ...v, [d.key]: n }))} style={{ flex: 1 }} hitSlop={4}>
                  <View
                    style={{
                      height: 32,
                      alignItems: 'center',
                      justifyContent: 'center',
                      transform: [{ skewX: SKEW }],
                      backgroundColor: on ? (n <= 2 ? C.magenta : n === 3 ? C.amber : C.acid) : C.panelHi,
                    }}>
                    <Text style={{ color: on ? '#05050E' : C.dim, fontWeight: '900' }}>{n}</Text>
                  </View>
                </Pressable>
              );
            })}
          </View>
        </View>
      ))}
      <TextInput
        value={note}
        onChangeText={setNote}
        placeholder="¿Qué debería hacer distinto? (opcional)"
        placeholderTextColor={C.faint}
        multiline
        style={{ minHeight: 60, borderWidth: 1, borderColor: C.line, backgroundColor: C.panelHi, color: C.text, padding: 10, fontSize: 15, textAlignVertical: 'top' }}
      />
      <View style={{ flexDirection: 'row', gap: 10 }}>
        <Pressable
          disabled={!complete}
          onPress={() =>
            onSubmit({
              understood: values.understood,
              actions: values.actions,
              speed: values.speed,
              tone: values.tone,
              note: note.trim() || null,
            })
          }
          style={{ flex: 1, opacity: complete ? 1 : 0.4 }}>
          <View style={{ backgroundColor: C.acid, paddingVertical: 12, alignItems: 'center', transform: [{ skewX: SKEW }] }}>
            <Text style={{ color: C.acidInk, fontWeight: '900', fontStyle: 'italic' }}>ENVIAR</Text>
          </View>
        </Pressable>
        <Pressable onPress={onSkip} style={{ flex: 1 }}>
          <View style={{ borderWidth: 1, borderColor: C.line, paddingVertical: 12, alignItems: 'center', transform: [{ skewX: SKEW }] }}>
            <Text style={{ color: C.dim, fontWeight: '900', fontStyle: 'italic' }}>AHORA NO</Text>
          </View>
        </Pressable>
      </View>
    </View>
  );
}
