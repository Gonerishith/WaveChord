package com.wavechord.app.audio

import android.content.Context
import android.media.AudioDeviceInfo
import android.media.AudioManager
import android.media.audiofx.BassBoost
import android.media.audiofx.Equalizer
import android.media.audiofx.LoudnessEnhancer
import com.wavechord.shared.core.AudioSettings
import dagger.hilt.android.qualifiers.ApplicationContext
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import javax.inject.Inject
import javax.inject.Singleton

data class AudioOutputInfo(
    val deviceName: String = "Device Speaker",
    val deviceTypeLabel: String = "Built-in",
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

    private val _bands = MutableStateFlow<List<EqualizerBandSpec>>(emptyList())
    val bands: StateFlow<List<EqualizerBandSpec>> = _bands.asStateFlow()

    private val _levelRangeMb = MutableStateFlow(-1500 to 1500)
    val levelRangeMb: StateFlow<Pair<Int, Int>> = _levelRangeMb.asStateFlow()

    private val _outputInfo = MutableStateFlow(inspectCurrentOutput())
    val outputInfo: StateFlow<AudioOutputInfo> = _outputInfo.asStateFlow()

    fun attachToAudioSession(audioSessionId: Int, settings: AudioSettings) {
        if (audioSessionId <= 0 || audioSessionId == attachedSessionId) return
        release()
        attachedSessionId = audioSessionId

        runCatching {
            val eq = Equalizer(0, audioSessionId)
            val range = eq.bandLevelRange
            _levelRangeMb.value = range[0].toInt() to range[1].toInt()
            val numBands = eq.numberOfBands.toInt()
            val specs = (0 until numBands).map { idx ->
                val targetMb = settings.eqBandLevelsMb.getOrElse(idx) { 0 }
                    .coerceIn(range[0].toInt(), range[1].toInt())
                eq.setBandLevel(idx.toShort(), targetMb.toShort())
                EqualizerBandSpec(
                    index = idx,
                    centerFreqHz = eq.getCenterFreq(idx.toShort()) / 1000,
                    levelMb = eq.getBandLevel(idx.toShort()).toInt(),
                )
            }
            eq.enabled = settings.eqEnabled
            equalizer = eq
            _bands.value = specs
        }

        runCatching {
            val bb = BassBoost(0, audioSessionId)
            if (bb.strengthSupported) {
                bb.setStrength(settings.bassBoostStrength.coerceIn(0, 1000).toShort())
            }
            bb.enabled = settings.eqEnabled && settings.bassBoostStrength > 0
            bassBoost = bb
        }

        runCatching {
            val le = LoudnessEnhancer(audioSessionId)
            le.setTargetGain(settings.loudnessGainMb.coerceIn(0, 1000))
            le.enabled = settings.loudnessGainMb > 0
            loudnessEnhancer = le
        }

        _outputInfo.value = inspectCurrentOutput()
    }

    fun applySettings(settings: AudioSettings) {
        equalizer?.let { eq ->
            runCatching {
                eq.enabled = settings.eqEnabled
                val range = eq.bandLevelRange
                val count = eq.numberOfBands.toInt()
                val updated = (0 until count).map { idx ->
                    val clamped = settings.eqBandLevelsMb.getOrElse(idx) { 0 }
                        .coerceIn(range[0].toInt(), range[1].toInt())
                    eq.setBandLevel(idx.toShort(), clamped.toShort())
                    EqualizerBandSpec(
                        index = idx,
                        centerFreqHz = eq.getCenterFreq(idx.toShort()) / 1000,
                        levelMb = clamped,
                    )
                }
                _bands.value = updated
            }
        }

        bassBoost?.let { bb ->
            runCatching {
                if (bb.strengthSupported) {
                    bb.setStrength(settings.bassBoostStrength.coerceIn(0, 1000).toShort())
                }
                bb.enabled = settings.eqEnabled && settings.bassBoostStrength > 0
            }
        }

        loudnessEnhancer?.let { le ->
            runCatching {
                le.setTargetGain(settings.loudnessGainMb.coerceIn(0, 1000))
                le.enabled = settings.loudnessGainMb > 0
            }
        }
    }

    fun inspectCurrentOutput(): AudioOutputInfo {
        val audioManager = context.getSystemService(Context.AUDIO_SERVICE) as? AudioManager
            ?: return AudioOutputInfo()
        val outputs = audioManager.getDevices(AudioManager.GET_DEVICES_OUTPUTS)
        val preferred = outputs.firstOrNull {
            it.type == AudioDeviceInfo.TYPE_USB_DEVICE ||
                it.type == AudioDeviceInfo.TYPE_USB_HEADSET ||
                it.type == AudioDeviceInfo.TYPE_BLUETOOTH_A2DP ||
                it.type == AudioDeviceInfo.TYPE_WIRED_HEADPHONES ||
                it.type == AudioDeviceInfo.TYPE_WIRED_HEADSET
        } ?: outputs.firstOrNull() ?: return AudioOutputInfo()

        val label = when (preferred.type) {
            AudioDeviceInfo.TYPE_USB_DEVICE, AudioDeviceInfo.TYPE_USB_HEADSET -> "USB Audio / DAC"
            AudioDeviceInfo.TYPE_BLUETOOTH_A2DP -> "Bluetooth A2DP"
            AudioDeviceInfo.TYPE_WIRED_HEADPHONES, AudioDeviceInfo.TYPE_WIRED_HEADSET -> "Wired Audio"
            else -> "Device Speaker"
        }
        return AudioOutputInfo(
            deviceName = preferred.productName?.toString().orEmpty().ifBlank { label },
            deviceTypeLabel = label,
            isUsbDac = preferred.type == AudioDeviceInfo.TYPE_USB_DEVICE ||
                preferred.type == AudioDeviceInfo.TYPE_USB_HEADSET,
            supportedSampleRates = preferred.sampleRates.toList(),
        )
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
