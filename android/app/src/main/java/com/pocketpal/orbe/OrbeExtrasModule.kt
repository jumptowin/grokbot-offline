package com.pocketpal.orbe

import android.media.MediaPlayer
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.k2fsa.sherpa.onnx.OfflineTts
import com.k2fsa.sherpa.onnx.OfflineTtsConfig
import com.k2fsa.sherpa.onnx.OfflineTtsKittenModelConfig
import com.k2fsa.sherpa.onnx.OfflineTtsKokoroModelConfig
import com.k2fsa.sherpa.onnx.OfflineTtsMatchaModelConfig
import com.k2fsa.sherpa.onnx.OfflineTtsModelConfig
import com.k2fsa.sherpa.onnx.OfflineTtsPocketModelConfig
import com.k2fsa.sherpa.onnx.OfflineTtsSupertonicModelConfig
import com.k2fsa.sherpa.onnx.OfflineTtsVitsModelConfig
import com.k2fsa.sherpa.onnx.OfflineTtsZipVoiceModelConfig
import android.content.Intent
import android.os.Bundle
import android.speech.RecognitionListener
import android.speech.RecognizerIntent
import android.speech.SpeechRecognizer
import java.io.File
import java.util.concurrent.Executors

/**
 * Piper Spanish TTS (sherpa-onnx prebuilt AAR) and the embedded PDF viewer.
 * The voice files live in assets/piper and are packaged into the APK.
 */
