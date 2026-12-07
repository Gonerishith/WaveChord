package com.wavechord.app.playback

import android.content.ComponentName
import android.content.Context
import android.net.Uri
import androidx.core.content.ContextCompat
import androidx.media3.common.Format
import androidx.media3.common.MediaItem
import androidx.media3.common.MediaMetadata
import androidx.media3.common.Player
import androidx.media3.common.Tracks
import androidx.media3.session.MediaController
import androidx.media3.session.SessionToken
import com.google.common.util.concurrent.ListenableFuture
import com.wavechord.app.audio.CrossfadeManager
import com.wavechord.app.database.HistoryDao
import com.wavechord.app.database.LikedTrackEntity
import com.wavechord.app.database.PlaybackHistoryEntity
import com.wavechord.app.database.PreferencesStore
import com.wavechord.app.database.QueueDao
import com.wavechord.app.database.QueueItemEntity
import com.wavechord.app.database.TrackDao
import com.wavechord.app.database.TrackEntity
import com.wavechord.shared.core.ProviderId
import com.wavechord.shared.core.RepeatMode
import com.wavechord.shared.core.Track
import dagger.hilt.android.qualifiers.ApplicationContext
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.launch
import javax.inject.Inject
import javax.inject.Singleton

data class ActiveAudioFormatStats(
    val codec: String? = null,
    val bitrateKbps: Int? = null,
    val sampleRateHz: Int? = null,
    val channelCount: Int? = null,
)

data class PlaybackUiState(
    val currentTrack: Track? = null,
    val queue: List<Track> = emptyList(),
    val currentIndex: Int = -1,
    val isPlaying: Boolean = false,
    val isBuffering: Boolean = false,
    val positionMs: Long = 0L,
    val durationMs: Long = 0L,
    val shuffleEnabled: Boolean = false,
    val repeatMode: RepeatMode = RepeatMode.OFF,
    val volume: Float = 1.0f,
    val policyNotice: String? = null,
    val activeFormatStats: ActiveAudioFormatStats = ActiveAudioFormatStats(),
)

