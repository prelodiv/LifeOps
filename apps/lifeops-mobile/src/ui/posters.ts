// Pósters oficiales (imagen de marketing) sin clave de API:
//   series y anime → TVMaze        (api.tvmaze.com)
//   libros         → Open Library  (openlibrary.org)
//   películas y lo demás → Wikipedia en inglés (el póster va en la ficha; la española no los tiene)
// Las imágenes se descargan a la carpeta de la app: así se ven sin internet y no dependen del enlace.
import { Directory, File, Paths } from 'expo-file-system';
import type { SQLiteDatabase } from 'expo-sqlite';

import { setLibraryCover, type LibraryItem } from '@/db/repo';

/** Wikimedia rechaza peticiones sin un User-Agent que identifique la app (403 con el de okhttp). */
export const POSTER_HEADERS = { 'User-Agent': 'LiveOps/0.1 (app personal; React Native)' };

export interface PosterOption {
  url: string;
  title: string;
  subtitle: string;
}

const isRemote = (uri: string | null | undefined): uri is string => !!uri && /^https?:\/\//.test(uri);

async function getJson<T>(url: string): Promise<T | null> {
  try {
    const res = await fetch(url, { headers: POSTER_HEADERS });
    return res.ok ? ((await res.json()) as T) : null;
  } catch {
    return null;
  }
}

/** Quita lo que no sirve para buscar: "(El lirio de la araña roja)" o "Película:". */
const cleanQuery = (title: string) => title.replace(/\(.*?\)/g, ' ').replace(/\s+/g, ' ').trim();

async function searchTvMaze(q: string): Promise<PosterOption[]> {
  type R = { show: { name: string; premiered: string | null; network?: { name: string } | null; webChannel?: { name: string } | null; image: { original: string } | null } }[];
  const data = await getJson<R>(`https://api.tvmaze.com/search/shows?q=${encodeURIComponent(q)}`);
  return (data ?? [])
    .filter((r) => r.show.image?.original)
    .map((r) => ({
      url: r.show.image!.original,
      title: r.show.name,
      subtitle: [r.show.premiered?.slice(0, 4), r.show.webChannel?.name ?? r.show.network?.name].filter(Boolean).join(' · '),
    }));
}

async function searchOpenLibrary(q: string): Promise<PosterOption[]> {
  type R = { docs: { title: string; author_name?: string[]; first_publish_year?: number; cover_i?: number }[] };
  const data = await getJson<R>(`https://openlibrary.org/search.json?q=${encodeURIComponent(q)}&limit=12&fields=title,author_name,first_publish_year,cover_i`);
  return (data?.docs ?? [])
    .filter((d) => d.cover_i)
    .map((d) => ({
      url: `https://covers.openlibrary.org/b/id/${d.cover_i}-L.jpg`,
      title: d.title,
      subtitle: [d.author_name?.[0], d.first_publish_year].filter(Boolean).join(' · '),
    }));
}

/** Busca en la Wikipedia en inglés, y también en la española para traducir títulos ("Los Juegos del Hambre…"). */
async function searchWikipedia(q: string): Promise<PosterOption[]> {
  type Search = { query?: { search: { title: string }[] } };
  type Links = { query?: { pages: Record<string, { langlinks?: { '*': string }[] }> } };
  const api = (lang: string, params: string) => `https://${lang}.wikipedia.org/w/api.php?format=json&origin=*&${params}`;

  const [en, es] = await Promise.all([
    getJson<Search>(api('en', `action=query&list=search&srlimit=6&srsearch=${encodeURIComponent(q)}`)),
    getJson<Links>(api('es', `action=query&generator=search&gsrlimit=4&gsrsearch=${encodeURIComponent(q)}&prop=langlinks&lllang=en`)),
  ]);
  const titles = new Set<string>();
  for (const p of Object.values(es?.query?.pages ?? {})) for (const l of p.langlinks ?? []) titles.add(l['*']);
  for (const s of en?.query?.search ?? []) titles.add(s.title);

  type Summary = { title: string; description?: string; originalimage?: { source: string }; thumbnail?: { source: string } };
  const summaries = await Promise.all(
    [...titles].slice(0, 8).map((t) => getJson<Summary>(`https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(t.replace(/ /g, '_'))}`)),
  );
  return summaries
    .filter((s): s is Summary => !!s && !!(s.originalimage ?? s.thumbnail))
    .map((s) => ({
      url: (s.originalimage ?? s.thumbnail)!.source.split('?')[0],
      title: s.title,
      subtitle: s.description ?? 'Wikipedia',
    }));
}

/** Opciones de póster para un título, según el tipo de obra. */
export async function searchPosters(kind: string, title: string): Promise<PosterOption[]> {
  const q = cleanQuery(title);
  if (!q) return [];
  let results: PosterOption[];
  if (kind === 'serie' || kind === 'anime') {
    results = await searchTvMaze(q);
    if (results.length === 0) results = await searchWikipedia(q);
  } else if (kind === 'libro') {
    results = await searchOpenLibrary(q);
  } else {
    results = await searchWikipedia(`${q}${kind === 'pelicula' ? ' film' : ''}`);
    if (results.length === 0) results = await searchWikipedia(q);
  }
  const seen = new Set<string>();
  return results.filter((r) => (seen.has(r.url) ? false : (seen.add(r.url), true))).slice(0, 9);
}

/** Descarga un póster a la carpeta de la app y devuelve la ruta local. */
export async function downloadPoster(url: string): Promise<string> {
  const dir = new Directory(Paths.document, 'portadas');
  dir.create({ idempotent: true, intermediates: true });
  const ext = /\.png($|\?)/i.test(url) ? 'png' : 'jpg';
  const target = new File(dir, `poster-${Date.now()}-${Math.round(Math.random() * 1e6)}.${ext}`);
  const file = await File.downloadFileAsync(url, target, { headers: POSTER_HEADERS, idempotent: true });
  return file.uri;
}

/** Pasa a local los pósters que todavía son enlaces (los de la carga inicial o si falló la descarga). */
export async function cachePosters(db: SQLiteDatabase, items: LibraryItem[]): Promise<boolean> {
  let changed = false;
  for (const item of items) {
    if (!isRemote(item.cover_uri)) continue;
    try {
      await setLibraryCover(db, item.id, await downloadPoster(item.cover_uri));
      changed = true;
    } catch {
      // Sin internet: se queda el enlace y se intenta la próxima vez.
    }
  }
  return changed;
}

/** Fuente para <Image>: si es un enlace, con el User-Agent que pide Wikimedia. */
export const posterSource = (uri: string) => (isRemote(uri) ? { uri, headers: POSTER_HEADERS } : { uri });
