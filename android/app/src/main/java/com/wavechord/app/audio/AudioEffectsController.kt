package com.wavechord.app.audio

import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.PackageManager
import android.hardware.usb.UsbConstants
import android.hardware.usb.UsbDevice
import android.hardware.usb.UsbManager
import android.media.AudioAttributes
import android.media.AudioDeviceCallback
import android.media.AudioDeviceInfo
import android.media.AudioFormat
import android.media.AudioManager
import android.media.AudioMixerAttributes
import android.media.Spatializer
import android.media.audiofx.AudioEffect
import android.media.audiofx.BassBoost
import android.media.audiofx.Equalizer
import android.media.audiofx.LoudnessEnhancer
import android.os.Build
import com.wavechord.shared.core.AudioHardwareCapabilities
import com.wavechord.shared.core.AudioSettings
import com.wavechord.shared.core.BitPerfectMode
import com.wavechord.shared.core.OutputPrecision
import dagger.hilt.android.qualifiers.ApplicationContext
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import java.util.concurrent.CopyOnWriteArrayList
import javax.inject.Inject
import javax.inject.Singleton

data class AudioOutputInfo(
    val deviceName: String = "Device Speaker",
    val deviceTypeLabel: String = "Built-in",
    val routeType: String = "phone-speaker",
    val isUsbDac: Boolean = false,
    val supportedSampleRates: List<Int> = emptyList(),
)

data class EqualizerBandSpec(
    val index: Int,
    val centerFreqHz: Int,
    val levelMb: Int,
)

