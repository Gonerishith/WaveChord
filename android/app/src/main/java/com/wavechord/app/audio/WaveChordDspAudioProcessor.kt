package com.wavechord.app.audio

import androidx.media3.common.C
import androidx.media3.common.audio.AudioProcessor
import androidx.media3.common.audio.AudioProcessor.AudioFormat
import androidx.media3.common.audio.BaseAudioProcessor
import androidx.media3.common.util.UnstableApi
import com.wavechord.shared.core.AudioSettings
import com.wavechord.shared.core.BitPerfectMode
import com.wavechord.shared.core.DynamicToneSpread
import com.wavechord.shared.core.EqMode
import java.nio.ByteBuffer
import kotlin.math.PI
import kotlin.math.cos
import kotlin.math.max
import kotlin.math.min
import kotlin.math.pow
import kotlin.math.sin
import kotlin.math.sqrt
import kotlin.math.tanh

/**
 * Custom real-time Media3 ExoPlayer AudioProcessor implementing WaveChord's DSP chain
 * for both PCM 16-bit and PCM Float 32-bit stereo streams:
 *
 *  1. True Bit-Perfect bypass when bitPerfectMode != OFF
 *  2. Automatic headroom preamp compensation when boosts are active
 *  3. 7-band RBJ biquad parametric EQ (60 Hz, 150 Hz, 400 Hz, 1 kHz, 2.5 kHz, 6 kHz, 14 kHz)
 *  4. 3-band Dynamic 2D Tone sculpting (Warmth/Brightness tilt + Midrange + Broad/Focused Q)
 *  5. Bass boost shelf (95 Hz)
 *  6. Non-clipping Stereo L/R Balance (attenuates opposite channel)
 *  7. Mid/Side Spatial Audio stereo widening
 *  8. BS.1770 / EBU R128 Loudness normalization with speaker bypass
 *  9. Smooth tanh soft-limiter preventing digital clipping
 */
@UnstableApi
class WaveChordDspAudioProcessor : BaseAudioProcessor() {

    private class BiquadFilter {
        var b0 = 1.0
        var b1 = 0.0
        var b2 = 0.0
        var a1 = 0.0
        var a2 = 0.0

        var x1L = 0.0
        var x2L = 0.0
        var y1L = 0.0
        var y2L = 0.0
        var x1R = 0.0
        var x2R = 0.0
        var y1R = 0.0
        var y2R = 0.0

        fun resetState() {
            x1L = 0.0; x2L = 0.0; y1L = 0.0; y2L = 0.0
            x1R = 0.0; x2R = 0.0; y1R = 0.0; y2R = 0.0
        }

        fun setIdentity() {
            b0 = 1.0; b1 = 0.0; b2 = 0.0; a1 = 0.0; a2 = 0.0
        }

        fun configurePeaking(freqHz: Double, q: Double, gainDb: Double, sampleRate: Double) {
            if (kotlin.math.abs(gainDb) < 0.05 || sampleRate <= 0.0) {
                setIdentity()
                return
            }
            val a = 10.0.pow(gainDb / 40.0)
            val w0 = 2.0 * PI * (freqHz.coerceIn(20.0, sampleRate * 0.45) / sampleRate)
            val cosW0 = cos(w0)
            val alpha = sin(w0) / (2.0 * max(0.2, q))
            val a0 = 1.0 + alpha / a
            b0 = (1.0 + alpha * a) / a0
            b1 = (-2.0 * cosW0) / a0
            b2 = (1.0 - alpha * a) / a0
            a1 = (-2.0 * cosW0) / a0
            a2 = (1.0 - alpha / a) / a0
        }

