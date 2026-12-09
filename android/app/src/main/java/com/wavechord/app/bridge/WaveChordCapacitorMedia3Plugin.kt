package com.wavechord.app.bridge

import android.content.ComponentName
import android.net.Uri
import android.os.Handler
import android.os.Looper
import androidx.media3.common.MediaItem
import androidx.media3.common.MediaMetadata
import androidx.media3.common.Player
import androidx.media3.session.MediaController
import androidx.media3.session.SessionToken
import com.google.common.util.concurrent.ListenableFuture
import com.google.common.util.concurrent.MoreExecutors
import com.wavechord.app.playback.WaveChordMediaService
import org.json.JSONArray
import org.json.JSONObject

/**
 * Native Android Capacitor Bridge to WaveChordMediaService (AndroidX Media3 + ExoPlayer).
 *
 * Bridges the React UI inside the Capacitor WebView with the foreground MediaSessionService
 * so audio playback continues in the background, on the lock screen, in the Android system
 * media notification, and over Bluetooth AVRCP with full audio focus management.
 */
class WaveChordCapacitorMedia3Bridge(
    private val context: android.content.Context,
    private val eventEmitter: (eventName: String, payload: JSONObject) -> Unit,
) {
    private val mainHandler = Handler(Looper.getMainLooper())
    private var controllerFuture: ListenableFuture<MediaController>? = null
    private var mediaController: MediaController? = null

    fun connect() {
        mainHandler.post {
            if (mediaController != null) return@post
            val sessionToken = SessionToken(
                context,
                ComponentName(context, WaveChordMediaService::class.java),
            )
            val future = MediaController.Builder(context, sessionToken).buildAsync()
            controllerFuture = future
            future.addListener(
                {
                    try {
                        val controller = future.get()
                        mediaController = controller
                        attachPlayerListener(controller)
                    } catch (_: Exception) {
                        // Service connection failed
                    }
                },
                MoreExecutors.directExecutor(),
            )
        }
    }

    private fun attachPlayerListener(controller: MediaController) {
        controller.addListener(object : Player.Listener {
            override fun onIsPlayingChanged(isPlaying: Boolean) {
                val payload = JSONObject().apply {
                    put("isPlaying", isPlaying)
                    put("currentTime", controller.currentPosition / 1000.0)
                    put("duration", (controller.duration.coerceAtLeast(0L)) / 1000.0)
                }
                eventEmitter("playbackStateChanged", payload)
            }

            override fun onPlaybackStateChanged(playbackState: Int) {
                val isBuffering = playbackState == Player.STATE_BUFFERING
                val isEnded = playbackState == Player.STATE_ENDED
                val payload = JSONObject().apply {
                    put("isBuffering", isBuffering)
                    put("isEnded", isEnded)
                    put("currentTime", controller.currentPosition / 1000.0)
                    put("duration", (controller.duration.coerceAtLeast(0L)) / 1000.0)
                }
                eventEmitter("playerStatus", payload)
            }

            override fun onMediaItemTransition(mediaItem: MediaItem?, reason: Int) {
                val payload = JSONObject().apply {
                    put("mediaId", mediaItem?.mediaId ?: "")
                    put("reason", reason)
                }
                eventEmitter("trackTransition", payload)
            }
        })
    }

    fun loadAndPlay(
        trackId: String,
        streamUrl: String,
        title: String,
        artist: String,
        album: String,
        artworkUrl: String,
        durationSeconds: Double,
        startTimeSeconds: Double = 0.0,
        autoplay: Boolean = true,
    ) {
        mainHandler.post {
            val controller = mediaController ?: return@post
            val metadata = MediaMetadata.Builder()
                .setTitle(title)
                .setArtist(artist)
                .setAlbumTitle(album)
                .setArtworkUri(if (artworkUrl.isNotBlank()) Uri.parse(artworkUrl) else null)
                .build()

            val item = MediaItem.Builder()
                .setMediaId(trackId)
                .setUri(Uri.parse(streamUrl))
                .setMediaMetadata(metadata)
                .build()

            controller.setMediaItem(item, (startTimeSeconds * 1000.0).toLong().coerceAtLeast(0L))
            controller.prepare()
            controller.playWhenReady = autoplay
        }
    }

    fun syncQueue(itemsJson: JSONArray, startIndex: Int) {
        mainHandler.post {
            val controller = mediaController ?: return@post
            val mediaItems = mutableListOf<MediaItem>()
            for (i in 0 until itemsJson.length()) {
                val obj = itemsJson.optJSONObject(i) ?: continue
                val streamUrl = obj.optString("streamUrl")
                if (streamUrl.isBlank()) continue
                val metadata = MediaMetadata.Builder()
                    .setTitle(obj.optString("title"))
                    .setArtist(obj.optString("artist"))
                    .setAlbumTitle(obj.optString("album"))
                    .setArtworkUri(
                        obj.optString("artwork").takeIf { it.isNotBlank() }?.let { Uri.parse(it) },
                    )
                    .build()
                mediaItems.add(
                    MediaItem.Builder()
                        .setMediaId(obj.optString("id"))
                        .setUri(Uri.parse(streamUrl))
                        .setMediaMetadata(metadata)
                        .build(),
                )
            }
            if (mediaItems.isNotEmpty()) {
                controller.setMediaItems(
                    mediaItems,
                    startIndex.coerceIn(0, mediaItems.lastIndex),
                    0L,
                )
                controller.prepare()
            }
        }
    }

    fun play() {
        mainHandler.post { mediaController?.play() }
    }

    fun pause() {
        mainHandler.post { mediaController?.pause() }
    }

    fun seekTo(seconds: Double) {
        mainHandler.post {
            mediaController?.seekTo((seconds * 1000.0).toLong().coerceAtLeast(0L))
        }
    }

    fun setVolume(volume01: Float) {
        mainHandler.post {
            mediaController?.volume = volume01.coerceIn(0f, 1f)
        }
    }

    fun setPlaybackSpeed(speed: Float) {
        mainHandler.post {
            mediaController?.setPlaybackSpeed(speed.coerceIn(0.5f, 2.0f))
        }
    }

    fun release() {
        mainHandler.post {
            controllerFuture?.let { MediaController.releaseFuture(it) }
            controllerFuture = null
            mediaController = null
        }
    }
}
