package expo.modules.t3voicetranscription

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.os.Build
import androidx.core.app.NotificationCompat
import androidx.core.app.Person
import androidx.core.content.ContextCompat

/** Keeps the current JS-owned microphone session eligible while the screen is locked. */
class LiveVoiceCallService : Service() {
  private companion object {
    const val CHANNEL = "t3-live-voice"
    const val NOTIFICATION_ID = 0x543356
    // The Expo module and service both access the current call on the main thread.
    var current: Call? = null
  }

  internal class Call(private val context: Context, val id: String, val onHangUp: () -> Unit) {
    val startedAt = System.currentTimeMillis()
    var starting = true
    var ended = false
      private set

    // PendingIntent identity ignores extras. Old controls must never end a later call.
    val hangUpAction = "expo.modules.t3voicetranscription.HANG_UP.$id"

    fun start() {
      ContextCompat.startForegroundService(context, Intent(context, LiveVoiceCallService::class.java))
      current = this
    }

    fun end() {
      if (current !== this) return
      ended = true
      // Even a cancelled startForegroundService request must reach startForeground before stopping.
      if (starting) return
      current = null
      context.stopService(Intent(context, LiveVoiceCallService::class.java))
    }
  }

  private var displayed: Call? = null

  override fun onBind(intent: Intent?) = null

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    val call = current
    when {
      call == null -> stopSelfResult(startId)
      intent?.action == call.hangUpAction -> {
        call.end()
        call.onHangUp()
      }
      intent?.action == null -> {
        call.starting = false
        try {
          startForeground(NOTIFICATION_ID, notification(call))
          displayed = call
          if (call.ended) call.end()
        } catch (_: IllegalStateException) {
          // Losing foreground eligibility during launch must not hang up the in-app session.
          call.end()
        } catch (_: SecurityException) {
          call.end()
        }
      }
    }
    return START_NOT_STICKY
  }

  override fun onDestroy() {
    displayed?.takeIf { current === it }?.let {
      current = null
      it.onHangUp()
    }
    super.onDestroy()
  }

  private fun notification(call: Call): Notification {
    val label = getString(R.string.t3_live_voice)
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      requireNotNull(getSystemService(NotificationManager::class.java)).createNotificationChannel(
        NotificationChannel(CHANNEL, label, NotificationManager.IMPORTANCE_LOW)
      )
    }
    val caller = Person.Builder().setName(label).build()
    val hangUp = PendingIntent.getService(
      this, 0, Intent(this, LiveVoiceCallService::class.java).setAction(call.hangUpAction),
      PendingIntent.FLAG_IMMUTABLE
    )
    val launch = packageManager.getLaunchIntentForPackage(packageName)?.let {
      PendingIntent.getActivity(this, 0, it, PendingIntent.FLAG_IMMUTABLE)
    }
    return NotificationCompat.Builder(this, CHANNEL)
      .setSmallIcon(R.drawable.t3_live_voice_mic)
      .setCategory(NotificationCompat.CATEGORY_CALL)
      .setStyle(NotificationCompat.CallStyle.forOngoingCall(caller, hangUp))
      .addPerson(caller)
      .setContentIntent(launch)
      .setWhen(call.startedAt)
      .setUsesChronometer(true)
      .setOngoing(true)
      .setSilent(true)
      .setVisibility(NotificationCompat.VISIBILITY_PRIVATE)
      .setForegroundServiceBehavior(NotificationCompat.FOREGROUND_SERVICE_IMMEDIATE)
      .build()
  }
}
