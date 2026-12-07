package com.wavechord.app.presentation.screens

import androidx.compose.foundation.Image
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
import androidx.compose.material.icons.rounded.Refresh
import androidx.compose.material3.Button
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.FilterChip
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import coil3.compose.AsyncImage
import com.wavechord.app.R
import com.wavechord.app.authentication.AuthUiState
import com.wavechord.app.presentation.HomeUiState
import com.wavechord.app.presentation.components.ArtworkImage
import com.wavechord.app.presentation.components.CompactTrackRow
import com.wavechord.app.presentation.components.MoodGraphicCard
import com.wavechord.app.presentation.components.TopPickEditorialCard
import com.wavechord.app.presentation.theme.LocalWaveChordColors
import com.wavechord.shared.core.Track
import java.util.Calendar

private fun greetingForHour(): String {
    val hour = Calendar.getInstance().get(Calendar.HOUR_OF_DAY)
    return when {
        hour < 12 -> "Good morning"
        hour < 17 -> "Good afternoon"
        else -> "Good evening"
    }
}

@Composable
fun HomeScreen(
    homeState: HomeUiState,
    authState: AuthUiState,
    recentlyPlayed: List<Track>,
    likedTrackIds: Set<String>,
    onRefresh: () -> Unit,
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
    val mixes = remember(homeState.sections) {
        homeState.sections.flatMap { it.playlists }
    }
    val languageSections = remember(homeState.sections) {
        homeState.sections.filter { it.id.startsWith("itunes_") }
    }
    var selectedLangSectionId by remember(languageSections) {
        mutableStateOf(languageSections.firstOrNull()?.id)
    }

    val recentOrQuickPicks = remember(recentlyPlayed, allTracks) {
        if (recentlyPlayed.isNotEmpty()) recentlyPlayed.take(12)
        else allTracks.drop(3).take(12)
    }

    LazyColumn(
        modifier = Modifier
            .fillMaxSize()
            .background(ext.canvasBackground),
        contentPadding = PaddingValues(bottom = 160.dp),
        verticalArrangement = Arrangement.spacedBy(24.dp),
    ) {
        // Minimal OLED Top Header with WaveChord Mark & Account Avatar
        item {
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(horizontal = 16.dp, vertical = 10.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.SpaceBetween,
            ) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Image(
                        painter = painterResource(R.drawable.ic_wavechord_logo),
                        contentDescription = "WaveChord",
                        modifier = Modifier
                            .size(30.dp)
                            .clip(RoundedCornerShape(8.dp)),
                    )
                    Spacer(modifier = Modifier.width(10.dp))
                    Column {
                        Text(
                            text = greetingForHour(),
                            style = MaterialTheme.typography.headlineSmall,
                        )
                        Text(
                            text = authState.activeProfile.displayName,
                            style = MaterialTheme.typography.bodySmall,
                            color = ext.subtleText,
                        )
                    }
                }
                Row(verticalAlignment = Alignment.CenterVertically) {
                    IconButton(onClick = onRefresh) {
                        Icon(Icons.Rounded.Refresh, contentDescription = "Refresh recommendations")
                    }
                    Box(
                        modifier = Modifier
                            .size(38.dp)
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
            }
        }

        if (homeState.isLoading && homeState.sections.isEmpty()) {
            item {
                Box(
                    modifier = Modifier
                        .fillMaxWidth()
                        .height(240.dp),
                    contentAlignment = Alignment.Center,
                ) {
                    CircularProgressIndicator(color = ext.accent)
                }
            }
        }

        if (homeState.errorMessage != null && homeState.sections.isEmpty()) {
            item {
                Surface(
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(horizontal = 16.dp),
                    shape = RoundedCornerShape(16.dp),
                    color = MaterialTheme.colorScheme.surfaceVariant,
                ) {
                    Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        Text("Offline or Catalog Unavailable", style = MaterialTheme.typography.titleMedium)
                        Text(homeState.errorMessage, style = MaterialTheme.typography.bodySmall, color = ext.subtleText)
                        Button(onClick = onRefresh) { Text("Retry") }
                    }
                }
            }
        }

        // Top Picks for You — Portrait Editorial + Mood Graphic Carousel
        if (allTracks.isNotEmpty() || mixes.isNotEmpty()) {
            item {
                Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                    Text(
                        text = "Top Picks for You",
                        style = MaterialTheme.typography.headlineSmall,
                        modifier = Modifier.padding(horizontal = 16.dp),
                    )
                    LazyRow(
                        contentPadding = PaddingValues(horizontal = 16.dp),
                        horizontalArrangement = Arrangement.spacedBy(14.dp),
                    ) {
                        allTracks.take(2).forEachIndexed { idx, track ->
                            item(key = "pick_${track.id}") {
                                TopPickEditorialCard(
                                    track = track,
                                    eyebrow = if (idx == 0) "New from ${track.artist}" else "Featured · ${track.artist}",
                                    onClick = { onPlayTrack(track, allTracks) },
                                )
                            }
                            if (idx == 0 && mixes.isNotEmpty()) {
                                val firstMix = mixes.first()
                                item(key = "mood_${firstMix.id}") {
                                    MoodGraphicCard(
                                        mix = firstMix,
                                        onClick = {
                                            firstMix.tracks.firstOrNull()?.let { onPlayTrack(it, firstMix.tracks) }
                                        },
                                    )
                                }
                            }
                        }
                        items(allTracks.drop(2).take(4), key = { "pick_extra_${it.id}" }) { track ->
                            TopPickEditorialCard(
                                track = track,
                                eyebrow = "Recommended · ${track.artist}",
                                onClick = { onPlayTrack(track, allTracks) },
                            )
                        }
                    }
                }
            }
        }

        // Recents / Quick Picks — Horizontal Paged 4-Row Columns
        if (recentOrQuickPicks.isNotEmpty()) {
            val columns = recentOrQuickPicks.chunked(4)
            item {
                Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    Text(
                        text = if (recentlyPlayed.isNotEmpty()) "Recents" else "Quick Picks",
                        style = MaterialTheme.typography.headlineSmall,
                        modifier = Modifier.padding(horizontal = 16.dp),
                    )
                    LazyRow(
                        contentPadding = PaddingValues(horizontal = 16.dp),
                        horizontalArrangement = Arrangement.spacedBy(16.dp),
                    ) {
                        items(columns) { colTracks ->
                            Column(
                                modifier = Modifier.width(310.dp),
                                verticalArrangement = Arrangement.spacedBy(4.dp),
                            ) {
                                colTracks.forEach { track ->
                                    CompactTrackRow(
                                        track = track,
                                        isLiked = track.id in likedTrackIds,
                                        onPlay = { onPlayTrack(track, recentOrQuickPicks) },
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

        // Regional Language Collections
        if (languageSections.isNotEmpty()) {
            val activeSection = languageSections.firstOrNull { it.id == selectedLangSectionId }
                ?: languageSections.first()
            item {
                Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                    Text(
                        text = "Regional & Language Mixes",
                        style = MaterialTheme.typography.titleLarge,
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
                            )
                        }
                    }
                }
            }
        }

        // Recommended Albums
        val albums = homeState.sections.flatMap { it.albums }.distinctBy { it.id }
        if (albums.isNotEmpty()) {
            item {
                Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                    Text(
                        text = "Recommended Albums",
                        style = MaterialTheme.typography.titleLarge,
                        modifier = Modifier.padding(horizontal = 16.dp),
                    )
                    LazyRow(
                        contentPadding = PaddingValues(horizontal = 16.dp),
                        horizontalArrangement = Arrangement.spacedBy(14.dp),
                    ) {
                        items(albums.take(10), key = { it.id }) { album ->
                            Column(
                                modifier = Modifier
                                    .width(142.dp)
                                    .clickable { onQuickSearch("${album.title} ${album.artist}") },
                            ) {
                                ArtworkImage(
                                    url = album.artworkUrl,
                                    contentDescription = album.title,
                                    cornerRadius = 16.dp,
                                    modifier = Modifier.size(142.dp),
                                )
                                Spacer(modifier = Modifier.height(6.dp))
                                Text(
                                    text = album.title,
                                    style = MaterialTheme.typography.titleMedium,
                                    maxLines = 1,
                                    overflow = TextOverflow.Ellipsis,
                                )
                                Text(
                                    text = album.artist,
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
    }
}
