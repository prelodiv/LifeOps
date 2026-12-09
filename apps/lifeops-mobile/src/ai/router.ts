// Orquestador de Saiky — fase 2: router de intención con etiquetas.
//
// Cada herramienta pertenece a uno o más grupos (tags). Antes de llamar al modelo, el router mira el
// mensaje y elige qué grupos mandar. Ventajas: menos tokens por llamada (menos costo y latencia) y
// el modelo elige mejor porque ve 8–12 herramientas en vez de 40.
// Si no reconoce nada, manda todo (mejor gastar un poco más que dejar a Saiky sin manos).
// Los grupos de la conversación se acumulan: si primero habló de plata y luego de agenda, tiene ambos.

export type ToolTag = 'plata' | 'agenda' | 'salud' | 'coleccion' | 'metas' | 'retos' | 'ajustes' | 'telefono' | 'base';

export const TOOL_TAGS: Record<string, ToolTag[]> = {
  consultar_finanzas: ['plata'],
  listar_deudas: ['plata', 'metas'],
  registrar_gasto: ['plata'],
  registrar_ingreso: ['plata'],
  registrar_compra_tarjeta: ['plata'],
  registrar_pago_deuda: ['plata'],
  ajustar_saldo_deuda: ['plata'],
  ajustar_saldo_cuenta: ['plata'],
  crear_deuda: ['plata'],
  movimientos_detectados: ['plata'],
  ignorar_movimiento_detectado: ['plata'],
  consultar_agenda: ['agenda'],
  crear_evento: ['agenda'],
  gestionar_evento: ['agenda'],
  agregar_bloque_rutina: ['agenda'],
  registrar_marcador: ['agenda', 'salud'],
  registrar_actividad: ['agenda'],
  cronometro: ['agenda'],
  buscar_calorias: ['salud'],
  registrar_comida: ['salud'],
  registrar_ejercicio: ['salud'],
  registrar_medida_cuerpo: ['salud'],
  registrar_resena: ['coleccion'],
  consultar_coleccion: ['coleccion'],
  editar_resena: ['coleccion'],
  consultar_metas: ['metas'],
  abonar_meta: ['metas', 'plata'],
  marcar_paso_meta: ['metas'],
  crear_meta: ['metas'],
  agregar_paso_meta: ['metas'],
  cambiar_estado_meta: ['metas'],
  consultar_retos: ['retos'],
  marcar_reto: ['retos'],
  crear_reto: ['retos'],
  gestionar_reto: ['retos'],
  ajustar_limite: ['ajustes', 'plata', 'salud'],
  // Siempre van: corregir, ver la semana y la memoria.
  consultar_semana: ['base'],
  listar_registros_recientes: ['base'],
  borrar_registro: ['base'],
  recordar: ['base'],
  no_puedo: ['base'],
  registrar_sueno: ['salud', 'agenda'],
  consultar_sueno: ['salud', 'agenda'],
  consultar_pagos_mes: ['plata'],
  marcar_pago_fijo: ['plata'],
  crear_pago_fijo: ['plata'],
  poner_alarma: ['telefono', 'agenda'],
  controlar_musica: ['telefono'],
  abrir_spotify: ['telefono'],
  navegar_a: ['telefono'],
  escribir_whatsapp: ['telefono'],
  llamar: ['telefono'],
  datos_semana: ['base'],
  registro_del_dia: ['base'],
  buscar_en_mis_cosas: ['base'],
  registrar_animo: ['base'],
  estado_dieta_hoy: ['salud'],
  guardar_diario: ['base'],
  olvidar: ['base'],
};

const RULES: [ToolTag, RegExp][] = [
  ['plata', /\b(plata|pes[oa]s?|mil|lucas?|palos?|millon|pagu[eé]|pago|gast|compr|deud|rappi|falabella|bancolombia|nequi|saldo|tarjeta|cuota|ingreso|sueldo|quincena|presupuesto|banco|transfer|cobr|debo|prest|internet|servicio|suscrip|arriendo|factura|pagos? del mes|me falta pagar)/],
  ['agenda', /\b(agenda|evento|cita|reuni|recu[eé]rdame|ma[nñ]ana|hoy|semana|hora|rutina|cron[oó]metro|empec[eé]|termin[eé]|sal[ií]|llegu[eé]|despert|levant|dorm|acost|trabajo|casa|lol|genshin|jugu[eé]|estudi)/],
  ['salud', /\b(com[ií]|almor|desayun|cen[eé]|calor|kcal|gym|gimnasio|entren|pesas|cardio|corr[ií]|peso|kg|grasa|m[uú]sculo|medida|dieta|prote[ií]na|agua|sue[nñ]o|dorm|honor|smart ?fit|pasos)/],
  ['coleccion', /\b(pel[ií]cula|peli|serie|anime|libro|juego|videojuego|temporada|cap[ií]tulo|netflix|vi |le[ií] |jugu[eé]|nota|rese[nñ]a|colecci|p[oó]ster|calificaci)/],
  ['metas', /\b(meta|ahorr|moto|jap[oó]n|viaje|vivir solo|objetivo|abon|paso)/],
  ['retos', /\b(reto|racha|hoja de vida|cv|aprend|c[oó]digo|ejercicio de programaci|h[aá]bito|cumpl)/],
  ['telefono', /\b(cancion|musica|spotify|playlist|pon(me)? (a sonar|musica)|siguiente|anterior|pausa|volumen|alarma|despiertame|maps|ruta|llevame|navega|como llego|direccion|local|gasolinera|cerca|whats|wasa|guasap|escribele|mandale|mensaje|llama|marcale)/],
  ['ajustes', /\b(l[ií]mite|tope|meta diaria|configur|ajust)/],
];

/**
 * Escrituras de bajo riesgo que Saiky aplica sin pedir confirmación (si la autonomía está prendida):
 * se deshacen fácil y no tocan plata. Plata, saldos y borrados SIEMPRE se confirman.
 */
export const AUTO_APPLY = new Set([
  'registrar_marcador',
  'registrar_comida',
  'registrar_ejercicio',
  'registrar_actividad',
  'cronometro',
  'registrar_resena',
  'editar_resena',
  'registrar_medida_cuerpo',
  'marcar_reto',
  'gestionar_reto',
  'marcar_paso_meta',
  'agregar_paso_meta',
  'crear_evento',
  'gestionar_evento',
  'recordar',
  'poner_alarma',
  'controlar_musica',
  'abrir_spotify',
  'navegar_a',
  'registrar_sueno',
  'guardar_diario',
  'registrar_animo',
]);

/** Etiquetas para un mensaje. null = no se reconoció nada: se mandan todas las herramientas. */
export function routeTags(text: string, hasPhoto: boolean): Set<ToolTag> | null {
  const t = text.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
  const tags = new Set<ToolTag>();
  for (const [tag, re] of RULES) if (re.test(t)) tags.add(tag);
  // Una foto puede ser plato, recibo, póster o captura del reloj.
  if (hasPhoto) ['salud', 'plata', 'coleccion'].forEach((x) => tags.add(x as ToolTag));
  if (/analiza|c[oó]mo voy|resumen|todo|que hago|ayuda/.test(t) || tags.size >= 4) return null;
  return tags.size ? tags : null;
}

/** Nombres de herramientas para unas etiquetas (siempre incluye las base). null = todas. */
export function toolsForTags(tags: Set<ToolTag> | null): string[] | null {
  if (!tags) return null;
  return Object.entries(TOOL_TAGS)
    .filter(([, list]) => list.includes('base') || list.some((t) => tags.has(t)))
    .map(([name]) => name);
}
