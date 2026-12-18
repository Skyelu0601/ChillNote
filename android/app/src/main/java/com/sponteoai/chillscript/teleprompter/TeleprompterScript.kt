package com.sponteoai.chillscript.teleprompter

// Imported headings are saved in the note's original language.
private val transcriptHeadings = setOf(
    "Transcript", "Transkript", "Transcripción", "Transcription", "文字起こし", "녹취록",
    "Transcrição", "转写文字", "轉寫文字",
)
private val lineBreak = Regex("\\R")
private val headingMarker = Regex("^#{1,6}[ \\t]+")

internal fun teleprompterScriptFromNote(content: String): String {
    val script = content.trimStart()
    val lineEnd = lineBreak.find(script)?.range?.first ?: script.length
    val firstLine = script.substring(0, lineEnd)
    val marker = headingMarker.find(firstLine) ?: return content
    val heading = firstLine.substring(marker.range.last + 1).trimEnd()
    if (heading !in transcriptHeadings) return content
    return script.substring(lineEnd).trimStart()
}
