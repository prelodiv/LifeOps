package expo.modules.notificationlistener

import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.provider.Settings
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
