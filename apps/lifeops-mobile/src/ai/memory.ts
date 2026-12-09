// Memoria de Saiky: datos que Deivid le pide recordar ("mi jefe se llama…", "no me sermonees con la comida").
// Se inyectan en las instrucciones de cada conversación, así Saiky los sabe sin buscarlos.

import type { SQLiteDatabase } from 'expo-sqlite';

import { nowLocalIso } from '@/db/repo';

export interface Memory {
  id: number;
  fact: string;
  created_at: string;
}

const MAX_FACTS = 60;

export async function addMemory(db: SQLiteDatabase, fact: string): Promise<number> {
  const clean = fact.trim().slice(0, 300);
  if (!clean) throw new Error('El recuerdo está vacío.');
  const dup = await db.getFirstAsync<{ id: number }>('SELECT id FROM saiky_memory WHERE lower(fact) = lower(?)', clean);
  if (dup) return dup.id;
  const r = await db.runAsync('INSERT INTO saiky_memory (fact, created_at) VALUES (?, ?)', clean, nowLocalIso());
  return r.lastInsertRowId;
}

export const deleteMemory = (db: SQLiteDatabase, id: number) => db.runAsync('DELETE FROM saiky_memory WHERE id = ?', id);

export const getMemories = (db: SQLiteDatabase) =>
  db.getAllAsync<Memory>('SELECT * FROM saiky_memory ORDER BY id DESC LIMIT ?', MAX_FACTS);

/** Bloque para las instrucciones: "#3 Deivid prefiere…". */
export async function memoryBlock(db: SQLiteDatabase): Promise<string> {
  const list = await getMemories(db).catch(() => [] as Memory[]);
  if (!list.length) return '';
  return `\nLo que Deivid te pidió recordar (úsalo sin repetírselo; para borrar uno usa olvidar con su #):\n${list
    .reverse()
    .map((m) => `- #${m.id} ${m.fact}`)
    .join('\n')}\n`;
}

// ─── Lo que Saiky no pudo hacer ──────────────────────────────────────────────
// Cada pedido imposible queda anotado con el motivo: es el backlog que sale del uso real.

export interface Gap {
  id: number;
  at: string;
  request: string;
  reason: string;
  detail: string | null;
}

export async function addGap(db: SQLiteDatabase, request: string, reason: string, detail: string | null): Promise<number> {
  const r = await db.runAsync('INSERT INTO saiky_gaps (at, request, reason, detail) VALUES (?, ?, ?, ?)', nowLocalIso(), request.slice(0, 200), reason, detail);
  return r.lastInsertRowId;
}

export const getGaps = (db: SQLiteDatabase, limit = 30) =>
  db.getAllAsync<Gap>('SELECT * FROM saiky_gaps ORDER BY id DESC LIMIT ?', limit);
