# Saiky — hoja de ruta del agente de LiveOps

> Objetivo doble: que Saiky sea **la mejor agenda del mundo para Deivid** y que construirlo me vuelva
> **ingeniero de IA** con algo real que mostrar. Deivid es el usuario de pruebas: cada uso real
> genera datos para medir y mejorar.

Escrito el 2 dic 2026. Se actualiza al cerrar cada fase.

## Saiky 1.0 (3 dic 2026) ✅

- **Nombre**: el asistente pasa de "El Sistema" a **Saiky** (chat, menú, Salud, instrucciones).
- **Fase 1 cerrada**: trazas, Laboratorio en la rueda del menú, feedback implícito,
  ⚡ Power up/down cada 3–4 acciones y revisión estructurada cada 7–8.
- **Camino rápido del orquestador** (`src/ai/quick-commands.ts`): un router de reglas corre ANTES
  del modelo. "Saiky, me levanté a las 4 y media", "llegué al trabajo", "me fui a dormir a las 10"
  se marcan al instante, sin IA, a $0 y sin confirmación. Entiende "a las 4:30", "4 y media",
  "5 y cuarto", "hace 20 minutos", mañana/tarde/noche, y si la hora queda en el futuro la pone ayer.
  Si la frase trae plata, comida o varias cosas, va a la IA. En el Laboratorio aparece como
  herramienta `rapido:<marcador>`.
- Así, Saiky ya cubre del temario: 1 (API), 2 (Structured Outputs en comida), 3 (tool calling),
  4 (orquestación: router determinista + LLM de respaldo) y 10 (observabilidad).

## Dónde estamos (dic 2026)

| Pieza | Estado |
|---|---|
| LLM API (Responses API, fetch puro) | ✅ `src/ai/openai.ts` |
| Selección de modelo por tarea (Ahorro / Equilibrado / Potente) | ✅ `src/ai/models.ts` |
| Tool calling: la app como API para la IA | ✅ `src/ai/tools.ts` (~30 herramientas) |
| Guardrail básico: escribir requiere confirmación | ✅ |
| Tope de gasto local | ✅ |
| Structured Outputs | 🟡 solo en la estimación de comida (dic 2026) |
| Voz | 🟡 pulsar para hablar; transcripción con respaldo de modelos (dic 2026) |
| Observabilidad (fase 1) | ✅ Saiky 1.0 |
| Orquestación: camino rápido sin IA para marcadores | ✅ Saiky 1.0 |
| Evals, memoria, RAG, workflows, palabra de activación | ❌ |

## Lo que ya hiciste en CX, con su nombre técnico

| En CX | Nombre técnico | En LiveOps |
|---|---|---|
| Conectar GPT con la app | LLM Integration | `callModel` |
| Usar una versión económica de GPT | Model Selection | modos Ahorro/Equilibrado/Potente |
| Interpretar qué pide el cliente | Intent Classification | hoy lo hace el modelo grande; fase 2 lo separa |
| Elegir un método según la solicitud | Tool Selection | el modelo elige entre las herramientas |
| Ejecutar consultas de cargos y pagos | Tool Execution | `executeTool` |
| Coordinar GPT con los métodos C# | Orchestration | el bucle del chat en `asistente.tsx` |
| Traer información real de SQL Server | Data Grounding | herramientas de lectura sobre SQLite |
| Definir cómo se comporta GPT | Prompt Engineering | `instructions.ts` |
| Automatizar la atención | AI-powered Automation | registrar el día hablando |

## Fases (en este orden, una a la vez)

Cada fase deja algo usable **y** un tema del temario dominado. Regla anti-dispersión: no se abre la
siguiente hasta poder explicar la anterior en una entrevista.

### Fase 1 — Observabilidad (temario 10) · *primero, porque sin datos no se mejora nada*

**Estado (3 dic 2026): cerrada e instalada como parte de Saiky 1.0.**

Hecho:
- Migración **v8** (`src/db/schema.ts`): `ai_traces`, `ai_model_calls`, `ai_tool_calls`, `ai_reviews`.
- `src/ai/telemetry.ts`: `startTrace` / `endTrace`, `recordModelCall`, `recordToolCall`, costo por
  modelo, y `getLabStats` (p50/p95, costo por día, uso/error/rechazo por herramienta).
  Regla: la telemetría nunca rompe la app (todo en try/catch silencioso) y nada sale del teléfono.
- Instrumentado: chat (cada vuelta del modelo y cada herramienta), dictado de voz y estimación de comida.
- `src/app/laboratorio.tsx`: pantalla Laboratorio (aún sin botón para entrar).

#### Feedback: cómo sabe Saiky que lo hizo bien o mal
Tres capas, de la más automática a la más manual:

1. **Implícito** (`src/ai/implicit-feedback.ts`), sin pedirle nada a Deivid. Marca la traza *anterior*:
   - **Repetición**: el mensaje nuevo se parece ≥ 60 % (Jaccard de palabras) al anterior, en menos de 15 min.
   - **Frustración**: frases como "no me entendiste", "lo hiciste mal", "eso no era", "te dije".
   - **Corrección**: Saiky borra (`borrar_registro`) algo que otra traza registró hace poco.
2. **Rápido** — ⚡ **Power up / Power down**: botón opcional en cada respuesta y, cada **3–4 acciones**,
   una tarjeta que lo pide (`src/ai/feedback-cadence.ts`, `src/ui/feedback-cards.tsx`).
