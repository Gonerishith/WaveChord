package com.wavechord.app.playback

import android.app.PendingIntent
import android.content.Intent
import android.media.AudioDeviceInfo
import android.net.Uri
import android.os.Bundle
import androidx.annotation.OptIn
import androidx.media3.common.AudioAttributes
import androidx.media3.common.C
import androidx.media3.common.MediaItem
import androidx.media3.common.MediaMetadata
import androidx.media3.common.Player
import androidx.media3.common.util.UnstableApi
import androidx.media3.exoplayer.DefaultRenderersFactory
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.exoplayer.audio.AudioSink
import androidx.media3.exoplayer.audio.DefaultAudioSink
import androidx.media3.session.MediaSession
import androidx.media3.session.MediaSessionService
import androidx.media3.session.SessionCommand
import androidx.media3.session.SessionResult
import com.google.common.util.concurrent.Futures
import com.google.common.util.concurrent.ListenableFuture
import com.wavechord.app.MainActivity
import com.wavechord.app.audio.AudioEffectsController
import com.wavechord.app.audio.WaveChordDspAudioProcessor
import com.wavechord.app.database.PreferencesStore
import com.wavechord.shared.core.AudioSettings
import com.wavechord.shared.core.OutputPrecision
import dagger.hilt.android.AndroidEntryPoint
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.launch
import javax.inject.Inject
import kotlin.math.PI
import kotlin.math.cos
import kotlin.math.sin

/**
 * Foreground Media3 MediaSessionService handling background audio playback,
 * real-time custom PCM16/Float32 DSP processing, live output precision switching,
 * dual-deck equal-power crossfade, USB DAC routing, Bluetooth/lock-screen controls,
 * audio focus, and headphone disconnect handling.
 */
@AndroidEntryPoint
class WaveChordMediaService : MediaSessionService() {

    companion object {
        const val COMMAND_LOAD_WITH_CROSSFADE = "WAVECHORD_LOAD_WITH_CROSSFADE"
        const val COMMAND_SET_OUTPUT_ROUTE = "WAVECHORD_SET_OUTPUT_ROUTE"
    }

    @Inject lateinit var audioEffectsController: AudioEffectsController
    @Inject lateinit var preferencesStore: PreferencesStore

