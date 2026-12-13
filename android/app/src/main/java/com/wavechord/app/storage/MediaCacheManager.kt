package com.wavechord.app.storage

import android.content.Context
import coil3.SingletonImageLoader
import com.wavechord.app.database.PreferencesStore
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import kotlinx.serialization.Serializable
import kotlinx.serialization.encodeToString
import kotlinx.serialization.json.Json
import java.io.File

/**
 * Manages disposable Android audio and image caches in [Context.getCacheDir].
 *
 * Isolation guarantee:
 * - Disposable audio cache lives strictly inside `cacheDir/wavechord_song_cache`
 *   (and optional legacy `cacheDir/media3_song_cache`).
 * - Disposable image cache lives strictly inside `cacheDir/image_cache`,
 *   `cacheDir/coil_cache`, `cacheDir/local_art`, and Coil memory/disk caches.
 * - Explicit offline downloads (`filesDir/offline_audio`), Room databases,
 *   playlists, and user-owned files in `filesDir` are NEVER modified or deleted.
 */
object MediaCacheManager {
    const val DEFAULT_SONG_CACHE_LIMIT_BYTES: Long = 1024L * 1024L * 1024L // 1 GB
    const val MIN_SONG_CACHE_LIMIT_BYTES: Long = 256L * 1024L * 1024L
    const val MAX_SONG_CACHE_LIMIT_BYTES: Long = 8L * 1024L * 1024L * 1024L

    private const val SONG_CACHE_DIR = "wavechord_song_cache"
    private const val LEGACY_MEDIA3_CACHE_DIR = "media3_song_cache"
    private const val MANIFEST_FILE = "manifest.json"

    private val SUPPORTED_PROVIDERS = setOf(
        "youtube",
        "saavn",
        "audius",
        "jamendo",
        "internetarchive",
        "itunes",
        "deezer",
        "spotify",
        "soundcloud",
        "tidal",
        "navidrome",
    )

    private val IMAGE_CACHE_SUBDIRS = listOf(
        "image_cache",
        "coil_cache",
        "coil3_disk_cache",
        "local_art",
    )

    private val json = Json {
        ignoreUnknownKeys = true
        encodeDefaults = true
    }

    private val mutex = Mutex()

    @Serializable
    data class CachedSongManifestEntry(
        val trackId: String,
        val title: String,
        val artist: String,
        val album: String = "",
        val artwork: String = "",
        val duration: Double = 0.0,
        val provider: String = "youtube",
        val musicVideoType: String? = null,
        val musicVerified: Boolean? = null,
        val fileName: String,
        val mimeType: String = "audio/mp4",
        val sizeBytes: Long = 0L,
        val expectedBytes: Long = 0L,
        val complete: Boolean = false,
        val cachedAt: Long = 0L,
        val lastAccessedAt: Long = 0L,
    )

    @Serializable
    private data class CachedSongManifest(
        val entries: List<CachedSongManifestEntry> = emptyList(),
    )

    data class StorageCacheStats(
        val songCacheBytes: Long,
        val songCacheCount: Int,
        val imageCacheBytes: Long,
        val imageCacheCount: Int,
        val songCacheLimitBytes: Long,
        val showCachedSongsFolder: Boolean,
    )

    data class EvictionResult(
        val evictedCount: Int,
        val freedBytes: Long,
        val remainingBytes: Long,
        val errors: List<String>,
    )

    data class ClearResult(
        val clearedCount: Int,
        val freedBytes: Long,
        val remainingBytes: Long,
        val failedCount: Int,
        val errors: List<String>,
    )

    fun songCacheDir(context: Context): File =
        File(context.cacheDir, SONG_CACHE_DIR).apply { if (!exists()) mkdirs() }

    private fun manifestFile(context: Context): File =
        File(songCacheDir(context), MANIFEST_FILE)

    private fun readManifestLocked(context: Context): MutableList<CachedSongManifestEntry> {
        val file = manifestFile(context)
        if (!file.exists()) return mutableListOf()
        return runCatching {
            json.decodeFromString<CachedSongManifest>(file.readText()).entries.toMutableList()
        }.getOrDefault(mutableListOf())
    }

