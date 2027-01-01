package app.cobratts.voice

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.IBinder
import android.util.Log
import androidx.core.app.NotificationCompat
import androidx.core.content.ContextCompat

/** Keeps Cobra working on an audiobook while other apps are open, with its progress in a notification. */
class ExportService : Service() {
  override fun onBind(intent: Intent?): IBinder? = null

  override fun onStartCommand(intent: Intent?, flags: Int, id: Int): Int {
    val type = if (Build.VERSION.SDK_INT >= 35) ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PROCESSING
    else if (Build.VERSION.SDK_INT >= 29) ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC
    else 0
    runCatching {
      // not ServiceCompat: it drops the media processing type, and Android 15 then refuses to start
      if (Build.VERSION.SDK_INT >= 29) startForeground(NOTICE, notice(this), type) else startForeground(NOTICE, notice(this))
    }.onFailure {
      Log.w("Cobra", "the audiobook only goes on while Cobra is open", it)
      stopSelf()
    }
    if (!working) stopSelf() // it was finished before Android got here
    return START_NOT_STICKY
  }

  /** Android allows a few hours a day of this. */
  override fun onTimeout(startId: Int, type: Int) {
    onStopped?.invoke()
    stopSelf()
  }

  companion object {
    private const val NOTICE = 4711
    private const val CHANNEL = "audiobook"

    /** Android ended the work, not Cobra. */
    var onStopped: (() -> Unit)? = null

    @Volatile
    private var working = false
    private var title = ""
    private var total = 1
    private var done = 0
    private var note = ""

    fun begin(context: Context, title: String, done: Int, total: Int) {
      this.title = title
      this.done = done
      this.total = maxOf(1, total)
      note = ""
      working = true
      // without it the audiobook is still made, but only while Cobra is open
      runCatching { ContextCompat.startForegroundService(context, Intent(context, ExportService::class.java)) }
    }

    fun progress(context: Context, done: Int, note: String) {
      if (!working) return
      this.done = done
      this.note = note
      manager(context).notify(NOTICE, notice(context))
    }

    fun end(context: Context) {
      working = false
      context.stopService(Intent(context, ExportService::class.java))
      manager(context).cancel(NOTICE)
    }

    private fun manager(context: Context) = context.getSystemService(NotificationManager::class.java)

    private fun notice(context: Context): Notification {
      manager(context).createNotificationChannel(NotificationChannel(CHANNEL, "Audiobooks", NotificationManager.IMPORTANCE_LOW))
      val open = context.packageManager.getLaunchIntentForPackage(context.packageName)
      return NotificationCompat.Builder(context, CHANNEL)
        .setSmallIcon(android.R.drawable.stat_sys_download)
        .setContentTitle("Making an audiobook")
        .setContentText(if (note.isEmpty()) title else "$title · $note")
        .setProgress(total, done, false)
        .setOngoing(true)
        .setOnlyAlertOnce(true)
        .setContentIntent(open?.let { PendingIntent.getActivity(context, 0, it, PendingIntent.FLAG_IMMUTABLE) })
        .build()
    }
  }
}
