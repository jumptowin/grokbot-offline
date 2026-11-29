package com.pocketpal.vision

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import com.google.ai.edge.litert.Accelerator
import com.google.ai.edge.litert.CompiledModel
import java.io.File

/**
 * Classifies a photo with LiteRT. Tries the Qualcomm NPU, then the GPU,
 * then the CPU. The accelerator that actually ran is part of the result.
 */
object LiteRtVision {
  fun classify(context: Context, path: String): String {
    val file = File(path)
    if (!file.isFile) throw IllegalArgumentException("No está la imagen")
    val decoded = BitmapFactory.decodeFile(path) ?: throw IllegalArgumentException("Imagen ilegible")
    var last: Exception? = null
    for (accelerator in listOf(Accelerator.NPU, Accelerator.GPU, Accelerator.CPU)) {
      try {
        CompiledModel.create(
          context.assets,
          "vision/mobilenet.tflite",
          CompiledModel.Options(accelerator),
        ).use { model ->
          val inputs = model.createInputBuffers()
          val outputs = model.createOutputBuffers()
          val scaled = Bitmap.createScaledBitmap(decoded, 224, 224, true)
          val pixels = IntArray(224 * 224)
          scaled.getPixels(pixels, 0, 224, 0, 0, 224, 224)
          val bytes = ByteArray(pixels.size * 3)
          for (i in pixels.indices) {
            bytes[i * 3] = ((pixels[i] shr 16) and 0xFF).toByte()
            bytes[i * 3 + 1] = ((pixels[i] shr 8) and 0xFF).toByte()
            bytes[i * 3 + 2] = (pixels[i] and 0xFF).toByte()
          }
          try {
            inputs[0].writeInt8(bytes)
          } catch (_: Exception) {
            inputs[0].writeFloat(FloatArray(pixels.size * 3) { bytes[it].toInt().and(0xFF) / 255f })
          }
          model.run(inputs, outputs)
          val scores = try {
            outputs[0].readInt8().map { it.toInt() and 0xFF }
          } catch (_: Exception) {
            outputs[0].readFloat().map { it.toInt() }
          }
          val best = scores.indices.maxBy { scores[it] }
          val labels = context.assets.open("vision/labels.txt").bufferedReader().readLines()
          val index = if (scores.size == labels.size + 1) best - 1 else best
          val name = labels.getOrNull(index) ?: "clase $best"
          return "$name (${accelerator.name.lowercase()})"
        }
      } catch (error: Exception) {
        last = error
      }
    }
    throw last ?: IllegalStateException("LiteRT no pudo correr")
  }
}