    private fun writeManifestLocked(context: Context, entries: List<CachedSongManifestEntry>) {
        val file = manifestFile(context)
        runCatching {
            file.writeText(json.encodeToString(CachedSongManifest(entries)))
        }
    }

    private fun isEligibleMusicEntry(context: Context, entry: CachedSongManifestEntry): Boolean {
        if (!entry.complete || entry.sizeBytes <= 0L) return false
        if (entry.expectedBytes > 0L && entry.sizeBytes < entry.expectedBytes) return false
        if (!SUPPORTED_PROVIDERS.contains(entry.provider.lowercase())) return false
        if (entry.provider.equals("youtube", ignoreCase = true)) {
            if (entry.musicVerified == false) return false
            if (entry.musicVideoType.equals("PODCAST_EPISODE", ignoreCase = true)) return false
            if (entry.musicVideoType.equals("UGC", ignoreCase = true) && entry.musicVerified != true) {
                return false
            }
        }
        val audioFile = File(songCacheDir(context), entry.fileName)
        return audioFile.exists() && audioFile.isFile && audioFile.length() > 0L
    }

    private fun computeDirectoryStats(dir: File, excludeNames: Set<String> = emptySet()): Pair<Long, Int> {
        if (!dir.exists()) return 0L to 0
        var totalBytes = 0L
        var fileCount = 0
        dir.walkTopDown().forEach { f ->
            if (f.isFile && !excludeNames.contains(f.name)) {
                totalBytes += f.length().coerceAtLeast(0L)
                fileCount += 1
            }
        }
        return totalBytes to fileCount
    }

    suspend fun getStats(context: Context): StorageCacheStats = withContext(Dispatchers.IO) {
        mutex.withLock {
            val songDir = songCacheDir(context)
            val legacySongDir = File(context.cacheDir, LEGACY_MEDIA3_CACHE_DIR)
            val (songBytesPrimary, songFilesPrimary) = computeDirectoryStats(songDir, setOf(MANIFEST_FILE))
            val (songBytesLegacy, songFilesLegacy) = computeDirectoryStats(legacySongDir)

            var imageBytes = 0L
            var imageCount = 0
            for (sub in IMAGE_CACHE_SUBDIRS) {
                val (b, c) = computeDirectoryStats(File(context.cacheDir, sub))
                imageBytes += b
                imageCount += c
            }

            // Include Coil3 disk cache directory if configured under a custom path in cacheDir
            runCatching {
                val coilDir = SingletonImageLoader.get(context).diskCache?.directory?.toFile()
                if (coilDir != null && coilDir.exists() && IMAGE_CACHE_SUBDIRS.none {
                        File(context.cacheDir, it).canonicalPath == coilDir.canonicalPath
                    }
                ) {
                    val (b, c) = computeDirectoryStats(coilDir)
                    imageBytes += b
                    imageCount += c
                }
            }

            val prefs = PreferencesStore(context)
            var savedLimit = DEFAULT_SONG_CACHE_LIMIT_BYTES
            var showFolder = false
            runCatching {
                prefs.update { current ->
                    savedLimit = current.songCacheLimitBytes
                    showFolder = current.showCachedSongsFolder
                    current
                }
            }

            StorageCacheStats(
                songCacheBytes = songBytesPrimary + songBytesLegacy,
                songCacheCount = songFilesPrimary + songFilesLegacy,
                imageCacheBytes = imageBytes,
                imageCacheCount = imageCount,
                songCacheLimitBytes = savedLimit,
                showCachedSongsFolder = showFolder,
            )
        }
    }

    suspend fun listCachedSongs(context: Context): List<Pair<CachedSongManifestEntry, File>> =
        withContext(Dispatchers.IO) {
            mutex.withLock {
                val dir = songCacheDir(context)
                val entries = readManifestLocked(context)
                entries
                    .filter { isEligibleMusicEntry(context, it) }
                    .sortedByDescending { it.lastAccessedAt }
                    .map { entry ->
                        val file = File(dir, entry.fileName)
                        entry.copy(sizeBytes = file.length()) to file
                    }
            }
        }