3. **Revisión estructurada** cada **7–8 acciones**: 1–5 en *¿entendió?*, *¿acciones bien registradas?*,
   *¿rápido?*, *¿me gustó cómo habló?* + texto libre de qué mejorar (esa opinión escrita es la más valiosa).
   Si toca en otra pantalla (comida), queda pendiente y aparece al abrir el chat.

Una "acción" = una interacción terminada bien. Los umbrales tienen azar (3 o 4, 7 u 8) para que no se
sienta mecánico. Todo esto alimenta los **evals** de la fase 3: las trazas con Power down, señales o
notas bajas se vuelven casos de prueba.
- Tablas `ai_traces` (un turno: modelo, tokens, costo, latencia, texto, resultado) y
  `ai_tool_calls` (traza, herramienta, argumentos, ok/error, confirmada/rechazada, latencia).
- Pantalla **Laboratorio** en Ajustes: herramientas más usadas, tasa de error y de rechazo por
  herramienta, costo por día, latencia p50/p95, últimos errores con su texto.
- Esto responde "¿qué métodos usa, cuáles fallan, cuáles rechazo?" → lista de qué mejorar.

### Fase 2 — Structured Outputs + Orquestación (temario 2, 3, 4)
- **Router de intención**: un modelo barato clasifica el mensaje (agenda, plata, comida,
  ejercicio, metas, colección, charla) con salida estructurada.
- Según la intención se manda **solo el grupo de herramientas** que aplica → prompts más cortos,
  más baratos y menos errores de selección.
- Herramientas con esquemas `strict: true`.
- Comandos rápidos sin LLM cuando el patrón es obvio ("me levanté" → marcador con la hora actual).

### Fase 3 — Evals (temario 9)
- Set de frases doradas sacadas de las trazas reales: entrada → herramienta y argumentos esperados.
  Ej.: "me levanté a las 4 y media" → `registrar_marcador {tipo: despertar, hora: 04:30}`.
- Script que corre el set contra cada cambio de prompt o modelo y da un puntaje.
  **Ningún cambio de prompt entra sin pasar los evals.**

### Fase 4 — Guardrails (temario 8)
- Política por herramienta: auto-aprobar lo de bajo riesgo (marcadores, comidas), confirmar lo
  que mueve plata o borra, prohibir lo que no tenga sentido (pagos que superan el saldo, fechas absurdas).
- Límite de acciones por turno y validación de argumentos antes de ejecutar.

### Fase 5 — Memoria (temario 6)
- **Perfil**: hechos estables (horarios, gym, comidas típicas, metas) que se inyectan al prompt.
- **Resumen** de conversaciones largas en vez de mandar todo el historial.
- **Episódica**: "la última vez que comí en X fueron 900 kcal".

### Fase 6 — Workflows (temario 5)
- Procesos de varios pasos: resumen de las 9 p. m., plan del día sugerido, revisión semanal,
  cierre de quincena (pagos + metas).

### Fase 7 — Voz: "Hola Saiky" (activación por voz)
- Palabra de activación **en el teléfono** (sin mandar audio a nadie mientras no la digas):
  Picovoice **Porcupine** con una palabra entrenada "Hola Saiky" en español.
- **Tu voz**: Picovoice **Eagle** (reconocimiento de hablante) para que solo responda a ti.
- Detección de silencio para cortar la grabación sola → transcribir → orquestador.
- Android exige un servicio en primer plano con notificación ("Saiky escuchando") para usar el
  micrófono en segundo plano, y consume batería: se podrá activar/desactivar.
- Requiere que **Deivid cree su cuenta gratis en Picovoice** y su AccessKey (personal, no se sube a git).

### Fase 8 — RAG con embeddings (temario 7) · *Deivid lo pidió explícitamente*
- **Embeddings**: un modelo convierte cada texto en un vector; textos con significado parecido quedan
  cerca aunque usen palabras distintas ("¿cuánto debo?" ≈ "consultar deuda"). Búsqueda por
  significado, no por `LIKE`.
- **Almacenar**: fragmentos + vector + fuente en SQLite (tabla propia); con pocos miles de fragmentos,
  la similitud coseno en el teléfono alcanza. Más adelante: pgvector/Qdrant en el backend.
- **Recuperar y responder**: vector de la pregunta → fragmentos más cercanos → se mandan al modelo
  junto con la pregunta → respuesta fundamentada y con la fuente.
- Corpus: plan personal, reseñas de la Colección, metas, notas, historial de Smart Fit.
- Ej.: "¿qué decía mi plan sobre la moto?", "¿qué series me han gustado más y por qué?".
- El **orquestador** es código nuestro (un módulo/clase que decide: ¿hace falta RAG?, ¿qué
  herramientas?, ¿qué modelo?), no otra IA ni un framework obligatorio.

### Fase 9 — Backend AI Orchestrator (.NET)
- Mover la clave de OpenAI, el orquestador, las trazas y los evals a un servicio propio.
  Conecta con el track de microservicios del Master Plan.

## Temario de agentes → fase

| # | Tema | Fase |
|---|---|---|
| 1 | LLM API y SDK | ✅ ya está |
| 2 | Structured Outputs | 2 (empezado en comida) |
| 3 | Tool Calling | ✅ ya está; se mejora en 2 |
| 4 | Orquestación | 2 |
| 5 | Workflows | 6 |
| 6 | Agent Memory | 5 |
| 7 | RAG | 8 |
| 8 | Guardrails | 4 |
| 9 | Evals | 3 |
| 10 | Observabilidad | 1 |
