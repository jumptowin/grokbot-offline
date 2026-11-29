package com.pocketpal.vision

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import org.tensorflow.lite.DataType
import org.tensorflow.lite.Interpreter
import java.io.File
import java.io.FileInputStream
import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.nio.channels.FileChannel

/** Image classification through LiteRT's Interpreter (org.tensorflow.lite). */
object LiteRtVision {
  fun classify(context: Context, path: String): String {
    val file = File(path)
    if (!file.isFile) throw IllegalArgumentException("No está la imagen")
    val model = loadModel(context)
    Interpreter(model, Interpreter.Options().apply { numThreads = 4 }).use { interpreter ->
      val input = interpreter.getInputTensor(0)
      val shape = input.shape()
      val height = if (shape.size >= 3) shape[1] else 224
      val width = if (shape.size >= 3) shape[2] else 224
      val decoded = BitmapFactory.decodeFile(path) ?: throw IllegalArgumentException("Imagen ilegible")
      val scaled = Bitmap.createScaledBitmap(decoded, width, height, true)
      val buffer = ByteBuffer.allocateDirect(if (input.dataType() == DataType.FLOAT32) width * height * 3 * 4 else width * height * 3)
      buffer.order(ByteOrder.nativeOrder())
      val pixels = IntArray(width * height)
      scaled.getPixels(pixels, 0, width, 0, 0, width, height)
      val floatInput = input.dataType() == DataType.FLOAT32
      for (pixel in pixels) {
        val r = (pixel shr 16) and 0xFF
        val g = (pixel shr 8) and 0xFF
        val b = pixel and 0xFF
        if (floatInput) {
          buffer.putFloat(r / 255f)
          buffer.putFloat(g / 255f)
          buffer.putFloat(b / 255f)
        } else {
          buffer.put(r.toByte())
          buffer.put(g.toByte())
          buffer.put(b.toByte())
        }
      }
      buffer.rewind()
      val outputTensor = interpreter.getOutputTensor(0)
      val classes = outputTensor.shape().last()
      val labels = context.assets.open("vision/labels.txt").bufferedReader().readLines()
      val best = if (outputTensor.dataType() == DataType.FLOAT32) {
        val scores = Array(1) { FloatArray(classes) }
        interpreter.run(buffer, scores)
        scores[0].indices.maxBy { scores[0][it] }
      } else {
        val scores = Array(1) { ByteArray(classes) }
        interpreter.run(buffer, scores)
        scores[0].indices.maxBy { scores[0][it].toInt() and 0xFF }
      }
      val labelIndex = if (classes == labels.size + 1) best - 1 else best
      val name = labels.getOrNull(labelIndex) ?: "clase $best"
      return name
    }
  }

  private fun loadModel(context: Context): ByteBuffer {
    val stream = context.assets.openFd("vision/mobilenet.tflite")
    return FileInputStream(stream.fileDescriptor).channel.use { channel ->
      channel.map(FileChannel.MapMode.READ_ONLY, stream.startOffset, stream.declaredLength)
    }
  }
}