@Singleton
class PlaybackController @Inject constructor(
    @ApplicationContext private val context: Context,
    private val trackDao: TrackDao,
    private val queueDao: QueueDao,
    private val historyDao: HistoryDao,
    private val preferencesStore: PreferencesStore,
) {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)
    val crossfadeManager = CrossfadeManager(scope)

    private val _state = MutableStateFlow(PlaybackUiState())
    val state: StateFlow<PlaybackUiState> = _state.asStateFlow()

    private var controllerFuture: ListenableFuture<MediaController>? = null
    private var mediaController: MediaController? = null
    private var progressJob: Job? = null
    private var trackStartTimeMs: Long = 0L

    init {
        connectService()
        restorePersistedQueue()
    }

    private fun connectService() {
        val token = SessionToken(context, ComponentName(context, WaveChordMediaService::class.java))
        val future = MediaController.Builder(context, token).buildAsync()
        controllerFuture = future
        future.addListener(
            {
                runCatching {
                    val controller = future.get()
                    mediaController = controller
                    attachControllerListeners(controller)
                }
            },
            ContextCompat.getMainExecutor(context),
        )
    }

    private fun attachControllerListeners(controller: MediaController) {
        controller.addListener(object : Player.Listener {
            override fun onIsPlayingChanged(isPlaying: Boolean) {
                _state.value = _state.value.copy(isPlaying = isPlaying)
                if (isPlaying) startProgressLoop() else progressJob?.cancel()
            }

            override fun onPlaybackStateChanged(playbackState: Int) {
                _state.value = _state.value.copy(
                    isBuffering = playbackState == Player.STATE_BUFFERING,
                    durationMs = controller.duration.coerceAtLeast(_state.value.currentTrack?.durationMs ?: 0L),
                )
                if (playbackState == Player.STATE_ENDED && crossfadeManager.stopAfterCurrentTrack.value) {
                    controller.pause()
                    crossfadeManager.setStopAfterCurrentTrack(false)
                }
            }

            override fun onMediaItemTransition(mediaItem: MediaItem?, reason: Int) {
                recordPreviousTrackListening()
                val idx = controller.currentMediaItemIndex
                val queue = _state.value.queue
                val nextTrack = queue.getOrNull(idx)
                _state.value = _state.value.copy(
                    currentTrack = nextTrack,
                    currentIndex = idx,
                    positionMs = 0L,
                    durationMs = nextTrack?.durationMs ?: 0L,
                )
                trackStartTimeMs = System.currentTimeMillis()
                persistQueueState()
            }

            override fun onTracksChanged(tracks: Tracks) {
                val format: Format? = tracks.groups.asSequence()
                    .flatMap { group -> (0 until group.length).asSequence().map { group.getTrackFormat(it) } }
                    .firstOrNull { it.sampleMimeType?.startsWith("audio/") == true }
                if (format != null) {
                    _state.value = _state.value.copy(
                        activeFormatStats = ActiveAudioFormatStats(
                            codec = format.codecs ?: format.sampleMimeType,
                            bitrateKbps = format.bitrate.takeIf { it > 0 }?.div(1000),
                            sampleRateHz = format.sampleRate.takeIf { it > 0 },
                            channelCount = format.channelCount.takeIf { it > 0 },
                        )
                    )
                }
            }
        })
    }

    private fun restorePersistedQueue() {
        scope.launch(Dispatchers.IO) {
            val saved = queueDao.loadPersistedQueue()
            if (saved.isEmpty()) return@launch
            val tracks = saved.map { it.toTrackEntity().toDomain() }
            val currentIdx = saved.indexOfFirst { it.isCurrent }.coerceAtLeast(0)
            val resumePos = saved.getOrNull(currentIdx)?.resumePositionMs ?: 0L
            val current = tracks.getOrNull(currentIdx)
            _state.value = _state.value.copy(
                queue = tracks,
                currentIndex = currentIdx,
                currentTrack = current,
                positionMs = resumePos,
                durationMs = current?.durationMs ?: 0L,
            )
            scope.launch(Dispatchers.Main) {
                val controller = mediaController ?: return@launch
                if (current != null && current.capabilities.audioOnly && current.playbackRef.isNotBlank()) {
                    val audioItems = tracks.filter { it.capabilities.audioOnly && it.playbackRef.isNotBlank() }
                    if (audioItems.isNotEmpty()) {
                        controller.setMediaItems(audioItems.map { it.toMediaItem() }, currentIdx.coerceIn(0, audioItems.lastIndex), resumePos)
                        controller.prepare()
                    }
                }
            }
        }
    }

    fun playTrack(track: Track, contextQueue: List<Track> = listOf(track)) {
        if (track.provider == ProviderId.YOUTUBE) {
            // Policy: YouTube videos must stay inside visible official video surface; do not send to background ExoPlayer.
            mediaController?.pause()
            _state.value = _state.value.copy(
                currentTrack = track,
                queue = contextQueue,
                currentIndex = contextQueue.indexOfFirst { it.id == track.id }.coerceAtLeast(0),
                isPlaying = false,
                policyNotice = "YouTube tracks require the visible video player; background audio extraction is disabled.",
            )
            recordTrackStarted(track)
            return
        }

        if (track.playbackRef.isBlank()) {
            _state.value = _state.value.copy(
                policyNotice = track.capabilities.policyNote
                    ?: "Direct audio playback is unavailable for ${track.title}."
            )
            return
        }

        val playableQueue = contextQueue.filter { it.capabilities.audioOnly && it.playbackRef.isNotBlank() }
            .ifEmpty { listOf(track) }
        val startIdx = playableQueue.indexOfFirst { it.id == track.id }.coerceAtLeast(0)

        scope.launch {
            trackDao.upsertAll(playableQueue.map { TrackEntity.fromDomain(it) })
        }

        _state.value = _state.value.copy(
            currentTrack = track,
            queue = playableQueue,
            currentIndex = startIdx,
            positionMs = 0L,
            durationMs = track.durationMs,
            policyNotice = null,
        )
        trackStartTimeMs = System.currentTimeMillis()
        recordTrackStarted(track)

        val controller = mediaController
        if (controller != null) {
            controller.setMediaItems(playableQueue.map { it.toMediaItem() }, startIdx, 0L)
            controller.prepare()
            controller.play()
        }
        persistQueueState()
    }

    fun togglePlayPause() {
        val controller = mediaController ?: return
        if (_state.value.currentTrack?.provider == ProviderId.YOUTUBE) return
        if (controller.isPlaying) controller.pause() else controller.play()
    }

    fun nextTrack() {
        val controller = mediaController ?: return
        if (controller.hasNextMediaItem()) {
            scope.launch {
                val crossfadeSec = preferencesStore.preferencesFlow.first().audioSettings.crossfadeSeconds
                if (crossfadeSec > 0) {
                    crossfadeManager.fadeVolume(_state.value.volume, 0f, (crossfadeSec * 250L).coerceAtMost(1200L),
                        onVolume = { controller.volume = it },
                        onComplete = {
                            controller.seekToNextMediaItem()
                            crossfadeManager.fadeVolume(0f, _state.value.volume, (crossfadeSec * 300L).coerceAtMost(1400L),
                                onVolume = { controller.volume = it })
                        }
                    )
                } else {
                    controller.seekToNextMediaItem()
                }
            }
        }
    }

    fun previousTrack() {
        val controller = mediaController ?: return
        if (controller.currentPosition > 3_000L) {
            controller.seekTo(0L)
        } else if (controller.hasPreviousMediaItem()) {
            controller.seekToPreviousMediaItem()
        }
    }

    fun seekTo(positionMs: Long) {
        mediaController?.seekTo(positionMs.coerceAtLeast(0L))
        _state.value = _state.value.copy(positionMs = positionMs)
    }

    fun setVolume(volume: Float) {
        val clamped = volume.coerceIn(0f, 1f)
        mediaController?.volume = clamped
        _state.value = _state.value.copy(volume = clamped)
    }

    fun toggleShuffle() {
        val next = !_state.value.shuffleEnabled
        mediaController?.shuffleModeEnabled = next
        _state.value = _state.value.copy(shuffleEnabled = next)
    }

    fun cycleRepeatMode() {
        val next = when (_state.value.repeatMode) {
            RepeatMode.OFF -> RepeatMode.ALL
            RepeatMode.ALL -> RepeatMode.ONE
            RepeatMode.ONE -> RepeatMode.OFF
        }
        mediaController?.repeatMode = when (next) {
            RepeatMode.OFF -> Player.REPEAT_MODE_OFF
            RepeatMode.ALL -> Player.REPEAT_MODE_ALL
            RepeatMode.ONE -> Player.REPEAT_MODE_ONE
        }
        _state.value = _state.value.copy(repeatMode = next)
    }

    fun addToQueue(track: Track, playNext: Boolean = false) {
        if (!track.capabilities.audioOnly || track.playbackRef.isBlank()) {
            _state.value = _state.value.copy(policyNotice = "Only audio-playable tracks can be queued.")
            return
        }
        val currentQueue = _state.value.queue.toMutableList()
        if (currentQueue.isEmpty()) {
            playTrack(track, listOf(track))
            return
        }
        val insertIndex = if (playNext) (_state.value.currentIndex + 1).coerceAtMost(currentQueue.size) else currentQueue.size
        currentQueue.add(insertIndex, track)
        _state.value = _state.value.copy(queue = currentQueue)
        mediaController?.addMediaItem(insertIndex, track.toMediaItem())
        scope.launch { trackDao.upsert(TrackEntity.fromDomain(track)) }
        persistQueueState()
    }

    fun reorderQueue(fromIndex: Int, toIndex: Int) {
        val list = _state.value.queue.toMutableList()
        if (fromIndex !in list.indices || toIndex !in list.indices) return
        val item = list.removeAt(fromIndex)
        list.add(toIndex, item)
        mediaController?.moveMediaItem(fromIndex, toIndex)
        val newCurrent = mediaController?.currentMediaItemIndex ?: _state.value.currentIndex
        _state.value = _state.value.copy(queue = list, currentIndex = newCurrent)
        persistQueueState()
    }

    fun clearQueue() {
        mediaController?.clearMediaItems()
        _state.value = _state.value.copy(queue = emptyList(), currentTrack = null, currentIndex = -1, isPlaying = false)
        scope.launch(Dispatchers.IO) { queueDao.clearQueue() }
    }

    fun toggleLike(track: Track, isCurrentlyLiked: Boolean) {
        scope.launch(Dispatchers.IO) {
            trackDao.upsert(TrackEntity.fromDomain(track))
            if (isCurrentlyLiked) trackDao.unlikeTrack(track.id)
            else trackDao.likeTrack(LikedTrackEntity(track.id, System.currentTimeMillis()))
        }
    }

    fun dismissPolicyNotice() {
        _state.value = _state.value.copy(policyNotice = null)
    }

    private fun startProgressLoop() {
        progressJob?.cancel()
        progressJob = scope.launch {
            while (true) {
                val controller = mediaController
                if (controller != null && controller.isPlaying) {
                    _state.value = _state.value.copy(
                        positionMs = controller.currentPosition,
                        durationMs = controller.duration.coerceAtLeast(_state.value.currentTrack?.durationMs ?: 0L),
                    )
                }
                delay(500L)
            }
        }
    }

    private fun recordTrackStarted(track: Track) {
        scope.launch(Dispatchers.IO) {
            val prefs = preferencesStore.preferencesFlow.first()
            if (!prefs.saveListeningHistory) return@launch
            trackDao.upsert(TrackEntity.fromDomain(track))
        }
    }

    private fun recordPreviousTrackListening() {
        val prev = _state.value.currentTrack ?: return
        if (trackStartTimeMs <= 0L) return
        val elapsed = (System.currentTimeMillis() - trackStartTimeMs).coerceAtLeast(0L)
        if (elapsed < 3_000L) return
        scope.launch(Dispatchers.IO) {
            val prefs = preferencesStore.preferencesFlow.first()
            if (!prefs.saveListeningHistory) return@launch
            historyDao.insert(
                PlaybackHistoryEntity(
                    trackId = prev.id,
                    playedAtEpochMs = System.currentTimeMillis(),
                    listenedDurationMs = elapsed,
                )
            )
        }
    }

    private fun persistQueueState() {
        val snapshot = _state.value
        scope.launch(Dispatchers.IO) {
            val items = snapshot.queue.mapIndexed { idx, track ->
                QueueItemEntity(
                    position = idx,
                    trackId = track.id,
                    isCurrent = idx == snapshot.currentIndex,
                    resumePositionMs = if (idx == snapshot.currentIndex) snapshot.positionMs else 0L,
                )
            }
            queueDao.replaceQueue(items)
        }
    }

    private fun Track.toMediaItem(): MediaItem {
        val metadata = MediaMetadata.Builder()
            .setTitle(title)
            .setArtist(artist)
            .setAlbumTitle(album)
            .setArtworkUri(artworkUrl?.let { Uri.parse(it) })
            .build()
        return MediaItem.Builder()
            .setMediaId(id)
            .setUri(playbackRef)
            .setMediaMetadata(metadata)
            .build()
    }
}
