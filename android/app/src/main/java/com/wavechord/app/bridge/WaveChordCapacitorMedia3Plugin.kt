package com.wavechord.app.bridge

import android.Manifest
import android.app.Activity
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.media.AudioManager
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.provider.MediaStore
import androidx.activity.result.ActivityResult
import androidx.core.content.ContextCompat
import androidx.media3.common.MediaItem
import androidx.media3.common.MediaMetadata
import androidx.media3.common.Player
import androidx.media3.session.MediaController
import androidx.media3.session.SessionCommand
import androidx.media3.session.SessionToken
import com.getcapacitor.JSArray
import com.getcapacitor.JSObject
import com.getcapacitor.PermissionState
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.ActivityCallback
import com.getcapacitor.annotation.CapacitorPlugin
import com.getcapacitor.annotation.Permission
import com.getcapacitor.annotation.PermissionCallback
import com.google.common.util.concurrent.ListenableFuture
import com.google.common.util.concurrent.MoreExecutors
import com.wavechord.app.audio.AudioEffectsController
import com.wavechord.app.audio.AutomixAnalyzer
import com.wavechord.app.database.PreferencesStore
import com.wavechord.app.playback.WaveChordMediaService
import com.wavechord.app.providers.LocalMediaProvider
import com.wavechord.app.storage.MediaCacheManager
import com.wavechord.shared.core.AudioSettings
import com.wavechord.shared.core.AutomixPerformanceMode
import com.wavechord.shared.core.BitPerfectMode
import com.wavechord.shared.core.DynamicToneSpread
import com.wavechord.shared.core.EqMode
import com.wavechord.shared.core.OutputPrecision
import dagger.hilt.EntryPoint
import dagger.hilt.InstallIn
import dagger.hilt.android.EntryPointAccessors
import dagger.hilt.components.SingletonComponent
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import org.json.JSONArray
import org.json.JSONObject
import kotlin.math.roundToInt

@EntryPoint
@InstallIn(SingletonComponent::class)
interface WaveChordMedia3EntryPoint {
    fun preferencesStore(): PreferencesStore
    fun audioEffectsController(): AudioEffectsController
    fun automixAnalyzer(): AutomixAnalyzer
    fun localMediaProvider(): LocalMediaProvider
}

/**
 * Annotated Capacitor Plugin (`WaveChordMedia3`) connecting WaveChord's React/TS UI inside
 * Capacitor WebView to WaveChordMediaService (AndroidX Media3 ExoPlayer), custom DSP AudioProcessor,
 * USB DAC routing, DataStore persistence, AutoMix worker pool, and Android System Equalizer.
 */
@CapacitorPlugin(
    name = "WaveChordMedia3",
    permissions = [
        Permission(
            alias = "audioLibrary",
            strings = [
                Manifest.permission.READ_MEDIA_AUDIO,
                Manifest.permission.READ_EXTERNAL_STORAGE,
            ],
        ),
    ],
)
class WaveChordMedia3Plugin : Plugin() {

