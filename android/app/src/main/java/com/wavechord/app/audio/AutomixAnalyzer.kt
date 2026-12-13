package com.wavechord.app.audio

import android.content.Context
import android.media.MediaCodec
import android.media.MediaExtractor
import android.media.MediaFormat
import com.wavechord.shared.core.AutomixPerformanceMode
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.asCoroutineDispatcher
import kotlinx.coroutines.withContext
import java.nio.ByteOrder
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.ExecutorService
import java.util.concurrent.Executors
import javax.inject.Inject
import javax.inject.Singleton
import kotlin.math.abs
import kotlin.math.log10
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt
import kotlin.math.sqrt

data class NativeSilenceSegment(
    val startSec: Double,
    val endSec: Double,
    val durationSec: Double,
)

data class NativeAutomixTrackAnalysis(
    val durationSec: Double,
    val integratedLufs: Double,
    val peakLinear: Double,
    val bpm: Double,
    val beatConfidence: Double,
    val beatIntervalSec: Double,
    val firstBeatSec: Double,
    val introEndSec: Double,
    val outroStartSec: Double,
    val outroFadeDurationSec: Double,
    val silentSegments: List<NativeSilenceSegment>,
)

@Singleton
class AutomixAnalyzer @Inject constructor() {

    private val cache = ConcurrentHashMap<String, NativeAutomixTrackAnalysis>()
    private var currentMode: AutomixPerformanceMode = AutomixPerformanceMode.BALANCED
    private var executor: ExecutorService = Executors.newFixedThreadPool(currentMode.threadCount)
    private var dispatcher = executor.asCoroutineDispatcher()

    @Synchronized
    fun setPerformanceMode(mode: AutomixPerformanceMode) {
        if (mode == currentMode) return
        currentMode = mode
        executor.shutdown()
        executor = Executors.newFixedThreadPool(mode.threadCount.coerceIn(1, 4))
        dispatcher = executor.asCoroutineDispatcher()
    }

    fun getCached(trackId: String): NativeAutomixTrackAnalysis? = cache[trackId]

    suspend fun analyzeTrack(
        context: Context,
        trackId: String,
        streamUrl: String,
        mode: AutomixPerformanceMode,
    ): NativeAutomixTrackAnalysis? = withContext(dispatcher) {
        setPerformanceMode(mode)
        cache[trackId]?.let { return@withContext it }

        val result = runCatching {
            decodeAndAnalyze(context, streamUrl)
        }.getOrNull()

        if (result != null) {
            cache[trackId] = result
        }
        result
    }

