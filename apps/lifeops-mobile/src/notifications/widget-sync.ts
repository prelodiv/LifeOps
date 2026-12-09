import type { SQLiteDatabase } from 'expo-sqlite';

import { computeDayScore, scoreWord } from '@/domain/day-score';

import { updateWidget } from '../../modules/notification-listener';

/** Recalcula el puntaje del día y lo manda al widget de inicio. */
export async function refreshWidget(db: SQLiteDatabase): Promise<void> {
  const d = await computeDayScore(db);
  const todo = d.parts.find((p) => p.todo)?.todo;
  const parts = d.parts.map((p) => `${p.label} ${p.points}/${p.max}`).join(' · ');
  updateWidget({
    score: d.score,
    word: scoreWord(d.score),
    line: todo ? `${todo}` : parts,
    color: d.score == null ? '#8C88C0' : d.score >= 65 ? '#3DB4FF' : d.score >= 40 ? '#FFB547' : '#E048FF',
  });
}
