package expo.modules.notificationlistener

import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.app.StatusBarManager
import android.graphics.drawable.Icon
import android.os.Build
import android.provider.AlarmClock
import android.provider.Settings
import android.media.AudioManager
import android.media.session.MediaController
import android.media.session.MediaSessionManager
import android.media.session.PlaybackState
import expo.modules.kotlin.Promise
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import org.json.JSONObject

/** Puente entre JavaScript y el servicio de notificaciones. */
class NotificationListenerModule : Module() {

  private val context: Context?
    get() = appContext.reactContext

  override fun definition() = ModuleDefinition {
    Name("NotificationListener")

    Events("onNotification")

    OnCreate { instance = this@NotificationListenerModule }
    OnDestroy { if (instance === this@NotificationListenerModule) instance = null }

    /** ¿El usuario ya le dio a LifeOps "Acceso a notificaciones"? */
    Function("hasPermission") {
      val ctx = context ?: return@Function false
      val enabled = Settings.Secure.getString(ctx.contentResolver, "enabled_notification_listeners") ?: ""
      val me = ComponentName(ctx, LifeOpsNotificationService::class.java).flattenToString()
      enabled.split(":").any { it == me }
    }

    /** Abre la pantalla de Ajustes donde se concede el acceso. */
    Function("openPermissionSettings") {
      val ctx = context ?: return@Function null
      val intent = Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
      ctx.startActivity(intent)
      null
    }

    /**
     * Pide a Android agregar el botón "Saiky" al panel rápido (Android 13+ muestra un diálogo).
     * Resuelve: "agregado", "ya_estaba", "rechazado", "no_soportado" o "error".
     */
    AsyncFunction("requestSaikyTile") { promise: Promise ->
      val ctx = context
      if (ctx == null || Build.VERSION.SDK_INT < 33) {
        promise.resolve("no_soportado")
        return@AsyncFunction
      }
      val sbm = ctx.getSystemService(StatusBarManager::class.java)
      if (sbm == null) {
        promise.resolve("no_soportado")
        return@AsyncFunction
      }
      try {
        sbm.requestAddTileService(
          ComponentName(ctx, SaikyTileService::class.java),
          "Saiky",
          Icon.createWithResource(ctx, R.drawable.ic_saiky_tile),
          ctx.mainExecutor,
        ) { result ->
          promise.resolve(
            when (result) {
              StatusBarManager.TILE_ADD_REQUEST_RESULT_TILE_ADDED -> "agregado"
              StatusBarManager.TILE_ADD_REQUEST_RESULT_TILE_ALREADY_ADDED -> "ya_estaba"
              StatusBarManager.TILE_ADD_REQUEST_RESULT_TILE_NOT_ADDED -> "rechazado"
              else -> "error"
            }
          )
        }
      } catch (e: Exception) {
        promise.resolve("error")
      }
    }

    /**
     * Crea una alarma en la app Reloj del teléfono (suena aunque LiveOps esté cerrada).
     * days: 1=domingo … 7=sábado (constantes de Calendar); vacío = una sola vez.
     */
    /**
     * MagicOS deja el lector "con permiso" pero desconectado (pasa tras actualizar la app o cuando la mata).
     * Si no está conectado: pide rebind y apaga/prende el componente, que obliga a Android a volver a conectarlo.
     */
    Function("ensureConnected") {
      val ctx = context ?: return@Function "sin_contexto"
      val enabled = Settings.Secure.getString(ctx.contentResolver, "enabled_notification_listeners")
        ?.contains(ctx.packageName) == true
      if (!enabled) return@Function "sin_permiso"
      if (LifeOpsNotificationService.connected) return@Function "conectado"
      val cn = ComponentName(ctx, LifeOpsNotificationService::class.java)
      val pm = ctx.packageManager
      pm.setComponentEnabledSetting(cn, android.content.pm.PackageManager.COMPONENT_ENABLED_STATE_DISABLED, android.content.pm.PackageManager.DONT_KILL_APP)
      pm.setComponentEnabledSetting(cn, android.content.pm.PackageManager.COMPONENT_ENABLED_STATE_ENABLED, android.content.pm.PackageManager.DONT_KILL_APP)
      android.service.notification.NotificationListenerService.requestRebind(cn)
      "reconectando"
    }

    /** Carpeta de la app que el PC puede leer por USB (/sdcard/Android/data/<paquete>/files). */
    /** Copia la base (ya con el WAL volcado) a la carpeta que el PC lee por USB. Devuelve "ok" o el error. */
    Function("copyDbToExternal") { name: String ->
      val ctx = context ?: return@Function "sin_contexto"
      try {
        val src = java.io.File(java.io.File(ctx.filesDir, "SQLite"), name)
        if (!src.exists()) return@Function "no_existe: ${src.absolutePath}"
        val dir = ctx.getExternalFilesDir(null) ?: return@Function "sin_carpeta_externa"
        src.copyTo(java.io.File(dir, "lifeops-backup.db"), overwrite = true)
        "ok"
      } catch (e: Exception) {
        "error: ${e.message}"
      }
    }

    Function("externalDir") {
      context?.getExternalFilesDir(null)?.absolutePath ?: ""
    }

    /** Guarda lo que pinta el widget (JSON: score, word, line, color) y lo refresca. */
    Function("updateWidget") { json: String ->
      context?.let { SaikyWidgetProvider.save(it, json) }
      Unit
    }

    /** Pide al launcher anclar el widget en la pantalla de inicio (Android 8+; algunos launchers no dejan). */
    Function("requestPinWidget") {
      val ctx = context ?: return@Function "sin_contexto"
      val manager = android.appwidget.AppWidgetManager.getInstance(ctx)
      if (!manager.isRequestPinAppWidgetSupported) return@Function "no_soportado"
      manager.requestPinAppWidget(ComponentName(ctx, SaikyWidgetProvider::class.java), null, null)
      "pedido"
    }

    // ─── "Hola Saiky" (Vosk) ───────────────────────────────────────────────
    Function("wakeStatus") {
      val ctx = context ?: return@Function mapOf("modelo" to false, "escuchando" to false)
      mapOf(
        "modelo" to SaikyWakeService.modelReady(ctx),
        "escuchando" to SaikyWakeService.running,
        "sobreApps" to Settings.canDrawOverlays(ctx),
        "error" to SaikyWakeService.lastError,
      )
    }

    AsyncFunction("downloadWakeModel") { promise: Promise ->
      val ctx = context ?: return@AsyncFunction promise.resolve("sin_contexto")
      Thread { promise.resolve(SaikyWakeService.downloadModel(ctx)) }.start()
    }

    Function("startWake") { phrase: String ->
      val ctx = context ?: return@Function "sin_contexto"
      if (!SaikyWakeService.modelReady(ctx)) return@Function "sin_modelo"
      ctx.startForegroundService(Intent(ctx, SaikyWakeService::class.java).putExtra(SaikyWakeService.EXTRA_PHRASE, phrase))
      "ok"
    }

    /** Saiky terminó de oírte: el servicio vuelve a escuchar ya. */
    Function("resumeWake") {
      val ctx = context ?: return@Function Unit
      if (SaikyWakeService.running) {
        ctx.startService(Intent(ctx, SaikyWakeService::class.java).setAction(SaikyWakeService.ACTION_RESUME))
      }
      Unit
    }

    Function("stopWake") {
      val ctx = context ?: return@Function Unit
      ctx.stopService(Intent(ctx, SaikyWakeService::class.java))
      Unit
    }

    Function("openOverlaySettings") {
      val ctx = context ?: return@Function Unit
      ctx.startActivity(
        Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION, android.net.Uri.parse("package:${ctx.packageName}"))
          .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK),
      )
      Unit
    }

    Function("setAlarm") { hour: Int, minute: Int, label: String, days: List<Int> ->
      val ctx = context ?: return@Function "sin_contexto"
      val intent = Intent(AlarmClock.ACTION_SET_ALARM)
        .putExtra(AlarmClock.EXTRA_HOUR, hour)
        .putExtra(AlarmClock.EXTRA_MINUTES, minute)
        .putExtra(AlarmClock.EXTRA_MESSAGE, label)
        .putExtra(AlarmClock.EXTRA_SKIP_UI, true)
        .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
      if (days.isNotEmpty()) intent.putExtra(AlarmClock.EXTRA_DAYS, ArrayList(days))
      try {
        ctx.startActivity(intent)
        "ok"
      } catch (e: Exception) {
        "sin_app_reloj"
      }
    }

    /**
     * Controla lo que está sonando (Spotify, YouTube Music...). Usa el acceso a notificaciones
     * que ya tiene el lector: con ese permiso Android deja ver y manejar las sesiones de música.
     * action: siguiente | anterior | pausa | reproducir | subir_volumen | bajar_volumen | que_suena
     */
    Function("mediaControl") { action: String ->
      val ctx = context ?: return@Function mapOf("ok" to false, "error" to "sin_contexto")
      if (action == "subir_volumen" || action == "bajar_volumen") {
        val am = ctx.getSystemService(AudioManager::class.java)
        am?.adjustStreamVolume(
          AudioManager.STREAM_MUSIC,
          if (action == "subir_volumen") AudioManager.ADJUST_RAISE else AudioManager.ADJUST_LOWER,
          AudioManager.FLAG_SHOW_UI,
        )
        return@Function mapOf("ok" to true)
      }
      val controller: MediaController? = try {
        val msm = ctx.getSystemService(MediaSessionManager::class.java)
        val sessions = msm?.getActiveSessions(ComponentName(ctx, LifeOpsNotificationService::class.java)) ?: emptyList()
        sessions.firstOrNull { it.playbackState?.state == PlaybackState.STATE_PLAYING } ?: sessions.firstOrNull()
      } catch (e: SecurityException) {
        return@Function mapOf("ok" to false, "error" to "sin_permiso_notificaciones")
      }
      if (controller == null) return@Function mapOf("ok" to false, "error" to "nada_sonando")
      val t = controller.transportControls
      when (action) {
        "siguiente" -> t.skipToNext()
        "anterior" -> t.skipToPrevious()
        "pausa" -> t.pause()
        "reproducir" -> t.play()
        "que_suena" -> {}
        else -> return@Function mapOf("ok" to false, "error" to "accion_desconocida")
      }
      val meta = controller.metadata
      mapOf(
        "ok" to true,
        "app" to controller.packageName,
        "cancion" to meta?.getString(android.media.MediaMetadata.METADATA_KEY_TITLE),
        "artista" to meta?.getString(android.media.MediaMetadata.METADATA_KEY_ARTIST),
      )
    }

    /** Entrega las notificaciones guardadas mientras la app estaba cerrada, y vacía la cola. */
    AsyncFunction("drain") {
      val ctx = context ?: return@AsyncFunction emptyList<Map<String, Any?>>()
      LifeOpsNotificationService.drain(ctx)
    }
  }

  companion object {
    @Volatile
    private var instance: NotificationListenerModule? = null

    /** Si la app está abierta, avisa a JavaScript al instante. El dato igual queda en la cola. */
    fun emit(item: JSONObject) {
      instance?.sendEvent("onNotification", LifeOpsNotificationService.toMap(item))
    }
  }
}
