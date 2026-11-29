package com.pocketpal.orbe

import android.annotation.SuppressLint
import android.content.Context
import android.media.AudioFormat
import android.media.AudioRecord
import android.media.MediaRecorder
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.modules.core.DeviceEventManagerModule
import com.k2fsa.sherpa.onnx.KeywordSpotter
import com.k2fsa.sherpa.onnx.KeywordSpotterConfig
import com.k2fsa.sherpa.onnx.OnlineModelConfig
import com.k2fsa.sherpa.onnx.OnlineRecognizer
import com.k2fsa.sherpa.onnx.OnlineRecognizerConfig
import com.k2fsa.sherpa.onnx.OnlineStream
import com.k2fsa.sherpa.onnx.OnlineTransducerModelConfig
import com.k2fsa.sherpa.onnx.SileroVadModelConfig
import com.k2fsa.sherpa.onnx.Vad
import com.k2fsa.sherpa.onnx.VadModelConfig

/** Streaming Spanish STT, Silero VAD and keyword spotting on the sherpa-onnx AAR. */
class SherpaEngine(private val reactContext: ReactApplicationContext) {
  private var recognizer: OnlineRecognizer? = null
  private var asrStream: OnlineStream? = null
  private var spotter: KeywordSpotter? = null
  private var kwsStream: OnlineStream? = null
  private var vad: Vad? = null
  private var recorder: AudioRecord? = null
  @Volatile var running = false
  @Volatile var partial = ""

  fun start() {
    if (running) return
    ensure()
    val min = AudioRecord.getMinBufferSize(
      16000,
      AudioFormat.CHANNEL_IN_MONO,
      AudioFormat.ENCODING_PCM_16BIT,
    )
    recorder = openMic(min.coerceAtLeast(3200))
    recorder?.startRecording()
    running = true
    Thread {
      val frame = ShortArray(512)
      while (running) {
        val read = recorder?.read(frame, 0, frame.size) ?: break
        if (read <= 0) continue
        val samples = FloatArray(read) { frame[it] / 32768f }
        vad?.acceptWaveform(samples)
        val speech = vad?.isSpeechDetected() == true
        emit("OrbeVad", if (speech) "1" else "0")
        asrStream?.acceptWaveform(samples, 16000)
        val asr = recognizer
        val stream = asrStream
        if (asr != null && stream != null && asr.isReady(stream)) {
          asr.decode(stream)
          partial = asr.getResult(stream).text
          emit("OrbePartial", partial)
        }
        kwsStream?.acceptWaveform(samples, 16000)
        val kws = spotter
        val kwsLive = kwsStream
        if (kws != null && kwsLive != null) {
          while (kws.isReady(kwsLive)) kws.decode(kwsLive)
          val keyword = kws.getResult(kwsLive).keyword
          if (keyword.isNotBlank()) {
            emit("OrbeWake", keyword)
            kws.reset(kwsLive)
          }
        }
      }
    }.start()
  }

  fun stop() {
    running = false
    recorder?.stop()
    recorder?.release()
    recorder = null
    recognizer?.reset(asrStream)
    partial = ""
  }

  private fun ensure() {
    if (vad == null) {
      val silero = SileroVadModelConfig()
      silero.model = "sherpa/vad/silero_vad.onnx"
      silero.threshold = 0.5f
      silero.minSilenceDuration = 0.25f
      silero.minSpeechDuration = 0.15f
      silero.windowSize = 512
      silero.maxSpeechDuration = 15f
      val config = VadModelConfig()
      config.sileroVadModelConfig = silero
      config.sampleRate = 16000
      config.numThreads = 1
      config.provider = "cpu"
      vad = Vad(reactContext.assets, config)
    }
    if (recognizer == null) {
      val transducer = OnlineTransducerModelConfig()
      transducer.encoder = "sherpa/stt/encoder.onnx"
      transducer.decoder = "sherpa/stt/decoder.onnx"
      transducer.joiner = "sherpa/stt/joiner.onnx"
      val model = OnlineModelConfig()
      model.transducer = transducer
      model.tokens = "sherpa/stt/tokens.txt"
      model.numThreads = 2
      model.provider = "cpu"
      val config = OnlineRecognizerConfig()
      config.modelConfig = model
      config.enableEndpoint = true
      config.decodingMethod = "greedy_search"
      recognizer = OnlineRecognizer(reactContext.assets, config)
      asrStream = recognizer!!.createStream("")
    }
    if (spotter == null) {
      val transducer = OnlineTransducerModelConfig()
      transducer.encoder = "sherpa/kws/encoder.onnx"
      transducer.decoder = "sherpa/kws/decoder.onnx"
      transducer.joiner = "sherpa/kws/joiner.onnx"
      val model = OnlineModelConfig()
      model.transducer = transducer
      model.tokens = "sherpa/kws/tokens.txt"
      model.numThreads = 1
      model.provider = "cpu"
      val config = KeywordSpotterConfig()
      config.modelConfig = model
      config.keywordsFile = "sherpa/kws/keywords.txt"
      config.keywordsScore = 1.5f
      config.keywordsThreshold = 0.25f
      spotter = KeywordSpotter(reactContext.assets, config)
      kwsStream = spotter!!.createStream("")
    }
  }

  @SuppressLint("MissingPermission")
  private fun openMic(buffer: Int): AudioRecord {
    return AudioRecord(
      MediaRecorder.AudioSource.MIC,
      16000,
      AudioFormat.CHANNEL_IN_MONO,
      AudioFormat.ENCODING_PCM_16BIT,
      buffer,
    )
  }

  private fun emit(name: String, value: String) {
    reactContext
      .getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java)
      .emit(name, value)
  }
}
