package com.wavechord.app.audio

import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch

/**
 * Coordinates smooth volume ramping for transitions (0–12s) and sleep timer / stop-after-track.
 */
class CrossfadeManager(private val scope: CoroutineScope) {
    private var fadeJob: Job? = null
    private var sleepJob: Job? = null

    private val _sleepTimerRemainingSec = MutableStateFlow<Int?>(null)
    val sleepTimerRemainingSec: StateFlow<Int?> = _sleepTimerRemainingSec.asStateFlow()

    private val _stopAfterCurrentTrack = MutableStateFlow(false)
    val stopAfterCurrentTrack: StateFlow<Boolean> = _stopAfterCurrentTrack.asStateFlow()

    fun fadeVolume(
        from: Float,
        to: Float,
        durationMs: Long,
        onVolume: (Float) -> Unit,
        onComplete: () -> Unit = {},
    ) {
        fadeJob?.cancel()
        if (durationMs <= 50L) {
            onVolume(to)
            onComplete()
            return
        }
        fadeJob = scope.launch {
            val steps = 24
            val stepMs = (durationMs / steps).coerceAtLeast(16L)
            for (i in 1..steps) {
                val fraction = i / steps.toFloat()
                onVolume(from + (to - from) * fraction)
                delay(stepMs)
            }
            onVolume(to)
            onComplete()
        }
    }

    fun startSleepTimer(minutes: Int, onExpired: () -> Unit) {
        sleepJob?.cancel()
        if (minutes <= 0) {
            _sleepTimerRemainingSec.value = null
            return
        }
        _sleepTimerRemainingSec.value = minutes * 60
        sleepJob = scope.launch {
            while ((_sleepTimerRemainingSec.value ?: 0) > 0) {
                delay(1_000L)
                val next = (_sleepTimerRemainingSec.value ?: 1) - 1
                _sleepTimerRemainingSec.value = next
            }
            _sleepTimerRemainingSec.value = null
            onExpired()
        }
    }

    fun cancelSleepTimer() {
        sleepJob?.cancel()
        _sleepTimerRemainingSec.value = null
    }

    fun setStopAfterCurrentTrack(enabled: Boolean) {
        _stopAfterCurrentTrack.value = enabled
    }
}