    suspend fun setShowCachedSongsFolder(context: Context, enabled: Boolean) =
        withContext(Dispatchers.IO) {
            runCatching {
                PreferencesStore(context).update { it.copy(showCachedSongsFolder = enabled) }
            }
        }

    suspend fun setSongCacheLimit(context: Context, limitBytes: Long): EvictionResult =
        withContext(Dispatchers.IO) {
            val clamped = limitBytes.coerceIn(MIN_SONG_CACHE_LIMIT_BYTES, MAX_SONG_CACHE_LIMIT_BYTES)
            runCatching {
                PreferencesStore(context).update { it.copy(songCacheLimitBytes = clamped) }
            }
            enforceSongCacheLimit(context, clamped)
        }

    /**
     * Enforces [limitBytes] against disposable audio cache files using LRU eviction.
     * Never modifies explicit offline downloads in `filesDir/offline_audio`.
     */
    suspend fun enforceSongCacheLimit(context: Context, limitBytes: Long): EvictionResult =
        withContext(Dispatchers.IO) {
            mutex.withLock {
                val safeLimit = limitBytes.coerceAtLeast(0L)
                val dir = songCacheDir(context)
                val manifest = readManifestLocked(context)
                val errors = mutableListOf<String>()
                var evictedCount = 0
                var freedBytes = 0L

                val validEntries = mutableListOf<CachedSongManifestEntry>()

                // 1. Remove incomplete or orphaned manifest entries first
                for (entry in manifest) {
                    val file = File(dir, entry.fileName)
                    val existsAndValid = entry.complete && file.exists() && file.length() > 0L
                    if (!existsAndValid) {
                        val size = if (file.exists()) file.length() else 0L
                        if (!file.exists() || file.delete()) {
                            evictedCount += 1
                            freedBytes += size
                        } else {
                            errors.add("Could not delete incomplete cache file ${entry.fileName}")
                        }
                    } else {
                        validEntries.add(entry.copy(sizeBytes = file.length()))
                    }
                }

                // 2. Evict least-recently-used entries until totalBytes <= safeLimit
                var totalBytes = validEntries.sumOf { it.sizeBytes }
                if (totalBytes > safeLimit) {
                    val sortedLru = validEntries.sortedWith(
                        compareBy<CachedSongManifestEntry> { it.lastAccessedAt }
                            .thenBy { it.cachedAt }
                    )
                    val remaining = mutableListOf<CachedSongManifestEntry>()
                    for (entry in sortedLru) {
                        if (totalBytes > safeLimit) {
                            val file = File(dir, entry.fileName)
                            val size = if (file.exists()) file.length() else entry.sizeBytes
                            if (!file.exists() || file.delete()) {
                                evictedCount += 1
                                freedBytes += size
                                totalBytes = (totalBytes - size).coerceAtLeast(0L)
                            } else {
                                errors.add("Could not evict cached file ${entry.fileName}")
                                remaining.add(entry)
                            }
                        } else {
                            remaining.add(entry)
                        }
                    }
                    writeManifestLocked(context, remaining)
                } else {
                    writeManifestLocked(context, validEntries)
                }

                // 3. Evict oldest files from legacy cache directory if still over limit
                val legacyDir = File(context.cacheDir, LEGACY_MEDIA3_CACHE_DIR)
                if (legacyDir.exists()) {
                    val legacyFiles = legacyDir.walkTopDown()
                        .filter { it.isFile }
                        .sortedBy { it.lastModified() }
                        .toList()
                    var legacyTotal = legacyFiles.sumOf { it.length() }
                    for (f in legacyFiles) {
                        if (totalBytes + legacyTotal <= safeLimit) break
                        val len = f.length()
                        if (f.delete()) {
                            evictedCount += 1
                            freedBytes += len
                            legacyTotal = (legacyTotal - len).coerceAtLeast(0L)
                        } else {
                            errors.add("Could not evict legacy cache file ${f.name}")
                        }
                    }
                    totalBytes += legacyTotal
                }

                EvictionResult(
                    evictedCount = evictedCount,
                    freedBytes = freedBytes,
                    remainingBytes = totalBytes,
                    errors = errors,
                )
            }
        }

