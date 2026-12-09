package expo.modules.notificationlistener

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.widget.RemoteViews
import org.json.JSONObject

/**
 * Widget de la pantalla de inicio. La app (JavaScript) calcula el puntaje del día y lo guarda con
 * updateWidget(); aquí solo se pinta. Tocar el número abre "Hoy"; el botón abre Saiky escuchando.
 */
class SaikyWidgetProvider : AppWidgetProvider() {
  override fun onUpdate(context: Context, manager: AppWidgetManager, ids: IntArray) {
    render(context, manager, ids)
  }

  companion object {
    private const val PREFS = "lifeops_widget"

    fun save(context: Context, json: String) {
      context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putString("data", json).apply()
      val manager = AppWidgetManager.getInstance(context)
      val ids = manager.getAppWidgetIds(ComponentName(context, SaikyWidgetProvider::class.java))
      if (ids.isNotEmpty()) render(context, manager, ids)
    }

    private fun open(context: Context, url: String, code: Int): PendingIntent {
      val intent = Intent(Intent.ACTION_VIEW, Uri.parse(url))
        .setPackage(context.packageName)
        .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
      return PendingIntent.getActivity(context, code, intent, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
    }

    fun render(context: Context, manager: AppWidgetManager, ids: IntArray) {
      val raw = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString("data", null)
      val data = raw?.let { runCatching { JSONObject(it) }.getOrNull() }
      val views = RemoteViews(context.packageName, R.layout.saiky_widget)
      if (data != null) {
        val score = if (data.isNull("score")) "—" else data.getInt("score").toString()
        views.setTextViewText(R.id.widget_score, score)
        views.setTextViewText(R.id.widget_word, data.optString("word", "Hoy"))
        views.setTextViewText(R.id.widget_line, data.optString("line", ""))
        views.setTextColor(R.id.widget_score, android.graphics.Color.parseColor(data.optString("color", "#3DB4FF")))
      }
      views.setOnClickPendingIntent(R.id.widget_score_box, open(context, "liveops://hoy", 21))
      // t cambia en cada actualización: así el asistente vuelve a escuchar aunque ya estuviera abierto.
      views.setOnClickPendingIntent(R.id.widget_saiky, open(context, "liveops://asistente?voz=1&t=${System.currentTimeMillis()}", 22))
      manager.updateAppWidget(ids, views)
    }
  }
}
