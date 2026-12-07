package com.wavechord.app.presentation.screens

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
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
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.AccountCircle
import androidx.compose.material3.FilterChip
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.ColorFilter
import androidx.compose.ui.graphics.ColorMatrix
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import coil3.compose.AsyncImage
import com.wavechord.app.authentication.AuthUiState
import com.wavechord.app.presentation.HomeUiState
import com.wavechord.app.presentation.components.ArtworkImage
import com.wavechord.app.presentation.components.CompactTrackRow
import com.wavechord.app.presentation.theme.LocalWaveChordColors
import com.wavechord.shared.core.Track

private data class ExploreMoodTile(
    val id: String,
    val label: String,
    val query: String,
    val tint: Color,
)

private val EXPLORE_MOOD_TILES = listOf(
    ExploreMoodTile("chill", "Chill", "chill coffee shop acoustic blend", Color(0xFF7A92CC)),
    ExploreMoodTile("commute", "Commute", "feel good hip hop r&b", Color(0xFFC99B00)),
    ExploreMoodTile("energize", "Energize", "pump up pop dance hits", Color(0xFFBA9E43)),
    ExploreMoodTile("feel_good", "Feel good", "sunshine indie pop", Color(0xFF74BD6A)),
    ExploreMoodTile("focus", "Focus", "lofi loft study instrumental", Color(0xFF96969C)),
    ExploreMoodTile("gaming", "Gaming", "gaming hits electronic synth", Color(0xFF3F3F46)),
    ExploreMoodTile("acoustic", "Acoustic", "acoustic guitar indie folk", Color(0xFF3977EB)),
    ExploreMoodTile("party", "Party", "party dance bollywood electronic", Color(0xFF9D62C7)),
    ExploreMoodTile("romance", "Romance", "romantic love melody", Color(0xFFB30D12)),
    ExploreMoodTile("sad", "Sad", "melancholy piano ballad", Color(0xFF636368)),
    ExploreMoodTile("sleep", "Sleep", "ambient sleep piano calm", Color(0xFF4D459B)),
    ExploreMoodTile("workout", "Workout", "high energy workout gym beats", Color(0xFFBE4D1C)),
)

