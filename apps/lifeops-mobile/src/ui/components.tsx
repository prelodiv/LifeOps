import Ionicons from '@expo/vector-icons/Ionicons';
import { router } from 'expo-router';
import { useEffect, useState, type ReactNode } from 'react';
import {
  Animated,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  type StyleProp,
  type TextInputProps,
  type ViewStyle,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { C, glow, GRADIENT, SKEW, T, UNSKEW } from './theme';

// ─── Pantalla ────────────────────────────────────────────────────────────────

export function Screen({ children, scroll = true }: { children: ReactNode; scroll?: boolean }) {
  return (
    <SafeAreaView style={s.screen} edges={['top']}>
      {scroll ? (
        <ScrollView contentContainerStyle={s.scrollContent} keyboardShouldPersistTaps="handled">
          {children}
        </ScrollView>
      ) : (
        <View style={[s.scrollContent, { flex: 1 }]}>{children}</View>
      )}
    </SafeAreaView>
  );
}

/** Título con doble franja inclinada (roja + ácida): la firma visual de la app. */
export function SlashHeader({
  kicker,
  title,
  right,
  menu = false,
}: {
  kicker?: string;
  title: string;
  right?: ReactNode;
  /** Muestra el botón para volver al menú principal. */
  menu?: boolean;
}) {
  return (
    <View style={s.headerRow}>
      <View style={{ flex: 1 }}>
        {kicker ? <Text style={[T.label, { color: C.acid, marginBottom: 4 }]}>{kicker}</Text> : null}
        <View style={s.headerTitleWrap}>
          <View style={s.headerSlashAcid} />
          <View style={s.headerSlash} />
          <Text style={T.h1}>{title}</Text>
        </View>
      </View>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 16 }}>
        {right}
        {menu ? (
          <Pressable onPress={() => router.dismissTo('/')} hitSlop={12} accessibilityLabel="Menú principal">
            <View style={s.menuBtn}>
              <Ionicons name="grid" size={18} color={C.text} style={{ transform: [{ skewX: UNSKEW }] }} />
            </View>
          </Pressable>
        ) : null}
      </View>
    </View>
  );
}

// ─── Panel inclinado ─────────────────────────────────────────────────────────

export function Panel({
  children,
  accent = C.line,
  style,
  onPress,
}: {
  children: ReactNode;
  accent?: string;
  style?: StyleProp<ViewStyle>;
  onPress?: () => void;
}) {
  const body = (
    <View style={[s.panel, style]}>
      <View style={[s.panelBg, { borderColor: C.line }]} />
      <View style={[s.panelStripe, { backgroundColor: accent, boxShadow: glow(accent, 12) }]} />
      <View style={{ padding: 16, paddingLeft: 20 }}>{children}</View>
    </View>
  );
  if (!onPress) return body;
  return (
    <Pressable onPress={onPress} style={({ pressed }) => ({ opacity: pressed ? 0.75 : 1, transform: [{ scale: pressed ? 0.985 : 1 }] })}>
      {body}
    </Pressable>
  );
}

// ─── Barra de vida ───────────────────────────────────────────────────────────

export function HpBar({ ratio, color = C.hot, height = 10 }: { ratio: number; color?: string; height?: number }) {
  const clamped = Math.max(0, Math.min(1, ratio));
  const [anim] = useState(() => new Animated.Value(0));
  useEffect(() => {
    Animated.timing(anim, { toValue: clamped, duration: 700, useNativeDriver: false }).start();
  }, [anim, clamped]);
  return (
    <View style={[s.hpTrack, { height }]}>
      <Animated.View
        style={{
          height: '100%',
          backgroundColor: color,
          boxShadow: glow(color, 10),
          width: anim.interpolate({ inputRange: [0, 1], outputRange: ['0%', '100%'] }),
        }}
      />
      {[0.25, 0.5, 0.75].map((t) => (
        <View key={t} style={[s.hpTick, { left: `${t * 100}%` }]} />
      ))}
    </View>
  );
}

// ─── Botones ─────────────────────────────────────────────────────────────────

type BtnVariant = 'primary' | 'danger' | 'ghost';

export function Btn({
  label,
  onPress,
  variant = 'primary',
  icon,
  style,
}: {
  label: string;
  onPress: () => void;
  variant?: BtnVariant;
  icon?: ReactNode;
  style?: StyleProp<ViewStyle>;
}) {
  const bg = variant === 'primary' ? C.acid : variant === 'danger' ? C.magenta : 'transparent';
  const fg = variant === 'primary' ? C.acidInk : variant === 'danger' ? '#fff' : C.text;
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      style={({ pressed }) => [{ transform: [{ scale: pressed ? 0.96 : 1 }] }, style]}>
      <View
        style={[
          s.btn,
          { backgroundColor: bg, borderColor: variant === 'ghost' ? C.line : bg },
          variant === 'primary' && { boxShadow: glow('rgba(61,180,255,0.45)', 18) },
          variant === 'danger' && { boxShadow: glow('rgba(224,72,255,0.5)', 18) },
        ]}>
        <View style={[s.btnInner]}>
          {icon}
          <Text style={[s.btnText, { color: fg }]}>{label}</Text>
        </View>
      </View>
    </Pressable>
  );
}

// ─── Formularios ─────────────────────────────────────────────────────────────

