# LiveOps Mobile — v0.1

App personal de Android: deudas ("jefes"), saldo, movimientos, captura automática de notificaciones bancarias y agenda de rutina.
Todo se guarda **en el teléfono** (SQLite). No hay backend ni IA todavía.

## Pantallas

| Pestaña | Qué hace |
|---|---|
| **Estado** | Saldo de Bancolombia, deuda total, gasto del mes, próximos pagos de 15 días |
| **Jefes** | Cada deuda es un jefe con barra de vida (saldo / monto inicial) y rango S–D |
| **Bandeja** | Movimientos detectados en notificaciones, para confirmar con un toque |
| **Agenda** | Rutina semanal, eventos de un día y pagos del día |

## Datos personales

`src/db/seed-data.private.ts` tiene los datos reales y está en `.gitignore` (el repo es público).
Para clonar en limpio: copia `seed-data.example.ts` como `seed-data.private.ts`.
Los datos iniciales solo se cargan cuando la base se crea por primera vez.

## Compilar e instalar

Requiere JDK 17+ (sirve el de Android Studio) y el teléfono conectado con depuración USB.

```powershell
$env:JAVA_HOME = "C:\Program Files\Android\Android Studio\jbr"
npx expo prebuild --platform android
cd android; .\gradlew.bat assembleRelease
adb install -r app\build\outputs\apk\release\app-release.apk
```

Para desarrollo con recarga en vivo: `npx expo run:android`.

## Decisiones para la revisión de código

1. **Dinero como entero** (`src/domain/money.ts`): pesos enteros y centavos de dólar. Nunca `double`.
2. **Atomicidad** (`addTransaction` en `src/db/repo.ts`): el INSERT del movimiento y los UPDATE de saldos van en una sola transacción SQL.
3. **Reverso** (`deleteTransaction`): deshacer = aplicar el mismo efecto con signo contrario (`effectOf`).
4. **Tarjeta vs. gasto**: una compra con tarjeta sube la deuda de la tarjeta, no toca Bancolombia. Pagar la tarjeta baja la deuda y sí toca Bancolombia. Así nada se cuenta dos veces.
5. **Idempotencia** (`captured_notifications.dedupe_key UNIQUE` + `INSERT OR IGNORE`): la misma notificación puede llegar por la cola y por el evento en vivo; solo se guarda una vez.
6. **Cola nativa** (`modules/notification-listener`): el servicio Kotlin guarda en SharedPreferences porque JavaScript puede estar dormido; la app vacía la cola al abrir.
7. **Bandeja de confirmación**: lo automático nunca cambia saldos hasta que lo confirmas.
8. **Migraciones con `PRAGMA user_version`** (`src/db/schema.ts`): nunca editar una migración instalada; agregar la siguiente.

## Pendiente

- Confirmar los datos marcados en `private/finanzas-snapshot-2026-11-26.md`.
- Ajustar las reglas del parser con notificaciones reales de Bancolombia, Rappi y Falabella.
- Recordatorios de pago (notificaciones locales).
