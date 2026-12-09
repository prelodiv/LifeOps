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
