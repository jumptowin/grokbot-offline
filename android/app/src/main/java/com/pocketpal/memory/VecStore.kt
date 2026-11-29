package com.pocketpal.memory

import android.content.Context
import java.io.File
import kotlin.math.sqrt

/**
 * sqlite-vec database. Embeddings are a normalized bag-of-words hash (128-d)
 * so search works offline without a separate neural encoder.
 */
object VecStore {
  init {
    System.loadLibrary("sqlitevec")
  }

  private external fun nativeOpen(path: String): Long
  private external fun nativeClose(handle: Long)
  private external fun nativeBackup(handle: Long, dest: String): String?
  private external fun nativeRestore(handle: Long, src: String): String?
  private external fun nativeInsert(handle: Long, body: String, vec: String): String
  private external fun nativeSearch(handle: Long, vec: String, limit: Int): String
  private external fun nativeList(handle: Long): String
  private external fun nativeDelete(handle: Long, id: Long): String?
  private external fun nativeReplace(handle: Long, id: Long, body: String, vec: String): String?

  @Volatile private var handle: Long = 0
  private lateinit var dbFile: File
  private lateinit var backupFile: File

  @Synchronized
  fun open(dir: File) {
    if (handle != 0L) return
    if (!dir.exists()) dir.mkdirs()
    dbFile = File(dir, "memory.db")
    backupFile = File(dir, "memory.db.bak")
    val opened = nativeOpen(dbFile.absolutePath)
    if (opened == 0L) throw IllegalStateException("sqlite-vec no abrió")
    handle = opened
  }

  fun embed(text: String): String {
    val vector = FloatArray(384)
    for (token in text.lowercase().split(Regex("\\W+")).filter { it.isNotBlank() }) {
      val index = (token.hashCode().toLong() and 0x7fffffffL) % 384
      vector[index.toInt()] += 1f
    }
    var norm = 0f
    for (value in vector) norm += value * value
    norm = sqrt(norm).coerceAtLeast(1e-6f)
    return vector.joinToString(prefix = "[", postfix = "]") { (it / norm).toString() }
  }

  fun validate(text: String): String {
    val cleaned = text.trim()
    if (cleaned.isEmpty()) throw IllegalArgumentException("El recuerdo está vacío")
    if (cleaned.any { it == '\u0000' }) throw IllegalArgumentException("Texto inválido")
    return cleaned
  }

  fun vectorJson(values: FloatArray): String {
    if (values.size != 384) throw IllegalArgumentException("El embedding tiene que ser de 384")
    return values.joinToString(prefix = "[", postfix = "]")
  }

  @Synchronized
  private fun backup() {
    val error = nativeBackup(handle, backupFile.absolutePath)
    if (error != null) throw IllegalStateException(error)
  }

  @Synchronized
  fun rollback(): Boolean {
    if (!backupFile.isFile) return false
    val error = nativeRestore(handle, backupFile.absolutePath)
    if (error != null) throw IllegalStateException(error)
    return true
  }

  @Synchronized
  fun add(text: String, vector: FloatArray): String {
    val body = validate(text)
    backup()
    val result = nativeInsert(handle, body, vectorJson(vector))
    if (result.any { !it.isDigit() }) {
      rollback()
      throw IllegalStateException(result)
    }
    return result
  }

  @Synchronized
  fun replace(id: Long, text: String, vector: FloatArray) {
    val body = validate(text)
    backup()
    val error = nativeReplace(handle, id, body, vectorJson(vector))
    if (error != null) {
      rollback()
      throw IllegalStateException(error)
    }
  }

  @Synchronized
  fun delete(id: Long) {
    backup()
    nativeDelete(handle, id)
  }

  @Synchronized
  fun search(query: String, vector: FloatArray, limit: Int): String {
    validate(query)
    val json = nativeSearch(handle, vectorJson(vector), limit.coerceIn(1, 20))
    if (json.startsWith("ERR ")) throw IllegalStateException(json.removePrefix("ERR "))
    return json
  }

  @Synchronized
  fun list(): String = nativeList(handle)

  @Synchronized
  fun importAll(context: Context, lines: List<String>): Int {
    val clean = lines.map { validate(it) }
    backup()
    val ids = mutableListOf<String>()
    try {
      for (line in clean) {
        val id = nativeInsert(handle, line, vectorJson(TextEmbedder.embed(context, line)))
        if (id.any { !it.isDigit() }) throw IllegalStateException(id)
        ids += id
      }
    } catch (error: Exception) {
      rollback()
      throw error
    }
    return ids.size
  }
}
