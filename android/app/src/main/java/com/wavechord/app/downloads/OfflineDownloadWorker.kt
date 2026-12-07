package com.wavechord.app.downloads

import android.content.Context
import androidx.work.Constraints
import androidx.work.CoroutineWorker
import androidx.work.Data
import androidx.work.ExistingWorkPolicy
import androidx.work.NetworkType
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.WorkerParameters
import com.wavechord.app.database.OfflineDao
import com.wavechord.app.database.OfflineTrackEntity
import com.wavechord.app.database.TrackDao
import com.wavechord.app.database.TrackEntity
import com.wavechord.shared.core.Track
import dagger.hilt.EntryPoint
import dagger.hilt.InstallIn
import dagger.hilt.android.EntryPointAccessors
import dagger.hilt.components.SingletonComponent
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import okhttp3.OkHttpClient
import okhttp3.Request
import java.io.File
import java.io.FileOutputStream

@EntryPoint
@InstallIn(SingletonComponent::class)
interface OfflineWorkerEntryPoint {
    fun trackDao(): TrackDao
    fun offlineDao(): OfflineDao
}

/**
 * WorkManager offline downloader restricted strictly to explicitly downloadable licensed tracks.
 * Never downloads from YouTube or restricted preview-only catalogs.
 */
class OfflineDownloadWorker(
    appContext: Context,
    params: WorkerParameters,
) : CoroutineWorker(appContext, params) {

    override suspend fun doWork(): Result = withContext(Dispatchers.IO) {
        val entryPoint = EntryPointAccessors.fromApplication(applicationContext, OfflineWorkerEntryPoint::class.java)
        val trackDao = entryPoint.trackDao()
        val offlineDao = entryPoint.offlineDao()

        val trackId = inputData.getString(KEY_TRACK_ID) ?: return@withContext Result.failure()
        val downloadUrl = inputData.getString(KEY_DOWNLOAD_URL) ?: return@withContext Result.failure()

        val existingTrack = trackDao.getById(trackId)?.toDomain()
        if (existingTrack != null && !existingTrack.capabilities.supportsOfflineDownload) {
            return@withContext Result.failure()
        }

        val dir = File(applicationContext.filesDir, "offline_audio").apply { mkdirs() }
        val targetFile = File(dir, "${trackId.replace(':', '_')}.audio")

        offlineDao.upsert(
            OfflineTrackEntity(
                trackId = trackId,
                localFileUri = targetFile.toURI().toString(),
                fileSizeBytes = 0L,
                downloadedAtEpochMs = System.currentTimeMillis(),
                status = "DOWNLOADING",
                progressPercent = 0,
            )
        )

        val client = OkHttpClient()
        val request = Request.Builder().url(downloadUrl).build()

        try {
            client.newCall(request).execute().use { response ->
                val body = response.body
                if (!response.isSuccessful || body == null) {
                    offlineDao.upsert(
                        OfflineTrackEntity(trackId, targetFile.toURI().toString(), 0L, System.currentTimeMillis(), "FAILED", 0)
                    )
                    return@withContext Result.retry()
                }
                val total = body.contentLength().coerceAtLeast(1L)
                var copied = 0L
                val buffer = ByteArray(16 * 1024)
                body.byteStream().use { input ->
                    FileOutputStream(targetFile).use { out ->
                        while (true) {
                            if (isStopped) {
                                offlineDao.upsert(
                                    OfflineTrackEntity(trackId, targetFile.toURI().toString(), copied, System.currentTimeMillis(), "PAUSED", ((copied * 100) / total).toInt())
                                )
                                return@withContext Result.failure()
                            }
                            val read = input.read(buffer)
                            if (read < 0) break
                            out.write(buffer, 0, read)
                            copied += read
                        }
                    }
                }

                offlineDao.upsert(
                    OfflineTrackEntity(
                        trackId = trackId,
                        localFileUri = targetFile.toURI().toString(),
                        fileSizeBytes = targetFile.length(),
                        downloadedAtEpochMs = System.currentTimeMillis(),
                        status = "COMPLETED",
                        progressPercent = 100,
                    )
                )

                if (existingTrack != null) {
                    trackDao.upsert(
                        TrackEntity.fromDomain(
                            existingTrack.copy(
                                playbackRef = targetFile.toURI().toString(),
                                isOfflineCached = true,
                            )
                        )
                    )
                }
                Result.success()
            }
        } catch (_: Exception) {
            offlineDao.upsert(
                OfflineTrackEntity(trackId, targetFile.toURI().toString(), 0L, System.currentTimeMillis(), "FAILED", 0)
            )
            Result.retry()
        }
    }

    companion object {
        private const val KEY_TRACK_ID = "track_id"
        private const val KEY_DOWNLOAD_URL = "download_url"

        fun enqueue(context: Context, track: Track, wifiOnly: Boolean): Boolean {
            val url = track.downloadUrl ?: return false
            if (!track.capabilities.supportsOfflineDownload) return false

            val constraints = Constraints.Builder()
                .setRequiredNetworkType(if (wifiOnly) NetworkType.UNMETERED else NetworkType.CONNECTED)
                .build()

            val data = Data.Builder()
                .putString(KEY_TRACK_ID, track.id)
                .putString(KEY_DOWNLOAD_URL, url)
                .build()

            val work = OneTimeWorkRequestBuilder<OfflineDownloadWorker>()
                .setConstraints(constraints)
                .setInputData(data)
                .build()

            WorkManager.getInstance(context).enqueueUniqueWork(
                "offline_${track.id}",
                ExistingWorkPolicy.REPLACE,
                work,
            )
            return true
        }

        fun cancel(context: Context, trackId: String) {
            WorkManager.getInstance(context).cancelUniqueWork("offline_$trackId")
        }
    }
}
