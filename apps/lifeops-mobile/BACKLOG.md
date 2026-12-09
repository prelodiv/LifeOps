# LiveOps — Backlog

Lo que Deivid pidió y todavía no está construido. Orden sugerido, no obligatorio.
Al terminar algo, se marca con `[x]` y la fecha.

## Ya hecho (26 nov 2026)

- [x] Cartera: deudas, saldo, movimientos, límites de comida y salidas, TRM automática
- [x] Lector de notificaciones bancarias → "Confirmar"
- [x] Agenda: Hoy (línea de tiempo), Rutinas, Tiempos, recordatorios y resumen de las 9 p. m.
- [x] Marcadores de un toque (salí/llegué al trabajo, casa, gym, comidas) con estadísticas
- [x] Salud: Dieta con foto y calorías; Cuerpo con historial de Smart Fit y gráficas
- [x] El Sistema: chat con OpenAI que usa las mismas funciones de la app, con confirmación
- [x] Dictado por voz para el chat (gpt-transcribe)
- [x] Tope de gasto de IA (US$5 por defecto) con medidor

## Hecho (26 nov 2026, noche)

- [x] Status: nivel, XP, 6 atributos, gráficas (calorías, tiempo por categoría) y 19 logros
- [x] Calorías quemadas vs consumidas + meta diaria con alertas al pasarse
- [x] Pomodoro de estudio (25/5, 50/10, 15/3) que suma a Intelecto
- [x] Biblioteca tipo estantería: portadas, calificación 1–10, reseña, compartir para el blog
- [x] Aplicar automáticamente compras detectadas (opción en Ajustes)
- [x] Lector: SMS de Bancolombia (antes se ignoraban por error) y descripción del comercio
- [x] Escudo de calorías: ejercicio (tabla MET local) amplía la meta del día; también desde el chat
- [x] Menú principal como rueda vertical (desliza y toca el del centro); Status, Pomodoro y Ajustes dentro de la rueda
- [x] Salud: botón "Hablar con El Sistema" que abre el chat en modo coach de salud
- [x] IA: modos Ahorro/Equilibrado/Potente con modelo por tarea, tabla local de calorías, estimar calorías por foto, corregir y borrar registros, reseñas desde el chat, probar conexión

## Arreglos (27 nov 2026)

- [x] Agenda › Hoy ahora muestra los marcadores del día y la duración del tramo (ej. "Ida al trabajo · 30 min")
- [x] Marcador manual: se puede escribir la hora exacta (marcar "salí a las 8:10" después)
- [x] IA: horas tipo "8:10" ya no fallan; trayectos van siempre con marcadores (no con actividad/cronómetro); no dice "quedó" si falló
- [x] Voz: muestra el error real de grabación/transcripción en vez de "no hay conexión"

## Hecho (2 dic 2026)

- [x] Colección (antes Biblioteca): nota decimal 0.0–10.0, agrupar por año o por colección propia, resumen anual (cuántas películas/series vi, promedio, la mejor, días que quedan), póster oficial automático (TVMaze / Wikipedia / Open Library) descargado al teléfono
- [x] Metas: viajes, moto, peso, deudas, trabajo, vivir solo — con pasos, abonos de ahorro, metas que dependen de otras; el avance de peso y deudas se calcula solo con Salud y Cartera
- [x] Metas en el "Hoy" de la Agenda: el siguiente paso de cada meta activa (se marca con un toque) y las que vencen ese día
- [x] Comida: campo de contexto para la IA que manda sobre la foto; respuesta estructurada con desglose por alimento, supuestos y confianza; funciona también sin foto
- [x] Voz: grabación para dictado (mono 16 kHz, fuente voice_recognition), vocabulario propio en la transcripción, respaldo automático de modelo (gpt-transcribe → gpt-4o-mini-transcribe → whisper-1) y error real de OpenAI en pantalla
- [x] El Sistema: herramientas consultar_metas, abonar_meta, marcar_paso_meta; reseñas con decimal y colección; sabe que el texto viene de dictado

## Hecho (3 dic 2026, tarde)