class OrbeExtrasModule(
  private val reactContext: ReactApplicationContext,
) : ReactContextBaseJavaModule(reactContext) {

  private val executor = Executors.newSingleThreadExecutor()
  private var tts: OfflineTts? = null
  private var player: MediaPlayer? = null

  private var recognizer: SpeechRecognizer? = null
  private var listenPromise: Promise? = null

  override fun getName(): String = NAME

  /** Stops Piper playback. */
  @ReactMethod
  fun stop(promise: Promise) {
    reactContext.runOnUiQueueThread {
      try {
        player?.let { if (it.isPlaying) it.stop(); it.release() }
      } catch (_: Exception) {
      }
      player = null
      promise.resolve(true)
    }
  }

  /** Android SpeechRecognizer, preferring the on-device (offline) model. Resolves with the text. */
  @ReactMethod
  fun startListening(language: String, promise: Promise) {
    reactContext.runOnUiQueueThread {
      try {
        if (!SpeechRecognizer.isRecognitionAvailable(reactContext)) {
          promise.reject("stt", "El reconocimiento de voz no está disponible en este teléfono")
          return@runOnUiQueueThread
        }
        finishListening(null)
        listenPromise = promise
        val rec = SpeechRecognizer.createSpeechRecognizer(reactContext)
        recognizer = rec
        rec.setRecognitionListener(object : RecognitionListener {
          override fun onReadyForSpeech(params: Bundle?) {}
          override fun onBeginningOfSpeech() {}
          override fun onRmsChanged(rmsdB: Float) {}
          override fun onBufferReceived(buffer: ByteArray?) {}
          override fun onEndOfSpeech() {}
          override fun onPartialResults(partialResults: Bundle?) {}
          override fun onEvent(eventType: Int, params: Bundle?) {}
          override fun onError(error: Int) {
            val p = listenPromise
            listenPromise = null
            destroyRecognizer()
            if (error == SpeechRecognizer.ERROR_NO_MATCH || error == SpeechRecognizer.ERROR_SPEECH_TIMEOUT) {
              p?.resolve("")
            } else {
              p?.reject("stt", "Error de reconocimiento de voz ($error)")
            }
          }
          override fun onResults(results: Bundle?) {
            val text = results
              ?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)
              ?.firstOrNull() ?: ""
            finishListening(text)
          }
        })
        val intent = Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH)
          .putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
          .putExtra(RecognizerIntent.EXTRA_LANGUAGE, language)
          .putExtra(RecognizerIntent.EXTRA_PREFER_OFFLINE, true)
          .putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 1)
        rec.startListening(intent)
      } catch (error: Exception) {
        listenPromise = null
        destroyRecognizer()
        promise.reject("stt", error.message, error)
      }
    }
  }

  @ReactMethod
  fun stopListening(promise: Promise) {
    reactContext.runOnUiQueueThread {
      finishListening("")
      promise.resolve(true)
    }
  }

  private fun finishListening(text: String?) {
    val p = listenPromise
    listenPromise = null
    destroyRecognizer()
    if (text != null) p?.resolve(text) else p?.resolve("")
  }

  private fun destroyRecognizer() {
    try {
      recognizer?.cancel()
      recognizer?.destroy()
    } catch (_: Exception) {
    }
    recognizer = null
  }

  /** espeak-ng needs a real directory; copy it out of the APK once. */
  private fun espeakDir(): String {
    val target = File(reactContext.filesDir, "piper/espeak-ng-data")
    val marker = File(target, ".copied")
    if (!marker.exists()) {
      copyAssetDir("piper/espeak-ng-data", target)
      marker.writeText("ok")
    }
    return target.absolutePath
  }

  private fun copyAssetDir(path: String, dest: File) {
    val children = reactContext.assets.list(path) ?: emptyArray()
    if (children.isEmpty()) {
      dest.parentFile?.mkdirs()
      reactContext.assets.open(path).use { input ->
        dest.outputStream().use { input.copyTo(it) }
      }
      return
    }
    dest.mkdirs()
    for (child in children) {
      copyAssetDir("$path/$child", File(dest, child))
    }
  }

  @ReactMethod
  fun speak(text: String, speed: Double, promise: Promise) {
    val cleaned = text.trim()
    if (cleaned.isEmpty()) {
      promise.reject("empty", "No hay texto para leer")
      return
    }
    executor.execute {
      try {
        val engine = engine()
        val rate = speed.toFloat().coerceIn(0.5f, 2.0f)
        val audio = engine.generate(cleaned, 0, rate)
        val wav = File(reactContext.cacheDir, "piper-orbe.wav")
        if (!audio.save(wav.absolutePath)) {
          promise.reject("tts", "sherpa-onnx no pudo escribir el audio")
          return@execute
        }
        reactContext.runOnUiQueueThread {
          try {
            player?.release()
            val media = MediaPlayer()
            player = media
            media.setDataSource(wav.absolutePath)
            media.setOnCompletionListener {
              it.release()
              if (player === it) player = null
              promise.resolve(audio.sampleRate)
            }
            media.prepare()
            media.start()
          } catch (error: Exception) {
            promise.reject("playback", error.message, error)
          }
        }
      } catch (error: Exception) {
        promise.reject("tts", error.message, error)
      }
    }
  }

  @ReactMethod
  fun openPdf(path: String, promise: Promise) {
    val file = File(path)
    if (!file.isFile) {
      promise.reject("pdf", "No se encontró el PDF")
      return
    }
    val host = reactContext.currentActivity ?: reactContext
    val intent = android.content.Intent(host, OrbePdfActivity::class.java)
      .putExtra(OrbePdfActivity.EXTRA_PATH, file.absolutePath)
    if (host !is android.app.Activity) {
      intent.addFlags(android.content.Intent.FLAG_ACTIVITY_NEW_TASK)
    }
    host.startActivity(intent)
    promise.resolve(true)
  }

  private fun engine(): OfflineTts {
    tts?.let { return it }
    val vits = OfflineTtsVitsModelConfig(
      "piper/es_MX-claude-high.onnx",
      "",
      "piper/tokens.txt",
      espeakDir(),
      "",
      0.667f,
      0.8f,
      1.0f,
    )
    val model = OfflineTtsModelConfig(
      vits,
      OfflineTtsMatchaModelConfig(),
      OfflineTtsKokoroModelConfig(),
      OfflineTtsZipVoiceModelConfig(),
      OfflineTtsKittenModelConfig(),
      OfflineTtsPocketModelConfig(),
      OfflineTtsSupertonicModelConfig(),
      2,
      false,
      "cpu",
    )
    val config = OfflineTtsConfig(model, "", "", 2, 0.2f)
    return OfflineTts(reactContext.assets, config).also { tts = it }
  }

  companion object {
    const val NAME = "OrbeExtras"
  }
}
