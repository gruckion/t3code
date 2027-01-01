package expo.modules.t3voicetranscription

import android.media.AudioDeviceCallback
import android.media.AudioDeviceInfo
import android.media.AudioManager
import android.os.Build
import android.os.Handler
import android.os.Looper

@Suppress("DEPRECATION")
internal class LiveVoiceAudio(private val audio: AudioManager) : AudioDeviceCallback() {
  private val previousMode = audio.mode
  private val previousSpeaker = audio.isSpeakerphoneOn
  private var active = false
  private var selectedDevice = false
  private var requestedSco = false

  fun start() {
    active = true
    audio.mode = AudioManager.MODE_IN_COMMUNICATION
    audio.registerAudioDeviceCallback(this, Handler(Looper.getMainLooper()))
    route()
  }

  fun stop() {
    if (!active) return
    active = false
    audio.unregisterAudioDeviceCallback(this)
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
      if (selectedDevice) audio.clearCommunicationDevice()
    } else {
      releaseSco()
      audio.isSpeakerphoneOn = previousSpeaker
    }
    if (audio.mode == AudioManager.MODE_IN_COMMUNICATION) audio.mode = previousMode
  }

  override fun onAudioDevicesAdded(added: Array<out AudioDeviceInfo>) = route()
  override fun onAudioDevicesRemoved(removed: Array<out AudioDeviceInfo>) = route()

  private fun wired(device: AudioDeviceInfo) = when (device.type) {
    AudioDeviceInfo.TYPE_WIRED_HEADPHONES, AudioDeviceInfo.TYPE_WIRED_HEADSET,
    AudioDeviceInfo.TYPE_USB_HEADSET, AudioDeviceInfo.TYPE_USB_DEVICE -> true
    else -> false
  }

  private fun external(device: AudioDeviceInfo) = when (device.type) {
    AudioDeviceInfo.TYPE_HEARING_AID, AudioDeviceInfo.TYPE_BLUETOOTH_SCO,
    AudioDeviceInfo.TYPE_BLE_HEADSET, AudioDeviceInfo.TYPE_BLUETOOTH_A2DP -> true
    else -> wired(device)
  }

  private fun releaseSco() {
    if (!requestedSco) return
    requestedSco = false
    audio.isBluetoothScoOn = false
    audio.stopBluetoothSco()
  }

  private fun route() {
    if (!active) return
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
      val devices = audio.availableCommunicationDevices
      val current = audio.communicationDevice
      val target = devices.firstOrNull { it.id == current?.id && external(it) }
        ?: devices.firstOrNull(::external)
        ?: devices.firstOrNull { it.type == AudioDeviceInfo.TYPE_BUILTIN_SPEAKER }
        ?: return
      if (target.id != current?.id && audio.setCommunicationDevice(target)) selectedDevice = true
    } else {
      val devices = audio.getDevices(AudioManager.GET_DEVICES_OUTPUTS)
      val useSco = devices.any { it.type == AudioDeviceInfo.TYPE_BLUETOOTH_SCO } &&
        devices.none(::wired) && audio.isBluetoothScoAvailableOffCall
      if (!useSco) releaseSco()
      audio.isSpeakerphoneOn = devices.none(::external)
      if (useSco && !requestedSco && !audio.isBluetoothScoOn) {
        audio.startBluetoothSco()
        requestedSco = true
        audio.isBluetoothScoOn = true
      }
    }
  }
}
