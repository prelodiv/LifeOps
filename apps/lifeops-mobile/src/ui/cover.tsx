import Ionicons from '@expo/vector-icons/Ionicons';
import type { ComponentProps } from 'react';
import { Image, StyleSheet, Text, View } from 'react-native';

import type { LibraryItem } from '@/db/repo';

import { posterSource } from './posters';

import { C, glow } from './theme';

type IconName = ComponentProps<typeof Ionicons>['name'];

export const KIND_META: Record<string, { label: string; icon: IconName; color: string; gradient: string }> = {
  pelicula: { label: 'Película', icon: 'film', color: '#8247FF', gradient: 'linear-gradient(160deg, #3B1BA8 0%, #12082E 100%)' },
  serie: { label: 'Serie', icon: 'tv', color: '#3DB4FF', gradient: 'linear-gradient(160deg, #0E4C8C 0%, #071226 100%)' },
  libro: { label: 'Libro', icon: 'book', color: '#E0B46B', gradient: 'linear-gradient(160deg, #5A3A12 0%, #150D05 100%)' },
  anime: { label: 'Anime', icon: 'sparkles', color: '#E048FF', gradient: 'linear-gradient(160deg, #6A1A86 0%, #16061E 100%)' },
  juego: { label: 'Juego', icon: 'game-controller', color: '#5CE1C6', gradient: 'linear-gradient(160deg, #0F5A55 0%, #051614 100%)' },
  otro: { label: 'Otro', icon: 'albums', color: '#9C98CC', gradient: 'linear-gradient(160deg, #2E2B55 0%, #0B0A1A 100%)' },
};

/** Nota con un decimal: 7 → "7.0", 8.5 → "8.5". */
export const formatRating = (r: number) => r.toFixed(1);

/** Portada: la foto si existe; si no, una portada generada con el título y el tipo. */
export function Cover({ item, width }: { item: Pick<LibraryItem, 'title' | 'kind' | 'cover_uri' | 'rating' | 'status'>; width: number }) {
  const meta = KIND_META[item.kind] ?? KIND_META.otro;
  const height = width * 1.5;
  return (
    <View style={[s.cover, { width, height, borderColor: meta.color, boxShadow: glow(`${meta.color}66`, 14) }]}>
      {item.cover_uri ? (
        <Image source={posterSource(item.cover_uri)} style={StyleSheet.absoluteFill} resizeMode="cover" />
      ) : (
        <View style={[StyleSheet.absoluteFill, { experimental_backgroundImage: meta.gradient, padding: 10, justifyContent: 'space-between' }]}>
          <Ionicons name={meta.icon} size={width * 0.22} color={meta.color} />
          <Text style={[s.generatedTitle, { fontSize: Math.max(12, width * 0.13) }]} numberOfLines={4}>
            {item.title}
          </Text>
          <View style={{ height: 3, width: '60%', backgroundColor: meta.color }} />
        </View>
      )}
      {item.rating != null ? (
        <View style={[s.rating, { backgroundColor: meta.color }]}>
          <Text style={s.ratingText}>{formatRating(item.rating)}</Text>
        </View>
      ) : null}
      {item.status === 'en_curso' ? (
        <View style={s.ribbon}>
          <Text style={s.ribbonText}>EN CURSO</Text>
        </View>
      ) : item.status === 'pendiente' ? (
        <View style={[s.ribbon, { backgroundColor: C.faint }]}>
          <Text style={s.ribbonText}>PENDIENTE</Text>
        </View>
      ) : null}
    </View>
  );
}

const s = StyleSheet.create({
  cover: { borderWidth: 1.5, overflow: 'hidden', backgroundColor: C.panel },
  generatedTitle: { color: '#FFFFFF', fontWeight: '900', fontStyle: 'italic', lineHeight: undefined },
  rating: { position: 'absolute', top: 6, right: 6, minWidth: 26, height: 26, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 4 },
  ratingText: { color: '#05050E', fontWeight: '900', fontSize: 13 },
  ribbon: { position: 'absolute', bottom: 0, left: 0, right: 0, backgroundColor: C.acid, paddingVertical: 2, alignItems: 'center' },
  ribbonText: { color: C.acidInk, fontWeight: '900', fontSize: 9, letterSpacing: 1 },
});
