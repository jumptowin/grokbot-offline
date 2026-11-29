package com.pocketpal.memory

import android.content.Context
import com.tom_roush.pdfbox.android.PDFBoxResourceLoader
import com.tom_roush.pdfbox.pdmodel.PDDocument
import com.tom_roush.pdfbox.text.PDFTextStripper
import java.io.File

/** Extracts PDF text, splits it into chunks, and stores each chunk in sqlite-vec. */
object PdfChunks {
  fun index(context: Context, path: String): Int {
    PDFBoxResourceLoader.init(context)
    val file = File(path)
    if (!file.isFile) throw IllegalArgumentException("No está el PDF")
    val text = PDDocument.load(file).use { document ->
      PDFTextStripper().getText(document)
    }
    val chunks = text.windowed(size = 700, step = 600, partialWindows = true)
      .map { it.trim() }
      .filter { it.length >= 40 }
    if (chunks.isEmpty()) throw IllegalArgumentException("El PDF no tiene texto extraíble")
    return VecStore.importAll(context, chunks.map { "pdf:${file.name}: $it" })
  }
}
