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

  override fun getName(): String = NAME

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
            media.setOnCompletionListener { it.release() }
            media.prepare()
            media.start()
            promise.resolve(audio.sampleRate)
          } catch (error: Exception) {
            promise.reject("playback", error.message, error)
          }
        }
      } catch (error: Exception) {
        promise.reject("tts", error.message, error)
      }
    }
  }

  /**
   * Copies the bundled Qwen2.5-3B GGUF out of the APK on first launch.
   * Later launches return the existing file path.
   */
  @ReactMethod
  fun ensureModel(promise: Promise) {
    executor.execute {
      try {
        val dir = File(reactContext.filesDir, "models/bundled")
        if (!dir.exists() && !dir.mkdirs()) {
          promise.reject("model", "No se pudo crear la carpeta del modelo")
          return@execute
        }
        val dest = File(dir, MODEL_ASSET.substringAfterLast('/'))
        if (!dest.exists() || dest.length() < 1_000_000_000L) {
          reactContext.assets.open(MODEL_ASSET).use { input ->
            dest.outputStream().use { output ->
              input.copyTo(output, 1024 * 1024)
            }
          }
        }
        promise.resolve(dest.absolutePath)
      } catch (error: Exception) {
        promise.reject("model", error.message, error)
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
      "piper/espeak-ng-data",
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
    const val MODEL_ASSET = "models/qwen2.5-3b-instruct-q4_k_m.gguf"
  }
}
