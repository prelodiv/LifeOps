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

## Siguiente

### Estadísticas
- [ ] Gráficas de gasto por mes y de proyección de deudas

### Logros y hábitos
- [ ] Notificación cuando se desbloquea un logro

### Salud (la IA acompaña, no hay que ser especialista)
- [ ] Calorías de comidas más precisas: foto **+ texto** juntos. Escribir qué fue ("tostadas de miel, Vive 100 Cero, Yox") y/o subir foto, y un botón "Calcular" que estime con ambos
  - Hoy solo con la foto se pasa mucho: ese ejemplo dio 350 kcal y eran ~197
  - Idea técnica: primero buscar cada cosa en la tabla local (`buscar_calorias` / productos de marca), y la foto solo para porciones de lo que no esté
- [ ] Mandar fotos en el chat (plato, máquina del gym, captura de Honor Health) y que la IA las interprete
- [ ] Leer capturas de Honor Health con IA (calorías quemadas, sueño, pasos) mientras no haya integración directa
- [ ] Estado del sueño con caritas de ánimo (feliz, cansado, triste…) y estadística de sueño + ánimo
- [ ] Coach de ejercicio y dieta: plan del día sugerido por la IA según peso, meta y lo que ya comió
- [ ] Registro de rutina de gym por voz: "hice pierna: sentadilla 4x10 con 60 kg…"
- [ ] Subir el PDF de Smart Fit desde la app y que la IA extraiga las medidas
- [ ] Progreso en el gym por ejercicio (series, peso, récords)
- [ ] Avatar que cambie con el peso y las medidas

### Reloj Honor (Honor Health)
Investigado el 26 nov 2026: según un integrador (Sahha), Honor Health **no escribe en Health Connect** en Android
(en iPhone sí manda a Apple Health, pero el sueño solo como duración total). Plan:
- [ ] Revisar en el teléfono si Honor Health aparece en Ajustes → Health Connect (por si cambió)
- [ ] Pasos: leer la notificación de Honor Health ("7242/8000 pasos") con el lector que ya existe
- [ ] Sueño: estadística con los marcadores "Me fui a dormir" / "Me desperté" (ya existen) y gráfica en Status
- [ ] Si algún día Honor soporta Health Connect: integrarlo (pasos, sueño por etapas, ritmo cardíaco)

### Metas
- [ ] Metas de vida/sueños: ej. ir a Japón, cambiar de moto, visitar cierto lugar (Deivid define el detalle de la feature)

### Biblioteca (para el blog)
- [ ] Buscar portadas automáticamente por título
- [ ] Exportar todas las reseñas juntas para el blog

### Cartera
- [ ] Ajustar reglas del lector con notificaciones reales de Bancolombia, Rappi y Falabella
- [ ] Tasa de interés real de Rappi y proyección de cuándo termina cada deuda

### IA
- [ ] Que la IA lea notificaciones y proponga eventos para la agenda
- [ ] Voz de respuesta (texto a voz)
- [ ] Mover la clave de OpenAI a un backend propio (AI Orchestrator)

### Diseño
- [ ] Temas elegibles en Ajustes: "El Sistema" (el actual), Minimalista, Rosa, Negro total, Old Money (beige, verde oscuro y dorado)…
  - Técnico: los colores ya viven en `src/ui/theme.ts`; pasarlos a un contexto de tema para cambiarlos sin reiniciar la app
- [ ] Afinar colores (azul eléctrico + morados, sin verde ni rojo)
- [ ] Más transiciones y microanimaciones

### Técnico
- [ ] Decidir lenguaje del backend: Java (Spring Boot) o .NET
- [ ] Primer commit del proyecto móvil (sin datos privados)
