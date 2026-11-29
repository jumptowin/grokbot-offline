package com.pocketpal.orbe

import android.app.DownloadManager
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.media.MediaPlayer
import android.net.Uri
import android.os.Build
import android.os.Environment
import android.provider.Settings
import androidx.core.content.ContextCompat
import androidx.core.content.FileProvider
import com.facebook.react.bridge.Promise
import com.pocketpal.memory.PdfChunks
import com.pocketpal.memory.TextEmbedder
import com.pocketpal.memory.VecStore
import com.pocketpal.vision.LiteRtVision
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
  private var sherpa: SherpaEngine? = null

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

  /**
   * Downloads a release APK with DownloadManager, checks the SHA-256, and
   * returns the local path. The system installer is a separate step.
   */
  @ReactMethod
  fun downloadReleaseApk(url: String, token: String, sha256: String, promise: Promise) {
    val dest = File(
      reactContext.getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS),
      "orbe-update.apk",
    )
    if (dest.exists() && !dest.delete()) {
      promise.reject("download", "No se pudo reemplazar la descarga anterior")
      return
    }
    val dm = reactContext.getSystemService(Context.DOWNLOAD_SERVICE) as DownloadManager
    val request = DownloadManager.Request(Uri.parse(url))
      .addRequestHeader("Authorization", "Bearer $token")
      .addRequestHeader("Accept", "application/octet-stream")
      .setMimeType("application/vnd.android.package-archive")
      .setTitle("Actualización")
      .setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE)
      .setDestinationUri(Uri.fromFile(dest))
    val downloadId = dm.enqueue(request)
    val receiver = object : BroadcastReceiver() {
      override fun onReceive(ctx: Context, intent: Intent) {
        val finished = intent.getLongExtra(DownloadManager.EXTRA_DOWNLOAD_ID, -1L)
        if (finished != downloadId) {
          return
        }
        reactContext.unregisterReceiver(this)
        val query = DownloadManager.Query().setFilterById(downloadId)
        val cursor = dm.query(query)
        cursor.use {
          if (it == null || !it.moveToFirst()) {
            promise.reject("download", "Descarga vacía")
            return
          }
          val status = it.getInt(it.getColumnIndexOrThrow(DownloadManager.COLUMN_STATUS))
          if (status != DownloadManager.STATUS_SUCCESSFUL || !dest.isFile) {
            promise.reject("download", "La descarga no terminó")
            return
          }
        }
        val digest = sha256Of(dest)
        if (!digest.equals(sha256.trim(), ignoreCase = true)) {
          dest.delete()
          promise.reject("sha256", "SHA-256 distinto al de las notas del release")
          return
        }
        promise.resolve(dest.absolutePath)
      }
    }
    ContextCompat.registerReceiver(
      reactContext,
      receiver,
      IntentFilter(DownloadManager.ACTION_DOWNLOAD_COMPLETE),
      ContextCompat.RECEIVER_EXPORTED,
    )
  }

  @ReactMethod
  fun installApk(path: String, promise: Promise) {
    val file = File(path)
    if (!file.isFile) {
      promise.reject("install", "No está el APK")
      return
    }
    val activity = reactContext.currentActivity
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O &&
      activity != null &&
      !activity.packageManager.canRequestPackageInstalls()
    ) {
      activity.startActivity(
        Intent(
          Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
          Uri.parse("package:${activity.packageName}"),
        ),
      )
      promise.reject("need_permission", "Habilitá la instalación desde esta app y volvé a intentar")
      return
    }
    val uri = FileProvider.getUriForFile(
      reactContext,
      "${reactContext.packageName}.fileprovider",
      file,
    )
    val intent = Intent(Intent.ACTION_VIEW)
      .setDataAndType(uri, "application/vnd.android.package-archive")
      .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_ACTIVITY_NEW_TASK)
    reactContext.startActivity(intent)
    promise.resolve(true)
  }

  private fun sha256Of(file: File): String {
    val digest = java.security.MessageDigest.getInstance("SHA-256")
    file.inputStream().use { input ->
      val buffer = ByteArray(1024 * 1024)
      while (true) {
        val read = input.read(buffer)
        if (read <= 0) break
        digest.update(buffer, 0, read)
      }
    }
    return digest.digest().joinToString("") { "%02x".format(it) }
  }

  private fun memory() {
    VecStore.open(File(reactContext.filesDir, "orbe-memory"))
  }

  @ReactMethod
  fun memoryAdd(text: String, promise: Promise) = memoryCall(promise) {
    memory(); VecStore.add(text, TextEmbedder.embed(reactContext, text))
  }

  @ReactMethod
  fun memorySearch(query: String, promise: Promise) = memoryCall(promise) {
    memory(); VecStore.search(query, TextEmbedder.embed(reactContext, query), 8)
  }

  @ReactMethod
  fun memoryList(promise: Promise) = memoryCall(promise) {
    memory(); VecStore.list()
  }

  @ReactMethod
  fun memoryDelete(id: Double, promise: Promise) = memoryCall(promise) {
    memory(); VecStore.delete(id.toLong()); "ok"
  }

  @ReactMethod
  fun memoryReplace(id: Double, text: String, promise: Promise) = memoryCall(promise) {
    memory(); VecStore.replace(id.toLong(), text, TextEmbedder.embed(reactContext, text)); "ok"
  }

  @ReactMethod
  fun memoryImport(json: String, promise: Promise) = memoryCall(promise) {
    memory()
    val lines = org.json.JSONArray(json)
    val texts = (0 until lines.length()).map { lines.getString(it) }
    VecStore.importAll(reactContext, texts).toString()
  }

  @ReactMethod
  fun memoryRollback(promise: Promise) = memoryCall(promise) {
    memory()
    if (VecStore.rollback()) "ok" else "sin respaldo"
  }

  @ReactMethod
  fun indexPdf(path: String, promise: Promise) = memoryCall(promise) {
    memory()
    PdfChunks.index(reactContext, path).toString()
  }

  @ReactMethod
  fun startVoice(promise: Promise) {
    try {
      if (sherpa == null) sherpa = SherpaEngine(reactContext)
      sherpa?.start()
      promise.resolve(true)
    } catch (error: Exception) {
      promise.reject("voice", error.message, error)
    }
  }

  @ReactMethod
  fun stopVoice(promise: Promise) {
    sherpa?.stop()
    promise.resolve(sherpa?.partial ?: "")
  }

  @ReactMethod
  fun addListener(eventName: String) = Unit

  @ReactMethod
  fun removeListeners(count: Int) = Unit

  @ReactMethod
  fun classifyImage(path: String, promise: Promise) {
    executor.execute {
      try {
        promise.resolve(LiteRtVision.classify(reactContext, path))
      } catch (error: Exception) {
        promise.reject("vision", error.message, error)
      }
    }
  }

  private fun memoryCall(promise: Promise, block: () -> String) {
    executor.execute {
      try {
        promise.resolve(block())
      } catch (error: Exception) {
        promise.reject("memory", error.message, error)
      }
    }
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