    private fun decodeAndAnalyze(context: Context, sourceUri: String): NativeAutomixTrackAnalysis? {
        val extractor = MediaExtractor()
        try {
            if (sourceUri.startsWith("content://")) {
                extractor.setDataSource(context, android.net.Uri.parse(sourceUri), null)
            } else {
                extractor.setDataSource(sourceUri)
            }

            var audioTrackIdx = -1
            var format: MediaFormat? = null
            for (i in 0 until extractor.trackCount) {
                val tf = extractor.getTrackFormat(i)
                val mime = tf.getString(MediaFormat.KEY_MIME) ?: continue
                if (mime.startsWith("audio/")) {
                    audioTrackIdx = i
                    format = tf
                    break
                }
            }
            if (audioTrackIdx < 0 || format == null) return null

            extractor.selectTrack(audioTrackIdx)
            val mime = format.getString(MediaFormat.KEY_MIME) ?: return null
            val durationUs = if (format.containsKey(MediaFormat.KEY_DURATION)) format.getLong(MediaFormat.KEY_DURATION) else 0L
            val declaredDurationSec = durationUs / 1_000_000.0
            val sampleRate = if (format.containsKey(MediaFormat.KEY_SAMPLE_RATE)) format.getInteger(MediaFormat.KEY_SAMPLE_RATE) else 44100
            val channelCount = if (format.containsKey(MediaFormat.KEY_CHANNEL_COUNT)) format.getInteger(MediaFormat.KEY_CHANNEL_COUNT) else 2

            val codec = MediaCodec.createDecoderByType(mime)
            codec.configure(format, null, null, 0)
            codec.start()

            val bufferInfo = MediaCodec.BufferInfo()
            var sawInputEos = false
            var sawOutputEos = false
            val frameStepSamples = max(64, (sampleRate * 0.01).roundToInt())
            var accSq = 0.0
            var lpState = 0.0
            var lowSq = 0.0
            var highSq = 0.0
            var sampleInFrame = 0
            var peakLinear = 0.0
            val frameRmsList = ArrayList<Float>(16384)
            val onsetFluxList = ArrayList<Float>(16384)
            var prevLowE = 0.0
            var prevHighE = 0.0
            var totalFramesDecoded = 0L

            // Cap decode analysis to ~120s max PCM to stay memory/battery friendly
            val maxSamplesPerChannel = sampleRate * 120L

            try {
                while (!sawOutputEos && totalFramesDecoded < maxSamplesPerChannel) {
                    if (!sawInputEos) {
                        val inIdx = codec.dequeueInputBuffer(10_000)
                        if (inIdx >= 0) {
                            val inBuf = codec.getInputBuffer(inIdx)
                            if (inBuf != null) {
                                val size = extractor.readSampleData(inBuf, 0)
                                if (size < 0) {
                                    codec.queueInputBuffer(inIdx, 0, 0, 0L, MediaCodec.BUFFER_FLAG_END_OF_STREAM)
                                    sawInputEos = true
                                } else {
                                    codec.queueInputBuffer(inIdx, 0, size, extractor.sampleTime, 0)
                                    extractor.advance()
                                }
                            }
                        }
                    }

                    val outIdx = codec.dequeueOutputBuffer(bufferInfo, 10_000)
                    if (outIdx >= 0) {
                        val outBuf = codec.getOutputBuffer(outIdx)
                        if (outBuf != null && bufferInfo.size > 0) {
                            outBuf.position(bufferInfo.offset)
                            outBuf.limit(bufferInfo.offset + bufferInfo.size)
                            val shortBuf = outBuf.order(ByteOrder.LITTLE_ENDIAN).asShortBuffer()
                            val totalShorts = shortBuf.remaining()
                            val step = max(1, channelCount)
                            var idx = 0
                            while (idx + step - 1 < totalShorts) {
                                var mono = 0.0
                                for (c in 0 until step) {
                                    mono += shortBuf.get(idx + c) / 32768.0
                                }
                                mono /= step
                                val a = abs(mono)
                                if (a > peakLinear) peakLinear = a
                                lpState += 0.08 * (mono - lpState)
                                val hp = mono - lpState
                                accSq += mono * mono
                                lowSq += lpState * lpState
                                highSq += hp * hp
                                sampleInFrame++
                                totalFramesDecoded++

                                if (sampleInFrame >= frameStepSamples) {
                                    val rms = sqrt(accSq / sampleInFrame)
                                    val lowE = sqrt(lowSq / sampleInFrame)
                                    val highE = sqrt(highSq / sampleInFrame)
                                    val flux = max(0.0, lowE - prevLowE) * 0.44 + max(0.0, highE - prevHighE) * 0.46
                                    frameRmsList.add(rms.toFloat())
                                    onsetFluxList.add(flux.toFloat())
                                    prevLowE = lowE
                                    prevHighE = highE
                                    accSq = 0.0; lowSq = 0.0; highSq = 0.0; sampleInFrame = 0
                                }
                                idx += step
                            }
                        }
                        codec.releaseOutputBuffer(outIdx, false)
                        if ((bufferInfo.flags and MediaCodec.BUFFER_FLAG_END_OF_STREAM) != 0) {
                            sawOutputEos = true
                        }
                    } else if (outIdx == MediaCodec.INFO_TRY_AGAIN_LATER && sawInputEos) {
                        break
                    }
                }
            } finally {
                runCatching { codec.stop() }
                runCatching { codec.release() }
            }

            if (frameRmsList.isEmpty()) return null
            val decodedDurationSec = totalFramesDecoded.toDouble() / sampleRate.toDouble()
            val durationSec = max(declaredDurationSec, decodedDurationSec)
            val frameRate = sampleRate.toDouble() / frameStepSamples.toDouble()

            // Integrated loudness approximation
            val blockFrames = max(4, (0.4 * frameRate).roundToInt())
            val powers = ArrayList<Double>()
            for (start in frameRmsList.indices step max(1, blockFrames / 4)) {
                val end = min(frameRmsList.size, start + blockFrames)
                if (end - start < 2) break
                var sumP = 0.0
                for (i in start until end) {
                    val v = frameRmsList[i].toDouble()
                    sumP += v * v
                }
                val meanP = sumP / (end - start)
                val lufs = if (meanP > 1e-12) -0.691 + 10.0 * log10(meanP) else -120.0
                if (lufs > -70.0) powers.add(meanP)
            }
            val integratedLufs = if (powers.isEmpty()) -70.0 else {
                val meanAll = powers.average()
                val rel = -0.691 + 10.0 * log10(max(meanAll, 1e-12)) - 10.0
                val gated = powers.filter { -0.691 + 10.0 * log10(max(it, 1e-12)) >= rel }
                val finalP = (if (gated.isNotEmpty()) gated else powers).average()
                (-0.691 + 10.0 * log10(max(finalP, 1e-12))).coerceIn(-70.0, 0.0)
            }

            // BPM autocorrelation
            val minLag = max(4, ((60.0 / 185.0) * frameRate).toInt())
            val maxLag = min(onsetFluxList.size / 2, ((60.0 / 65.0) * frameRate).toInt().coerceAtLeast(minLag + 1))
            var bestLag = ((60.0 / 120.0) * frameRate).roundToInt().coerceAtLeast(minLag)
            var bestScore = 0.0
            var scoreSum = 0.0
            var lags = 0
            for (lag in minLag..maxLag) {
                var corr = 0.0
                for (i in 0 until (onsetFluxList.size - lag)) {
                    corr += onsetFluxList[i] * onsetFluxList[i + lag]
                }
                scoreSum += corr
                lags++
                if (corr > bestScore) {
                    bestScore = corr
                    bestLag = lag
                }
            }
            val avgCorr = if (lags > 0) scoreSum / lags else 0.0
            val confidence = if (avgCorr > 0 && bestScore > 0) ((bestScore / avgCorr - 1.0) / 2.2).coerceIn(0.0, 1.0) else 0.0
            var bpm = (60.0 * frameRate) / bestLag
            while (bpm < 65.0) bpm *= 2.0
            while (bpm > 185.0) bpm /= 2.0
            val beatIntervalSec = 60.0 / bpm

            val peakRms = frameRmsList.maxOrNull()?.toDouble() ?: 0.0
            val threshold = peakRms * 0.24
            var introFrame = 0
            for (i in 0 until min(frameRmsList.size, (20 * frameRate).roundToInt())) {
                if (frameRmsList[i] >= threshold) {
                    introFrame = i
                    break
                }
            }

            val outroStartSec = max(durationSec * 0.5, durationSec - 5.0)

            // Silent segment intervals (-46 dBFS for >= 0.25s)
            val silenceThresh = 0.005011872 // 10^(-46/20)
            val silences = mutableListOf<NativeSilenceSegment>()
            var silentStartFrame = -1
            for (i in frameRmsList.indices) {
                val silent = frameRmsList[i] < silenceThresh
                if (silent && silentStartFrame < 0) {
                    silentStartFrame = i
                } else if (!silent && silentStartFrame >= 0) {
                    val sSec = silentStartFrame / frameRate
                    val eSec = i / frameRate
                    if (eSec - sSec >= 0.25) {
                        silences.add(NativeSilenceSegment(sSec, eSec, eSec - sSec))
                    }
                    silentStartFrame = -1
                }
            }

            return NativeAutomixTrackAnalysis(
                durationSec = durationSec,
                integratedLufs = integratedLufs,
                peakLinear = peakLinear,
                bpm = bpm,
                beatConfidence = confidence,
                beatIntervalSec = beatIntervalSec,
                firstBeatSec = 0.0,
                introEndSec = introFrame / frameRate,
                outroStartSec = outroStartSec,
                outroFadeDurationSec = (durationSec - outroStartSec).coerceIn(3.0, 8.0),
                silentSegments = silences,
            )
        } finally {
            runCatching { extractor.release() }
        }
    }
}
