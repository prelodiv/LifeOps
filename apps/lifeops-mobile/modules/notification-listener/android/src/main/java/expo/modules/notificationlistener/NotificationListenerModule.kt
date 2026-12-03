package expo.modules.notificationlistener

import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.app.StatusBarManager
import android.graphics.drawable.Icon
import android.os.Build
import android.provider.Settings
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
