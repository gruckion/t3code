package expo.modules.t3voicetranscription

import android.annotation.SuppressLint
import android.media.AudioFormat
import android.media.AudioRecord
import android.media.MediaRecorder
import android.media.audiofx.AcousticEchoCanceler
import android.media.audiofx.AudioEffect
import android.media.audiofx.NoiseSuppressor
import android.util.Base64

/** Streams echo-cancelled 16 kHz mono PCM while speech plays from another player. */
internal class LivePcmStream(
  private val onChunk: (String) -> Unit,
  private val onFailure: (Throwable) -> Unit
) {
  @Volatile private var running = false
  private var recorder: AudioRecord? = null
  private var thread: Thread? = null
  private val effects = mutableListOf<AudioEffect>()

  // The JS caller checks RECORD_AUDIO before starting.
  @SuppressLint("MissingPermission")
  fun start() {
    val capacity = maxOf(
      6400,
      AudioRecord.getMinBufferSize(16000, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT)
    )
    // VOICE_COMMUNICATION applies the platform's echo cancellation for the speaker output.
    val record = AudioRecord.Builder()
      .setAudioSource(MediaRecorder.AudioSource.VOICE_COMMUNICATION)
      .setAudioFormat(
        AudioFormat.Builder().setSampleRate(16000)
          .setChannelMask(AudioFormat.CHANNEL_IN_MONO)
          .setEncoding(AudioFormat.ENCODING_PCM_16BIT).build()
      )
      .setBufferSizeInBytes(capacity)
      .build()
    if (record.state != AudioRecord.STATE_INITIALIZED) {
      record.release()
      error("The microphone could not prepare.")
    }
    if (AcousticEchoCanceler.isAvailable()) {
      AcousticEchoCanceler.create(record.audioSessionId)?.let(::enable)
    }
    if (NoiseSuppressor.isAvailable()) NoiseSuppressor.create(record.audioSessionId)?.let(::enable)
    recorder = record
    record.startRecording()
    if (record.recordingState != AudioRecord.RECORDSTATE_RECORDING) {
      stop()
      error("The microphone could not start.")
    }
    running = true
    thread = Thread({
      val buffer = ByteArray(3200)
      while (running) {
        val count = record.read(buffer, 0, buffer.size, AudioRecord.READ_BLOCKING)
        if (!running) break
        if (count < 0) {
          running = false
          onFailure(IllegalStateException("The microphone stopped supplying audio ($count)."))
          break
        }
        if (count > 0) onChunk(Base64.encodeToString(buffer, 0, count, Base64.NO_WRAP))
      }
    }, "T3LivePcm").also { it.start() }
  }

  private fun enable(effect: AudioEffect) {
    effect.enabled = true
    effects += effect
  }

  fun stop() {
    running = false
    val record = recorder ?: return
    recorder = null
    runCatching { if (record.recordingState == AudioRecord.RECORDSTATE_RECORDING) record.stop() }
    thread?.join(500)
    thread = null
    effects.forEach { runCatching { it.release() } }
    effects.clear()
    record.release()
  }
}