    suspend fun removeCachedSong(context: Context, trackId: String): Pair<Boolean, Long> =
        withContext(Dispatchers.IO) {
            mutex.withLock {
                val dir = songCacheDir(context)
                val manifest = readManifestLocked(context)
                val target = manifest.firstOrNull { it.trackId == trackId } ?: return@withLock (false to 0L)
                val file = File(dir, target.fileName)
                val bytes = if (file.exists()) file.length() else target.sizeBytes
                val deleted = !file.exists() || file.delete()
                if (deleted) {
                    writeManifestLocked(context, manifest.filterNot { it.trackId == trackId })
                    true to bytes
                } else {
                    false to 0L
                }
            }
        }

    /**
     * Deletes ONLY disposable cached audio files in `cacheDir/wavechord_song_cache`
     * (and legacy `cacheDir/media3_song_cache`).
     * Never deletes `filesDir/offline_audio`, Room tables, or user data.
     */
    suspend fun clearSongCache(context: Context): ClearResult = withContext(Dispatchers.IO) {
        mutex.withLock {
            var clearedCount = 0
            var freedBytes = 0L
            var remainingBytes = 0L
            var failedCount = 0
            val errors = mutableListOf<String>()

            val dirs = listOf(songCacheDir(context), File(context.cacheDir, LEGACY_MEDIA3_CACHE_DIR))
            for (dir in dirs) {
                if (!dir.exists()) continue
                dir.walkBottomUp().forEach { f ->
                    if (f == dir) return@forEach
                    if (f.isFile) {
                        val size = f.length().coerceAtLeast(0L)
                        val isManifest = f.name == MANIFEST_FILE
                        if (f.delete()) {
                            if (!isManifest) {
                                clearedCount += 1
                                freedBytes += size
                            }
                        } else {
                            failedCount += 1
                            if (!isManifest) remainingBytes += size
                            errors.add("Could not delete cached audio file ${f.name}")
                        }
                    } else if (f.isDirectory) {
                        f.delete()
                    }
                }
            }

            ClearResult(
                clearedCount = clearedCount,
                freedBytes = freedBytes,
                remainingBytes = remainingBytes,
                failedCount = failedCount,
                errors = errors,
            )
        }
    }

    /**
     * Deletes ONLY disposable artwork/thumbnail caches (Coil3 memory/disk cache +
     * `cacheDir/image_cache`, `coil_cache`, `local_art`).
     * Never touches `filesDir` offline artwork or user-owned images.
     */
    suspend fun clearImageCache(context: Context): ClearResult = withContext(Dispatchers.IO) {
        mutex.withLock {
            var clearedCount = 0
            var freedBytes = 0L
            var remainingBytes = 0L
            var failedCount = 0
            val errors = mutableListOf<String>()

            // Clear Coil3 in-memory and disk caches safely
            runCatching {
                val loader = SingletonImageLoader.get(context)
                loader.memoryCache?.clear()
                loader.diskCache?.clear()
            }.onFailure { err ->
                errors.add("Coil cache clear warning: ${err.message ?: "unknown error"}")
            }

            for (sub in IMAGE_CACHE_SUBDIRS) {
                val dir = File(context.cacheDir, sub)
                if (!dir.exists()) continue
                dir.walkBottomUp().forEach { f ->
                    if (f == dir) return@forEach
                    if (f.isFile) {
                        val size = f.length().coerceAtLeast(0L)
                        if (f.delete()) {
                            clearedCount += 1
                            freedBytes += size
                        } else {
                            failedCount += 1
                            remainingBytes += size
                            errors.add("Could not delete cached artwork file ${f.name}")
                        }
                    } else if (f.isDirectory) {
                        f.delete()
                    }
                }
            }

            ClearResult(
                clearedCount = clearedCount,
                freedBytes = freedBytes,
                remainingBytes = remainingBytes,
                failedCount = failedCount,
                errors = errors,
            )
        }
    }
}