- [x] Saiky en la Colección: le cuentas la obra, tu nota y tu opinión; corrige ortografía y puntuación sin cambiar tus palabras, busca y pone el póster solo, y si ya existe la actualiza. También consulta ("¿cuántas películas vi este año?") y edita reseñas
- [x] Saiky en Metas: crear meta (con pasos), agregar paso, marcar lograda / en espera / descartada
- [x] Salud › Cuerpo: subir el PDF (o foto) del informe de Smart Fit; la IA saca peso, grasa, músculo, agua, IMC, grasa visceral, metabolismo basal y edad metabólica; se revisa y se guarda con la fecha del informe
- [x] Avatar: silueta que cambia con peso, grasa y músculo reales; vista Inicio / Hoy / Meta, con nivel y título
- [x] Logros: notificación al desbloquear uno; 15 logros nuevos (colección, metas, peso, Saiky, retos)
- [x] Retos propios (menú → Retos): diarios o semanales, con racha. Se miden solos: gym, hora de levantarse / dormir / llegar al trabajo, estudio, comidas registradas, calorías en la meta, días sin gastar en salidas, pesarse, abonos a metas, obras terminadas. Manuales: hoja de vida, aprender algo, reto de código (Saiky lo propone)
- [x] Saiky ajusta saldos: "Rappi quedó en 5,8 millones", "tengo 1,2 millones en Bancolombia" (no inventa pagos ni gastos)
- [x] Arreglo: la nota de voz fallaba con "Unsupported FormDataPart implementation" (el fetch de Expo SDK 58 no acepta { uri, name, type }); ahora se adjunta el File de expo-file-system
- [x] Botón "Saiky" en el panel rápido de Android (Ajustes → Saiky en el panel rápido): abre Saiky escuchando, corta solo al quedarte callado y envía

## Hecho (8 dic 2026)

- [x] Colección: Pragmata (9.5), Un trabajo maldito (8.0) y el póster de La nueva Focker
- [x] **Saiky asistente de verdad**:
  - Orquestador con etiquetas (`src/ai/router.ts`): cada mensaje manda solo los grupos de herramientas que tocan (plata, agenda, salud, colección, metas, retos, ajustes) → 8–18 herramientas en vez de ~45; si no reconoce el tema, manda todas. Queda registrado en el Laboratorio como herramienta `router`
  - Autonomía: lo seguro (comidas, marcadores, ejercicio, reseñas, retos, eventos, recuerdos) lo aplica solo; plata, saldos y borrados siempre se confirman. Interruptor en Ajustes
  - Voz de respuesta: si le hablas, te contesta hablando (expo-speech)
  - Memoria: herramientas recordar / olvidar; los recuerdos van en sus instrucciones
  - Herramientas nuevas: crear_deuda, gestionar_evento, agregar_bloque_rutina, movimientos_detectados (+ confirmar con notificacion_id), ignorar_movimiento_detectado, gestionar_reto, ajustar_limite; borrar_registro ahora borra obras, metas, pasos, abonos, retos, eventos, deudas y medidas
  - Saiky habla primero: a las 8 p. m. avisa los retos del día que faltan y los semanales en riesgo

## Hecho (8 dic 2026, noche)

- [x] Saiky maneja el teléfono: alarmas en el Reloj, música (siguiente/pausa/play/volumen), Spotify con búsqueda, Maps con ruta
- [x] "No puedo": cuando no sabe hacer algo dice por qué y lo anota (Laboratorio → Lo que te pidió y no pudo)
- [x] "Estoy llegando al gym, hoy toca pecho" sin IA, con el grupo muscular
- [x] Selector de voz del teléfono en Ajustes (voz de OpenAI descartada por ahora: ~US$0,015/min)
- [x] Lector de notificaciones: se reconecta solo al abrir la app (MagicOS lo dejaba "con permiso" pero desconectado) y con la app cerrada avisa "Saiky vio un movimiento"
- [x] Copia de seguridad: la app copia la base al salir; el script de instalación la baja a `private/backups` en el PC
- [x] Sueño: Saiky lee el pantallazo de Honor Health → noche guardada, marcadores de dormir/despertar y pantalla Salud → Sueño
- [x] Pagos del mes: lista de pagos fijos + cuotas de deudas, con pagado / pendiente (Cartera → Pagos)
- [x] Tasa de Rappi: 29,27% E.A. (usura dic 2026), ≈ 2,16% mensual

## Pedido 8 dic 2026 (siguiente)

