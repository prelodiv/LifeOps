import Ionicons from '@expo/vector-icons/Ionicons';
import { router } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { addMarker } from '@/db/repo';

import { C, glow, SKEW, UNSKEW } from './theme';

/**
 * Botón de marcador: guarda la hora ANTES de preguntar qué fue.
 * Así el tiempo es exacto aunque tardes en elegir la etiqueta.
 */
export function MarkerButton({ bottom = 24 }: { bottom?: number }) {
  const db = useSQLiteContext();
  const mark = async () => {
    const id = await addMarker(db);
    router.push({ pathname: '/marcador', params: { id: String(id) } });
  };
  return (
    <Pressable onPress={mark} style={[s.wrap, { bottom }]} accessibilityLabel="Marcar ahora">
      {({ pressed }) => (
        <View style={[s.btn, pressed && { transform: [{ skewX: SKEW }, { scale: 0.94 }] }]}>
          <View style={{ transform: [{ skewX: UNSKEW }], flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <Ionicons name="flag" size={20} color={C.acidInk} />
            <Text style={s.text}>Marcar</Text>
          </View>
        </View>
      )}
    </Pressable>
  );
}

const s = StyleSheet.create({
  wrap: { position: 'absolute', right: 20 },
  btn: {
    backgroundColor: C.acid,
    paddingHorizontal: 20,
    paddingVertical: 14,
    transform: [{ skewX: SKEW }],
    boxShadow: glow(C.acid, 22),
  },
  text: { color: C.acidInk, fontWeight: '900', fontStyle: 'italic', textTransform: 'uppercase', letterSpacing: 1, fontSize: 16 },
});
