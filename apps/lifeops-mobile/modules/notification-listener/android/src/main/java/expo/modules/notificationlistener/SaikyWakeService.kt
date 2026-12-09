package expo.modules.notificationlistener

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.net.Uri
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.provider.Settings
import org.json.JSONObject
import org.vosk.Model
import org.vosk.Recognizer
import org.vosk.android.RecognitionListener
import org.vosk.android.SpeechService
import java.io.File
import java.net.HttpURLConnection
import java.net.URL
import java.text.Normalizer
import java.util.zip.ZipInputStream

/**
 * Modo escucha: "Hola Saiky" sin tocar el teléfono.
 *
 * Vosk reconoce voz DENTRO del celular (sin internet, sin mandar audio a ningún lado) con un modelo
 * pequeño de español. Este servicio en primer plano (notificación fija "Saiky escuchando") oye todo el
 * tiempo; cuando el texto parcial suena a "hola/oye Saiky", suelta el micrófono y abre Saiky escuchando.
 * Al rato vuelve a escuchar.
 */
class SaikyWakeService : Service(), RecognitionListener {
  private var speech: SpeechService? = null
  private var model: Model? = null
  private val main = Handler(Looper.getMainLooper())
  private var triggeredAt = 0L
  private var paused = false

  override fun onBind(intent: Intent?): IBinder? = null

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    if (intent?.action == ACTION_STOP) {
      stopSelf()
      return START_NOT_STICKY
    }
    intent?.getStringExtra(EXTRA_PHRASE)?.let { phrase = it }
    if (intent?.action == ACTION_RESUME) {
      // Saiky ya terminó de oírte: vuelve a escuchar de una (sin esperar los 90 s).
      main.removeCallbacksAndMessages(null)
      if (speech == null || paused) Thread { startListening() }.start()
      return START_STICKY
    }
    val n = ongoingNotification(this)
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
      startForeground(NOTIF_ID, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE)
    } else {
      startForeground(NOTIF_ID, n)
    }
    running = true
    Thread { startListening() }.start()
    return START_STICKY
  }

  @Synchronized
  private fun startListening() {
    val m = try {
      model ?: Model(modelDir(this).absolutePath).also { model = it }
    } catch (e: Exception) {
      // Sin modelo no hay nada que hacer: se apaga y Ajustes muestra el error.
      lastError = "modelo: ${e.message ?: e}"
      stopSelf()
      return
    }
    try {
      val grammar = GRAMMARS[phrase]
      // Con lista cerrada Vosk solo considera esas frases (+ [unk] para todo lo demás): casi no falla.
      val rec = if (grammar != null) Recognizer(m, 16000f, grammar) else Recognizer(m, 16000f)
      speech?.shutdown()
      speech = SpeechService(rec, 16000f).also { it.startListening(this) }
      paused = false
      lastError = null
    } catch (e: Exception) {
      // El micrófono puede estar ocupado (Saiky grabando, una llamada): reintenta en 10 s en vez de apagarse.
      lastError = "micrófono: ${e.message ?: e}"
      speech = null
      main.postDelayed({ if (running) Thread { startListening() }.start() }, 10_000)
    }
  }

  override fun onPartialResult(hypothesis: String?) = check(hypothesis, "partial")

  override fun onResult(hypothesis: String?) = check(hypothesis, "text")

  override fun onFinalResult(hypothesis: String?) = check(hypothesis, "text")

  override fun onError(exception: Exception?) {
    lastError = exception?.message
    main.postDelayed({ Thread { startListening() }.start() }, 3000)
  }

  override fun onTimeout() {
    Thread { startListening() }.start()
  }

  private fun check(json: String?, field: String) {
    if (json.isNullOrEmpty()) return
    val text = runCatching { JSONObject(json).optString(field) }.getOrNull() ?: return
    if (!matches(normalize(text))) return
    val now = System.currentTimeMillis()
    if (now - triggeredAt < 5000) return
    triggeredAt = now
    // Suelta el micrófono para que Saiky grabe, y vuelve a escuchar en 90 s.
    speech?.stop()
    paused = true
    wake()
    main.postDelayed({ if (running) Thread { startListening() }.start() }, RESUME_MS)
  }

  /** Abre Saiky escuchando. Desde segundo plano Android solo deja abrir pantallas con "Mostrar sobre otras apps". */
  private fun wake() {
    val intent = Intent(Intent.ACTION_VIEW, Uri.parse("liveops://asistente?voz=1&t=${System.currentTimeMillis()}"))
      .setPackage(packageName)
      .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP)
    if (Settings.canDrawOverlays(this)) {
      runCatching { startActivity(intent) }
      return
    }
    val nm = getSystemService(NotificationManager::class.java) ?: return
    nm.createNotificationChannel(NotificationChannel(ALERT_CHANNEL, "Saiky te escuchó", NotificationManager.IMPORTANCE_HIGH))
    val pending = PendingIntent.getActivity(this, 31, intent, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
    val n = Notification.Builder(this, ALERT_CHANNEL)
      .setSmallIcon(R.drawable.ic_saiky_tile)
      .setContentTitle("¿Sí? Te escucho")
      .setContentText("Toca para hablarle a Saiky")
      .setContentIntent(pending)
      .setFullScreenIntent(pending, true)
      .setAutoCancel(true)
      .build()
    nm.notify(ALERT_ID, n)
  }

  override fun onDestroy() {
    running = false
    main.removeCallbacksAndMessages(null)
    speech?.stop()
    speech?.shutdown()
    speech = null
    model?.close()
    model = null
    super.onDestroy()
  }

  companion object {
    private const val CHANNEL = "saiky_escucha"
    private const val ALERT_CHANNEL = "saiky_te_escucho"
    private const val NOTIF_ID = 4101
    private const val ALERT_ID = 4102
    private const val RESUME_MS = 90_000L
    const val ACTION_STOP = "expo.modules.notificationlistener.WAKE_STOP"
    const val ACTION_RESUME = "expo.modules.notificationlistener.WAKE_RESUME"
    const val EXTRA_PHRASE = "phrase"

    /** Frase elegida en Ajustes: oye_asistente | hola_asistente | saiky (experimental, por sonido). */
    @Volatile
    var phrase = "hola_asistente"

    private val GRAMMARS = mapOf(
      "oye_asistente" to "[\"oye asistente\", \"[unk]\"]",
      "hola_asistente" to "[\"hola asistente\", \"[unk]\"]",
    )
    private val PHRASE_TEXT = mapOf("oye_asistente" to "oye asistente", "hola_asistente" to "hola asistente")

    private fun matches(text: String): Boolean {
      val p = PHRASE_TEXT[phrase] ?: return WAKE.containsMatchIn(text)
      return text.contains(p)
    }
    private const val MODEL_URL = "https://alphacephei.com/vosk/models/vosk-model-small-es-0.42.zip"

    @Volatile
    var running = false

    @Volatile
    var lastError: String? = null

    /** "hola saiky", "oye saiki", "hey psyki"... (Vosk no conoce "Saiky": se aceptan cómo suena). */
    private val WAKE = Regex("""\b(hola|oye|ey|hey|ok)\s+(sai\w*|say\w*|psi\w*|zai\w*|kai\w*|cai\w*|sky\w*|saqui\w*|saque\w*|sake\w*|saki\w*|saky\w*)""")

    private fun normalize(t: String) =
      Normalizer.normalize(t.lowercase(), Normalizer.Form.NFD).replace(Regex("\\p{M}"), "")

    fun modelDir(context: Context) = File(context.filesDir, "vosk-es")

    fun modelReady(context: Context) = File(modelDir(context), "conf/model.conf").exists() || File(modelDir(context), "am/final.mdl").exists()

    /** Baja el modelo de español (~40 MB) de la página de Vosk y lo descomprime. Corre en un hilo aparte. */
    fun downloadModel(context: Context): String {
      if (modelReady(context)) return "listo"
      val dir = modelDir(context)
      val tmp = File(context.cacheDir, "vosk-es.zip")
      return try {
        val conn = URL(MODEL_URL).openConnection() as HttpURLConnection
        conn.connectTimeout = 15000
        conn.readTimeout = 60000
        conn.inputStream.use { input -> tmp.outputStream().use { input.copyTo(it) } }
        dir.deleteRecursively()
        dir.mkdirs()
        ZipInputStream(tmp.inputStream()).use { zip ->
          var entry = zip.nextEntry
          while (entry != null) {
            // Quita la carpeta raíz del zip ("vosk-model-small-es-0.42/...").
            val rel = entry.name.substringAfter('/', "")
            if (rel.isNotEmpty() && !rel.contains("..")) {
              val out = File(dir, rel)
              if (entry.isDirectory) out.mkdirs() else {
                out.parentFile?.mkdirs()
                out.outputStream().use { zip.copyTo(it) }
              }
            }
            entry = zip.nextEntry
          }
        }
        tmp.delete()
        if (modelReady(context)) "listo" else "modelo_incompleto"
      } catch (e: Exception) {
        tmp.delete()
        "error: ${e.message}"
      }
    }

    fun ongoingNotification(context: Context): Notification {
      val nm = context.getSystemService(NotificationManager::class.java)
      nm?.createNotificationChannel(NotificationChannel(CHANNEL, "Saiky escuchando", NotificationManager.IMPORTANCE_LOW))
      val stop = PendingIntent.getService(
        context,
        32,
        Intent(context, SaikyWakeService::class.java).setAction(ACTION_STOP),
        PendingIntent.FLAG_IMMUTABLE,
      )
      return Notification.Builder(context, CHANNEL)
        .setSmallIcon(R.drawable.ic_saiky_tile)
        .setContentTitle("Saiky escuchando")
        .setContentText("Di «${PHRASE_TEXT[phrase]?.replaceFirstChar { it.uppercase() } ?: "Hola Saiky"}». Todo pasa dentro del celular.")
        .setOngoing(true)
        .addAction(Notification.Action.Builder(null, "Dejar de escuchar", stop).build())
        .build()
    }
  }
}