    private var scope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)
    private var bridgeCore: WaveChordCapacitorMedia3Bridge? = null
    private var routeUnsubscribe: (() -> Unit)? = null

    private val entryPoint: WaveChordMedia3EntryPoint by lazy {
        EntryPointAccessors.fromApplication(
            context.applicationContext,
            WaveChordMedia3EntryPoint::class.java,
        )
    }

    override fun load() {
        super.load()
        if (!scope.isActive) {
            scope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)
        }
        bridgeCore = WaveChordCapacitorMedia3Bridge(context) { eventName, payload ->
            notifyListeners(eventName, JSObject.fromJSONObject(payload))
        }
        routeUnsubscribe = entryPoint.audioEffectsController().addRouteChangeListener {
            notifyListeners("audioRouteChanged", JSObject())
        }
    }

    override fun handleOnDestroy() {
        routeUnsubscribe?.invoke()
        routeUnsubscribe = null
        bridgeCore?.release()
        bridgeCore = null
        scope.cancel()
        super.handleOnDestroy()
    }

    @PluginMethod
    fun connect(call: PluginCall) {
        bridgeCore?.connect()
        call.resolve()
    }

    @PluginMethod
    fun loadAndPlay(call: PluginCall) {
        val trackId = call.getString("trackId") ?: ""
        val streamUrl = call.getString("streamUrl") ?: ""
        if (streamUrl.isBlank()) {
            call.reject("Missing streamUrl")
            return
        }
        bridgeCore?.connect()
        bridgeCore?.loadAndPlay(
            trackId = trackId,
            streamUrl = streamUrl,
            title = call.getString("title") ?: "Track",
            artist = call.getString("artist") ?: "",
            album = call.getString("album") ?: "",
            artworkUrl = call.getString("artworkUrl") ?: "",
            durationSeconds = call.getDouble("durationSeconds") ?: 0.0,
            startTimeSeconds = call.getDouble("startTimeSeconds") ?: 0.0,
            crossfadeSeconds = (call.getInt("crossfadeSeconds") ?: 0).coerceIn(0, 12),
            autoplay = call.getBoolean("autoplay") ?: true,
        )
        call.resolve()
    }

    @PluginMethod
    fun syncQueue(call: PluginCall) {
        val items = call.getArray("items") ?: JSArray()
        val startIndex = call.getInt("startIndex") ?: 0
        bridgeCore?.syncQueue(items, startIndex)
        call.resolve()
    }

    @PluginMethod
    fun play(call: PluginCall) {
        bridgeCore?.play()
        call.resolve()
    }

    @PluginMethod
    fun pause(call: PluginCall) {
        bridgeCore?.pause()
        call.resolve()
    }

    @PluginMethod
    fun stop(call: PluginCall) {
        bridgeCore?.stop()
        call.resolve()
    }

    @PluginMethod
    fun seekTo(call: PluginCall) {
        val seconds = call.getDouble("seconds") ?: 0.0
        bridgeCore?.seekTo(seconds)
        call.resolve()
    }

    @PluginMethod
    fun setVolume(call: PluginCall) {
        val vol = (call.getDouble("volume") ?: 1.0).toFloat()
        bridgeCore?.setVolume(vol)
        call.resolve()
    }

    @PluginMethod
    fun setPlaybackSpeed(call: PluginCall) {
        val speed = (call.getDouble("speed") ?: 1.0).toFloat()
        bridgeCore?.setPlaybackSpeed(speed)
        call.resolve()
    }

    @PluginMethod
    fun setCrossfadeSeconds(call: PluginCall) {
        val sec = (call.getInt("seconds") ?: 0).coerceIn(0, 12)
        scope.launch {
            entryPoint.preferencesStore().update {
                it.copy(audioSettings = it.audioSettings.copy(crossfadeSeconds = sec))
            }
            call.resolve()
        }
    }

    @PluginMethod
    fun setSleepFadeOut(call: PluginCall) {
        val remainingMs = (call.getDouble("remainingMs") ?: 60_000.0).toLong()
        val enabled = call.getBoolean("enabled") ?: true
        bridgeCore?.applySleepFadeOut(remainingMs, enabled)
        call.resolve()
    }

    private fun parseAudioSettings(call: PluginCall, base: AudioSettings): AudioSettings {
        val rawBands = call.getArray("eqBands")
        val bandsMb = if (rawBands != null && rawBands.length() > 0) {
            (0 until rawBands.length()).map { i ->
                (rawBands.optDouble(i, 0.0) * 100.0).roundToInt().coerceIn(-1200, 1200)
            }
        } else {
            base.normalized7BandLevelsMb()
        }

        val precision = when (call.getString("outputPrecision")) {
            "pcm16" -> OutputPrecision.PCM_16
            "float32" -> OutputPrecision.FLOAT_32
            else -> base.outputPrecision
        }
        val bitPerfect = when (call.getString("bitPerfectMode")) {
            "usb_direct" -> BitPerfectMode.USB_DIRECT
            "aaudio_exclusive" -> BitPerfectMode.AAUDIO_EXCLUSIVE
            "android14_usb" -> BitPerfectMode.ANDROID14_USB
            "off" -> BitPerfectMode.OFF
            else -> base.bitPerfectMode
        }
        val perf = when (call.getString("automixPerformance")) {
            "efficient" -> AutomixPerformanceMode.EFFICIENT
            "performance" -> AutomixPerformanceMode.PERFORMANCE
            "balanced" -> AutomixPerformanceMode.BALANCED
            else -> base.automixPerformance
        }
        val eqMode = when (call.getString("eqMode")) {
            "dynamic" -> EqMode.DYNAMIC
            "manual" -> EqMode.MANUAL
            else -> base.eqMode
        }
        val spread = when (call.getString("dynamicToneSpread")) {
            "focused" -> DynamicToneSpread.FOCUSED
            "broad" -> DynamicToneSpread.BROAD
            else -> base.dynamicToneSpread
        }

        return base.copy(
            outputPrecision = precision,
            preferUsbDac = call.getBoolean("preferUsbDac") ?: base.preferUsbDac,
            bitPerfectMode = bitPerfect,
            loudnessNormalization = call.getBoolean("loudnessNormalization") ?: base.loudnessNormalization,
            disableNormalizationOnSpeaker = call.getBoolean("disableNormalizationOnSpeaker") ?: base.disableNormalizationOnSpeaker,
            trackLoudnessDb = (call.getDouble("loudnessGainDb") ?: base.trackLoudnessDb.toDouble()).toFloat().coerceIn(-12f, 8f),
            automixEnabled = call.getBoolean("automixEnabled") ?: base.automixEnabled,
            automixPerformance = perf,
            skipSilenceEnabled = call.getBoolean("skipSilenceEnabled") ?: base.skipSilenceEnabled,
            fadeOutBeforePausing = call.getBoolean("fadeOutBeforePausing") ?: base.fadeOutBeforePausing,
            spatialAudioEnabled = call.getBoolean("spatialAudioEnabled") ?: base.spatialAudioEnabled,
            crossfadeSeconds = (call.getInt("crossfadeSeconds") ?: base.crossfadeSeconds).coerceIn(0, 12),
            eqEnabled = call.getBoolean("eqEnabled") ?: base.eqEnabled,
            eqMode = eqMode,
            eqPresetName = call.getString("eqPreset") ?: base.eqPresetName,
            eqBandLevelsMb = bandsMb,
            dynamicToneWarmth = (call.getDouble("dynamicToneWarmth") ?: base.dynamicToneWarmth.toDouble()).toFloat(),
            dynamicToneMidrange = (call.getDouble("dynamicToneMidrange") ?: base.dynamicToneMidrange.toDouble()).toFloat(),
            dynamicToneSpread = spread,
            stereoBalance = (call.getDouble("stereoBalance") ?: base.stereoBalance.toDouble()).toFloat(),
            bassBoostStrength = (((call.getDouble("bassBoost") ?: (base.bassBoostStrength / 100.0)) * 1000.0) / 12.0)
                .roundToInt().coerceIn(0, 1000),
        )
    }

    @PluginMethod
    fun setDspSettings(call: PluginCall) {
        scope.launch {
            val prefsStore = entryPoint.preferencesStore()
            var nextSettings = AudioSettings()
            prefsStore.update { prefs ->
                nextSettings = parseAudioSettings(call, prefs.audioSettings)
                prefs.copy(audioSettings = nextSettings)
            }
            entryPoint.audioEffectsController().applySettings(nextSettings)
            entryPoint.automixAnalyzer().setPerformanceMode(nextSettings.automixPerformance)
            call.resolve(JSObject().put("applied", true))
        }
    }

    @PluginMethod
    fun saveAudioSettings(call: PluginCall) {
        setDspSettings(call)
    }

    @PluginMethod
    fun getAudioSettings(call: PluginCall) {
        scope.launch {
            val s = entryPoint.preferencesStore().preferencesFlow.first().audioSettings
            val res = JSObject().apply {
                put("outputPrecision", if (s.outputPrecision == OutputPrecision.PCM_16) "pcm16" else "float32")
                put("preferUsbDac", s.preferUsbDac)
                put("bitPerfectMode", when (s.bitPerfectMode) {
                    BitPerfectMode.USB_DIRECT -> "usb_direct"
                    BitPerfectMode.AAUDIO_EXCLUSIVE -> "aaudio_exclusive"
                    BitPerfectMode.ANDROID14_USB -> "android14_usb"
                    BitPerfectMode.OFF -> "off"
                })
                put("loudnessNormalization", s.loudnessNormalization)
                put("disableNormalizationOnSpeaker", s.disableNormalizationOnSpeaker)
                put("loudnessGainDb", s.trackLoudnessDb)
                put("crossfadeSeconds", s.crossfadeSeconds)
                put("automixEnabled", s.automixEnabled)
                put("automixPerformance", when (s.automixPerformance) {
                    AutomixPerformanceMode.EFFICIENT -> "efficient"
                    AutomixPerformanceMode.PERFORMANCE -> "performance"
                    AutomixPerformanceMode.BALANCED -> "balanced"
                })
                put("skipSilenceEnabled", s.skipSilenceEnabled)
                put("fadeOutBeforePausing", s.fadeOutBeforePausing)
                put("spatialAudioEnabled", s.spatialAudioEnabled)
                put("eqEnabled", s.eqEnabled)
                put("eqMode", if (s.eqMode == EqMode.DYNAMIC) "dynamic" else "manual")
                put("eqPreset", s.eqPresetName)
                val bandsArr = JSArray()
                s.normalized7BandLevelsMb().forEach { mb -> bandsArr.put(mb / 100.0) }
                put("eqBands", bandsArr)
                put("dynamicToneWarmth", s.dynamicToneWarmth)
                put("dynamicToneMidrange", s.dynamicToneMidrange)
                put("dynamicToneSpread", if (s.dynamicToneSpread == DynamicToneSpread.FOCUSED) "focused" else "broad")
                put("stereoBalance", s.stereoBalance)
                put("bassBoost", (s.bassBoostStrength * 12.0) / 1000.0)
            }
            call.resolve(res)
        }
    }

    @PluginMethod
    fun getAudioHardwareCapabilities(call: PluginCall) {
        scope.launch {
            val settings = entryPoint.preferencesStore().preferencesFlow.first().audioSettings
            val cap = entryPoint.audioEffectsController().getHardwareCapabilities(settings)
            val res = JSObject().apply {
                put("platform", cap.platform)
                put("engineName", cap.engineName)
                put("deviceName", cap.deviceName)
                put("routeType", cap.routeType)
                put("sampleRateHz", cap.sampleRateHz)
                put("activePrecision", cap.activePrecision)
                put("dspPrecision", cap.dspPrecision)
                put("hardwarePrecisionLabel", cap.hardwarePrecisionLabel)
                put("supportsPcm16", cap.supportsPcm16)
                put("supportsFloat32", cap.supportsFloat32)
                put("hasUsbDac", cap.hasUsbDac)
                put("usbDacName", cap.usbDacName)
                put("usbDacPermissionGranted", cap.usbDacPermissionGranted)
                put("androidSdkInt", cap.androidSdkInt)
                put("supportsUsbDirectDriver", cap.supportsUsbDirectDriver)
                put("usbDirectDriverReason", cap.usbDirectDriverReason)
                put("supportsAaudioExclusive", cap.supportsAaudioExclusive)
                put("aaudioExclusiveReason", cap.aaudioExclusiveReason)
                put("supportsAndroid14UsbBitPerfect", cap.supportsAndroid14UsbBitPerfect)
                put("android14UsbReason", cap.android14UsbReason)
                put("systemEqualizerAvailable", cap.systemEqualizerAvailable)
                put("systemEqualizerReason", cap.systemEqualizerReason)
                put("audioSessionId", cap.audioSessionId)
                put("nativeSpatialAudioAvailable", cap.nativeSpatialAudioAvailable)
                put("nativeSpatialAudioEnabled", cap.nativeSpatialAudioEnabled)
                put("spatialAudioEngineLabel", cap.spatialAudioEngineLabel)
            }
            call.resolve(res)
        }
    }

    @PluginMethod
    fun requestUsbDacPermission(call: PluginCall) {
        entryPoint.audioEffectsController().requestUsbDacPermission { granted, deviceName, reason ->
            call.resolve(JSObject().apply {
                put("granted", granted)
                put("deviceName", deviceName)
                put("reason", reason)
            })
        }
    }

    @PluginMethod
    fun openSystemEqualizer(call: PluginCall) {
        val intent = entryPoint.audioEffectsController().createSystemEqualizerIntent()
        if (intent == null) {
            call.resolve(JSObject().apply {
                put("opened", false)
                put("reason", "Play audio first or install a compatible system equalizer app.")
            })
            return
        }
        val act = activity
        if (act != null) {
            act.startActivity(intent)
        } else {
            context.startActivity(intent)
        }
        call.resolve(JSObject().put("opened", true))
    }

    @PluginMethod
    fun analyzeTrackForAutomix(call: PluginCall) {
        val trackId = call.getString("trackId") ?: ""
        val streamUrl = call.getString("streamUrl") ?: ""
        if (trackId.isBlank() || streamUrl.isBlank()) {
            call.resolve(null)
            return
        }
        val mode = when (call.getString("performanceMode")) {
            "efficient" -> AutomixPerformanceMode.EFFICIENT
            "performance" -> AutomixPerformanceMode.PERFORMANCE
            else -> AutomixPerformanceMode.BALANCED
        }
        scope.launch {
            val res = entryPoint.automixAnalyzer().analyzeTrack(context, trackId, streamUrl, mode)
            if (res == null) {
                call.resolve(null)
                return@launch
            }
            val silences = JSArray()
            res.silentSegments.forEach { s ->
                silences.put(JSObject().apply {
                    put("startSec", s.startSec)
                    put("endSec", s.endSec)
                    put("durationSec", s.durationSec)
                })
            }
            call.resolve(JSObject().apply {
                put("durationSec", res.durationSec)
                put("integratedLufs", res.integratedLufs)
                put("peakLinear", res.peakLinear)
                put("bpm", res.bpm)
                put("beatConfidence", res.beatConfidence)
                put("beatIntervalSec", res.beatIntervalSec)
                put("firstBeatSec", res.firstBeatSec)
                put("introEndSec", res.introEndSec)
                put("outroStartSec", res.outroStartSec)
                put("outroFadeDurationSec", res.outroFadeDurationSec)
                put("silentSegments", silences)
            })
        }
    }

    @PluginMethod
    fun getAudioOutputRoutes(call: PluginCall) {
        val controller = entryPoint.audioEffectsController()
        val active = controller.inspectCurrentOutput()
        val list = controller.listAudioOutputRoutes()
        val routesArr = JSArray()
        list.forEachIndexed { idx, info ->
            val srArr = JSArray()
            info.supportedSampleRates.forEach { srArr.put(it) }
            routesArr.put(JSObject().apply {
                put("id", "${info.routeType}:$idx")
                put("name", info.deviceName)
                put("routeType", info.routeType)
                put("isActive", info.deviceName == active.deviceName && info.routeType == active.routeType)
                put("sampleRates", srArr)
            })
        }
        call.resolve(JSObject().apply {
            put("routes", routesArr)
            put("activeDeviceName", active.deviceName)
            put("activeRouteType", active.routeType)
        })
    }

    @PluginMethod
    fun selectAudioOutputRoute(call: PluginCall) {
        val routeId = call.getString("routeId") ?: ""
        val controller = entryPoint.audioEffectsController()
        val targetDevice = controller.findAudioDeviceForRoute(routeId)
        val am = context.getSystemService(Context.AUDIO_SERVICE) as? AudioManager
        if (am != null && Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            runCatching {
                if (targetDevice != null && routeId.startsWith("phone-speaker")) {
                    am.clearCommunicationDevice()
                } else if (targetDevice != null) {
                    am.setCommunicationDevice(targetDevice)
                }
            }
        }
        bridgeCore?.setPreferredOutputRoute(routeId)
        notifyListeners("audioRouteChanged", JSObject())
        call.resolve(JSObject().put("success", targetDevice != null || routeId.isNotBlank()))
    }

    @PluginMethod
    fun promptCastPicker(call: PluginCall) {
        call.resolve(JSObject().put("connected", false))
    }

    @PluginMethod
    fun getStorageCacheStats(call: PluginCall) {
        scope.launch {
            val stats = MediaCacheManager.getStats(context)
            call.resolve(
                JSObject().apply {
                    put("songCacheBytes", stats.songCacheBytes)
                    put("songCacheCount", stats.songCacheCount)
                    put("imageCacheBytes", stats.imageCacheBytes)
                    put("imageCacheCount", stats.imageCacheCount)
                    put("songCacheLimitBytes", stats.songCacheLimitBytes)
                    put("showCachedSongsFolder", stats.showCachedSongsFolder)
                }
            )
        }
    }

    @PluginMethod
    fun getCachedSongs(call: PluginCall) {
        scope.launch {
            val items = MediaCacheManager.listCachedSongs(context)
            val arr = JSArray()
            items.forEach { (entry, file) ->
                arr.put(
                    JSObject().apply {
                        put("trackId", entry.trackId)
                        put("title", entry.title)
                        put("artist", entry.artist)
                        put("album", entry.album)
                        put("artwork", entry.artwork)
                        put("duration", entry.duration)
                        put("provider", entry.provider)
                        if (entry.musicVideoType != null) put("musicVideoType", entry.musicVideoType)
                        if (entry.musicVerified != null) put("musicVerified", entry.musicVerified)
                        put("sizeBytes", entry.sizeBytes)
                        put("mimeType", entry.mimeType)
                        put("complete", entry.complete)
                        put("cachedAt", entry.cachedAt)
                        put("lastAccessedAt", entry.lastAccessedAt)
                        put("localFileUri", Uri.fromFile(file).toString())
                    }
                )
            }
            call.resolve(JSObject().put("entries", arr))
        }
    }

    @PluginMethod
    fun setSongCacheLimit(call: PluginCall) {
        val limitBytes = call.getDouble("limitBytes")?.toLong()
            ?: MediaCacheManager.DEFAULT_SONG_CACHE_LIMIT_BYTES
        scope.launch {
            val res = MediaCacheManager.setSongCacheLimit(context, limitBytes)
            val errArr = JSArray()
            res.errors.forEach { errArr.put(it) }
            call.resolve(
                JSObject().apply {
                    put("evictedCount", res.evictedCount)
                    put("freedBytes", res.freedBytes)
                    put("remainingBytes", res.remainingBytes)
                    put("errors", errArr)
                }
            )
        }
    }

    @PluginMethod
    fun setShowCachedSongsFolder(call: PluginCall) {
        val enabled = call.getBoolean("enabled") ?: false
        scope.launch {
            MediaCacheManager.setShowCachedSongsFolder(context, enabled)
            call.resolve(JSObject().put("saved", true))
        }
    }

    @PluginMethod
    fun clearSongCache(call: PluginCall) {
        scope.launch {
            val res = MediaCacheManager.clearSongCache(context)
            val errArr = JSArray()
            res.errors.forEach { errArr.put(it) }
            call.resolve(
                JSObject().apply {
                    put("clearedCount", res.clearedCount)
                    put("freedBytes", res.freedBytes)
                    put("remainingBytes", res.remainingBytes)
                    put("failedCount", res.failedCount)
                    put("errors", errArr)
                }
            )
        }
    }

    @PluginMethod
    fun clearImageCache(call: PluginCall) {
        scope.launch {
            val res = MediaCacheManager.clearImageCache(context)
            val errArr = JSArray()
            res.errors.forEach { errArr.put(it) }
            call.resolve(
                JSObject().apply {
                    put("clearedCount", res.clearedCount)
                    put("freedBytes", res.freedBytes)
                    put("remainingBytes", res.remainingBytes)
                    put("failedCount", res.failedCount)
                    put("errors", errArr)
                }
            )
        }
    }

    @PluginMethod
    fun removeCachedSong(call: PluginCall) {
        val trackId = call.getString("trackId") ?: ""
        scope.launch {
            val (removed, freedBytes) = MediaCacheManager.removeCachedSong(context, trackId)
            call.resolve(
                JSObject().apply {
                    put("removed", removed)
                    put("freedBytes", freedBytes)
                }
            )
        }
    }

    private fun requiredAudioPermissionName(): String =
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            Manifest.permission.READ_MEDIA_AUDIO
        } else {
            Manifest.permission.READ_EXTERNAL_STORAGE
        }

    private fun hasAudioLibraryPermission(): Boolean {
        val perm = requiredAudioPermissionName()
        return ContextCompat.checkSelfPermission(context, perm) == PackageManager.PERMISSION_GRANTED
    }

    private fun resolveFolderInfoForUri(playbackUri: String): Pair<String, String> {
        var folderPath = "Device Music"
        var folderName = "Device Music"
        runCatching {
            val parsed = Uri.parse(playbackUri)
            if (parsed.scheme == "content") {
                val relCol = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                    MediaStore.Audio.Media.RELATIVE_PATH
                } else {
                    @Suppress("DEPRECATION")
                    MediaStore.Audio.Media.DATA
                }
                context.contentResolver.query(parsed, arrayOf(relCol), null, null, null)?.use { cursor ->
                    if (cursor.moveToFirst()) {
                        val raw = cursor.getString(0)?.trim().orEmpty()
                        if (raw.isNotEmpty()) {
                            val clean = raw.replace('\\', '/').trimEnd('/')
                            val dir = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                                clean
                            } else {
                                clean.substringBeforeLast('/', "Device Music")
                            }
                            if (dir.isNotEmpty()) {
                                folderPath = dir
                                folderName = dir.substringAfterLast('/').ifEmpty { "Device Music" }
                            }
                        }
                    }
                }
            }
        }
        return folderPath to folderName
    }

    private fun tracksToJsonArray(tracks: List<com.wavechord.shared.core.Track>, fallbackFolder: String? = null): JSArray {
        val arr = JSArray()
        tracks.forEach { tr ->
            val (folderPath, folderName) = if (!fallbackFolder.isNullOrBlank()) {
                fallbackFolder to fallbackFolder.substringAfterLast('/')
            } else {
                resolveFolderInfoForUri(tr.playbackRef)
            }
            arr.put(
                JSObject().apply {
                    put("id", tr.id)
                    put("title", tr.title)
                    put("artist", tr.artist)
                    put("album", tr.album)
                    put("artwork", tr.artworkUrl ?: "")
                    put("durationSec", (tr.durationMs / 1000.0).coerceAtLeast(0.0))
                    put("playbackRef", tr.playbackRef)
                    put("codec", tr.codec ?: "")
                    put("bitrateKbps", tr.bitrateKbps ?: 0)
                    put("qualityLabel", tr.capabilities.qualityLabel)
                    put("folderPath", folderPath)
                    put("folderName", folderName)
                }
            )
        }
        return arr
    }

    @PluginMethod
    fun checkAudioPermission(call: PluginCall) {
        call.resolve(
            JSObject().apply {
                put("granted", hasAudioLibraryPermission())
                put("permission", requiredAudioPermissionName())
            }
        )
    }

    @PluginMethod
    fun requestAudioPermission(call: PluginCall) {
        if (hasAudioLibraryPermission()) {
            call.resolve(
                JSObject().apply {
                    put("granted", true)
                    put("permission", requiredAudioPermissionName())
                }
            )
            return
        }
        val state = getPermissionState("audioLibrary")
        if (state == PermissionState.GRANTED) {
            call.resolve(
                JSObject().apply {
                    put("granted", true)
                    put("permission", requiredAudioPermissionName())
                }
            )
            return
        }
        requestPermissionForAlias("audioLibrary", call, "audioPermissionCallback")
    }

    @PermissionCallback
    private fun audioPermissionCallback(call: PluginCall) {
        call.resolve(
            JSObject().apply {
                put("granted", hasAudioLibraryPermission())
                put("permission", requiredAudioPermissionName())
            }
        )
    }

    @PluginMethod
    fun scanDeviceAudio(call: PluginCall) {
        if (!hasAudioLibraryPermission()) {
            call.resolve(
                JSObject().apply {
                    put("permissionGranted", false)
                    put("tracks", JSArray())
                    put("reason", "Audio library permission not granted.")
                }
            )
            return
        }
        scope.launch {
            val scanned = entryPoint.localMediaProvider().scanDeviceMediaStore()
            call.resolve(
                JSObject().apply {
                    put("permissionGranted", true)
                    put("tracks", tracksToJsonArray(scanned))
                }
            )
        }
    }

    @PluginMethod
    fun pickAudioFolder(call: PluginCall) {
        val intent = Intent(Intent.ACTION_OPEN_DOCUMENT_TREE).apply {
            addFlags(
                Intent.FLAG_GRANT_READ_URI_PERMISSION or
                    Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION
            )
        }
        startActivityForResult(call, intent, "handlePickedAudioFolder")
    }

    @ActivityCallback
    private fun handlePickedAudioFolder(call: PluginCall?, result: ActivityResult) {
        if (call == null) return
        if (result.resultCode != Activity.RESULT_OK) {
            call.resolve(JSObject().apply {
                put("cancelled", true)
                put("tracks", JSArray())
            })
            return
        }
        val treeUri = result.data?.data
        if (treeUri == null) {
            call.resolve(JSObject().apply {
                put("cancelled", true)
                put("tracks", JSArray())
            })
            return
        }
        runCatching {
            val takeFlags = (result.data?.flags ?: 0) and Intent.FLAG_GRANT_READ_URI_PERMISSION
            context.contentResolver.takePersistableUriPermission(
                treeUri,
                if (takeFlags != 0) takeFlags else Intent.FLAG_GRANT_READ_URI_PERMISSION,
            )
        }
        val folderLabel = treeUri.lastPathSegment?.substringAfter(':')?.ifBlank { "Selected Folder" } ?: "Selected Folder"
        scope.launch {
            val imported = entryPoint.localMediaProvider().importFolderViaSaf(treeUri)
            call.resolve(
                JSObject().apply {
                    put("cancelled", false)
                    put("folderPath", folderLabel)
                    put("tracks", tracksToJsonArray(imported, folderLabel))
                }
            )
        }
    }
}

