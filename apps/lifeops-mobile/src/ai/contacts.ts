import { Contact, ContactField, getPermissionsAsync, requestPermissionsAsync } from 'expo-contacts';

/** Error que Saiky puede explicar tal cual ("no encontré a X", "falta el permiso"). */
export class ContactError extends Error {}

const norm = (t: string) => t.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').trim();

/** Número en formato internacional sin "+": 3001234567 → 573001234567 (Colombia por defecto). */
export function toIntl(raw: string): string {
  const d = raw.replace(/\D/g, '');
  if (raw.trim().startsWith('+')) return d;
  if (d.length === 10 && d.startsWith('3')) return `57${d}`;
  if (d.startsWith('57') && d.length === 12) return d;
  return d;
}

/** Busca el contacto por nombre (o acepta un número) y devuelve su primer celular. */
export async function findPhone(query: string): Promise<{ name: string; number: string }> {
  if (/^\+?[\d\s-]{7,}$/.test(query)) return { name: query, number: toIntl(query) };
  let perm = await getPermissionsAsync();
  if (!perm.granted) perm = await requestPermissionsAsync();
  if (!perm.granted) throw new ContactError('Necesito permiso para leer tus contactos (te lo acabo de pedir; si lo negaste, actívalo en Ajustes del teléfono → Apps → LiveOps → Permisos).');
  const q = norm(query);
  const found = await Contact.getAllDetails([ContactField.FULL_NAME, ContactField.PHONES] as const, { name: query.split(' ')[0], limit: 30 });
  const withPhone = found.filter((c) => c.phones && c.phones.length > 0);
  const best =
    withPhone.find((c) => norm(c.fullName ?? '') === q) ??
    withPhone.find((c) => norm(c.fullName ?? '').startsWith(q)) ??
    withPhone.find((c) => norm(c.fullName ?? '').includes(q)) ??
    withPhone[0];
  if (!best) throw new ContactError(`No encontré a "${query}" en tus contactos (o no tiene número).`);
  const phone = best.phones!.find((p) => /movil|mobile|cel/i.test(p.label ?? '')) ?? best.phones![0];
  return { name: best.fullName ?? query, number: toIntl(phone.number ?? '') };
}