- [x] (8 dic) **"Hola Saiky" con Vosk** (Picovoice ya no tiene plan gratis personal): modo escucha prendible/apagable, notificación fija, modelo español pequeño
- [x] (8 dic) **Pantalla "Hoy"** con puntaje del día (sueño, gym, comida, plata, retos) y qué falta
- [x] (8 dic) **Widget** en la pantalla de inicio: puntaje, retos de hoy, botón de Saiky
- [x] (8 dic) **Análisis inteligente semanal** (domingo): Saiky cruza sueño, gasto, gym y retos y te lo lee
- [x] (8 dic) **WhatsApp**: "escríbele a X que voy tarde" (abre WhatsApp con el mensaje listo; necesita leer contactos)
- [x] (8 dic) Llamar a alguien por voz (abre el marcador listo)
- [x] (8 dic) **Resumen del día** a las 9 p. m.: Saiky pregunta en voz alta, escucha el relato (hasta 3 min, pausas de 4 s), revisa lo que ya estaba y llena lo que falta a su hora; queda en el diario
- [x] (8 dic) La voz se envía de una (sin confirmar) y corta sola al callarse; el botón también corta
- [x] (8 dic) Tocar una notificación abre su pantalla (antes solo abría la app)
- [ ] "Hola Saiky": afinar la detección con uso real (Vosk no conoce "Saiky", se acepta por cómo suena)
- [ ] Llenar la lista de pagos fijos con todo lo que se paga mes a mes (servicios, gym, suscripciones…) — Deivid pasa la lista
- [ ] Proyección de cuándo termina cada deuda con la tasa real
- [ ] Afinar las reglas del lector con notificaciones reales de Bancolombia, Rappi y Falabella

## Pedido 8 dic 2026 (tarde noche) — hecho

- [x] Saiky busca en todo lo tuyo (reseñas, metas, diario, memoria, agenda, plata, comidas, actividades) con buscar_en_mis_cosas
- [x] Ánimo con caritas en Hoy (o diciéndoselo a Saiky) + gráfica ánimo/sueño en Salud → Sueño
- [x] Coach de dieta: botón "¿Qué como ahora?" en Salud y herramienta estado_dieta_hoy

## Ideas para explorar luego

- [ ] **Saiky propone**: no solo eventos sino ideas y planes según cómo vas (ej. "llevas 3 días sin gym, ¿mañana a las 5?", "te sobran 200 mil este mes, ¿abono a Rappi?")
- [ ] **Aprende algo en 5 minutos**: un tema random al día (o el que pidas) explicado corto, quizás leído en voz alta
- [ ] **Buscador**: preguntarle a Saiky cosas que se te ocurren y que busque en internet (la API de OpenAI trae búsqueda web; ojo con el costo)

## Saiky (agente) — ver `docs/ai/saiky-agente-roadmap.md`

- [x] (3 dic) **Saiky 1.0**: nombre Saiky; fase 1 de observabilidad (trazas, Laboratorio en el menú, feedback implícito, Power up/down cada 3–4 acciones, revisión cada 7–8)
- [ ] RAG con embeddings sobre mis datos (plan, reseñas, metas, notas)
- [x] (3 dic) Botón de Saiky en el panel rápido (abre escuchando)
- [x] (8 dic) "Hola Saiky": palabra de activación (Vosk; Picovoice dejó de ser gratis)
- [x] (3 dic) Comandos rápidos sin IA: "me levanté a las 4 y media", "llegué al trabajo", "me fui a dormir a las 10" → marcador al instante
- [x] (8 dic) **Saiky hace TODO lo de la app** (pedido 3 dic). Revisión del 3 dic — acciones de la app que Saiky todavía no tiene:
  - Deudas: crear deuda nueva (`createDebt`), borrar deuda
  - Agenda: marcar evento hecho (`toggleEvent`), editar evento (`updateEvent`), borrar evento; bloques de rutina diaria (`addRoutineBlock` / `deleteRoutineBlock`)
  - Lector: listar movimientos detectados pendientes y confirmarlos / ignorarlos (`ignoreNotification`)
  - Salud: rutinas de ejercicio (`saveExerciseRoutine` / borrar), borrar medida corporal
  - Colección / Metas / Retos: borrar obra, meta, paso, abono; pausar / borrar reto; deshacer marca de reto
  - Ajustes: límites mensuales (comida, salidas), meta de calorías, modo de IA
  - Idea: ampliar `borrar_registro` con todos esos tipos en vez de una herramienta por cada borrado
