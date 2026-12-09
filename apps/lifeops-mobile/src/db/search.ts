import type { SQLiteDatabase } from 'expo-sqlite';

/**
 * Busca en TODO lo de Deivid: reseñas, metas y pasos, diario, memoria de Saiky, agenda, retos,
 * plata, comidas y actividades. Búsqueda por palabras (sin embeddings): barata, sin IA y basta para
 * "¿qué opiné de Fool Night?" o "¿cuándo fue lo de la moto?".
 */
export interface SearchHit {
  donde: string;
  fecha: string | null;
  texto: string;
}

// Palabras vacías que no ayudan a buscar.
const STOP = new Set(['que', 'qué', 'de', 'la', 'el', 'los', 'las', 'un', 'una', 'y', 'en', 'mi', 'me', 'lo', 'con', 'por', 'para', 'del', 'al', 'cuando', 'como', 'cual']);

const clip = (t: string | null, n = 220) => (t ?? '').replace(/\s+/g, ' ').slice(0, n);

export async function searchEverything(db: SQLiteDatabase, query: string, limit = 25): Promise<SearchHit[]> {
  const words = query
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter((w) => w.length > 2 && !STOP.has(w))
    .slice(0, 5);
  if (!words.length) return [];
  // Cada palabra tiene que aparecer en alguno de los campos (AND entre palabras).
  const where = (cols: string[]) => words.map(() => `(${cols.map((c) => `lower(COALESCE(${c},'')) LIKE ?`).join(' OR ')})`).join(' AND ');
  const args = (cols: string[]) => words.flatMap((w) => cols.map(() => `%${w}%`));

  const q = async <T,>(sql: string, cols: string[], map: (r: T) => SearchHit) =>
    (await db.getAllAsync<T>(sql.replace('$W', where(cols)), ...args(cols))).map(map);

  const groups = await Promise.all([
    q<{ title: string; kind: string; rating: number | null; opinion: string | null; finished_on: string | null }>(
      'SELECT title, kind, rating, opinion, finished_on FROM library_items WHERE $W ORDER BY finished_on DESC LIMIT 8',
      ['title', 'opinion', 'collection'],
      (r) => ({ donde: `colección (${r.kind})`, fecha: r.finished_on, texto: `${r.title}${r.rating != null ? ` · ${r.rating}/10` : ''}: ${clip(r.opinion)}` }),
    ),
    q<{ title: string; why: string | null; notes: string | null; status: string; created_at: string }>(
      'SELECT title, why, notes, status, created_at FROM goals WHERE $W LIMIT 5',
      ['title', 'why', 'notes'],
      (r) => ({ donde: `meta (${r.status})`, fecha: r.created_at.slice(0, 10), texto: `${r.title}. ${clip([r.why, r.notes].filter(Boolean).join(' · '))}` }),
    ),
    q<{ title: string; done_at: string | null }>(
      'SELECT title, done_at FROM goal_steps WHERE $W LIMIT 5',
      ['title'],
      (r) => ({ donde: 'paso de meta', fecha: r.done_at?.slice(0, 10) ?? null, texto: `${r.title}${r.done_at ? ' (hecho)' : ''}` }),
    ),
    q<{ date: string; text: string; mood: string | null }>(
      'SELECT date, text, mood FROM day_journal WHERE $W ORDER BY date DESC LIMIT 6',
      ['text'],
      (r) => ({ donde: 'diario', fecha: r.date, texto: clip(r.text, 300) }),
    ),
    q<{ fact: string; created_at: string }>(
      'SELECT fact, created_at FROM saiky_memory WHERE $W LIMIT 5',
      ['fact'],
      (r) => ({ donde: 'lo que me pediste recordar', fecha: r.created_at.slice(0, 10), texto: r.fact }),
    ),
    q<{ date: string; time: string | null; title: string; notes: string | null }>(
      'SELECT date, time, title, notes FROM events WHERE $W ORDER BY date DESC LIMIT 6',
      ['title', 'notes'],
      (r) => ({ donde: 'agenda', fecha: `${r.date}${r.time ? ` ${r.time}` : ''}`, texto: `${r.title}${r.notes ? ` · ${clip(r.notes, 120)}` : ''}` }),
    ),
    q<{ occurred_at: string; kind: string; amount: number; description: string | null; category: string | null }>(
      'SELECT occurred_at, kind, amount, description, category FROM transactions WHERE $W ORDER BY occurred_at DESC LIMIT 8',
      ['description', 'category'],
      (r) => ({ donde: `plata (${r.kind})`, fecha: r.occurred_at.slice(0, 10), texto: `$${r.amount.toLocaleString('es-CO')} · ${r.description ?? r.category ?? ''}` }),
    ),
    q<{ eaten_at: string; description: string | null; calories: number | null }>(
      'SELECT eaten_at, description, calories FROM meals WHERE $W ORDER BY eaten_at DESC LIMIT 5',
      ['description'],
      (r) => ({ donde: 'comida', fecha: r.eaten_at.slice(0, 10), texto: `${r.description ?? ''}${r.calories ? ` (~${r.calories} kcal)` : ''}` }),
    ),
    q<{ started_at: string; activity: string; note: string | null }>(
      'SELECT started_at, activity, note FROM activity_logs WHERE $W ORDER BY started_at DESC LIMIT 5',
      ['activity', 'note', 'category'],
      (r) => ({ donde: 'actividad', fecha: r.started_at.slice(0, 10), texto: `${r.activity}${r.note ? ` · ${clip(r.note, 120)}` : ''}` }),
    ),
    q<{ title: string }>('SELECT title FROM challenges WHERE $W LIMIT 3', ['title'], (r) => ({ donde: 'reto', fecha: null, texto: r.title })),
  ]);
  return groups.flat().slice(0, limit);
}
