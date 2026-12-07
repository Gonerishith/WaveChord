package com.wavechord.app.presentation.screens

import android.content.Intent
import android.net.Uri
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.animateColorAsState
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.togetherWith
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.detectHorizontalDragGestures
import androidx.compose.foundation.gestures.detectVerticalDragGestures
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Bedtime
import androidx.compose.material.icons.rounded.ChatBubbleOutline
import androidx.compose.material.icons.rounded.Equalizer
import androidx.compose.material.icons.rounded.FastForward
import androidx.compose.material.icons.rounded.FastRewind
import androidx.compose.material.icons.rounded.FileOpen
import androidx.compose.material.icons.rounded.Headphones
import androidx.compose.material.icons.rounded.Language
import androidx.compose.material.icons.rounded.MoreHoriz
import androidx.compose.material.icons.rounded.Pause
import androidx.compose.material.icons.rounded.PlayArrow
import androidx.compose.material.icons.rounded.QueueMusic
import androidx.compose.material.icons.rounded.Repeat
import androidx.compose.material.icons.rounded.RepeatOne
import androidx.compose.material.icons.rounded.Share
import androidx.compose.material.icons.rounded.Shuffle
import androidx.compose.material.icons.rounded.Star
import androidx.compose.material.icons.rounded.StarBorder
import androidx.compose.material.icons.rounded.Translate
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.FilterChip
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.Slider
import androidx.compose.material3.SliderDefaults
import androidx.compose.material3.Surface
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import coil3.compose.AsyncImage
import com.wavechord.app.audio.AudioOutputInfo
import com.wavechord.app.audio.EqualizerBandSpec
import com.wavechord.app.playback.PlaybackUiState
import com.wavechord.app.presentation.components.ArtworkImage
import com.wavechord.app.presentation.components.formatDurationMs
import com.wavechord.app.presentation.theme.LocalWaveChordColors
import com.wavechord.shared.core.AudioSettings
import com.wavechord.shared.core.Lyrics
import com.wavechord.shared.core.LyricsStatus
import com.wavechord.shared.core.RepeatMode
import com.wavechord.shared.core.Track

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun NowPlayingScreen(
    playback: PlaybackUiState,
    isLiked: Boolean,
    lyrics: Lyrics,
    lyricsOffsetMs: Long,
    lyricsFontSizeSp: Int,
    lyricsAnimationsEnabled: Boolean,
    audioSettings: AudioSettings,
    eqBands: List<EqualizerBandSpec>,
    outputInfo: AudioOutputInfo,
    sleepRemainingSec: Int?,
    stopAfterTrack: Boolean,
    dominantColor: Color,
    onMinimize: () -> Unit,
    onOpenFullLyrics: () -> Unit,
    onTogglePlayPause: () -> Unit,
    onNext: () -> Unit,
    onPrevious: () -> Unit,
    onSeek: (Long) -> Unit,
    onToggleShuffle: () -> Unit,
    onCycleRepeat: () -> Unit,
    onToggleLike: () -> Unit,
    onPlayFromQueue: (Track) -> Unit,
    onClearQueue: () -> Unit,
    onUpdateAudioSettings: (AudioSettings) -> Unit,
    onStartSleepTimer: (Int) -> Unit,
    onCancelSleepTimer: () -> Unit,
    onToggleStopAfterTrack: (Boolean) -> Unit,
    onAdjustLyricsOffset: (Long) -> Unit,
    onUpdateLyricsFontSize: (Int) -> Unit,
    onImportLrcFile: (Uri) -> Unit,
) {
    val track = playback.currentTrack ?: return
    val context = LocalContext.current
    val ext = LocalWaveChordColors.current

    var splitLyricsMode by remember { mutableStateOf(false) }
    var showQueueSheet by remember { mutableStateOf(false) }
    var showAudioSheet by remember { mutableStateOf(false) }
    var showMoreSheet by remember { mutableStateOf(false) }
    var showLyricsSettingsSheet by remember { mutableStateOf(false) }
    var showLyricsSourceInfo by remember { mutableStateOf(false) }

    val lrcPicker = rememberLauncherForActivityResult(
        ActivityResultContracts.OpenDocument()
    ) { uri ->
        if (uri != null) onImportLrcFile(uri)
    }

    val bgTint by animateColorAsState(
        targetValue = dominantColor.copy(alpha = 0.42f),
        animationSpec = tween(550),
        label = "bgTint",
    )
    val deepTint by animateColorAsState(
        targetValue = Color(
            red = (dominantColor.red * 0.24f).coerceIn(0.05f, 0.28f),
            green = (dominantColor.green * 0.24f).coerceIn(0.05f, 0.28f),
            blue = (dominantColor.blue * 0.24f).coerceIn(0.06f, 0.30f),
        ),
        animationSpec = tween(550),
        label = "deepTint",
    )

    var dragAccumulatorY by remember { mutableFloatStateOf(0f) }
    var dragAccumulatorX by remember { mutableFloatStateOf(0f) }

    val effectiveTimeMs = (playback.positionMs + lyricsOffsetMs).coerceAtLeast(0L)
    val activeLyricIndex = lyrics.lines.indexOfLast { it.timeMs <= effectiveTimeMs }
    val splitListState = rememberLazyListState()

    LaunchedEffect(activeLyricIndex, splitLyricsMode) {
        if (splitLyricsMode && activeLyricIndex >= 0 && lyrics.lines.isNotEmpty()) {
            splitListState.animateScrollToItem((activeLyricIndex - 1).coerceAtLeast(0))
        }
    }

    val telemetryLine = remember(track.id, playback.activeFormatStats) {
        val codec = playback.activeFormatStats.codec ?: track.codec
        val rate = playback.activeFormatStats.sampleRateHz ?: track.sampleRateHz
        val kbps = playback.activeFormatStats.bitrateKbps ?: track.bitrateKbps
        val channels = playback.activeFormatStats.channelCount ?: track.channelCount
        buildList {
            if (!codec.isNullOrBlank()) add(codec.uppercase())
            if (rate != null && rate > 0) {
                val khz = if (rate % 1000 == 0) "${rate / 1000} kHz" else "${"%.1f".format(rate / 1000f)} kHz"
                add(khz)
            }
            if (kbps != null && kbps > 0) add("$kbps kbps")
            if (channels != null) add(if (channels == 2) "Stereo" else if (channels == 1) "Mono" else "${channels}ch")
        }.joinToString(" · ").ifBlank { track.capabilities.qualityLabel }
    }

    Box(
        modifier = Modifier
            .fillMaxSize()
            .background(Color(0xFF0A0A0D))
            .background(
                Brush.verticalGradient(
                    0.0f to bgTint,
                    0.52f to deepTint,
                    1.0f to Color(0xFF0D0D11),
                )
            )
            .pointerInput(track.id) {
                detectVerticalDragGestures(
                    onDragEnd = {
                        if (dragAccumulatorY > 150f) onMinimize()
                        else if (dragAccumulatorY < -150f) showQueueSheet = true
                        dragAccumulatorY = 0f
                    }
                ) { _, dragAmount -> dragAccumulatorY += dragAmount }
            },
    ) {
        // Upper full-bleed dissolving artwork layer in Artwork Mode
        if (!splitLyricsMode && !track.artworkUrl.isNullOrBlank()) {
            Box(
                modifier = Modifier
                    .fillMaxWidth()
                    .fillMaxHeight(0.57f)
                    .align(Alignment.TopCenter)
                    .pointerInput(track.id) {
                        detectHorizontalDragGestures(
                            onDragEnd = {
                                if (dragAccumulatorX < -120f) onNext()
                                else if (dragAccumulatorX > 120f) onPrevious()
                                dragAccumulatorX = 0f
                            }
                        ) { _, dragAmount -> dragAccumulatorX += dragAmount }
                    },
            ) {
                AsyncImage(
                    model = track.artworkUrl,
                    contentDescription = track.title,
                    contentScale = ContentScale.Crop,
                    modifier = Modifier.fillMaxSize(),
                )
                Box(
                    modifier = Modifier
                        .fillMaxSize()
                        .background(
                            Brush.verticalGradient(
                                0.0f to Color.Black.copy(alpha = 0.14f),
                                0.58f to Color.Transparent,
                                0.86f to deepTint.copy(alpha = 0.85f),
                                1.0f to deepTint,
                            )
                        )
                )
            }
        }

        Column(
            modifier = Modifier
                .fillMaxSize()
                .statusBarsPadding()
                .navigationBarsPadding()
                .padding(bottom = 14.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
        ) {
            // Top Centered Drag Pill (matches screenshots 1 & 2)
            Box(
                modifier = Modifier
                    .padding(top = 8.dp, bottom = 10.dp)
                    .size(width = 38.dp, height = 4.dp)
                    .clip(CircleShape)
                    .background(Color.White.copy(alpha = 0.6f))
                    .clickable(onClick = onMinimize),
            )

            AnimatedContent(
                targetState = splitLyricsMode,
                transitionSpec = { fadeIn(tween(240)) togetherWith fadeOut(tween(200)) },
                modifier = Modifier
                    .weight(1f)
                    .fillMaxWidth(),
                label = "playerModeSwitch",
            ) { isSplitLyrics ->
                if (!isSplitLyrics) {
                    // FULL ARTWORK MODE (matches Screenshot 1)
                    Column(
                        modifier = Modifier
                            .fillMaxSize()
                            .padding(horizontal = 24.dp),
                        verticalArrangement = Arrangement.Bottom,
                    ) {
                        Spacer(modifier = Modifier.weight(1f))

                        // Audio Format Telemetry centered above metadata
                        Text(
                            text = telemetryLine,
                            color = Color.White.copy(alpha = 0.68f),
                            fontSize = 11.sp,
                            fontWeight = FontWeight.Medium,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                            modifier = Modifier
                                .align(Alignment.CenterHorizontally)
                                .padding(bottom = 12.dp),
                        )

                        // Title + Artist on Left, Circular ☆ & ••• on Right
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            Column(modifier = Modifier.weight(1f)) {
                                Text(
                                    text = track.title,
                                    color = Color.White,
                                    fontWeight = FontWeight.Bold,
                                    fontSize = 20.sp,
                                    maxLines = 1,
                                    overflow = TextOverflow.Ellipsis,
                                )
                                Text(
                                    text = track.artist,
                                    color = Color.White.copy(alpha = 0.68f),
                                    fontSize = 16.sp,
                                    maxLines = 1,
                                    overflow = TextOverflow.Ellipsis,
                                )
                            }
                            Spacer(modifier = Modifier.width(12.dp))
                            CircularFrostedIconButton(
                                onClick = onToggleLike,
                                contentDescription = if (isLiked) "Remove favorite" else "Favorite",
                            ) {
                                Icon(
                                    imageVector = if (isLiked) Icons.Rounded.Star else Icons.Rounded.StarBorder,
                                    contentDescription = null,
                                    tint = if (isLiked) Color(0xFFFBBF24) else Color.White,
                                    modifier = Modifier.size(20.dp),
                                )
                            }
                            Spacer(modifier = Modifier.width(8.dp))
                            CircularFrostedIconButton(
                                onClick = { showMoreSheet = true },
                                contentDescription = "More track options",
                            ) {
                                Icon(
                                    imageVector = Icons.Rounded.MoreHoriz,
                                    contentDescription = null,
                                    tint = Color.White,
                                    modifier = Modifier.size(20.dp),
                                )
                            }
                        }

                        Spacer(modifier = Modifier.height(22.dp))

                        // Subtle Lyric Preview / Status Line above progress bar
                        val inlineStatusText = when (lyrics.status) {
                            LyricsStatus.SYNCED, LyricsStatus.WORD_SYNCED ->
                                lyrics.lines.getOrNull(activeLyricIndex)?.text ?: "Tap to view synchronized lyrics"
                            LyricsStatus.PLAIN -> "Plain lyrics available · Tap to read"
                            LyricsStatus.UNAVAILABLE -> "Lyrics not available"
                        }
                        Text(
                            text = inlineStatusText,
                            color = Color.White.copy(alpha = 0.56f),
                            fontWeight = FontWeight.SemiBold,
                            fontSize = 14.sp,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                            modifier = Modifier
                                .fillMaxWidth()
                                .clickable { splitLyricsMode = true }
                                .padding(bottom = 10.dp),
                        )
                    }
                } else {
                    // SPLIT LYRICS MODE (matches Screenshot 2)
                    Column(
                        modifier = Modifier
                            .fillMaxSize()
                            .padding(horizontal = 24.dp),
                    ) {
                        // Compact Top Header: 48dp square artwork + Title + Artist + Circular ☆ & •••
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            ArtworkImage(
                                url = track.artworkUrl,
                                contentDescription = track.title,
                                cornerRadius = 8.dp,
                                modifier = Modifier.size(48.dp),
                            )
                            Spacer(modifier = Modifier.width(12.dp))
                            Column(modifier = Modifier.weight(1f)) {
                                Text(
                                    text = track.title,
                                    color = Color.White,
                                    fontWeight = FontWeight.Bold,
                                    fontSize = 15.sp,
                                    maxLines = 1,
                                    overflow = TextOverflow.Ellipsis,
                                )
                                Text(
                                    text = track.artist,
                                    color = Color.White.copy(alpha = 0.65f),
                                    fontSize = 13.sp,
                                    maxLines = 1,
                                    overflow = TextOverflow.Ellipsis,
                                )
                            }
                            Spacer(modifier = Modifier.width(10.dp))
                            CircularFrostedIconButton(
                                onClick = onToggleLike,
                                contentDescription = if (isLiked) "Remove favorite" else "Favorite",
                            ) {
                                Icon(
                                    imageVector = if (isLiked) Icons.Rounded.Star else Icons.Rounded.StarBorder,
                                    contentDescription = null,
                                    tint = if (isLiked) Color(0xFFFBBF24) else Color.White,
                                    modifier = Modifier.size(20.dp),
                                )
                            }
                            Spacer(modifier = Modifier.width(8.dp))
                            CircularFrostedIconButton(
                                onClick = { showMoreSheet = true },
                                contentDescription = "More track options",
                            ) {
                                Icon(
                                    imageVector = Icons.Rounded.MoreHoriz,
                                    contentDescription = null,
                                    tint = Color.White,
                                    modifier = Modifier.size(20.dp),
                                )
                            }
                        }

                        Spacer(modifier = Modifier.height(8.dp))

                        // Middle Apple Music-Style Synced Lyrics Region + Floating 🌐 & 文A buttons
                        Box(
                            modifier = Modifier
                                .weight(1f)
                                .fillMaxWidth(),
                        ) {
                            when (lyrics.status) {
                                LyricsStatus.SYNCED, LyricsStatus.WORD_SYNCED -> {
                                    LazyColumn(
                                        state = splitListState,
                                        modifier = Modifier.fillMaxSize(),
                                        contentPadding = PaddingValues(top = 18.dp, bottom = 58.dp),
                                        verticalArrangement = Arrangement.spacedBy(18.dp),
                                    ) {
                                        itemsIndexed(lyrics.lines) { idx, line ->
                                            val isActive = idx == activeLyricIndex
                                            val lineAlpha = when {
                                                isActive -> 1f
                                                kotlin.math.abs(idx - activeLyricIndex) == 1 -> 0.42f
                                                else -> 0.28f
                                            }
                                            Box(
                                                modifier = Modifier
                                                    .fillMaxWidth()
                                                    .clip(RoundedCornerShape(10.dp))
                                                    .clickable { onSeek(line.timeMs) }
                                                    .alpha(lineAlpha),
                                            ) {
                                                if (isActive && line.words.isNotEmpty()) {
                                                    val annotated = buildAnnotatedString {
                                                        line.words.forEachIndexed { wIdx, w ->
                                                            val sung = effectiveTimeMs >= w.startTimeMs
                                                            withStyle(
                                                                SpanStyle(
                                                                    color = if (sung) Color.White else Color.White.copy(alpha = 0.5f),
                                                                    fontWeight = FontWeight.Bold,
                                                                )
                                                            ) { append(w.text) }
                                                            if (wIdx < line.words.lastIndex) append(" ")
                                                        }
                                                    }
                                                    Text(
                                                        text = annotated,
                                                        fontSize = lyricsFontSizeSp.sp,
                                                        lineHeight = (lyricsFontSizeSp + 8).sp,
                                                    )
                                                } else {
                                                    Text(
                                                        text = line.text,
                                                        color = Color.White,
                                                        fontSize = lyricsFontSizeSp.sp,
                                                        fontWeight = FontWeight.Bold,
                                                        lineHeight = (lyricsFontSizeSp + 8).sp,
                                                    )
                                                }
                                            }
                                        }
                                    }
                                }

                                LyricsStatus.PLAIN -> {
                                    Column(
                                        modifier = Modifier
                                            .fillMaxSize()
                                            .verticalScroll(rememberScrollState())
                                            .padding(top = 16.dp, bottom = 56.dp),
                                    ) {
                                        Text(
                                            text = lyrics.plainText.orEmpty(),
                                            color = Color.White.copy(alpha = 0.88f),
                                            fontSize = (lyricsFontSizeSp - 4).coerceAtLeast(16).sp,
                                            lineHeight = (lyricsFontSizeSp + 6).sp,
                                        )
                                    }
                                }

                                LyricsStatus.UNAVAILABLE -> {
                                    Column(
                                        modifier = Modifier
                                            .fillMaxSize()
                                            .padding(bottom = 44.dp),
                                        verticalArrangement = Arrangement.Center,
                                    ) {
                                        Text(
                                            text = "Lyrics not available",
                                            color = Color.White.copy(alpha = 0.72f),
                                            fontSize = 22.sp,
                                            fontWeight = FontWeight.Bold,
                                        )
                                        Spacer(modifier = Modifier.height(6.dp))
                                        Text(
                                            text = lyrics.message ?: "Load a local .lrc file using the typography button.",
                                            color = Color.White.copy(alpha = 0.52f),
                                            fontSize = 13.sp,
                                        )
                                    }
                                }
                            }

                            // Soft top & bottom fade scrims
                            Box(
                                modifier = Modifier
                                    .align(Alignment.TopCenter)
                                    .fillMaxWidth()
                                    .height(22.dp)
                                    .background(Brush.verticalGradient(listOf(deepTint, Color.Transparent)))
                            )
                            Box(
                                modifier = Modifier
                                    .align(Alignment.BottomCenter)
                                    .fillMaxWidth()
                                    .height(52.dp)
                                    .background(Brush.verticalGradient(listOf(Color.Transparent, deepTint)))
                            )

                            // Floating 🌐 & 文A frosted buttons
                            CircularFrostedIconButton(
                                onClick = { showLyricsSourceInfo = true },
                                contentDescription = "Lyrics provider details",
                                modifier = Modifier
                                    .align(Alignment.BottomStart)
                                    .padding(bottom = 10.dp),
                            ) {
                                Icon(
                                    imageVector = Icons.Rounded.Language,
                                    contentDescription = null,
                                    tint = Color.White,
                                    modifier = Modifier.size(19.dp),
                                )
                            }

                            CircularFrostedIconButton(
                                onClick = { showLyricsSettingsSheet = true },
                                contentDescription = "Lyrics timing & font settings",
                                modifier = Modifier
                                    .align(Alignment.BottomEnd)
                                    .padding(bottom = 10.dp),
                            ) {
                                Icon(
                                    imageVector = Icons.Rounded.Translate,
                                    contentDescription = null,
                                    tint = Color.White,
                                    modifier = Modifier.size(19.dp),
                                )
                            }
                        }

                        // Underlined Lyrics Source / Expand to Full-Screen Lyrics Link
                        val sourceCaption = when {
                            lyrics.source.contains("LRC", ignoreCase = true) -> "Lyrics saved locally · Tap for full view"
                            lyrics.status != LyricsStatus.UNAVAILABLE -> "Lyrics via ${lyrics.source} · Tap for full view"
                            else -> "Import .LRC or open full lyrics view"
                        }
                        Text(
                            text = sourceCaption,
                            color = Color.White.copy(alpha = 0.7f),
                            fontSize = 12.sp,
                            fontWeight = FontWeight.Medium,
                            textDecoration = TextDecoration.Underline,
                            modifier = Modifier
                                .clickable(onClick = onOpenFullLyrics)
                                .padding(bottom = 8.dp),
                        )
                    }
                }
            }

            // Shared Lower Dock: Seek Bar + Negative Remaining Time + Vector Transport + 3-Icon Dock
            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(horizontal = 24.dp),
            ) {
                val safeDuration = playback.durationMs.coerceAtLeast(1L)
                val clampedPos = playback.positionMs.coerceIn(0L, safeDuration)
                val remainingMs = (safeDuration - clampedPos).coerceAtLeast(0L)

                Slider(
                    value = clampedPos.toFloat(),
                    onValueChange = { onSeek(it.toLong()) },
                    valueRange = 0f..safeDuration.toFloat(),
                    colors = SliderDefaults.colors(
                        thumbColor = Color.White,
                        activeTrackColor = Color.White,
                        inactiveTrackColor = Color.White.copy(alpha = 0.25f),
                    ),
                    modifier = Modifier.fillMaxWidth(),
                )

                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Text(
                        text = formatDurationMs(clampedPos),
                        color = Color.White.copy(alpha = 0.62f),
                        fontSize = 11.sp,
                    )
                    Row(
                        verticalAlignment = Alignment.CenterVertically,
                        modifier = Modifier.clickable { showAudioSheet = true },
                    ) {
                        Icon(
                            imageVector = Icons.Rounded.Headphones,
                            contentDescription = null,
                            tint = Color.White.copy(alpha = 0.72f),
                            modifier = Modifier.size(13.dp),
                        )
                        Spacer(modifier = Modifier.width(5.dp))
                        Text(
                            text = if (track.capabilities.qualityLabel.contains("Hi-Res", ignoreCase = true) ||
                                track.capabilities.qualityLabel.contains("Lossless", ignoreCase = true)
                            ) {
                                track.capabilities.qualityLabel
                            } else {
                                "High quality"
                            },
                            color = Color.White.copy(alpha = 0.78f),
                            fontSize = 11.sp,
                            fontWeight = FontWeight.Medium,
                        )
                    }
                    Text(
                        text = "-${formatDurationMs(remainingMs)}",
                        color = Color.White.copy(alpha = 0.62f),
                        fontSize = 11.sp,
                    )
                }

                Spacer(modifier = Modifier.height(18.dp))

                // Vector Transport Controls (no solid white circle around Pause/Play, matching screenshots)
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceEvenly,
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    IconButton(onClick = onPrevious, modifier = Modifier.size(56.dp)) {
                        Icon(
                            imageVector = Icons.Rounded.FastRewind,
                            contentDescription = "Previous track",
                            tint = Color.White,
                            modifier = Modifier.size(40.dp),
                        )
                    }
                    IconButton(onClick = onTogglePlayPause, modifier = Modifier.size(64.dp)) {
                        Icon(
                            imageVector = if (playback.isPlaying) Icons.Rounded.Pause else Icons.Rounded.PlayArrow,
                            contentDescription = if (playback.isPlaying) "Pause" else "Play",
                            tint = Color.White,
                            modifier = Modifier.size(48.dp),
                        )
                    }
                    IconButton(onClick = onNext, modifier = Modifier.size(56.dp)) {
                        Icon(
                            imageVector = Icons.Rounded.FastForward,
                            contentDescription = "Next track",
                            tint = Color.White,
                            modifier = Modifier.size(40.dp),
                        )
                    }
                }

                Spacer(modifier = Modifier.height(14.dp))

                // 3-Icon Bottom Bar: Lyrics Toggle (Quote Bubble), Audio Output Device, Queue
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceAround,
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Box(
                        modifier = Modifier
                            .size(42.dp)
                            .clip(RoundedCornerShape(12.dp))
                            .background(
                                if (splitLyricsMode) Color.White.copy(alpha = 0.78f) else Color.Transparent
                            )
                            .clickable { splitLyricsMode = !splitLyricsMode },
                        contentAlignment = Alignment.Center,
                    ) {
                        Icon(
                            imageVector = Icons.Rounded.ChatBubbleOutline,
                            contentDescription = "Toggle inline lyrics",
                            tint = if (splitLyricsMode) Color(0xFF18181B) else Color.White.copy(alpha = 0.85f),
                            modifier = Modifier.size(22.dp),
                        )
                    }

                    Column(
                        horizontalAlignment = Alignment.CenterHorizontally,
                        modifier = Modifier
                            .clip(RoundedCornerShape(12.dp))
                            .clickable { showAudioSheet = true }
                            .padding(horizontal = 12.dp, vertical = 4.dp),
                    ) {
                        Icon(
                            imageVector = Icons.Rounded.Headphones,
                            contentDescription = "Audio output & equalizer",
                            tint = Color.White.copy(alpha = 0.85f),
                            modifier = Modifier.size(22.dp),
                        )
                        Spacer(modifier = Modifier.height(3.dp))
                        Text(
                            text = outputInfo.deviceName,
                            color = Color.White.copy(alpha = 0.56f),
                            fontSize = 10.sp,
                            fontWeight = FontWeight.Medium,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                        )
                    }

                    IconButton(onClick = { showQueueSheet = true }, modifier = Modifier.size(42.dp)) {
                        Icon(
                            imageVector = Icons.Rounded.QueueMusic,
                            contentDescription = "Playback Queue",
                            tint = Color.White.copy(alpha = 0.85f),
                            modifier = Modifier.size(23.dp),
                        )
                    }
                }
            }
        }
    }

    // Track Actions ("•••") Sheet: Share, Shuffle, Repeat, Full-screen Lyrics, EQ & Sleep Timer
    if (showMoreSheet) {
        ModalBottomSheet(onDismissRequest = { showMoreSheet = false }) {
            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(horizontal = 20.dp, vertical = 12.dp),
                verticalArrangement = Arrangement.spacedBy(10.dp),
            ) {
                Text(track.title, style = MaterialTheme.typography.titleLarge, maxLines = 1, overflow = TextOverflow.Ellipsis)
                Text("${track.artist} · ${track.provider.name.lowercase().replaceFirstChar { it.uppercase() }}", style = MaterialTheme.typography.bodySmall, color = ext.subtleText)

                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    FilterChip(
                        selected = playback.shuffleEnabled,
                        onClick = onToggleShuffle,
                        leadingIcon = { Icon(Icons.Rounded.Shuffle, contentDescription = null) },
                        label = { Text(if (playback.shuffleEnabled) "Shuffle On" else "Shuffle Off") },
                    )
                    FilterChip(
                        selected = playback.repeatMode != RepeatMode.OFF,
                        onClick = onCycleRepeat,
                        leadingIcon = {
                            Icon(
                                if (playback.repeatMode == RepeatMode.ONE) Icons.Rounded.RepeatOne else Icons.Rounded.Repeat,
                                contentDescription = null,
                            )
                        },
                        label = {
                            Text(
                                when (playback.repeatMode) {
                                    RepeatMode.OFF -> "Repeat Off"
                                    RepeatMode.ALL -> "Repeat All"
                                    RepeatMode.ONE -> "Repeat One"
                                }
                            )
                        },
                    )
                }

                TextButton(
                    onClick = {
                        showMoreSheet = false
                        onOpenFullLyrics()
                    },
                    modifier = Modifier.fillMaxWidth(),
                ) {
                    Icon(Icons.Rounded.ChatBubbleOutline, contentDescription = null)
                    Spacer(modifier = Modifier.width(8.dp))
                    Text("Open Full-Screen Lyrics")
                }

                TextButton(
                    onClick = {
                        showMoreSheet = false
                        showAudioSheet = true
                    },
                    modifier = Modifier.fillMaxWidth(),
                ) {
                    Icon(Icons.Rounded.Equalizer, contentDescription = null)
                    Spacer(modifier = Modifier.width(8.dp))
                    Text("Equalizer, Speed & Sleep Timer")
                }

                TextButton(
                    onClick = {
                        showMoreSheet = false
                        val shareText = "${track.title} — ${track.artist}${track.externalUrl?.let { "\n$it" } ?: ""}"
                        val intent = Intent(Intent.ACTION_SEND).apply {
                            type = "text/plain"
                            putExtra(Intent.EXTRA_TEXT, shareText)
                        }
                        context.startActivity(Intent.createChooser(intent, "Share Track"))
                    },
                    modifier = Modifier.fillMaxWidth(),
                ) {
                    Icon(Icons.Rounded.Share, contentDescription = null)
                    Spacer(modifier = Modifier.width(8.dp))
                    Text("Share Track")
                }

                Spacer(modifier = Modifier.height(12.dp))
            }
        }
    }

    // Lyrics Source Info Dialog/Sheet
    if (showLyricsSourceInfo) {
        ModalBottomSheet(onDismissRequest = { showLyricsSourceInfo = false }) {
            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(horizontal = 20.dp, vertical = 12.dp),
                verticalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                Text("Lyrics Source", style = MaterialTheme.typography.titleLarge)
                Text(
                    text = "Provider: ${lyrics.source} · Status: ${lyrics.status.name}",
                    style = MaterialTheme.typography.bodyMedium,
                )
                if (!lyrics.message.isNullOrBlank()) {
                    Text(lyrics.message.orEmpty(), style = MaterialTheme.typography.bodySmall, color = ext.subtleText)
                }
                TextButton(onClick = {
                    showLyricsSourceInfo = false
                    lrcPicker.launch(arrayOf("*/*"))
                }) {
                    Icon(Icons.Rounded.FileOpen, contentDescription = null)
                    Spacer(modifier = Modifier.width(6.dp))
                    Text("Attach Local .LRC File")
                }
                Spacer(modifier = Modifier.height(12.dp))
            }
        }
    }

    // Lyrics Timing & Font Size Sheet (triggered by 文A button)
    if (showLyricsSettingsSheet) {
        ModalBottomSheet(onDismissRequest = { showLyricsSettingsSheet = false }) {
            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(horizontal = 20.dp, vertical = 12.dp),
                verticalArrangement = Arrangement.spacedBy(12.dp),
            ) {
                Text("Lyrics Display & Timing", style = MaterialTheme.typography.titleLarge)
                Text("Font Size: ${lyricsFontSizeSp}sp", style = MaterialTheme.typography.titleMedium)
                Slider(
                    value = lyricsFontSizeSp.toFloat(),
                    onValueChange = { onUpdateLyricsFontSize(it.toInt()) },
                    valueRange = 18f..34f,
                )
                Text("Timing Offset: ${"%.2f".format(lyricsOffsetMs / 1000f)}s", style = MaterialTheme.typography.titleMedium)
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    FilterChip(selected = false, onClick = { onAdjustLyricsOffset(lyricsOffsetMs - 250L) }, label = { Text("-0.25s") })
                    FilterChip(selected = false, onClick = { onAdjustLyricsOffset(0L) }, label = { Text("Reset") })
                    FilterChip(selected = false, onClick = { onAdjustLyricsOffset(lyricsOffsetMs + 250L) }, label = { Text("+0.25s") })
                }
                TextButton(onClick = {
                    showLyricsSettingsSheet = false
                    lrcPicker.launch(arrayOf("*/*"))
                }) {
                    Icon(Icons.Rounded.FileOpen, contentDescription = null)
                    Spacer(modifier = Modifier.width(6.dp))
                    Text("Import Local .LRC File")
                }
                Spacer(modifier = Modifier.height(12.dp))
            }
        }
    }

    if (showQueueSheet) {
        ModalBottomSheet(onDismissRequest = { showQueueSheet = false }) {
            Column(modifier = Modifier.padding(16.dp)) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Text("Playback Queue (${playback.queue.size})", style = MaterialTheme.typography.titleLarge)
                    TextButton(onClick = onClearQueue) { Text("Clear") }
                }
                Spacer(modifier = Modifier.height(8.dp))
                LazyColumn(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    itemsIndexed(playback.queue) { idx, qTrack ->
                        Surface(
                            onClick = { onPlayFromQueue(qTrack) },
                            shape = RoundedCornerShape(12.dp),
                            color = if (idx == playback.currentIndex) ext.accent.copy(alpha = 0.16f) else Color.Transparent,
                        ) {
                            Row(
                                modifier = Modifier.fillMaxWidth().padding(8.dp),
                                verticalAlignment = Alignment.CenterVertically,
                            ) {
                                ArtworkImage(qTrack.artworkUrl, qTrack.title, cornerRadius = 8.dp, modifier = Modifier.size(42.dp))
                                Spacer(modifier = Modifier.size(10.dp))
                                Column(modifier = Modifier.weight(1f)) {
                                    Text(qTrack.title, style = MaterialTheme.typography.titleMedium, maxLines = 1, overflow = TextOverflow.Ellipsis)
                                    Text(qTrack.artist, style = MaterialTheme.typography.bodySmall, color = ext.subtleText, maxLines = 1)
                                }
                            }
                        }
                    }
                }
            }
        }
    }

    if (showAudioSheet) {
        ModalBottomSheet(onDismissRequest = { showAudioSheet = false }) {
            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(horizontal = 20.dp, vertical = 12.dp),
                verticalArrangement = Arrangement.spacedBy(12.dp),
            ) {
                Text("Audio Engine & Output", style = MaterialTheme.typography.titleLarge)

                Surface(
                    shape = RoundedCornerShape(14.dp),
                    color = MaterialTheme.colorScheme.surfaceVariant,
                    modifier = Modifier.fillMaxWidth(),
                ) {
                    Column(modifier = Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                        Text(
                            "Output: ${outputInfo.deviceName} (${outputInfo.deviceTypeLabel})",
                            style = MaterialTheme.typography.bodySmall,
                            fontWeight = FontWeight.SemiBold,
                        )
                        Text(
                            telemetryLine,
                            style = MaterialTheme.typography.bodySmall,
                            color = ext.subtleText,
                        )
                    }
                }

                Text("Playback Speed: ${"%.2f".format(audioSettings.playbackSpeed)}x", style = MaterialTheme.typography.titleMedium)
                Slider(
                    value = audioSettings.playbackSpeed,
                    onValueChange = { onUpdateAudioSettings(audioSettings.copy(playbackSpeed = it)) },
                    valueRange = 0.5f..2.0f,
                )

                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Text("Hardware Equalizer (${eqBands.size} bands)", style = MaterialTheme.typography.titleMedium)
                    Switch(
                        checked = audioSettings.eqEnabled,
                        onCheckedChange = { onUpdateAudioSettings(audioSettings.copy(eqEnabled = it)) },
                    )
                }

                if (audioSettings.eqEnabled && eqBands.isNotEmpty()) {
                    eqBands.forEach { band ->
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            Text("${band.centerFreqHz} Hz", modifier = Modifier.size(width = 64.dp, height = 20.dp), style = MaterialTheme.typography.labelSmall)
                            Slider(
                                value = band.levelMb.toFloat(),
                                onValueChange = { next ->
                                    val updated = audioSettings.eqBandLevelsMb.toMutableList()
                                    while (updated.size <= band.index) updated.add(0)
                                    updated[band.index] = next.toInt()
                                    onUpdateAudioSettings(audioSettings.copy(eqBandLevelsMb = updated))
                                },
                                valueRange = -1500f..1500f,
                                modifier = Modifier.weight(1f),
                            )
                        }
                    }
                }

                Row(verticalAlignment = Alignment.CenterVertically) {
                    Icon(Icons.Rounded.Bedtime, contentDescription = null, modifier = Modifier.size(18.dp))
                    Spacer(modifier = Modifier.width(6.dp))
                    Text(
                        text = sleepRemainingSec?.let { "Sleep Timer: ${it / 60}m ${it % 60}s remaining" } ?: "Sleep Timer",
                        style = MaterialTheme.typography.titleMedium,
                    )
                }
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    listOf(15, 30, 60).forEach { mins ->
                        FilterChip(selected = false, onClick = { onStartSleepTimer(mins) }, label = { Text("${mins}m") })
                    }
                    FilterChip(
                        selected = stopAfterTrack,
                        onClick = { onToggleStopAfterTrack(!stopAfterTrack) },
                        label = { Text("End of Track") },
                    )
                    if (sleepRemainingSec != null) {
                        TextButton(onClick = onCancelSleepTimer) { Text("Cancel") }
                    }
                }
                Spacer(modifier = Modifier.height(16.dp))
            }
        }
    }
}

@Composable
private fun CircularFrostedIconButton(
    onClick: () -> Unit,
    contentDescription: String,
    modifier: Modifier = Modifier,
    content: @Composable () -> Unit,
) {
    Box(
        modifier = modifier
            .size(38.dp)
            .clip(CircleShape)
            .background(Color.White.copy(alpha = 0.16f))
            .border(1.dp, Color.White.copy(alpha = 0.22f), CircleShape)
            .clickable(onClick = onClick),
        contentAlignment = Alignment.Center,
    ) {
        content()
    }
}
