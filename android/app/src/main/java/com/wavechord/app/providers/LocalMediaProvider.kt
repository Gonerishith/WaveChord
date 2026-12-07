package com.wavechord.app.providers

import android.content.ContentUris
import android.content.Context
import android.media.MediaMetadataRetriever
import android.net.Uri
import android.provider.MediaStore
import androidx.documentfile.provider.DocumentFile
import com.wavechord.app.database.TrackDao
import com.wavechord.app.database.TrackEntity
import com.wavechord.shared.core.ProviderId
import com.wavechord.shared.core.Track
import com.wavechord.shared.core.TrackCapabilities
import dagger.hilt.android.qualifiers.ApplicationContext
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import java.io.File
import java.io.FileOutputStream
import javax.inject.Inject
import javax.inject.Singleton

@Singleton
class LocalMediaProvider @Inject constructor(
    @ApplicationContext private val context: Context,
    private val trackDao: TrackDao,
) {
    private val supportedExtensions = setOf("mp3", "aac", "m4a", "flac", "wav", "ogg", "opus")

    suspend fun scanDeviceMediaStore(): List<Track> = withContext(Dispatchers.IO) {
        val results = mutableListOf<Track>()
        val collection = MediaStore.Audio.Media.EXTERNAL_CONTENT_URI
        val projection = arrayOf(
            MediaStore.Audio.Media._ID,
            MediaStore.Audio.Media.TITLE,
            MediaStore.Audio.Media.ARTIST,
            MediaStore.Audio.Media.ALBUM,
            MediaStore.Audio.Media.ALBUM_ID,
            MediaStore.Audio.Media.DURATION,
            MediaStore.Audio.Media.MIME_TYPE,
        )
        val selection = "${MediaStore.Audio.Media.IS_MUSIC} != 0"
        val sortOrder = "${MediaStore.Audio.Media.TITLE} ASC"

        runCatching {
            context.contentResolver.query(collection, projection, selection, null, sortOrder)?.use { cursor ->
                val idCol = cursor.getColumnIndexOrThrow(MediaStore.Audio.Media._ID)
                val titleCol = cursor.getColumnIndexOrThrow(MediaStore.Audio.Media.TITLE)
                val artistCol = cursor.getColumnIndexOrThrow(MediaStore.Audio.Media.ARTIST)
                val albumCol = cursor.getColumnIndexOrThrow(MediaStore.Audio.Media.ALBUM)
                val albumIdCol = cursor.getColumnIndexOrThrow(MediaStore.Audio.Media.ALBUM_ID)
                val durCol = cursor.getColumnIndexOrThrow(MediaStore.Audio.Media.DURATION)
                val mimeCol = cursor.getColumnIndexOrThrow(MediaStore.Audio.Media.MIME_TYPE)

                while (cursor.moveToNext()) {
                    val id = cursor.getLong(idCol)
                    val uri = ContentUris.withAppendedId(collection, id)
                    val albumId = cursor.getLong(albumIdCol)
                    val artUri = ContentUris.withAppendedId(
                        Uri.parse("content://media/external/audio/albumart"),
                        albumId
                    ).toString()
                    val mime = cursor.getString(mimeCol) ?: "audio/mpeg"
                    val isLossless = mime.contains("flac", true) || mime.contains("wav", true) || mime.contains("alac", true)

                    results.add(
                        Track(
                            id = "local:$id",
                            provider = ProviderId.LOCAL,
                            title = cursor.getString(titleCol) ?: "Audio Track",
                            artist = cursor.getString(artistCol)?.takeIf { it != "<unknown>" } ?: "Local Artist",
                            album = cursor.getString(albumCol) ?: "Device Music",
                            artworkUrl = artUri,
                            durationMs = cursor.getLong(durCol),
                            playbackRef = uri.toString(),
                            isOfflineCached = true,
                            codec = mime.substringAfter('/').uppercase(),
                            capabilities = TrackCapabilities(
                                audioOnly = true,
                                requiresVisibleVideo = false,
                                supportsBackgroundPlayback = true,
                                supportsEqualizer = true,
                                supportsCrossfade = true,
                                supportsOfflineDownload = false,
                                isPreviewOnly = false,
                                qualityLabel = if (isLossless) "Local Lossless" else "Local Audio",
                            ),
                        )
                    )
                }
            }
        }
        if (results.isNotEmpty()) {
            trackDao.upsertAll(results.map { TrackEntity.fromDomain(it) })
        }
        results
    }

    suspend fun importFolderViaSaf(treeUri: Uri): List<Track> = withContext(Dispatchers.IO) {
        val root = DocumentFile.fromTreeUri(context, treeUri) ?: return@withContext emptyList()
        val imported = mutableListOf<Track>()
        collectAudioFiles(root, imported)
        if (imported.isNotEmpty()) {
            trackDao.upsertAll(imported.map { TrackEntity.fromDomain(it) })
        }
        imported
    }

    private fun collectAudioFiles(dir: DocumentFile, out: MutableList<Track>) {
        dir.listFiles().forEach { child ->
            if (child.isDirectory) {
                collectAudioFiles(child, out)
            } else if (child.isFile) {
                val ext = child.name?.substringAfterLast('.', "")?.lowercase().orEmpty()
                if (ext in supportedExtensions) {
                    out.add(readMetadataForUri(child.uri, child.name ?: "Track"))
                }
            }
        }
    }

    private fun readMetadataForUri(uri: Uri, fallbackName: String): Track {
        val retriever = MediaMetadataRetriever()
        var title = fallbackName.substringBeforeLast('.')
        var artist = "Local Artist"
        var album = "Local Folder"
        var duration = 0L
        var bitrateKbps: Int? = null
        var artPath: String? = null

        runCatching {
            retriever.setDataSource(context, uri)
            title = retriever.extractMetadata(MediaMetadataRetriever.METADATA_KEY_TITLE) ?: title
            artist = retriever.extractMetadata(MediaMetadataRetriever.METADATA_KEY_ARTIST) ?: artist
            album = retriever.extractMetadata(MediaMetadataRetriever.METADATA_KEY_ALBUM) ?: album
            duration = retriever.extractMetadata(MediaMetadataRetriever.METADATA_KEY_DURATION)?.toLongOrNull() ?: 0L
            bitrateKbps = retriever.extractMetadata(MediaMetadataRetriever.METADATA_KEY_BITRATE)?.toIntOrNull()?.div(1000)

            val embedded = retriever.embeddedPicture
            if (embedded != null) {
                val artDir = File(context.cacheDir, "local_art").apply { mkdirs() }
                val artFile = File(artDir, "${uri.toString().hashCode()}.jpg")
                FileOutputStream(artFile).use { it.write(embedded) }
                artPath = artFile.toURI().toString()
            }
        }
        runCatching { retriever.release() }

        return Track(
            id = "saf:${uri.toString().hashCode()}",
            provider = ProviderId.LOCAL,
            title = title,
            artist = artist,
            album = album,
            artworkUrl = artPath,
            durationMs = duration,
            playbackRef = uri.toString(),
            isOfflineCached = true,
            bitrateKbps = bitrateKbps,
            capabilities = TrackCapabilities(
                audioOnly = true,
                requiresVisibleVideo = false,
                supportsBackgroundPlayback = true,
                supportsEqualizer = true,
                supportsCrossfade = true,
                supportsOfflineDownload = false,
                isPreviewOnly = false,
                qualityLabel = "Local File",
            ),
        )
    }
}
