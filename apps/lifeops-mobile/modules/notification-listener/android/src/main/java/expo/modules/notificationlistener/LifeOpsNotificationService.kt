package expo.modules.notificationlistener

import android.app.ActivityManager
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.service.notification.NotificationListenerService
import android.service.notification.StatusBarNotification
import org.json.JSONArray
import org.json.JSONObject

/**
 * Android llama a este servicio cada vez que llega una notificación de CUALQUIER app.
 * Solo guardamos las que parecen movimientos de dinero (traen "$" o "COP" y un número).
 *
 * Se guardan en una cola en SharedPreferences porque la app (JavaScript) puede estar cerrada.
 * Cuando la app abre, vacía la cola y la pasa a SQLite. Si la app está abierta, además avisa al instante.
 */
class LifeOpsNotificationService : NotificationListenerService() {

  /**
   * MagicOS (Honor), EMUI y MIUI matan el servicio en segundo plano y Android no lo vuelve a
   * conectar solo: el lector queda "con permiso" pero mudo. Pedir rebind lo reconecta.
   */
  override fun onListenerDisconnected() {
    super.onListenerDisconnected()
    connected = false
    requestRebind(ComponentName(this, LifeOpsNotificationService::class.java))
  }

  override fun onListenerConnected() {
    super.onListenerConnected()
    connected = true
    // Marca de vida: la app puede mostrar cuándo se conectó el lector por última vez.
    applicationContext.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
      .edit().putLong("connected_at", System.currentTimeMillis()).apply()
  }

  override fun onNotificationPosted(sbn: StatusBarNotification) {
    if (sbn.packageName == applicationContext.packageName) return

    val extras = sbn.notification.extras
    val title = extras.getCharSequence(Notification.EXTRA_TITLE)?.toString() ?: ""
    val text = (extras.getCharSequence(Notification.EXTRA_BIG_TEXT)
      ?: extras.getCharSequence(Notification.EXTRA_TEXT))?.toString() ?: ""
    val full = "$title $text"

    // Pasa si trae un monto con $/COP, o un número con separador de miles (50.000) y una palabra de banco o de movimiento.
    if (!MONEY_PATTERN.containsMatchIn(full) &&
      !(AMOUNT_PATTERN.containsMatchIn(full) && (BANK_PATTERN.containsMatchIn(full) || MOVE_PATTERN.containsMatchIn(full)))) return
    // SMS y chats: solo pasan si mencionan un banco (los SMS de Bancolombia llegan por la app de Mensajes).
    // Así "te debo $50" en WhatsApp no cae en Confirmar.
    if (CHAT_PACKAGES.any { sbn.packageName.startsWith(it) } && !BANK_PATTERN.containsMatchIn(full)) return
    // Notificaciones agrupadas ("3 mensajes nuevos") no traen el detalle.
    if (sbn.notification.flags and Notification.FLAG_GROUP_SUMMARY != 0) return

    val item = JSONObject()
      .put("key", sbn.key)
      .put("packageName", sbn.packageName)
      .put("title", title)
      .put("text", text)
      .put("postedAt", sbn.postTime)

    enqueue(applicationContext, item)
    NotificationListenerModule.emit(item)
    // Con la app cerrada nadie lo ve hasta abrirla: se avisa para que sepas que sí lo leyó.
    if (!appInForeground()) notifyDetected(applicationContext, title, text)
  }

  private fun appInForeground(): Boolean {
    val info = ActivityManager.RunningAppProcessInfo()
    ActivityManager.getMyMemoryState(info)
    return info.importance == ActivityManager.RunningAppProcessInfo.IMPORTANCE_FOREGROUND
  }

  companion object {
    /** true mientras Android tiene el lector conectado (mismo proceso que la app). */
    @Volatile
    var connected = false

    private const val CHANNEL = "movimientos"

    /** "Saiky vio: Compra por $50.000 en ..." → al tocar abre Por confirmar. */
    fun notifyDetected(context: Context, title: String, text: String) {
      val nm = context.getSystemService(NotificationManager::class.java) ?: return
      if (!nm.areNotificationsEnabled()) return
      nm.createNotificationChannel(NotificationChannel(CHANNEL, "Movimientos detectados", NotificationManager.IMPORTANCE_DEFAULT))
      val open = Intent(Intent.ACTION_VIEW, Uri.parse("liveops://cartera/confirmar"))
        .setPackage(context.packageName)
        .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
      val pending = PendingIntent.getActivity(context, 7, open, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
      val n = Notification.Builder(context, CHANNEL)
        .setSmallIcon(R.drawable.ic_saiky_tile)
        .setContentTitle("Saiky vio un movimiento")
        .setContentText("$title $text".trim().take(140))
        .setStyle(Notification.BigTextStyle().bigText("$title $text".trim().take(300) + " · Toca para confirmarlo."))
        .setContentIntent(pending)
        .setAutoCancel(true)
        .build()
      nm.notify(CHANNEL, (System.currentTimeMillis() % 100000).toInt(), n)
    }

    private const val PREFS = "lifeops_notifications"
    private const val QUEUE_KEY = "queue"
    private const val MAX_QUEUE = 500
    private val CHAT_PACKAGES = listOf(
      "com.whatsapp", "org.telegram", "com.instagram", "com.facebook", "com.discord",
      "com.google.android.apps.messaging", "com.android.mms", "com.hihonor.mms", "com.huawei.message", "com.samsung.android.messaging",
    )
    private val BANK_PATTERN = Regex("bancolombia|nequi|rappi|falabella|davivienda|daviplata|bbva|scotiabank|av villas|banco", RegexOption.IGNORE_CASE)
    private val MONEY_PATTERN = Regex("""(\$|COP|USD)\s*\d""", RegexOption.IGNORE_CASE)
    private val AMOUNT_PATTERN = Regex("""\b\d{1,3}([.,]\d{3})+([.,]\d{2})?\b""")
    private val MOVE_PATTERN = Regex("compra|pago|pagaste|transfer|recibiste|enviaste|retiro|abono|consignaci|debito|débito|cargo", RegexOption.IGNORE_CASE)

    @Synchronized
    fun enqueue(context: Context, item: JSONObject) {
      val prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
      val queue = JSONArray(prefs.getString(QUEUE_KEY, "[]"))
      queue.put(item)
      // Si la app no se abre en mucho tiempo, conservamos solo las últimas MAX_QUEUE.
      val trimmed = if (queue.length() > MAX_QUEUE) {
        JSONArray().also { out ->
          for (i in queue.length() - MAX_QUEUE until queue.length()) out.put(queue.get(i))
        }
      } else queue
      prefs.edit().putString(QUEUE_KEY, trimmed.toString()).apply()
    }

    /** Devuelve todo lo pendiente y vacía la cola. */
    @Synchronized
    fun drain(context: Context): List<Map<String, Any?>> {
      val prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
      val queue = JSONArray(prefs.getString(QUEUE_KEY, "[]"))
      prefs.edit().putString(QUEUE_KEY, "[]").apply()
      return (0 until queue.length()).map { toMap(queue.getJSONObject(it)) }
    }

    fun toMap(o: JSONObject): Map<String, Any?> = mapOf(
      "key" to o.optString("key"),
      "packageName" to o.optString("packageName"),
      "title" to o.optString("title"),
      "text" to o.optString("text"),
      "postedAt" to o.optLong("postedAt").toDouble(),
    )
  }
}
