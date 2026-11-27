// Aviso mínimo "los datos cambiaron" para que las pantallas abiertas se recarguen
// cuando llega una notificación mientras la app está en uso.
const listeners = new Set<() => void>();

export function onDataChanged(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function emitDataChanged(): void {
  listeners.forEach((l) => l());
}
