package com.wavechord.shared.lyrics

import com.wavechord.shared.core.LyricLine
import com.wavechord.shared.core.LyricWord
import com.wavechord.shared.core.Lyrics
import com.wavechord.shared.core.LyricsStatus

object LrcParser {
    private val lineTimestampRegex = Regex("""\[(\d{1,3}):(\d{2})(?:\.(\d{1,3}))?]""")
    private val wordTimestampRegex = Regex("""<(\d{1,3}):(\d{2})(?:\.(\d{1,3}))?>\s*([^<]+)""")

    fun parseLrc(rawLrc: String, source: String): Lyrics {
        val lines = mutableListOf<LyricLine>()
        var hasWordTimestamps = false

        rawLrc.lineSequence().forEach { rawLine ->
            val trimmed = rawLine.trim()
            if (trimmed.isEmpty()) return@forEach

            val matches = lineTimestampRegex.findAll(trimmed).toList()
            if (matches.isEmpty()) return@forEach

            val content = lineTimestampRegex.replace(trimmed, "").trim()
            if (content.isEmpty()) return@forEach

            val wordMatches = wordTimestampRegex.findAll(content).toList()
            val words = if (wordMatches.isNotEmpty()) {
                hasWordTimestamps = true
                wordMatches.map { wm ->
                    LyricWord(
                        startTimeMs = parseTimeMs(wm.groupValues[1], wm.groupValues[2], wm.groupValues[3]),
                        text = wm.groupValues[4].trim(),
                    )
                }.filter { it.text.isNotEmpty() }
            } else {
                emptyList()
            }

            val cleanText = if (words.isNotEmpty()) {
                words.joinToString(" ") { it.text }
            } else {
                wordTimestampRegex.replace(content) { it.groupValues[4] }.trim()
            }

            matches.forEach { m ->
                val timeMs = parseTimeMs(m.groupValues[1], m.groupValues[2], m.groupValues[3])
                lines.add(LyricLine(timeMs = timeMs, text = cleanText, words = words))
            }
        }

        val sorted = lines.sortedBy { it.timeMs }
        if (sorted.isEmpty()) {
            return Lyrics(
                status = LyricsStatus.PLAIN,
                source = source,
                plainText = rawLrc.trim(),
            )
        }
        return Lyrics(
            status = if (hasWordTimestamps) LyricsStatus.WORD_SYNCED else LyricsStatus.SYNCED,
            source = source,
            lines = sorted,
        )
    }

    private fun parseTimeMs(minStr: String, secStr: String, fracStr: String): Long {
        val minutes = minStr.toLongOrNull() ?: 0L
        val seconds = secStr.toLongOrNull() ?: 0L
        val millis = when (fracStr.length) {
            0 -> 0L
            1 -> (fracStr.toLongOrNull() ?: 0L) * 100L
            2 -> (fracStr.toLongOrNull() ?: 0L) * 10L
            else -> fracStr.take(3).toLongOrNull() ?: 0L
        }
        return (minutes * 60_000L) + (seconds * 1000L) + millis
    }
}
