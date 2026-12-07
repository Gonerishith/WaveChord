package com.wavechord.app

import com.wavechord.shared.core.LyricsStatus
import com.wavechord.shared.lyrics.LrcParser
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class LrcParserTest {

    @Test
    fun parsesStandardSyncedLrcLines() {
        val sample = """
            [00:12.50]First lyric line
            [00:18.00]Second lyric line
        """.trimIndent()

        val parsed = LrcParser.parseLrc(sample, "LRCLIB")
        assertEquals(LyricsStatus.SYNCED, parsed.status)
        assertEquals(2, parsed.lines.size)
        assertEquals(12_500L, parsed.lines[0].timeMs)
        assertEquals("First lyric line", parsed.lines[0].text)
    }

    @Test
    fun parsesWordSynchronizedLrcLines() {
        val sample = "[00:05.00]<00:05.00>Hello <00:05.50>WaveChord"
        val parsed = LrcParser.parseLrc(sample, "Local LRC")
        assertEquals(LyricsStatus.WORD_SYNCED, parsed.status)
        assertEquals(1, parsed.lines.size)
        assertEquals(2, parsed.lines[0].words.size)
        assertTrue(parsed.lines[0].words[1].startTimeMs == 5500L)
    }
}