        fun configureLowShelf(freqHz: Double, q: Double, gainDb: Double, sampleRate: Double) {
            if (kotlin.math.abs(gainDb) < 0.05 || sampleRate <= 0.0) {
                setIdentity()
                return
            }
            val a = 10.0.pow(gainDb / 40.0)
            val w0 = 2.0 * PI * (freqHz.coerceIn(20.0, sampleRate * 0.45) / sampleRate)
            val cosW0 = cos(w0)
            val sinW0 = sin(w0)
            val alpha = sinW0 / (2.0 * max(0.3, q))
            val twoSqrtAAlpha = 2.0 * sqrt(a) * alpha
            val a0 = (a + 1.0) + (a - 1.0) * cosW0 + twoSqrtAAlpha
            b0 = (a * ((a + 1.0) - (a - 1.0) * cosW0 + twoSqrtAAlpha)) / a0
            b1 = (2.0 * a * ((a - 1.0) - (a + 1.0) * cosW0)) / a0
            b2 = (a * ((a + 1.0) - (a - 1.0) * cosW0 - twoSqrtAAlpha)) / a0
            a1 = (-2.0 * ((a - 1.0) + (a + 1.0) * cosW0)) / a0
            a2 = ((a + 1.0) + (a - 1.0) * cosW0 - twoSqrtAAlpha) / a0
        }

        fun configureHighShelf(freqHz: Double, q: Double, gainDb: Double, sampleRate: Double) {
            if (kotlin.math.abs(gainDb) < 0.05 || sampleRate <= 0.0) {
                setIdentity()
                return
            }
            val a = 10.0.pow(gainDb / 40.0)
            val w0 = 2.0 * PI * (freqHz.coerceIn(20.0, sampleRate * 0.45) / sampleRate)
            val cosW0 = cos(w0)
            val sinW0 = sin(w0)
            val alpha = sinW0 / (2.0 * max(0.3, q))
            val twoSqrtAAlpha = 2.0 * sqrt(a) * alpha
            val a0 = (a + 1.0) - (a - 1.0) * cosW0 + twoSqrtAAlpha
            b0 = (a * ((a + 1.0) + (a - 1.0) * cosW0 + twoSqrtAAlpha)) / a0
            b1 = (-2.0 * a * ((a - 1.0) + (a + 1.0) * cosW0)) / a0
            b2 = (a * ((a + 1.0) + (a - 1.0) * cosW0 - twoSqrtAAlpha)) / a0
            a1 = (2.0 * ((a - 1.0) - (a + 1.0) * cosW0)) / a0
            a2 = ((a + 1.0) - (a - 1.0) * cosW0 - twoSqrtAAlpha) / a0
        }

        fun processLeft(x: Double): Double {
            val y = b0 * x + b1 * x1L + b2 * x2L - a1 * y1L - a2 * y2L
            x2L = x1L; x1L = x
            y2L = y1L; y1L = y
            return y
        }

        fun processRight(x: Double): Double {
            val y = b0 * x + b1 * x1R + b2 * x2R - a1 * y1R - a2 * y2R
            x2R = x1R; x1R = x
            y2R = y1R; y1R = y
            return y
        }
    }

    private val lock = Any()
    private val eqFreqsHz = doubleArrayOf(60.0, 150.0, 400.0, 1000.0, 2500.0, 6000.0, 14000.0)
    private val eqBands = Array(7) { BiquadFilter() }
    private val dynLow = BiquadFilter()
    private val dynMid = BiquadFilter()
    private val dynHigh = BiquadFilter()
    private val bassShelf = BiquadFilter()

    @Volatile private var currentSettings = AudioSettings()
    @Volatile private var activeOnPhoneSpeaker = true
    @Volatile private var bitPerfectBypass = false
    @Volatile private var eqActive = false
    @Volatile private var preampLinear = 1.0
    @Volatile private var leftBalGain = 1.0
    @Volatile private var rightBalGain = 1.0
    @Volatile private var spatialActive = false
    @Volatile private var loudnessLinear = 1.0
    private var configuredSampleRate = 48000.0
    @Volatile private var configuredEncoding: Int = C.ENCODING_INVALID
    @Volatile private var isAudioConfigured: Boolean = false

    fun isConfigured(): Boolean = isAudioConfigured