    private val serviceScope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)
    private var mediaSession: MediaSession? = null
    private var exoPlayer: ExoPlayer? = null
    private var activeDeckProcessor: WaveChordDspAudioProcessor? = null
    private var fadeOutPlayer: ExoPlayer? = null
    private var fadeOutProcessor: WaveChordDspAudioProcessor? = null
    private var crossfadeJob: Job? = null

    private var latestSettings = AudioSettings()
    private var appliedOutputPrecision = OutputPrecision.FLOAT_32
    private var appliedSpatialEnabled = false
    private var explicitRouteId: String? = null

    @OptIn(UnstableApi::class)
    private fun buildConfiguredPlayer(
        settings: AudioSettings,
        deckProcessor: WaveChordDspAudioProcessor,
    ): ExoPlayer {
        val audioAttributes = AudioAttributes.Builder()
            .setUsage(C.USAGE_MEDIA)
            .setContentType(C.AUDIO_CONTENT_TYPE_MUSIC)
            .setSpatializationBehavior(
                if (settings.spatialAudioEnabled) C.SPATIALIZATION_BEHAVIOR_AUTO
                else C.SPATIALIZATION_BEHAVIOR_NEVER,
            )
            .build()

        val wantFloat = settings.outputPrecision == OutputPrecision.FLOAT_32
        val renderersFactory = object : DefaultRenderersFactory(this) {
            override fun buildAudioSink(
                context: android.content.Context,
                enableFloatOutput: Boolean,
                enableAudioTrackPlaybackParams: Boolean,
            ): AudioSink {
                return DefaultAudioSink.Builder(context)
                    .setAudioProcessors(arrayOf(deckProcessor))
                    .setEnableFloatOutput(wantFloat)
                    .setEnableAudioTrackPlaybackParams(enableAudioTrackPlaybackParams)
                    .build()
            }
        }

        return ExoPlayer.Builder(this, renderersFactory)
            .setAudioAttributes(audioAttributes, true)
            .setHandleAudioBecomingNoisy(true)
            .setWakeMode(C.WAKE_MODE_NETWORK)
            .build()
            .also { player ->
                player.skipSilenceEnabled = settings.skipSilenceEnabled && settings.isSkipSilenceCompatible()
                player.setPlaybackSpeed(settings.playbackSpeed)
                applyPreferredDeviceToPlayer(player, settings)
                player.addListener(object : Player.Listener {
                    override fun onAudioSessionIdChanged(audioSessionId: Int) {
                        if (exoPlayer === player) {
                            serviceScope.launch {
                                val prefs = preferencesStore.preferencesFlow.first()
                                audioEffectsController.attachToAudioSession(audioSessionId, prefs.audioSettings)
                            }
                        }
                    }
                })
            }
    }

    private fun resolvePreferredDevice(settings: AudioSettings): AudioDeviceInfo? {
        explicitRouteId?.let { routeId ->
            audioEffectsController.findAudioDeviceForRoute(routeId)?.let { return it }
        }
        return if (settings.preferUsbDac) {
            audioEffectsController.getPreferredUsbAudioDevice()
        } else null
    }

    private fun applyPreferredDeviceToPlayer(player: ExoPlayer, settings: AudioSettings) {
        val preferred = resolvePreferredDevice(settings)
        runCatching {
            player.setPreferredAudioDevice(preferred)
        }
    }

    @OptIn(UnstableApi::class)
    private fun rebuildActivePlayerPreservingState(settings: AudioSettings) {
        val oldPlayer = exoPlayer ?: return
        val oldProcessor = activeDeckProcessor
        val items = (0 until oldPlayer.mediaItemCount).map { oldPlayer.getMediaItemAt(it) }
        val currentIdx = oldPlayer.currentMediaItemIndex.coerceAtLeast(0)
        val currentPosMs = oldPlayer.currentPosition.coerceAtLeast(0L)
        val wasPlaying = oldPlayer.playWhenReady
        val repeatMode = oldPlayer.repeatMode
        val shuffleEnabled = oldPlayer.shuffleModeEnabled
        val vol = oldPlayer.volume

        val newProcessor = audioEffectsController.createDeckDspProcessor()
        val newPlayer = buildConfiguredPlayer(settings, newProcessor)
        newPlayer.repeatMode = repeatMode
        newPlayer.shuffleModeEnabled = shuffleEnabled
        newPlayer.volume = vol
        if (items.isNotEmpty()) {
            newPlayer.setMediaItems(items, currentIdx.coerceIn(0, items.lastIndex), currentPosMs)
            newPlayer.prepare()
            newPlayer.playWhenReady = wasPlaying
        }

        exoPlayer = newPlayer
        activeDeckProcessor = newProcessor
        appliedOutputPrecision = settings.outputPrecision
        appliedSpatialEnabled = settings.spatialAudioEnabled
        mediaSession?.player = newPlayer

        oldPlayer.stop()
        oldPlayer.release()
        audioEffectsController.releaseDeckDspProcessor(oldProcessor)
    }

    private fun stopAndReleaseFadeOutDeck() {
        crossfadeJob?.cancel()
        crossfadeJob = null
        fadeOutPlayer?.run {
            stop()
            release()
        }
        fadeOutPlayer = null
        audioEffectsController.releaseDeckDspProcessor(fadeOutProcessor)
        fadeOutProcessor = null
    }

    @OptIn(UnstableApi::class)
    private fun startCrossfadeLoad(args: Bundle) {
        val trackId = args.getString("trackId").orEmpty()
        val streamUrl = args.getString("streamUrl").orEmpty()
        if (streamUrl.isBlank()) return
        val title = args.getString("title").orEmpty().ifBlank { "Track" }
        val artist = args.getString("artist").orEmpty()
        val album = args.getString("album").orEmpty()
        val artworkUrl = args.getString("artworkUrl").orEmpty()
        val startTimeMs = args.getLong("startTimeMs", 0L).coerceAtLeast(0L)
        val crossfadeSec = args.getInt("crossfadeSeconds", 0).coerceIn(0, 12)
        val autoplay = args.getBoolean("autoplay", true)
        val nominalVolume = args.getFloat("nominalVolume", 1.0f).coerceIn(0f, 1f)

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

        val currentPlayer = exoPlayer
        if (crossfadeSec <= 0 || currentPlayer == null || !currentPlayer.isPlaying) {
            stopAndReleaseFadeOutDeck()
            currentPlayer?.let { p ->
                p.volume = nominalVolume
                p.setMediaItem(item, startTimeMs)
                p.prepare()
                p.playWhenReady = autoplay
            }
            return
        }

        // Move active deck to outgoing crossfade deck and build fresh incoming deck
        stopAndReleaseFadeOutDeck()
        val outgoing = currentPlayer
        val outgoingProcessor = activeDeckProcessor
        val outgoingStartVol = outgoing.volume.coerceIn(0f, 1f)
        fadeOutPlayer = outgoing
        fadeOutProcessor = outgoingProcessor

        val incomingProcessor = audioEffectsController.createDeckDspProcessor()
        val incoming = buildConfiguredPlayer(latestSettings, incomingProcessor).apply {
            volume = 0f
            setMediaItem(item, startTimeMs)
            prepare()
            playWhenReady = autoplay
        }
        exoPlayer = incoming
        activeDeckProcessor = incomingProcessor
        appliedOutputPrecision = latestSettings.outputPrecision
        appliedSpatialEnabled = latestSettings.spatialAudioEnabled
        mediaSession?.player = incoming

        val durationMs = crossfadeSec * 1000L
        crossfadeJob = serviceScope.launch {
            val startAt = android.os.SystemClock.elapsedRealtime()
            while (true) {
                val elapsed = android.os.SystemClock.elapsedRealtime() - startAt
                val progress = (elapsed.toDouble() / durationMs.toDouble()).coerceIn(0.0, 1.0)
                val outGain = (outgoingStartVol * cos(progress * PI / 2.0)).toFloat().coerceIn(0f, 1f)
                val inGain = (nominalVolume * sin(progress * PI / 2.0)).toFloat().coerceIn(0f, 1f)
                outgoing.volume = outGain
                incoming.volume = inGain
                if (progress >= 1.0) break
                delay(40L)
            }
            incoming.volume = nominalVolume
            outgoing.stop()
            outgoing.release()
            fadeOutPlayer = null
            audioEffectsController.releaseDeckDspProcessor(outgoingProcessor)
            fadeOutProcessor = null
        }
    }

    @OptIn(UnstableApi::class)
    override fun onCreate() {
        super.onCreate()

        val initialPrefs = kotlinx.coroutines.runBlocking {
            preferencesStore.preferencesFlow.first()
        }
        latestSettings = initialPrefs.audioSettings
        appliedOutputPrecision = latestSettings.outputPrecision
        appliedSpatialEnabled = latestSettings.spatialAudioEnabled

        val primaryProcessor = audioEffectsController.dspProcessor
        activeDeckProcessor = primaryProcessor
        val player = buildConfiguredPlayer(latestSettings, primaryProcessor)
        exoPlayer = player

        serviceScope.launch {
            preferencesStore.preferencesFlow.collect { prefs ->
                val settings = prefs.audioSettings
                latestSettings = settings

                if (settings.outputPrecision != appliedOutputPrecision ||
                    settings.spatialAudioEnabled != appliedSpatialEnabled
                ) {
                    rebuildActivePlayerPreservingState(settings)
                }

                val active = exoPlayer
                if (active != null) {
                    active.skipSilenceEnabled = settings.skipSilenceEnabled && settings.isSkipSilenceCompatible()
                    active.setPlaybackSpeed(settings.playbackSpeed)
                    applyPreferredDeviceToPlayer(active, settings)
                }

                audioEffectsController.applySettings(settings)
            }
        }

        val launchIntent = Intent(this, MainActivity::class.java)
        val sessionActivity = PendingIntent.getActivity(
            this,
            0,
            launchIntent,
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
        )

        val callback = object : MediaSession.Callback {
            override fun onConnect(
                session: MediaSession,
                controller: MediaSession.ControllerInfo,
            ): MediaSession.ConnectionResult {
                val base = super.onConnect(session, controller)
                val commands = base.availableSessionCommands.buildUpon()
                    .add(SessionCommand(COMMAND_LOAD_WITH_CROSSFADE, Bundle.EMPTY))
                    .add(SessionCommand(COMMAND_SET_OUTPUT_ROUTE, Bundle.EMPTY))
                    .build()
                return MediaSession.ConnectionResult.AcceptedResultBuilder(session)
                    .setAvailableSessionCommands(commands)
                    .setAvailablePlayerCommands(base.availablePlayerCommands)
                    .build()
            }

            override fun onCustomCommand(
                session: MediaSession,
                controller: MediaSession.ControllerInfo,
                customCommand: SessionCommand,
                args: Bundle,
            ): ListenableFuture<SessionResult> {
                return when (customCommand.customAction) {
                    COMMAND_LOAD_WITH_CROSSFADE -> {
                        startCrossfadeLoad(args)
                        Futures.immediateFuture(SessionResult(SessionResult.RESULT_SUCCESS))
                    }
                    COMMAND_SET_OUTPUT_ROUTE -> {
                        explicitRouteId = args.getString("routeId")?.takeIf { it.isNotBlank() }
                        exoPlayer?.let { applyPreferredDeviceToPlayer(it, latestSettings) }
                        Futures.immediateFuture(SessionResult(SessionResult.RESULT_SUCCESS))
                    }
                    else -> super.onCustomCommand(session, controller, customCommand, args)
                }
            }
        }

        mediaSession = MediaSession.Builder(this, player)
            .setSessionActivity(sessionActivity)
            .setCallback(callback)
            .build()
    }

    override fun onGetSession(controllerInfo: MediaSession.ControllerInfo): MediaSession? = mediaSession

    override fun onTaskRemoved(rootIntent: Intent?) {
        val player = mediaSession?.player
        if (player == null || !player.playWhenReady || player.mediaItemCount == 0) {
            stopSelf()
        }
    }

    override fun onDestroy() {
        stopAndReleaseFadeOutDeck()
        serviceScope.cancel()
        audioEffectsController.release()
        mediaSession?.run {
            player.release()
            release()
            mediaSession = null
        }
        exoPlayer = null
        activeDeckProcessor = null
        super.onDestroy()
    }
}
