package com.wavechord.app.presentation.screens

import android.content.Intent
import android.net.Uri
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.animation.animateColorAsState
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.tween
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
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
import androidx.compose.material.icons.rounded.FileOpen
import androidx.compose.material.icons.rounded.Share
import androidx.compose.material.icons.rounded.Star
import androidx.compose.material.icons.rounded.StarBorder
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.wavechord.app.presentation.components.ArtworkImage
import com.wavechord.shared.core.Lyrics
import com.wavechord.shared.core.LyricsStatus

/**
 * Full-screen Apple Music-inspired Synced Lyrics Sheet (matches attached screenshot 3):
 * Compact top header (48dp artwork + title + artist + circular ☆ & Share buttons)
 * above full-height progressively faded synced lyrics with tap-to-seek.
 */
@Composable
fun LyricsScreen(
    trackTitle: String,
    trackArtist: String,
    artworkUrl: String?,
    externalUrl: String?,
    isLiked: Boolean,
    dominantColor: Color,
    lyrics: Lyrics,
    currentPositionMs: Long,
    lyricsOffsetMs: Long,
    fontSizeSp: Int,
    animationsEnabled: Boolean,
    onBack: () -> Unit,
    onToggleLike: () -> Unit,
    onSeekTo: (Long) -> Unit,
    onAdjustOffset: (Long) -> Unit,
    onImportLrcFile: (Uri) -> Unit,
) {
    val context = LocalContext.current
    val lrcPicker = rememberLauncherForActivityResult(
        ActivityResultContracts.OpenDocument()
    ) { uri ->
        if (uri != null) onImportLrcFile(uri)
    }

    val effectiveTimeMs = (currentPositionMs + lyricsOffsetMs).coerceAtLeast(0L)
    val activeIndex = lyrics.lines.indexOfLast { it.timeMs <= effectiveTimeMs }
    val listState = rememberLazyListState()

    val tint = Color(
        red = (dominantColor.red * 0.25f).coerceIn(0.06f, 0.28f),
        green = (dominantColor.green * 0.25f).coerceIn(0.06f, 0.28f),
        blue = (dominantColor.blue * 0.25f).coerceIn(0.07f, 0.30f),
    )

    LaunchedEffect(activeIndex) {
        if (activeIndex >= 0 && lyrics.lines.isNotEmpty()) {
            listState.animateScrollToItem((activeIndex - 1).coerceAtLeast(0))
        }
    }

    Box(
        modifier = Modifier
            .fillMaxSize()
            .background(Brush.verticalGradient(listOf(tint, Color(0xFF0A0A0D)))),
    ) {
        Column(
            modifier = Modifier
                .fillMaxSize()
                .statusBarsPadding()
                .navigationBarsPadding(),
            horizontalAlignment = Alignment.CenterHorizontally,
        ) {
            // Top Drag Handle Pill (tap to return to Now Playing)
            Box(
                modifier = Modifier
                    .padding(top = 8.dp, bottom = 10.dp)
                    .size(width = 38.dp, height = 4.dp)
                    .clip(CircleShape)
                    .background(Color.White.copy(alpha = 0.6f))
                    .clickable(onClick = onBack),
            )

            // Compact Header: 48dp Artwork + Title + Artist + Circular ☆ & Share Buttons
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(horizontal = 24.dp, vertical = 6.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                ArtworkImage(
                    url = artworkUrl,
                    contentDescription = trackTitle,
                    cornerRadius = 8.dp,
                    modifier = Modifier.size(48.dp),
                )
                Spacer(modifier = Modifier.width(12.dp))
                Column(modifier = Modifier.weight(1f)) {
                    Text(
                        text = trackTitle,
                        color = Color.White,
                        fontWeight = FontWeight.Bold,
                        fontSize = 15.sp,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                    )
                    Text(
                        text = trackArtist,
                        color = Color.White.copy(alpha = 0.65f),
                        fontSize = 13.sp,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                    )
                }
                Spacer(modifier = Modifier.width(10.dp))
                Box(
                    modifier = Modifier
                        .size(38.dp)
                        .clip(CircleShape)
                        .background(Color.White.copy(alpha = 0.16f))
                        .border(1.dp, Color.White.copy(alpha = 0.22f), CircleShape)
                        .clickable(onClick = onToggleLike),
                    contentAlignment = Alignment.Center,
                ) {
                    Icon(
                        imageVector = if (isLiked) Icons.Rounded.Star else Icons.Rounded.StarBorder,
                        contentDescription = if (isLiked) "Remove favorite" else "Favorite",
                        tint = if (isLiked) Color(0xFFFBBF24) else Color.White,
                        modifier = Modifier.size(20.dp),
                    )
                }
                Spacer(modifier = Modifier.width(8.dp))
                Box(
                    modifier = Modifier
                        .size(38.dp)
                        .clip(CircleShape)
                        .background(Color.White.copy(alpha = 0.16f))
                        .border(1.dp, Color.White.copy(alpha = 0.22f), CircleShape)
                        .clickable {
                            val shareText = "$trackTitle — $trackArtist${externalUrl?.let { "\n$it" } ?: ""}"
                            val intent = Intent(Intent.ACTION_SEND).apply {
                                type = "text/plain"
                                putExtra(Intent.EXTRA_TEXT, shareText)
                            }
                            context.startActivity(Intent.createChooser(intent, "Share Track & Lyrics"))
                        },
                    contentAlignment = Alignment.Center,
                ) {
                    Icon(
                        imageVector = Icons.Rounded.Share,
                        contentDescription = "Share track",
                        tint = Color.White,
                        modifier = Modifier.size(18.dp),
                    )
                }
            }

            Box(
                modifier = Modifier
                    .weight(1f)
                    .fillMaxWidth(),
            ) {
                when (lyrics.status) {
                    LyricsStatus.SYNCED, LyricsStatus.WORD_SYNCED -> {
                        LazyColumn(
                            state = listState,
                            modifier = Modifier.fillMaxSize(),
                            contentPadding = PaddingValues(horizontal = 24.dp, vertical = 32.dp),
                            verticalArrangement = Arrangement.spacedBy(22.dp),
                        ) {
                            itemsIndexed(lyrics.lines) { idx, line ->
                                val isActive = idx == activeIndex
                                val distance = kotlin.math.abs(idx - activeIndex)
                                val scale by animateFloatAsState(
                                    targetValue = if (!animationsEnabled) 1f else if (isActive) 1.03f else 0.98f,
                                    animationSpec = tween(260),
                                    label = "lyricScale",
                                )
                                val lineAlpha = when {
                                    isActive -> 1f
                                    distance == 1 -> 0.42f
                                    distance == 2 -> 0.30f
                                    else -> 0.20f
                                }
                                val lineColor by animateColorAsState(
                                    targetValue = Color.White.copy(alpha = lineAlpha),
                                    animationSpec = tween(260),
                                    label = "lyricColor",
                                )

                                Box(
                                    modifier = Modifier
                                        .fillMaxWidth()
                                        .clip(RoundedCornerShape(12.dp))
                                        .clickable { onSeekTo(line.timeMs) }
                                        .graphicsLayer {
                                            scaleX = scale
                                            scaleY = scale
                                        }
                                        .padding(vertical = 2.dp),
                                ) {
                                    if (isActive && line.words.isNotEmpty()) {
                                        val annotated = buildAnnotatedString {
                                            line.words.forEachIndexed { wIdx, word ->
                                                val sung = effectiveTimeMs >= word.startTimeMs
                                                withStyle(
                                                    SpanStyle(
                                                        color = if (sung) Color.White else Color.White.copy(alpha = 0.48f),
                                                        fontWeight = FontWeight.Bold,
                                                    )
                                                ) {
                                                    append(word.text)
                                                }
                                                if (wIdx < line.words.lastIndex) append(" ")
                                            }
                                        }
                                        Text(
                                            text = annotated,
                                            fontSize = fontSizeSp.sp,
                                            lineHeight = (fontSizeSp + 10).sp,
                                        )
                                    } else {
                                        Text(
                                            text = line.text,
                                            color = lineColor,
                                            fontSize = fontSizeSp.sp,
                                            fontWeight = FontWeight.Bold,
                                            lineHeight = (fontSizeSp + 10).sp,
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
                                .padding(horizontal = 24.dp, vertical = 28.dp),
                        ) {
                            Text(
                                text = lyrics.plainText.orEmpty(),
                                color = Color.White.copy(alpha = 0.9f),
                                fontSize = (fontSizeSp - 4).coerceAtLeast(16).sp,
                                lineHeight = (fontSizeSp + 6).sp,
                            )
                        }
                    }

                    LyricsStatus.UNAVAILABLE -> {
                        Box(
                            modifier = Modifier.fillMaxSize().padding(28.dp),
                            contentAlignment = Alignment.Center,
                        ) {
                            Column(
                                horizontalAlignment = Alignment.CenterHorizontally,
                                verticalArrangement = Arrangement.spacedBy(12.dp),
                            ) {
                                Text("Lyrics Unavailable", color = Color.White, style = MaterialTheme.typography.titleLarge)
                                Text(
                                    text = lyrics.message ?: "No verified lyrics found for this track.",
                                    color = Color.White.copy(alpha = 0.65f),
                                    style = MaterialTheme.typography.bodyMedium,
                                )
                                Spacer(modifier = Modifier.height(6.dp))
                                OutlinedButton(onClick = { lrcPicker.launch(arrayOf("*/*")) }) {
                                    Text("Import .LRC File", color = Color.White)
                                }
                            }
                        }
                    }
                }

                // Progressive vertical edge scrims (top + bottom fade)
                Box(
                    modifier = Modifier
                        .align(Alignment.TopCenter)
                        .fillMaxWidth()
                        .height(26.dp)
                        .background(Brush.verticalGradient(listOf(tint, Color.Transparent)))
                )
                Box(
                    modifier = Modifier
                        .align(Alignment.BottomCenter)
                        .fillMaxWidth()
                        .height(54.dp)
                        .background(Brush.verticalGradient(listOf(Color.Transparent, Color(0xFF0A0A0D))))
                )
            }

            // Quiet bottom timing & import bar
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(horizontal = 20.dp, vertical = 6.dp),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    TextButton(onClick = { onAdjustOffset(lyricsOffsetMs - 250L) }) {
                        Text("-0.25s", color = Color.White.copy(alpha = 0.72f), fontSize = 12.sp)
                    }
                    TextButton(onClick = { onAdjustOffset(lyricsOffsetMs + 250L) }) {
                        Text("+0.25s", color = Color.White.copy(alpha = 0.72f), fontSize = 12.sp)
                    }
                }
                TextButton(onClick = { lrcPicker.launch(arrayOf("*/*")) }) {
                    Icon(Icons.Rounded.FileOpen, contentDescription = null, tint = Color.White.copy(alpha = 0.8f), modifier = Modifier.size(16.dp))
                    Spacer(modifier = Modifier.width(6.dp))
                    Text("Import .LRC", color = Color.White.copy(alpha = 0.8f), fontSize = 12.sp)
                }
            }
        }
    }
}