    fun getConfiguredEncoding(): Int = configuredEncoding

    fun getConfiguredSinkPrecisionLabel(): String {
        if (!isAudioConfigured) return "Pending audio stream"
        return when (configuredEncoding) {
            C.ENCODING_PCM_FLOAT -> "PCM 32-bit float sink"
            C.ENCODING_PCM_16BIT -> "PCM 16-bit sink"
            else -> "PCM sink"
        }
    }

    fun updateSettings(settings: AudioSettings, isPhoneSpeaker: Boolean) {
        synchronized(lock) {
            currentSettings = settings
            activeOnPhoneSpeaker = isPhoneSpeaker
            recomputeCoefficients()
        }
    }

    private fun recomputeCoefficients() {
        val s = currentSettings
        bitPerfectBypass = s.bitPerfectMode != BitPerfectMode.OFF
        if (bitPerfectBypass) {
            eqActive = false
            preampLinear = 1.0
            leftBalGain = 1.0
            rightBalGain = 1.0
            spatialActive = false
            loudnessLinear = 1.0
            return
        }

        val sr = configuredSampleRate.coerceAtLeast(8000.0)
        eqActive = s.eqEnabled

        val isDynamic = eqActive && s.eqMode == EqMode.DYNAMIC
        val isManual = eqActive && s.eqMode != EqMode.DYNAMIC

        val bandsDb = s.normalized7BandLevelsMb().map { (it / 100.0).coerceIn(-12.0, 12.0) }
        for (i in 0 until 7) {
            val gDb = if (isManual) bandsDb[i] else 0.0
            when (i) {
                0 -> eqBands[i].configureLowShelf(eqFreqsHz[i], 0.707, gDb, sr)
                6 -> eqBands[i].configureHighShelf(eqFreqsHz[i], 0.707, gDb, sr)
                else -> eqBands[i].configurePeaking(eqFreqsHz[i], 1.2, gDb, sr)
            }
        }

        val warmth = s.dynamicToneWarmth.coerceIn(-10f, 10f).toDouble()
        val mid = s.dynamicToneMidrange.coerceIn(-10f, 10f).toDouble()
        val broad = s.dynamicToneSpread != DynamicToneSpread.FOCUSED
        val tilt = (warmth / 10.0) * (if (broad) 7.5 else 9.0)
        val dynLowDb = if (isDynamic) -tilt * 0.85 else 0.0
        val dynMidDb = if (isDynamic) (mid / 10.0) * (if (broad) 7.0 else 9.5) else 0.0
        val dynHighDb = if (isDynamic) tilt * 0.9 else 0.0

        dynLow.configureLowShelf(if (broad) 210.0 else 140.0, if (broad) 0.55 else 0.95, dynLowDb, sr)
        dynMid.configurePeaking(950.0, if (broad) 0.55 else 1.55, dynMidDb, sr)
        dynHigh.configureHighShelf(if (broad) 4200.0 else 5800.0, if (broad) 0.55 else 0.95, dynHighDb, sr)

        val bassDb = if (eqActive) (s.bassBoostStrength.coerceIn(0, 1000) / 1000.0) * 12.0 else 0.0
        bassShelf.configureLowShelf(95.0, 0.75, bassDb, sr)

        val maxPositive = when {
            isManual -> max(0.0, bandsDb.maxOrNull() ?: 0.0) + bassDb
            isDynamic -> max(0.0, maxOf(dynLowDb, dynMidDb, dynHighDb, 0.0)) + bassDb
            else -> 0.0
        }
        val preampDb = if (maxPositive > 0.5) -min(12.0, maxPositive * 0.65) else 0.0
        preampLinear = 10.0.pow(preampDb / 20.0)

        val bal = if (eqActive) s.stereoBalance.coerceIn(-1f, 1f).toDouble() else 0.0
        leftBalGain = if (bal > 0.005) max(0.0, 1.0 - bal) else 1.0
        rightBalGain = if (bal < -0.005) max(0.0, 1.0 + bal) else 1.0

        spatialActive = s.spatialAudioEnabled

        val normEnabled = s.loudnessNormalization && !(s.disableNormalizationOnSpeaker && activeOnPhoneSpeaker)
        val gainDb = if (normEnabled) s.trackLoudnessDb.coerceIn(-12f, 8f).toDouble() else 0.0
        loudnessLinear = 10.0.pow(gainDb / 20.0)
    }

