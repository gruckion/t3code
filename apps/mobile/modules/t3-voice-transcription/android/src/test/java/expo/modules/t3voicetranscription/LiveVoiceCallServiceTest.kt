package expo.modules.t3voicetranscription

import android.app.Notification
import android.app.Service
import android.content.ComponentName
import android.content.Intent
import android.content.IntentFilter
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [30, 35])
class LiveVoiceCallServiceTest {
  private val app = RuntimeEnvironment.getApplication()
  private val service = Robolectric.buildService(LiveVoiceCallService::class.java).create().get()
  private val ended = mutableListOf<String>()

  private fun show(id: String): LiveVoiceCallService.Call {
    val call = LiveVoiceCallService.Call(app, id) { ended.add(id) }
    call.start()
    val intent = shadowOf(app).nextStartedService
    assertEquals(Service.START_NOT_STICKY, service.onStartCommand(intent, 0, 1))
    return call
  }

  @Test fun showsPrivateTimedCallAndRoutesHangUpOnlyToTheCurrentSession() {
    val activity = ComponentName(app.packageName, "MainActivity")
    shadowOf(app.packageManager).apply {
      addActivityIfNotPresent(activity)
      addIntentFilterForActivity(activity, IntentFilter(Intent.ACTION_MAIN).apply {
        addCategory(Intent.CATEGORY_LAUNCHER)
      })
    }
    val first = show("first")
    val notice = shadowOf(service).lastForegroundNotification
    assertEquals(Notification.CATEGORY_CALL, notice.category)
    assertEquals(Notification.VISIBILITY_PRIVATE, notice.visibility)
    assertTrue(notice.flags and Notification.FLAG_ONGOING_EVENT != 0)
    assertTrue(notice.extras.getBoolean(Notification.EXTRA_SHOW_CHRONOMETER))
    assertEquals(first.startedAt, notice.`when`)
    assertEquals(activity, shadowOf(notice.contentIntent).savedIntent.component)
    val stale = notice.actions.single().actionIntent

    val second = show("second")
    first.end()
    service.onStartCommand(shadowOf(stale).savedIntent, 0, 2)
    assertTrue(ended.isEmpty())
    val hangUp = shadowOf(service).lastForegroundNotification.actions.single().actionIntent
    service.onStartCommand(shadowOf(hangUp).savedIntent, 0, 3)
    service.onStartCommand(shadowOf(hangUp).savedIntent, 0, 4)
    second.end()
    service.onDestroy()
    assertEquals(listOf("second"), ended)
  }

  @Test fun endingInAppDoesNotReportAnotherHangUp() {
    show("call").end()
    service.onDestroy()
    assertTrue(ended.isEmpty())
  }

  @Test fun rapidHangUpWaitsForForegroundPromotionBeforeStopping() {
    val call = LiveVoiceCallService.Call(app, "cancelled") { ended.add("cancelled") }
    call.start()
    val pending = shadowOf(app).nextStartedService
    call.end()
    assertNull(shadowOf(app).nextStoppedService)
    service.onStartCommand(pending, 0, 1)
    assertNotNull(shadowOf(service).lastForegroundNotification)
    assertEquals(pending.component, shadowOf(app).nextStoppedService.component)
    service.onDestroy()
    assertTrue(ended.isEmpty())
  }

  @Test fun destroyingTheServiceEndsTheActiveSession() {
    show("call")
    service.onDestroy()
    assertEquals(listOf("call"), ended)
  }
}
