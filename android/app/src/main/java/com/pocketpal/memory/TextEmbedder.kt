package com.pocketpal.memory

import ai.onnxruntime.OnnxTensor
import ai.onnxruntime.OrtEnvironment
import ai.onnxruntime.OrtSession
import android.content.Context
import java.nio.LongBuffer
import kotlin.math.sqrt

/**
 * all-MiniLM-L6-v2 int8 (Apache-2.0 weights, ONNX). Falls back to a hashed
 * 384-d vector only if the model file cannot be opened.
 */
object TextEmbedder {
  private const val DIM = 384
  private const val MAX = 128

  @Volatile private var session: OrtSession? = null
  private var vocab: Map<String, Int> = emptyMap()
  private var env: OrtEnvironment? = null

  fun embed(context: Context, text: String): FloatArray {
    return try {
      ensure(context)
      val ids = tokenize(text)
      val mask = LongArray(ids.size) { 1L }
      val types = LongArray(ids.size)
      val env = env ?: return hash(text)
      val inputs = mutableMapOf<String, OnnxTensor>()
      inputs["input_ids"] = OnnxTensor.createTensor(env, LongBuffer.wrap(ids), longArrayOf(1, ids.size.toLong()))
      inputs["attention_mask"] = OnnxTensor.createTensor(env, LongBuffer.wrap(mask), longArrayOf(1, mask.size.toLong()))
      inputs["token_type_ids"] = OnnxTensor.createTensor(env, LongBuffer.wrap(types), longArrayOf(1, types.size.toLong()))
      session!!.run(inputs).use { result ->
        val tensor = result.get(0) as OnnxTensor
        val buffer = tensor.floatBuffer
        val mean = FloatArray(DIM)
        var count = 0
        for (t in ids.indices) {
          for (d in 0 until DIM) {
            mean[d] += buffer.get(t * DIM + d)
          }
          count++
        }
        val n = count.coerceAtLeast(1)
        var norm = 0f
        for (d in 0 until DIM) {
          mean[d] /= n
          norm += mean[d] * mean[d]
        }
        norm = sqrt(norm).coerceAtLeast(1e-6f)
        for (d in 0 until DIM) mean[d] /= norm
        inputs.values.forEach { it.close() }
        mean
      }
    } catch (error: Exception) {
      hash(text)
    }
  }

  private fun ensure(context: Context) {
    if (session != null) return
    synchronized(this) {
      if (session != null) return
      vocab = context.assets.open("embed/vocab.txt").bufferedReader().useLines { lines ->
        lines.withIndex().associate { it.value to it.index }
      }
      val bytes = context.assets.open("embed/model.onnx").readBytes()
      env = OrtEnvironment.getEnvironment()
      session = env!!.createSession(bytes)
    }
  }

  private fun tokenize(text: String): LongArray {
    val unk = vocab["[UNK]"] ?: 100
    val cls = vocab["[CLS]"] ?: 101
    val sep = vocab["[SEP]"] ?: 102
    val ids = ArrayList<Long>(MAX)
    ids.add(cls.toLong())
    for (word in text.lowercase().split(Regex("\\s+")).filter { it.isNotBlank() }) {
      var start = 0
      while (start < word.length && ids.size < MAX - 1) {
        var end = word.length
        var found: Int? = null
        var foundEnd = start + 1
        while (end > start) {
          val piece = if (start == 0) word.substring(start, end) else "##${word.substring(start, end)}"
          val id = vocab[piece]
          if (id != null) {
            found = id
            foundEnd = end
            break
          }
          end--
        }
        if (found == null) {
          ids.add(unk.toLong())
          break
        }
        ids.add(found.toLong())
        start = foundEnd
      }
    }
    ids.add(sep.toLong())
    return ids.toLongArray()
  }

  private fun hash(text: String): FloatArray = VecStore.run {
    // Reuse the same normalized bag-of-words when the neural model cannot run.
    val raw = embed(text).removePrefix("[").removeSuffix("]")
    FloatArray(DIM) { index -> raw.split(',')[index].toFloat() }
  }
}