    override fun onConfigure(inputAudioFormat: AudioFormat): AudioFormat {
        val supportedEncoding = inputAudioFormat.encoding == C.ENCODING_PCM_16BIT ||
            inputAudioFormat.encoding == C.ENCODING_PCM_FLOAT
        if (!supportedEncoding || inputAudioFormat.channelCount != 2) {
            return AudioFormat.NOT_SET
        }
        configuredSampleRate = inputAudioFormat.sampleRate.toDouble()
        configuredEncoding = inputAudioFormat.encoding
        isAudioConfigured = true
        synchronized(lock) {
            recomputeCoefficients()
        }
        return inputAudioFormat
    }

    override fun onFlush() {
        synchronized(lock) {
            eqBands.forEach { it.resetState() }
            dynLow.resetState()
            dynMid.resetState()
            dynHigh.resetState()
            bassShelf.resetState()
        }
    }

    override fun onReset() {
        onFlush()
    }

    private fun softLimit(x: Double): Double {
        if (kotlin.math.abs(x) <= 0.85) return x
        return tanh(x) * 0.985
    }

    override fun queueInput(inputBuffer: ByteBuffer) {
        val remaining = inputBuffer.remaining()
        if (remaining == 0) return

        val outputBuffer = replaceOutputBuffer(remaining)

        synchronized(lock) {
            if (bitPerfectBypass) {
                outputBuffer.put(inputBuffer)
                outputBuffer.flip()
                return
            }

            val isFloat = inputAudioFormat.encoding == C.ENCODING_PCM_FLOAT
            val bytesPerFrame = if (isFloat) 8 else 4
            val frameCount = remaining / bytesPerFrame

            for (i in 0 until frameCount) {
                var l: Double
                var r: Double
                if (isFloat) {
                    l = inputBuffer.getFloat().toDouble()
                    r = inputBuffer.getFloat().toDouble()
                } else {
                    l = inputBuffer.getShort() / 32768.0
                    r = inputBuffer.getShort() / 32768.0
                }

                if (eqActive) {
                    l *= preampLinear
                    r *= preampLinear
                    for (b in 0 until 7) {
                        l = eqBands[b].processLeft(l)
                        r = eqBands[b].processRight(r)
                    }
                    l = dynLow.processLeft(l); r = dynLow.processRight(r)
                    l = dynMid.processLeft(l); r = dynMid.processRight(r)
                    l = dynHigh.processLeft(l); r = dynHigh.processRight(r)
                    l = bassShelf.processLeft(l); r = bassShelf.processRight(r)
                    l *= leftBalGain
                    r *= rightBalGain
                }

                if (spatialActive) {
                    val mid = 0.5 * (l + r)
                    val side = 0.5 * (l - r) * 1.32
                    l = mid + side
                    r = mid - side
                }

                l = softLimit(l * loudnessLinear)
                r = softLimit(r * loudnessLinear)

                if (isFloat) {
                    outputBuffer.putFloat(l.toFloat())
                    outputBuffer.putFloat(r.toFloat())
                } else {
                    val sL = (l * 32767.0).toInt().coerceIn(-32768, 32767).toShort()
                    val sR = (r * 32767.0).toInt().coerceIn(-32768, 32767).toShort()
                    outputBuffer.putShort(sL)
                    outputBuffer.putShort(sR)
                }
            }

            // Copy any trailing partial bytes if present
            while (inputBuffer.hasRemaining()) {
                outputBuffer.put(inputBuffer.get())
            }
        }

        outputBuffer.flip()
    }
}
