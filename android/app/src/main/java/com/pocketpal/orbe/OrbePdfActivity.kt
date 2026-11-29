package com.pocketpal.orbe

import android.app.Activity
import android.os.Bundle
import com.github.barteksc.pdfviewer.PDFView
import java.io.File

/** Renders a local PDF with the barteksc viewer. Nothing is copied out of the file the caller passes. */
class OrbePdfActivity : Activity() {
  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)
    val path = intent.getStringExtra(EXTRA_PATH)
    val file = path?.let { File(it) }
    if (file == null || !file.isFile) {
      finish()
      return
    }
    val view = PDFView(this, null)
    setContentView(view)
    view.fromFile(file).enableSwipe(true).spacing(8).load()
  }

  companion object {
    const val EXTRA_PATH = "path"
  }
}
