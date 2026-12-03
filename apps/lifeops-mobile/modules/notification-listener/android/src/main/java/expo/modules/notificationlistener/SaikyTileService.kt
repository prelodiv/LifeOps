package expo.modules.notificationlistener

import android.annotation.SuppressLint
import android.app.PendingIntent
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.service.quicksettings.Tile
import android.service.quicksettings.TileService

/**
 * Botón "Saiky" del panel rápido (donde están el wifi y la linterna).
 * Un toque abre LiveOps directo en Saiky, ya escuchando: liveops://asistente?voz=1
 */
class SaikyTileService : TileService() {

  override fun onStartListening() {
    super.onStartListening()
    qsTile?.apply {
      state = Tile.STATE_INACTIVE
      label = "Saiky"
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) subtitle = "Hablar"
      updateTile()
    }
  }

  @SuppressLint("StartActivityAndCollapseDeprecated")
  override fun onClick() {
    super.onClick()
    // El parámetro t cambia en cada toque: así la pantalla vuelve a escuchar aunque ya estuviera abierta.
    val uri = Uri.parse("liveops://asistente?voz=1&t=${System.currentTimeMillis()}")
    val intent = Intent(Intent.ACTION_VIEW, uri)
      .setPackage(packageName)
      .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP)
    if (Build.VERSION.SDK_INT >= 34) {
      val pending = PendingIntent.getActivity(this, 7, intent, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
      startActivityAndCollapse(pending)
    } else {
      @Suppress("DEPRECATION")
      startActivityAndCollapse(intent)
    }
  }
}