@Singleton
class AudioEffectsController @Inject constructor(
    @ApplicationContext private val context: Context,
) {
    private var equalizer: Equalizer? = null
    private var bassBoost: BassBoost? = null
    private var loudnessEnhancer: LoudnessEnhancer? = null
    private var attachedSessionId: Int = 0
    private var lastAppliedSettings = AudioSettings()

    @androidx.annotation.OptIn(androidx.media3.common.util.UnstableApi::class)
    val dspProcessor = WaveChordDspAudioProcessor()

    @androidx.annotation.OptIn(androidx.media3.common.util.UnstableApi::class)
    private val activeDspProcessors = CopyOnWriteArrayList<WaveChordDspAudioProcessor>().apply {
        add(dspProcessor)
    }

    @androidx.annotation.OptIn(androidx.media3.common.util.UnstableApi::class)
    fun createDeckDspProcessor(): WaveChordDspAudioProcessor {
        val processor = WaveChordDspAudioProcessor()
        val output = inspectCurrentOutput()
        processor.updateSettings(lastAppliedSettings, output.routeType == "phone-speaker")
        activeDspProcessors.add(processor)
        return processor
    }

    @androidx.annotation.OptIn(androidx.media3.common.util.UnstableApi::class)
    fun releaseDeckDspProcessor(processor: WaveChordDspAudioProcessor?) {
        if (processor != null && processor !== dspProcessor) {
            activeDspProcessors.remove(processor)
        }
    }

    private val _bands = MutableStateFlow<List<EqualizerBandSpec>>(emptyList())
    val bands: StateFlow<List<EqualizerBandSpec>> = _bands.asStateFlow()

    private val _levelRangeMb = MutableStateFlow(-1500 to 1500)
    val levelRangeMb: StateFlow<Pair<Int, Int>> = _levelRangeMb.asStateFlow()

    private val _outputInfo = MutableStateFlow(inspectCurrentOutput())
    val outputInfo: StateFlow<AudioOutputInfo> = _outputInfo.asStateFlow()

    private var deviceCallbackRegistered = false
    private val routeListeners = mutableSetOf<() -> Unit>()

    fun addRouteChangeListener(listener: () -> Unit): () -> Unit {
        ensureDeviceCallbackRegistered()
        synchronized(routeListeners) { routeListeners.add(listener) }
        return {
            synchronized(routeListeners) { routeListeners.remove(listener) }
        }
    }

    private fun ensureDeviceCallbackRegistered() {
        if (deviceCallbackRegistered) return
        val audioManager = context.getSystemService(Context.AUDIO_SERVICE) as? AudioManager ?: return
        deviceCallbackRegistered = true
        audioManager.registerAudioDeviceCallback(object : AudioDeviceCallback() {
            override fun onAudioDevicesAdded(addedDevices: Array<out AudioDeviceInfo>?) {
                _outputInfo.value = inspectCurrentOutput()
                notifyRouteListeners()
            }

            override fun onAudioDevicesRemoved(removedDevices: Array<out AudioDeviceInfo>?) {
                _outputInfo.value = inspectCurrentOutput()
                notifyRouteListeners()
            }
        }, null)
    }

    private fun notifyRouteListeners() {
        synchronized(routeListeners) { routeListeners.toList() }.forEach {
            runCatching { it() }
        }
    }

    @androidx.annotation.OptIn(androidx.media3.common.util.UnstableApi::class)
    fun attachToAudioSession(audioSessionId: Int, settings: AudioSettings) {
        ensureDeviceCallbackRegistered()
        lastAppliedSettings = settings
        val output = inspectCurrentOutput()
        _outputInfo.value = output
        val isSpeaker = output.routeType == "phone-speaker"
        activeDspProcessors.forEach { it.updateSettings(settings, isSpeaker) }

        if (audioSessionId <= 0 || audioSessionId == attachedSessionId) return
        release()
        attachedSessionId = audioSessionId

        val bypassAll = settings.bitPerfectMode != BitPerfectMode.OFF

        runCatching {
            val eq = Equalizer(0, audioSessionId)
            val range = eq.bandLevelRange
            _levelRangeMb.value = range[0].toInt() to range[1].toInt()
            // Our WaveChordDspAudioProcessor provides full 7-band + Dynamic Tone processing;
            // keep hardware Equalizer disabled unless needed so processing doesn't double-apply.
            eq.enabled = !bypassAll && false
            equalizer = eq
        }

        runCatching {
            val le = LoudnessEnhancer(audioSessionId)
            le.enabled = false
            loudnessEnhancer = le
        }
    }

    @androidx.annotation.OptIn(androidx.media3.common.util.UnstableApi::class)
    fun applySettings(settings: AudioSettings) {
        lastAppliedSettings = settings
        val output = inspectCurrentOutput()
        _outputInfo.value = output
        val isSpeaker = output.routeType == "phone-speaker"
        activeDspProcessors.forEach { it.updateSettings(settings, isSpeaker) }

        // Synchronize Android 14+ USB Bit-Perfect PreferredMixerAttributes when enabled
        applyAndroid14MixerAttributesIfSupported(settings.bitPerfectMode == BitPerfectMode.ANDROID14_USB)
    }

    fun getPreferredUsbAudioDevice(): AudioDeviceInfo? {
        val audioManager = context.getSystemService(Context.AUDIO_SERVICE) as? AudioManager ?: return null
        val outputs = audioManager.getDevices(AudioManager.GET_DEVICES_OUTPUTS)
        return outputs.firstOrNull {
            it.type == AudioDeviceInfo.TYPE_USB_DEVICE || it.type == AudioDeviceInfo.TYPE_USB_HEADSET
        }
    }

    fun findConnectedUsbAudioHardware(): Pair<UsbDevice, Boolean>? {
        val usbManager = context.getSystemService(Context.USB_SERVICE) as? UsbManager ?: return null
        val devices = usbManager.deviceList?.values ?: return null
        val audioUsb = devices.firstOrNull { dev ->
            dev.deviceClass == UsbConstants.USB_CLASS_AUDIO ||
                (0 until dev.interfaceCount).any { idx ->
                    dev.getInterface(idx).interfaceClass == UsbConstants.USB_CLASS_AUDIO
                }
        } ?: return null
        return audioUsb to usbManager.hasPermission(audioUsb)
    }

    fun requestUsbDacPermission(onResult: (granted: Boolean, deviceName: String?, reason: String?) -> Unit) {
        val usbManager = context.getSystemService(Context.USB_SERVICE) as? UsbManager
        val found = findConnectedUsbAudioHardware()
        if (usbManager == null || found == null) {
            onResult(false, null, "No compatible USB DAC detected on this device.")
            return
        }
        val (device, alreadyGranted) = found
        val name = device.productName ?: "USB Audio DAC"
        if (alreadyGranted) {
            onResult(true, name, null)
            return
        }

        val action = "${context.packageName}.USB_DAC_PERMISSION"
        val receiver = object : BroadcastReceiver() {
            override fun onReceive(ctx: Context?, intent: Intent?) {
                if (intent?.action != action) return
                runCatching { context.unregisterReceiver(this) }
                val granted = intent.getBooleanExtra(UsbManager.EXTRA_PERMISSION_GRANTED, false)
                if (granted) {
                    onResult(true, name, null)
                } else {
                    onResult(false, name, "USB audio permission was declined.")
                }
            }
        }
        val flags = PendingIntent.FLAG_UPDATE_CURRENT or
            (if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) PendingIntent.FLAG_MUTABLE else 0)
        val pendingIntent = PendingIntent.getBroadcast(context, 0, Intent(action), flags)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            context.registerReceiver(receiver, IntentFilter(action), Context.RECEIVER_NOT_EXPORTED)
        } else {
            @Suppress("DEPRECATION")
            context.registerReceiver(receiver, IntentFilter(action))
        }
        usbManager.requestPermission(device, pendingIntent)
    }

    fun applyAndroid14MixerAttributesIfSupported(enable: Boolean): Boolean {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.UPSIDE_DOWN_CAKE) return false
        val audioManager = context.getSystemService(Context.AUDIO_SERVICE) as? AudioManager ?: return false
        val usbDev = getPreferredUsbAudioDevice() ?: return false
        val mediaAttr = AudioAttributes.Builder()
            .setUsage(AudioAttributes.USAGE_MEDIA)
            .setContentType(AudioAttributes.CONTENT_TYPE_MUSIC)
            .build()

        return runCatching {
            if (!enable) {
                audioManager.clearPreferredMixerAttributes(mediaAttr, usbDev)
                return@runCatching true
            }
            val supported = audioManager.getSupportedMixerAttributes(usbDev)
            val bitPerfectAttr = supported.firstOrNull { attr ->
                attr.mixerBehavior == AudioMixerAttributes.MIXER_BEHAVIOR_BIT_PERFECT
            } ?: return@runCatching false
            audioManager.setPreferredMixerAttributes(mediaAttr, usbDev, bitPerfectAttr)
            true
        }.getOrDefault(false)
    }

    fun getHardwareCapabilities(settings: AudioSettings): AudioHardwareCapabilities {
        val output = inspectCurrentOutput()
        val usbDevice = getPreferredUsbAudioDevice()
        val usbHardware = findConnectedUsbAudioHardware()
        val hasUsbDac = usbDevice != null || usbHardware != null
        val usbName = usbDevice?.productName?.toString()?.takeIf { it.isNotBlank() }
            ?: usbHardware?.first?.productName
            ?: if (hasUsbDac) "USB Audio DAC" else null

        val supportsAndroid14Usb = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE && usbDevice != null) {
            val am = context.getSystemService(Context.AUDIO_SERVICE) as? AudioManager
            runCatching {
                am?.getSupportedMixerAttributes(usbDevice)?.any {
                    it.mixerBehavior == AudioMixerAttributes.MIXER_BEHAVIOR_BIT_PERFECT
                } == true
            }.getOrDefault(false)
        } else {
            false
        }

        val android14Reason = when {
            Build.VERSION.SDK_INT < Build.VERSION_CODES.UPSIDE_DOWN_CAKE -> "Requires Android 14 or newer."
            usbDevice == null -> "Connect a compatible USB DAC."
            !supportsAndroid14Usb -> "This USB DAC or Android HAL does not report Android 14 bit-perfect mixer attributes."
            else -> null
        }

        val hasUsbDirect = usbHardware != null
        val usbDirectReason = if (!hasUsbDirect) {
            "Connect a USB-C / OTG audio DAC to enable direct USB audio."
        } else if (!usbHardware!!.second) {
            "Tap to grant Android USB audio permission."
        } else null

        val hasLowLatency = context.packageManager.hasSystemFeature(PackageManager.FEATURE_AUDIO_LOW_LATENCY)
        val supportsAaudioExclusive = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && hasLowLatency
        val aaudioReason = if (!supportsAaudioExclusive) {
            "Not supported by this device's audio HAL."
        } else null

        val eqPanelIntent = Intent(AudioEffect.ACTION_DISPLAY_AUDIO_EFFECT_CONTROL_PANEL).apply {
            putExtra(AudioEffect.EXTRA_AUDIO_SESSION, attachedSessionId)
            putExtra(AudioEffect.EXTRA_PACKAGE_NAME, context.packageName)
            putExtra(AudioEffect.EXTRA_CONTENT_TYPE, AudioEffect.CONTENT_TYPE_MUSIC)
        }
        val sysEqResolved = context.packageManager.resolveActivity(eqPanelIntent, 0) != null

        val sampleRate = output.supportedSampleRates.firstOrNull { it >= 44100 } ?: 48000

        val activeDevice = resolvePreferredOutputDevice()
        val deviceEncodings = activeDevice?.encodings?.toSet() ?: emptySet()
        val supportsHw24 = Build.VERSION.SDK_INT >= Build.VERSION_CODES.S &&
            deviceEncodings.contains(AudioFormat.ENCODING_PCM_24BIT_PACKED)
        val supportsHw32 = Build.VERSION.SDK_INT >= Build.VERSION_CODES.S &&
            deviceEncodings.contains(AudioFormat.ENCODING_PCM_32BIT)
        val supportsHwFloat = deviceEncodings.contains(AudioFormat.ENCODING_PCM_FLOAT)
        val hwCapabilitiesSummary = buildList {
            if (supportsHw32) add("32-bit")
            if (supportsHw24) add("24-bit")
            if (supportsHwFloat) add("Float")
            if (deviceEncodings.contains(AudioFormat.ENCODING_PCM_16BIT)) add("16-bit")
        }.joinToString("/").ifBlank { "OS mixer" }

        val activeDeckProcessor = activeDspProcessors.lastOrNull { it.isConfigured() } ?: dspProcessor
        val sinkLabel = activeDeckProcessor.getConfiguredSinkPrecisionLabel()
        val hardwarePrecisionLabel = "$hwCapabilitiesSummary HAL · $sinkLabel"

        val am = context.getSystemService(Context.AUDIO_SERVICE) as? AudioManager
        var nativeSpatialAvail = false
        var nativeSpatialEnabled = false
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S_V2 && am != null) {
            runCatching {
                val spatializer = am.spatializer
                nativeSpatialAvail =
                    spatializer.immersiveAudioLevel != Spatializer.SPATIALIZER_IMMERSIVE_LEVEL_NONE &&
                    spatializer.isAvailable
                nativeSpatialEnabled = nativeSpatialAvail && spatializer.isEnabled
            }
        }
        val spatialLabel = when {
            nativeSpatialEnabled -> "Android Spatializer + Mid/Side DSP"
            nativeSpatialAvail -> "Mid/Side DSP (Android Spatializer available)"
            else -> "Mid/Side stereo field expansion DSP"
        }

        return AudioHardwareCapabilities(
            platform = "android",
            engineName = if (settings.bitPerfectMode == BitPerfectMode.AAUDIO_EXCLUSIVE) "AAudio" else "AudioTrack",
            deviceName = output.deviceName,
            routeType = output.routeType,
            sampleRateHz = sampleRate,
            activePrecision = if (settings.outputPrecision == OutputPrecision.PCM_16) "pcm16" else "float32",
            supportsPcm16 = true,
            supportsFloat32 = true,
            hasUsbDac = hasUsbDac,
            usbDacName = usbName,
            usbDacPermissionGranted = usbHardware?.second ?: false,
            androidSdkInt = Build.VERSION.SDK_INT,
            supportsUsbDirectDriver = hasUsbDirect,
            usbDirectDriverReason = usbDirectReason,
            supportsAaudioExclusive = supportsAaudioExclusive,
            aaudioExclusiveReason = aaudioReason,
            supportsAndroid14UsbBitPerfect = supportsAndroid14Usb,
            android14UsbReason = android14Reason,
            systemEqualizerAvailable = sysEqResolved && attachedSessionId > 0,
            systemEqualizerReason = when {
                !sysEqResolved -> "No system equalizer app is installed on this Android device."
                attachedSessionId <= 0 -> "Play a track first to bind the active audio session."
                else -> null
            },
            audioSessionId = attachedSessionId,
            dspPrecision = "float32",
            hardwarePrecisionLabel = hardwarePrecisionLabel,
            nativeSpatialAudioAvailable = nativeSpatialAvail,
            nativeSpatialAudioEnabled = nativeSpatialEnabled,
            spatialAudioEngineLabel = spatialLabel,
        )
    }

    fun findAudioDeviceForRoute(routeId: String): AudioDeviceInfo? {
        val audioManager = context.getSystemService(Context.AUDIO_SERVICE) as? AudioManager ?: return null
        val targetType = routeId.substringBefore(":")
        val targetIndex = routeId.substringAfter(":", "").toIntOrNull()
        val routes = audioManager.getDevices(AudioManager.GET_DEVICES_OUTPUTS).filter {
            it.type == AudioDeviceInfo.TYPE_BUILTIN_SPEAKER ||
                it.type == AudioDeviceInfo.TYPE_WIRED_HEADPHONES ||
                it.type == AudioDeviceInfo.TYPE_WIRED_HEADSET ||
                it.type == AudioDeviceInfo.TYPE_BLUETOOTH_A2DP ||
                it.type == AudioDeviceInfo.TYPE_BLE_HEADSET ||
                it.type == AudioDeviceInfo.TYPE_USB_DEVICE ||
                it.type == AudioDeviceInfo.TYPE_USB_HEADSET
        }
        if (targetIndex != null && targetIndex in routes.indices) {
            return routes[targetIndex]
        }
        return routes.firstOrNull { dev ->
            when (targetType) {
                "usb-dac" -> dev.type == AudioDeviceInfo.TYPE_USB_DEVICE || dev.type == AudioDeviceInfo.TYPE_USB_HEADSET
                "bluetooth-earbuds", "bluetooth-headphones" -> dev.type == AudioDeviceInfo.TYPE_BLUETOOTH_A2DP || dev.type == AudioDeviceInfo.TYPE_BLE_HEADSET
                "wired-headphones" -> dev.type == AudioDeviceInfo.TYPE_WIRED_HEADPHONES || dev.type == AudioDeviceInfo.TYPE_WIRED_HEADSET
                "phone-speaker" -> dev.type == AudioDeviceInfo.TYPE_BUILTIN_SPEAKER
                else -> false
            }
        }
    }

    fun createSystemEqualizerIntent(): Intent? {
        if (attachedSessionId <= 0) return null
        val intent = Intent(AudioEffect.ACTION_DISPLAY_AUDIO_EFFECT_CONTROL_PANEL).apply {
            putExtra(AudioEffect.EXTRA_AUDIO_SESSION, attachedSessionId)
            putExtra(AudioEffect.EXTRA_PACKAGE_NAME, context.packageName)
            putExtra(AudioEffect.EXTRA_CONTENT_TYPE, AudioEffect.CONTENT_TYPE_MUSIC)
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        return if (context.packageManager.resolveActivity(intent, 0) != null) intent else null
    }

    private fun resolvePreferredOutputDevice(): AudioDeviceInfo? {
        val audioManager = context.getSystemService(Context.AUDIO_SERVICE) as? AudioManager
            ?: return null
        val outputs = audioManager.getDevices(AudioManager.GET_DEVICES_OUTPUTS)
        return outputs.firstOrNull {
            it.type == AudioDeviceInfo.TYPE_USB_DEVICE ||
                it.type == AudioDeviceInfo.TYPE_USB_HEADSET ||
                it.type == AudioDeviceInfo.TYPE_BLUETOOTH_A2DP ||
                it.type == AudioDeviceInfo.TYPE_BLE_HEADSET ||
                it.type == AudioDeviceInfo.TYPE_WIRED_HEADPHONES ||
                it.type == AudioDeviceInfo.TYPE_WIRED_HEADSET
        } ?: outputs.firstOrNull {
            it.type == AudioDeviceInfo.TYPE_BUILTIN_SPEAKER
        } ?: outputs.firstOrNull()
    }

    fun inspectCurrentOutput(): AudioOutputInfo {
        val preferred = resolvePreferredOutputDevice() ?: return AudioOutputInfo()

        val (label, routeType) = when (preferred.type) {
            AudioDeviceInfo.TYPE_USB_DEVICE, AudioDeviceInfo.TYPE_USB_HEADSET -> "USB DAC" to "usb-dac"
            AudioDeviceInfo.TYPE_BLUETOOTH_A2DP, AudioDeviceInfo.TYPE_BLE_HEADSET -> "Bluetooth Audio" to "bluetooth-earbuds"
            AudioDeviceInfo.TYPE_WIRED_HEADPHONES, AudioDeviceInfo.TYPE_WIRED_HEADSET -> "Wired Audio" to "wired-headphones"
            else -> "Phone Speaker" to "phone-speaker"
        }
        return AudioOutputInfo(
            deviceName = preferred.productName?.toString().orEmpty().ifBlank { label },
            deviceTypeLabel = label,
            routeType = routeType,
            isUsbDac = routeType == "usb-dac",
            supportedSampleRates = preferred.sampleRates.toList(),
        )
    }

    fun listAudioOutputRoutes(): List<AudioOutputInfo> {
        val audioManager = context.getSystemService(Context.AUDIO_SERVICE) as? AudioManager
            ?: return listOf(AudioOutputInfo())
        val active = inspectCurrentOutput()
        val outputs = audioManager.getDevices(AudioManager.GET_DEVICES_OUTPUTS)
        return outputs.filter {
            it.type == AudioDeviceInfo.TYPE_BUILTIN_SPEAKER ||
                it.type == AudioDeviceInfo.TYPE_WIRED_HEADPHONES ||
                it.type == AudioDeviceInfo.TYPE_WIRED_HEADSET ||
                it.type == AudioDeviceInfo.TYPE_BLUETOOTH_A2DP ||
                it.type == AudioDeviceInfo.TYPE_BLE_HEADSET ||
                it.type == AudioDeviceInfo.TYPE_USB_DEVICE ||
                it.type == AudioDeviceInfo.TYPE_USB_HEADSET
        }.map { dev ->
            val (label, routeType) = when (dev.type) {
                AudioDeviceInfo.TYPE_USB_DEVICE, AudioDeviceInfo.TYPE_USB_HEADSET -> "USB DAC" to "usb-dac"
                AudioDeviceInfo.TYPE_BLUETOOTH_A2DP, AudioDeviceInfo.TYPE_BLE_HEADSET -> "Bluetooth" to "bluetooth-earbuds"
                AudioDeviceInfo.TYPE_WIRED_HEADPHONES, AudioDeviceInfo.TYPE_WIRED_HEADSET -> "Wired Headphones" to "wired-headphones"
                else -> "Phone Speaker" to "phone-speaker"
            }
            val name = dev.productName?.toString().orEmpty().ifBlank { label }
            AudioOutputInfo(
                deviceName = name,
                deviceTypeLabel = label,
                routeType = routeType,
                isUsbDac = routeType == "usb-dac",
                supportedSampleRates = dev.sampleRates.toList(),
            )
        }.distinctBy { "${it.routeType}:${it.deviceName}" }.ifEmpty { listOf(active) }
    }

    fun release() {
        runCatching { equalizer?.release() }
        runCatching { bassBoost?.release() }
        runCatching { loudnessEnhancer?.release() }
        equalizer = null
        bassBoost = null
        loudnessEnhancer = null
        attachedSessionId = 0
    }
}