/**
 * Core Media3 MediaController helper delegating foreground playback to WaveChordMediaService.
 */
class WaveChordCapacitorMedia3Bridge(
    private val context: Context,
    private val eventEmitter: (eventName: String, payload: JSONObject) -> Unit,
) {
    private val mainHandler = Handler(Looper.getMainLooper())
    private val bridgeScope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)
    private var controllerFuture: ListenableFuture<MediaController>? = null
    private var mediaController: MediaController? = null
    private var positionTickerJob: Job? = null
    private var nominalVolume = 1.0f

    fun connect() {
        mainHandler.post {
            if (mediaController != null || controllerFuture != null) return@post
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
                        controllerFuture = null
                    }
                },
                MoreExecutors.directExecutor(),
            )
        }
    }

    private fun attachPlayerListener(controller: MediaController) {
        controller.addListener(object : Player.Listener {
            override fun onIsPlayingChanged(isPlaying: Boolean) {
                if (isPlaying) startPositionTicker(controller) else positionTickerJob?.cancel()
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

    private fun startPositionTicker(controller: MediaController) {
        positionTickerJob?.cancel()
        positionTickerJob = bridgeScope.launch {
            while (controller.isPlaying) {
                val payload = JSONObject().apply {
                    put("isPlaying", true)
                    put("currentTime", controller.currentPosition / 1000.0)
                    put("duration", (controller.duration.coerceAtLeast(0L)) / 1000.0)
                }
                eventEmitter("playbackStateChanged", payload)
                delay(250L)
            }
        }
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
        crossfadeSeconds: Int = 0,
        autoplay: Boolean = true,
    ) {
        mainHandler.post {
            val controller = mediaController ?: return@post
            val startTimeMs = (startTimeSeconds * 1000.0).toLong().coerceAtLeast(0L)
            if (crossfadeSeconds > 0 && controller.isPlaying) {
                val bundle = Bundle().apply {
                    putString("trackId", trackId)
                    putString("streamUrl", streamUrl)
                    putString("title", title)
                    putString("artist", artist)
                    putString("album", album)
                    putString("artworkUrl", artworkUrl)
                    putLong("startTimeMs", startTimeMs)
                    putInt("crossfadeSeconds", crossfadeSeconds.coerceIn(0, 12))
                    putBoolean("autoplay", autoplay)
                    putFloat("nominalVolume", nominalVolume)
                }
                controller.sendCustomCommand(
                    SessionCommand(WaveChordMediaService.COMMAND_LOAD_WITH_CROSSFADE, Bundle.EMPTY),
                    bundle,
                )
                return@post
            }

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

            controller.volume = nominalVolume
            controller.setMediaItem(item, startTimeMs)
            controller.prepare()
            controller.playWhenReady = autoplay
        }
    }

    fun setPreferredOutputRoute(routeId: String) {
        mainHandler.post {
            val controller = mediaController ?: return@post
            val bundle = Bundle().apply { putString("routeId", routeId) }
            controller.sendCustomCommand(
                SessionCommand(WaveChordMediaService.COMMAND_SET_OUTPUT_ROUTE, Bundle.EMPTY),
                bundle,
            )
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
        mainHandler.post {
            mediaController?.volume = nominalVolume
            mediaController?.play()
        }
    }

    fun pause() {
        mainHandler.post {
            mediaController?.pause()
            mediaController?.volume = nominalVolume
        }
    }

    fun stop() {
        mainHandler.post {
            positionTickerJob?.cancel()
            mediaController?.stop()
            mediaController?.clearMediaItems()
            mediaController?.volume = nominalVolume
        }
    }

    fun seekTo(seconds: Double) {
        mainHandler.post {
            mediaController?.seekTo((seconds * 1000.0).toLong().coerceAtLeast(0L))
        }
    }

    fun setVolume(volume01: Float) {
        nominalVolume = volume01.coerceIn(0f, 1f)
        mainHandler.post {
            mediaController?.volume = nominalVolume
        }
    }

    fun applySleepFadeOut(remainingMs: Long, enabled: Boolean) {
        mainHandler.post {
            val controller = mediaController ?: return@post
            if (!enabled || remainingMs > 30_000L) {
                controller.volume = nominalVolume
                return@post
            }
            val ratio = (remainingMs / 30_000f).coerceIn(0.02f, 1f)
            controller.volume = (nominalVolume * ratio * ratio).coerceIn(0f, 1f)
        }
    }

    fun setPlaybackSpeed(speed: Float) {
        mainHandler.post {
            mediaController?.setPlaybackSpeed(speed.coerceIn(0.5f, 2.0f))
        }
    }

    fun release() {
        positionTickerJob?.cancel()
        bridgeScope.cancel()
        mainHandler.post {
            controllerFuture?.let { MediaController.releaseFuture(it) }
            controllerFuture = null
            mediaController = null
        }
    }
}