export function Field({ label, hint, ...props }: TextInputProps & { label: string; hint?: string }) {
  return (
    <View style={{ gap: 6 }}>
      <Text style={T.label}>{label}</Text>
      <TextInput placeholderTextColor={C.faint} style={s.input} {...props} />
      {hint ? <Text style={[T.small, { fontSize: 12 }]}>{hint}</Text> : null}
    </View>
  );
}

export function Chip({ label, selected, onPress, color = C.acid }: { label: string; selected: boolean; onPress: () => void; color?: string }) {
  return (
    <Pressable onPress={onPress}>
      <View style={[s.chip, selected && { backgroundColor: color, borderColor: color }]}>
        <Text style={[s.chipText, selected && { color: C.acidInk }]}>{label}</Text>
      </View>
    </Pressable>
  );
}

export function Tag({ label, color = C.dim }: { label: string; color?: string }) {
  return (
    <View style={[s.tag, { borderColor: color }]}>
      <Text style={[s.tagText, { color }]}>{label}</Text>
    </View>
  );
}

export function Stat({ label, value, color = C.text, sub }: { label: string; value: string; color?: string; sub?: string }) {
  return (
    <View style={{ gap: 2 }}>
      <Text style={T.label}>{label}</Text>
      <Text style={[T.num, { fontSize: 22, color }]}>{value}</Text>
      {sub ? <Text style={[T.small, { fontSize: 12 }]}>{sub}</Text> : null}
    </View>
  );
}

export function Empty({ title, body }: { title: string; body: string }) {
  return (
    <View style={{ paddingVertical: 24, alignItems: 'center', gap: 6 }}>
      <Text style={[T.h2, { color: C.dim }]}>{title}</Text>
      <Text style={[T.small, { textAlign: 'center' }]}>{body}</Text>
    </View>
  );
}

export function SectionLabel({ children, right }: { children: string; right?: ReactNode }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 8 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <View style={{ width: 14, height: 3, backgroundColor: C.acid, transform: [{ skewX: SKEW }] }} />
        <Text style={T.label}>{children}</Text>
      </View>
      {right}
    </View>
  );
}

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: C.bg, experimental_backgroundImage: GRADIENT.screen },
  scrollContent: { padding: 18, paddingBottom: 120, gap: 14 },
  headerRow: { flexDirection: 'row', alignItems: 'flex-end', gap: 12, marginBottom: 4 },
  headerTitleWrap: { alignSelf: 'flex-start', paddingHorizontal: 8, marginTop: 2 },
  headerSlash: {
    boxShadow: glow(C.hot, 20),
    experimental_backgroundImage: GRADIENT.band,
    position: 'absolute',
    left: -4,
    right: -14,
    bottom: 2,
    height: 20,
    backgroundColor: C.hot,
    transform: [{ skewX: SKEW }],
  },
  headerSlashAcid: {
    boxShadow: glow(C.acid, 12),
    position: 'absolute',
    left: 10,
    right: -26,
    bottom: -4,
    height: 6,
    backgroundColor: C.acid,
    transform: [{ skewX: SKEW }],
  },
  menuBtn: {
    boxShadow: glow('rgba(130,71,255,0.7)', 12),
    width: 40,
    height: 36,
    borderWidth: 1.5,
    borderColor: C.text,
    alignItems: 'center',
    justifyContent: 'center',
    transform: [{ skewX: SKEW }],
  },
  panel: { position: 'relative' },
  panelBg: {
    ...StyleSheet.absoluteFill,
    backgroundColor: C.panel,
    experimental_backgroundImage: GRADIENT.panel,
    borderWidth: 1,
    transform: [{ skewX: '-3deg' }],
  },
  panelStripe: {
    position: 'absolute',
    left: 2,
    top: 0,
    bottom: 0,
    width: 4,
    transform: [{ skewX: '-3deg' }],
  },
  hpTrack: {
    backgroundColor: '#1E1E2C',
    overflow: 'hidden',
    transform: [{ skewX: SKEW }],
    borderWidth: 1,
    borderColor: '#2E2E44',
  },
  hpTick: { position: 'absolute', top: 0, bottom: 0, width: 1, backgroundColor: 'rgba(0,0,0,0.5)' },
  btn: {
    paddingVertical: 12,
    paddingHorizontal: 18,
    borderWidth: 1.5,
    transform: [{ skewX: SKEW }],
    alignItems: 'center',
  },
  btnInner: { flexDirection: 'row', alignItems: 'center', gap: 8, transform: [{ skewX: UNSKEW }] },
  btnText: { fontWeight: '900', fontStyle: 'italic', fontSize: 15, letterSpacing: 1, textTransform: 'uppercase' },
  input: {
    backgroundColor: C.panelHi,
    borderWidth: 1,
    borderColor: C.line,
    color: C.text,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 16,
  },
  chip: {
    borderWidth: 1,
    borderColor: C.line,
    paddingHorizontal: 12,
    paddingVertical: 7,
    transform: [{ skewX: SKEW }],
  },
  chipText: { color: C.text, fontWeight: '800', fontSize: 13, transform: [{ skewX: UNSKEW }] },
  tag: { borderWidth: 1, paddingHorizontal: 6, paddingVertical: 2, alignSelf: 'flex-start' },
  tagText: { fontSize: 10, fontWeight: '900', letterSpacing: 1, textTransform: 'uppercase' },
});