@Composable
fun ExploreScreen(
    homeState: HomeUiState,
    authState: AuthUiState,
    likedTrackIds: Set<String>,
    onOpenSettings: () -> Unit,
    onPlayTrack: (Track, List<Track>) -> Unit,
    onPlayNext: (Track) -> Unit,
    onAddToQueue: (Track) -> Unit,
    onToggleLike: (Track, Boolean) -> Unit,
    onAddToPlaylist: (Track) -> Unit,
    onDownloadOffline: (Track) -> Unit,
    onQuickSearch: (String) -> Unit,
) {
    val ext = LocalWaveChordColors.current
    val allTracks = remember(homeState.sections) {
        homeState.sections.flatMap { it.tracks }.distinctBy { it.id }
    }
    val artworkPool = remember(allTracks) {
        allTracks.mapNotNull { it.artworkUrl }.distinct()
    }
    val languageSections = remember(homeState.sections) {
        homeState.sections.filter { it.id.startsWith("itunes_") }
    }
    var selectedLangSectionId by remember(languageSections) {
        mutableStateOf(languageSections.firstOrNull()?.id)
    }
    val moodPairs = remember { EXPLORE_MOOD_TILES.chunked(2) }
    val grayscaleFilter = remember {
        ColorFilter.colorMatrix(ColorMatrix().apply { setToSaturation(0f) })
    }

    LazyColumn(
        modifier = Modifier
            .fillMaxSize()
            .background(ext.canvasBackground),
        contentPadding = PaddingValues(bottom = 172.dp),
        verticalArrangement = Arrangement.spacedBy(14.dp),
    ) {
        // Top-right Avatar Ring + Bold Explore Heading
        item {
            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(horizontal = 16.dp, vertical = 6.dp),
            ) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.End,
                ) {
                    Box(
                        modifier = Modifier
                            .size(40.dp)
                            .clip(CircleShape)
                            .background(MaterialTheme.colorScheme.surfaceVariant)
                            .border(1.dp, ext.glassBorder, CircleShape)
                            .clickable(onClick = onOpenSettings),
                        contentAlignment = Alignment.Center,
                    ) {
                        if (!authState.activeProfile.photoUrl.isNullOrBlank()) {
                            AsyncImage(
                                model = authState.activeProfile.photoUrl,
                                contentDescription = "Account Profile",
                                contentScale = ContentScale.Crop,
                                modifier = Modifier.fillMaxSize(),
                            )
                        } else {
                            Icon(Icons.Rounded.AccountCircle, contentDescription = "Account Profile")
                        }
                    }
                }
                Text(
                    text = "Explore",
                    style = MaterialTheme.typography.displaySmall.copy(
                        fontWeight = FontWeight.ExtraBold,
                        fontSize = 32.sp,
                    ),
                )
            }
        }

        // 2-Column Split-Tint Mood Grid
        items(moodPairs) { pair ->
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(horizontal = 16.dp),
                horizontalArrangement = Arrangement.spacedBy(12.dp),
            ) {
                pair.forEachIndexed { colIdx, mood ->
                    val globalIdx = EXPLORE_MOOD_TILES.indexOf(mood)
                    val artUrl = if (artworkPool.isNotEmpty()) artworkPool[globalIdx % artworkPool.size] else null
                    Box(
                        modifier = Modifier
                            .weight(1f)
                            .height(98.dp)
                            .clip(RoundedCornerShape(14.dp))
                            .background(mood.tint)
                            .clickable { onQuickSearch(mood.query) },
                    ) {
                        // Right 72% monochrome-tinted catalog artwork
                        Box(
                            modifier = Modifier
                                .fillMaxHeight()
                                .fillMaxWidth(0.72f)
                                .align(Alignment.CenterEnd)
                                .background(mood.tint),
                        ) {
                            if (artUrl != null) {
                                AsyncImage(
                                    model = artUrl,
                                    contentDescription = null,
                                    contentScale = ContentScale.Crop,
                                    colorFilter = grayscaleFilter,
                                    modifier = Modifier
                                        .fillMaxSize()
                                        .alpha(0.68f),
                                )
                            }
                            Box(
                                modifier = Modifier
                                    .fillMaxSize()
                                    .background(mood.tint.copy(alpha = 0.42f)),
                            )
                            Box(
                                modifier = Modifier
                                    .fillMaxSize()
                                    .background(
                                        Brush.verticalGradient(
                                            listOf(
                                                Color.Black.copy(alpha = 0.12f),
                                                Color.Black.copy(alpha = 0.45f),
                                            )
                                        )
                                    ),
                            )
                        }

                        // Left 28% solid mood strip
                        Box(
                            modifier = Modifier
                                .fillMaxHeight()
                                .fillMaxWidth(0.28f)
                                .align(Alignment.CenterStart)
                                .background(mood.tint),
                        )

                        // Crisp white label top-left
                        Text(
                            text = mood.label,
                            color = Color.White,
                            fontWeight = FontWeight.Bold,
                            fontSize = 15.sp,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                            modifier = Modifier
                                .align(Alignment.TopStart)
                                .padding(12.dp),
                        )
                    }
                }
                if (pair.size == 1) {
                    Spacer(modifier = Modifier.weight(1f))
                }
            }
        }

        // Fresh Full-Length Releases Carousel
        if (allTracks.isNotEmpty()) {
            item {
                Spacer(modifier = Modifier.height(6.dp))
                Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                    Text(
                        text = "Fresh Releases",
                        style = MaterialTheme.typography.titleLarge.copy(fontWeight = FontWeight.Bold),
                        modifier = Modifier.padding(horizontal = 16.dp),
                    )
                    LazyRow(
                        contentPadding = PaddingValues(horizontal = 16.dp),
                        horizontalArrangement = Arrangement.spacedBy(12.dp),
                    ) {
                        items(allTracks.take(12), key = { "explore_rel_${it.id}" }) { track ->
                            Column(
                                modifier = Modifier
                                    .width(142.dp)
                                    .clickable { onPlayTrack(track, allTracks) },
                            ) {
                                ArtworkImage(
                                    url = track.artworkUrl,
                                    contentDescription = track.title,
                                    cornerRadius = 14.dp,
                                    modifier = Modifier.size(142.dp),
                                )
                                Spacer(modifier = Modifier.height(6.dp))
                                Text(
                                    text = track.title,
                                    style = MaterialTheme.typography.titleSmall,
                                    maxLines = 1,
                                    overflow = TextOverflow.Ellipsis,
                                )
                                Text(
                                    text = track.artist,
                                    style = MaterialTheme.typography.bodySmall,
                                    color = ext.subtleText,
                                    maxLines = 1,
                                    overflow = TextOverflow.Ellipsis,
                                )
                            }
                        }
                    }
                }
            }
        }

        // Regional & Language Scenes
        if (languageSections.isNotEmpty()) {
            val activeSection = languageSections.firstOrNull { it.id == selectedLangSectionId }
                ?: languageSections.first()
            item {
                Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                    Text(
                        text = "Regional Scenes",
                        style = MaterialTheme.typography.titleLarge.copy(fontWeight = FontWeight.Bold),
                        modifier = Modifier.padding(horizontal = 16.dp),
                    )
                    LazyRow(
                        contentPadding = PaddingValues(horizontal = 16.dp),
                        horizontalArrangement = Arrangement.spacedBy(8.dp),
                    ) {
                        items(languageSections, key = { it.id }) { sec ->
                            FilterChip(
                                selected = sec.id == activeSection.id,
                                onClick = { selectedLangSectionId = sec.id },
                                label = { Text(sec.title.removeSuffix(" Hits")) },
                            )
                        }
                    }
                    Column(modifier = Modifier.padding(horizontal = 12.dp)) {
                        activeSection.tracks.take(6).forEach { track ->
                            CompactTrackRow(
                                track = track,
                                isLiked = track.id in likedTrackIds,
                                onPlay = { onPlayTrack(track, activeSection.tracks) },
                                onPlayNext = { onPlayNext(track) },
                                onAddToQueue = { onAddToQueue(track) },
                                onToggleLike = { onToggleLike(track, track.id in likedTrackIds) },
                                onAddToPlaylist = { onAddToPlaylist(track) },
                                onDownloadOffline = { onDownloadOffline(track) },
                            )
                        }
                    }
                }
            }
        }
    }
}
