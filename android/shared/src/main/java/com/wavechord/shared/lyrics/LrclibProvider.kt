package com.wavechord.shared.lyrics

import com.wavechord.shared.core.Lyrics
import com.wavechord.shared.core.LyricsStatus
import io.ktor.client.HttpClient
import io.ktor.client.request.get
import io.ktor.client.request.parameter
import io.ktor.client.statement.bodyAsText
import io.ktor.http.isSuccess
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json

class LrclibProvider(
    private val httpClient: HttpClient,
    private val json: Json,
) {
    suspend fun fetchLyrics(
        title: String,
        artist: String,
        album: String?,
        durationMs: Long,
    ): Lyrics {
        return try {
            val cleanTitle = title.replace(Regex("""\([^)]*\)|\[[^\]]*]"""), "").trim().ifBlank { title }
            val response = httpClient.get("https://lrclib.net/api/get") {
                parameter("track_name", cleanTitle)
                parameter("artist_name", artist)
                if (!album.isNullOrBlank()) parameter("album_name", album)
                if (durationMs > 0L) parameter("duration", (durationMs / 1000L).toInt())
            }

            if (response.status.isSuccess()) {
                val dto = json.decodeFromString<LrclibRecordDto>(response.bodyAsText())
                dto.toLyrics()?.let { return it }
            }

            // Secondary exact search query against LRCLIB public index
            val searchRes = httpClient.get("https://lrclib.net/api/search") {
                parameter("track_name", cleanTitle)
                parameter("artist_name", artist)
            }
            if (searchRes.status.isSuccess()) {
                val list = json.decodeFromString<List<LrclibRecordDto>>(searchRes.bodyAsText())
                val match = list.firstOrNull { !it.syncedLyrics.isNullOrBlank() }
                    ?: list.firstOrNull { !it.plainLyrics.isNullOrBlank() }
                match?.toLyrics()?.let { return it }
            }

            Lyrics(
                status = LyricsStatus.UNAVAILABLE,
                source = "LRCLIB",
                message = "No lyrics published for \"$title\" by $artist.",
            )
        } catch (e: Exception) {
            Lyrics(
                status = LyricsStatus.UNAVAILABLE,
                source = "LRCLIB",
                message = "Unable to reach lyrics service (${e.message}).",
            )
        }
    }

    private fun LrclibRecordDto.toLyrics(): Lyrics? {
        if (!syncedLyrics.isNullOrBlank()) {
            return LrcParser.parseLrc(syncedLyrics, "LRCLIB")
        }
        if (!plainLyrics.isNullOrBlank()) {
            return Lyrics(
                status = LyricsStatus.PLAIN,
                source = "LRCLIB",
                plainText = plainLyrics.trim(),
            )
        }
        return null
    }
}

@Serializable
private data class LrclibRecordDto(
    val syncedLyrics: String? = null,
    val plainLyrics: String? = null,
)