- [x] (8 dic) **Orquestador con etiquetas (fase 2)**: cada herramienta lleva tags (plata, agenda, salud, coleccion, metas, retos, ajustes); un router (reglas + IA barata si hay duda) elige qué grupos mandar al modelo en cada mensaje → menos tokens y menos errores de herramienta. Guardar los tags elegidos en la traza y verlos por tag en el Laboratorio
- [x] (8 dic) Fase 2: router de intención (por reglas, sin IA) + herramientas por grupo
- [ ] Fase 3: evals con frases doradas sacadas de las trazas

## Siguiente

### Estadísticas
- [ ] Gráficas de gasto por mes y de proyección de deudas

### Logros y hábitos
- [x] (3 dic) Notificación cuando se desbloquea un logro

### Salud (la IA acompaña, no hay que ser especialista)
- [x] (2 dic) Calorías de comidas más precisas: foto **+ texto** juntos. Escribir qué fue ("tostadas de miel, Vive 100 Cero, Yox") y/o subir foto, y un botón "Calcular" que estime con ambos
  - Hoy solo con la foto se pasa mucho: ese ejemplo dio 350 kcal y eran ~197
  - Idea técnica: primero buscar cada cosa en la tabla local (`buscar_calorias` / productos de marca), y la foto solo para porciones de lo que no esté
- [x] (3 dic) Mandar fotos en el chat (plato, máquina del gym, captura de Honor Health) y que la IA las interprete
- [x] (8 dic) Leer capturas de Honor Health: sueño listo. Falta: calorías quemadas y pasos
- [ ] Estado del sueño con caritas de ánimo (feliz, cansado, triste…) y estadística de sueño + ánimo
- [ ] Coach de ejercicio y dieta: plan del día sugerido por la IA según peso, meta y lo que ya comió
- [ ] Registro de rutina de gym por voz: "hice pierna: sentadilla 4x10 con 60 kg…"
- [x] (3 dic) Subir el PDF de Smart Fit desde la app y que la IA extraiga las medidas
- [ ] Progreso en el gym por ejercicio (series, peso, récords)
- [x] (3 dic) Avatar que cambie con el peso y las medidas (v1: silueta; falta ropa/accesorios por nivel)

### Reloj Honor (Honor Health)
Investigado el 26 nov 2026: según un integrador (Sahha), Honor Health **no escribe en Health Connect** en Android
(en iPhone sí manda a Apple Health, pero el sueño solo como duración total). Plan:
- [ ] Revisar en el teléfono si Honor Health aparece en Ajustes → Health Connect (por si cambió)
- [ ] Pasos: leer la notificación de Honor Health ("7242/8000 pasos") con el lector que ya existe
- [x] (8 dic) Sueño: estadística con los marcadores "Me fui a dormir" / "Me desperté" (ya existen) y gráfica en Status
- [ ] Si algún día Honor soporta Health Connect: integrarlo (pasos, sueño por etapas, ritmo cardíaco)

### Colección (para el blog)
- [ ] Exportar todas las reseñas juntas para el blog

### Cartera
- [x] (8 dic) Tasa de interés real de Rappi (la proyección quedó arriba como pendiente)

### IA
- [ ] Que la IA lea notificaciones y proponga eventos para la agenda
- [x] (8 dic) Voz de respuesta (texto a voz)
- [ ] Mover la clave de OpenAI a un backend propio (AI Orchestrator)

### Diseño
- [ ] Temas elegibles en Ajustes: "El Sistema" (el actual), Minimalista, Rosa, Negro total, Old Money (beige, verde oscuro y dorado)…
  - Técnico: los colores ya viven en `src/ui/theme.ts`; pasarlos a un contexto de tema para cambiarlos sin reiniciar la app
- [ ] Afinar colores (azul eléctrico + morados, sin verde ni rojo)
- [ ] Más transiciones y microanimaciones

### Técnico
- [ ] Decidir lenguaje del backend: Java (Spring Boot) o .NET
- [x] Primer commit del proyecto móvil (sin datos privados)
