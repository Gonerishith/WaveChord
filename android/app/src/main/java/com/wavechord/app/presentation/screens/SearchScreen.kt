package com.wavechord.app.presentation.screens

import android.content.Intent
import android.speech.RecognizerIntent
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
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
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.AccountCircle
import androidx.compose.material.icons.rounded.CheckCircle
import androidx.compose.material.icons.rounded.Clear
import androidx.compose.material.icons.rounded.Close
import androidx.compose.material.icons.rounded.Mic
import androidx.compose.material.icons.rounded.Search
import androidx.compose.material.icons.rounded.Sensors
import androidx.compose.material3.AssistChip
import androidx.compose.material3.FilterChip
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import coil3.compose.AsyncImage
import com.wavechord.app.authentication.AuthUiState
import com.wavechord.app.presentation.SearchFilter
import com.wavechord.app.presentation.SearchUiState
import com.wavechord.app.presentation.components.ArtworkImage
import com.wavechord.app.presentation.components.CompactTrackRow
import com.wavechord.app.presentation.theme.LocalWaveChordColors
import com.wavechord.shared.core.Playlist
import com.wavechord.shared.core.Track

private enum class SearchScopeTab(val label: String) {
    CATALOG("Catalog"),
    LIBRARY("Library"),
    SOURCES("Sources"),
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
fun SearchScreen(
    searchState: SearchUiState,
    authState: AuthUiState,
    recentSearches: List<String>,
    likedTracks: List<Track>,
    playlists: List<Playlist>,
    localTracks: List<Track>,
    offlineTracks: List<Track>,
    likedTrackIds: Set<String>,
    onQueryChange: (String) -> Unit,
    onSubmitQuery: (String) -> Unit,
    onSelectFilter: (SearchFilter) -> Unit,
    onRemoveRecentSearch: (String) -> Unit,
    onClearHistory: () -> Unit,
    onOpenSettings: () -> Unit,
    onPlayTrack: (Track, List<Track>) -> Unit,
    onPlayNext: (Track) -> Unit,
    onAddToQueue: (Track) -> Unit,
    onToggleLike: (Track, Boolean) -> Unit,
    onAddToPlaylist: (Track) -> Unit,
    onDownloadOffline: (Track) -> Unit,
) {
    val ext = LocalWaveChordColors.current
    var scopeTab by remember { mutableStateOf(SearchScopeTab.CATALOG) }
    val trendingQueries = listOf("Telugu Hits", "Arijit Singh", "Anirudh Ravichander", "Lo-Fi Synth", "K-Pop", "Classical Piano")

    val voiceLauncher = rememberLauncherForActivityResult(
        ActivityResultContracts.StartActivityForResult()
    ) { res ->
        val spoken = res.data?.getStringArrayListExtra(RecognizerIntent.EXTRA_RESULTS)?.firstOrNull()
        if (!spoken.isNullOrBlank()) onSubmitQuery(spoken)
    }

    val personalLibraryTracks = remember(likedTracks, localTracks, offlineTracks) {
        (likedTracks + localTracks + offlineTracks).distinctBy { it.id }
    }

    val libraryFilteredTracks = remember(personalLibraryTracks, searchState.query) {
        val q = searchState.query.trim()
        if (q.isBlank()) personalLibraryTracks.take(20)
        else personalLibraryTracks.filter {
            it.title.contains(q, ignoreCase = true) ||
                it.artist.contains(q, ignoreCase = true) ||
                it.album.contains(q, ignoreCase = true)
        }
    }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(ext.canvasBackground),
    ) {
        // Top Pill Search Bar + Circular Profile Avatar
        Column(modifier = Modifier.padding(horizontal = 16.dp, vertical = 10.dp)) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(10.dp),
            ) {
                Row(
                    modifier = Modifier
                        .weight(1f)
                        .height(46.dp)
                        .clip(CircleShape)
                        .background(MaterialTheme.colorScheme.surfaceVariant.copy(alpha = 0.72f))
                        .border(1.dp, ext.glassBorder, CircleShape)
                        .padding(horizontal = 14.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Icon(
                        imageVector = Icons.Rounded.Search,
                        contentDescription = null,
                        tint = ext.subtleText,
                        modifier = Modifier.size(20.dp),
                    )
                    Spacer(modifier = Modifier.width(10.dp))
                    Box(modifier = Modifier.weight(1f), contentAlignment = Alignment.CenterStart) {
                        if (searchState.query.isEmpty()) {
                            Text(
                                text = "Artists, Songs, Lyrics and More",
                                color = ext.subtleText,
                                fontSize = 15.sp,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis,
                            )
                        }
                        BasicTextField(
                            value = searchState.query,
                            onValueChange = onQueryChange,
                            singleLine = true,
                            textStyle = MaterialTheme.typography.bodyLarge.copy(
                                color = MaterialTheme.colorScheme.onSurface,
                                fontSize = 15.sp,
                            ),
                            cursorBrush = SolidColor(ext.accent),
                            keyboardOptions = KeyboardOptions(imeAction = ImeAction.Search),
                            keyboardActions = KeyboardActions(onSearch = { onSubmitQuery(searchState.query) }),
                            modifier = Modifier.fillMaxWidth(),
                        )
                    }
                    if (searchState.query.isNotEmpty()) {
                        IconButton(
                            onClick = { onQueryChange("") },
                            modifier = Modifier.size(30.dp),
                        ) {
                            Icon(Icons.Rounded.Clear, contentDescription = "Clear search", modifier = Modifier.size(18.dp))
                        }
                    } else {
                        IconButton(
                            onClick = {
                                val intent = Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH).apply {
                                    putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
                                    putExtra(RecognizerIntent.EXTRA_PROMPT, "Search WaveChord")
                                }
                                runCatching { voiceLauncher.launch(intent) }
                            },
                            modifier = Modifier.size(30.dp),
                        ) {
                            Icon(Icons.Rounded.Mic, contentDescription = "Voice search", tint = ext.subtleText, modifier = Modifier.size(18.dp))
                        }
                    }
                }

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

            Spacer(modifier = Modifier.height(12.dp))

            // 3-Segment Capsule Switcher (Catalog | Library | Sources)
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .clip(CircleShape)
                    .background(MaterialTheme.colorScheme.surfaceVariant.copy(alpha = 0.65f))
                    .border(1.dp, ext.glassBorder, CircleShape)
                    .padding(4.dp),
            ) {
                SearchScopeTab.entries.forEach { tab ->
                    val selected = scopeTab == tab
                    Box(
                        modifier = Modifier
                            .weight(1f)
                            .clip(CircleShape)
                            .background(
                                if (selected) MaterialTheme.colorScheme.onSurface.copy(alpha = 0.16f)
                                else Color.Transparent
                            )
                            .clickable { scopeTab = tab }
                            .padding(vertical = 8.dp),
                        contentAlignment = Alignment.Center,
                    ) {
                        Text(
                            text = tab.label,
                            fontSize = 13.sp,
                            fontWeight = FontWeight.SemiBold,
                            color = if (selected) MaterialTheme.colorScheme.onSurface else ext.subtleText,
                        )
                    }
                }
            }

            if (scopeTab == SearchScopeTab.CATALOG && searchState.isSearching) {
                Spacer(modifier = Modifier.height(8.dp))
                LinearProgressIndicator(modifier = Modifier.fillMaxWidth(), color = ext.accent)
            }
        }

        if (scopeTab == SearchScopeTab.CATALOG && searchState.query.isNotBlank()) {
            LazyRow(
                contentPadding = PaddingValues(horizontal = 16.dp),
                horizontalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                items(SearchFilter.entries) { filter ->
                    FilterChip(
                        selected = searchState.filter == filter,
                        onClick = { onSelectFilter(filter) },
                        label = { Text(filter.label) },
                    )
                }
            }
        }

        LazyColumn(
            modifier = Modifier.fillMaxSize(),
            contentPadding = PaddingValues(start = 16.dp, end = 16.dp, top = 8.dp, bottom = 172.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            when (scopeTab) {
                SearchScopeTab.CATALOG -> {
                    if (searchState.query.isBlank()) {
                        if (recentSearches.isNotEmpty()) {
                            item {
                                Row(
                                    modifier = Modifier.fillMaxWidth(),
                                    horizontalArrangement = Arrangement.SpaceBetween,
                                    verticalAlignment = Alignment.CenterVertically,
                                ) {
                                    Text(
                                        text = "Recent searches",
                                        style = MaterialTheme.typography.titleLarge.copy(fontWeight = FontWeight.Bold),
                                    )
                                    TextButton(onClick = onClearHistory) { Text("Clear") }
                                }
                            }
                            items(recentSearches, key = { "recent_$it" }) { term ->
                                val artHit = remember(term, personalLibraryTracks) {
                                    personalLibraryTracks.firstOrNull {
                                        it.title.contains(term, ignoreCase = true) ||
                                            it.artist.contains(term, ignoreCase = true)
                                    }
                                }
                                Column {
                                    Row(
                                        modifier = Modifier
                                            .fillMaxWidth()
                                            .clip(RoundedCornerShape(10.dp))
                                            .clickable { onSubmitQuery(term) }
                                            .padding(vertical = 8.dp),
                                        verticalAlignment = Alignment.CenterVertically,
                                    ) {
                                        ArtworkImage(
                                            url = artHit?.artworkUrl,
                                            contentDescription = term,
                                            cornerRadius = 8.dp,
                                            modifier = Modifier.size(48.dp),
                                        )
                                        Spacer(modifier = Modifier.width(12.dp))
                                        Column(modifier = Modifier.weight(1f)) {
                                            Text(
                                                text = term,
                                                style = MaterialTheme.typography.titleMedium.copy(fontWeight = FontWeight.SemiBold),
                                                maxLines = 1,
                                                overflow = TextOverflow.Ellipsis,
                                            )
                                            Text(
                                                text = artHit?.artist ?: "Recent search",
                                                style = MaterialTheme.typography.bodySmall,
                                                color = ext.subtleText,
                                                maxLines = 1,
                                                overflow = TextOverflow.Ellipsis,
                                            )
                                        }
                                        IconButton(onClick = { onRemoveRecentSearch(term) }) {
                                            Icon(
                                                imageVector = Icons.Rounded.Close,
                                                contentDescription = "Remove $term",
                                                tint = ext.subtleText,
                                                modifier = Modifier.size(18.dp),
                                            )
                                        }
                                    }
                                    HorizontalDivider(color = ext.glassBorder.copy(alpha = 0.5f))
                                }
                            }
                        }

                        item {
                            Spacer(modifier = Modifier.height(6.dp))
                            Text(
                                text = "Trending Searches",
                                style = MaterialTheme.typography.titleMedium.copy(fontWeight = FontWeight.Bold),
                            )
                            Spacer(modifier = Modifier.height(8.dp))
                            FlowRow(
                                horizontalArrangement = Arrangement.spacedBy(8.dp),
                                verticalArrangement = Arrangement.spacedBy(8.dp),
                            ) {
                                trendingQueries.forEach { q ->
                                    AssistChip(onClick = { onSubmitQuery(q) }, label = { Text(q) })
                                }
                            }
                        }
                    } else {
                        searchState.result.providerNotices.forEach { notice ->
                            item {
                                Surface(
                                    shape = RoundedCornerShape(12.dp),
                                    color = MaterialTheme.colorScheme.surfaceVariant,
                                ) {
                                    Text(
                                        text = notice,
                                        style = MaterialTheme.typography.bodySmall,
                                        color = ext.subtleText,
                                        modifier = Modifier.padding(12.dp),
                                    )
                                }
                            }
                        }

                        if ((searchState.filter == SearchFilter.ALL || searchState.filter == SearchFilter.ARTISTS) && searchState.result.artists.isNotEmpty()) {
                            item {
                                Text("Artists", style = MaterialTheme.typography.titleMedium)
                                Spacer(modifier = Modifier.height(8.dp))
                                LazyRow(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                                    items(searchState.result.artists, key = { it.id }) { artist ->
                                        Column(
                                            horizontalAlignment = Alignment.CenterHorizontally,
                                            modifier = Modifier
                                                .width(88.dp)
                                                .clickable { onSubmitQuery(artist.name) },
                                        ) {
                                            ArtworkImage(
                                                url = artist.artworkUrl,
                                                contentDescription = artist.name,
                                                cornerRadius = 40.dp,
                                                modifier = Modifier.size(72.dp).clip(CircleShape),
                                            )
                                            Spacer(modifier = Modifier.height(4.dp))
                                            Text(artist.name, style = MaterialTheme.typography.bodySmall, maxLines = 1, overflow = TextOverflow.Ellipsis)
                                        }
                                    }
                                }
                            }
                        }

                        if ((searchState.filter == SearchFilter.ALL || searchState.filter == SearchFilter.ALBUMS) && searchState.result.albums.isNotEmpty()) {
                            item {
                                Text("Albums", style = MaterialTheme.typography.titleMedium)
                                Spacer(modifier = Modifier.height(8.dp))
                                LazyRow(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                                    items(searchState.result.albums, key = { it.id }) { album ->
                                        Column(
                                            modifier = Modifier
                                                .width(124.dp)
                                                .clickable { onSubmitQuery("${album.title} ${album.artist}") },
                                        ) {
                                            ArtworkImage(
                                                url = album.artworkUrl,
                                                contentDescription = album.title,
                                                cornerRadius = 14.dp,
                                                modifier = Modifier.size(124.dp),
                                            )
                                            Spacer(modifier = Modifier.height(4.dp))
                                            Text(album.title, style = MaterialTheme.typography.bodySmall, maxLines = 1, overflow = TextOverflow.Ellipsis)
                                        }
                                    }
                                }
                            }
                        }

                        if (searchState.filter == SearchFilter.ALL || searchState.filter == SearchFilter.SONGS) {
                            val tracks = searchState.result.tracks
                            if (tracks.isNotEmpty()) {
                                item { Text("Songs", style = MaterialTheme.typography.titleMedium) }
                                items(tracks, key = { it.id }) { track ->
                                    CompactTrackRow(
                                        track = track,
                                        isLiked = track.id in likedTrackIds,
                                        onPlay = { onPlayTrack(track, tracks) },
                                        onPlayNext = { onPlayNext(track) },
                                        onAddToQueue = { onAddToQueue(track) },
                                        onToggleLike = { onToggleLike(track, track.id in likedTrackIds) },
                                        onAddToPlaylist = { onAddToPlaylist(track) },
                                        onDownloadOffline = { onDownloadOffline(track) },
                                    )
                                }
                            }
                        }

                        if ((searchState.filter == SearchFilter.ALL || searchState.filter == SearchFilter.VIDEOS) && searchState.result.videos.isNotEmpty()) {
                            val videos = searchState.result.videos
                            item { Text("Official YouTube Videos (Foreground Only)", style = MaterialTheme.typography.titleMedium) }
                            items(videos, key = { it.id }) { video ->
                                CompactTrackRow(
                                    track = video,
                                    isLiked = video.id in likedTrackIds,
                                    onPlay = { onPlayTrack(video, videos) },
                                    onPlayNext = { onPlayNext(video) },
                                    onAddToQueue = { onAddToQueue(video) },
                                    onToggleLike = { onToggleLike(video, video.id in likedTrackIds) },
                                )
                            }
                        }
                    }
                }

                SearchScopeTab.LIBRARY -> {
                    val matchedPlaylists = playlists.filter {
                        searchState.query.isBlank() || it.name.contains(searchState.query, ignoreCase = true)
                    }
                    if (matchedPlaylists.isNotEmpty()) {
                        item {
                            Text("Playlists", style = MaterialTheme.typography.titleMedium.copy(fontWeight = FontWeight.Bold))
                        }
                        items(matchedPlaylists, key = { "lib_pl_${it.id}" }) { pl ->
                            Row(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .clip(RoundedCornerShape(12.dp))
                                    .clickable { pl.tracks.firstOrNull()?.let { onPlayTrack(it, pl.tracks) } }
                                    .padding(vertical = 8.dp),
                                verticalAlignment = Alignment.CenterVertically,
                            ) {
                                ArtworkImage(pl.artworkUrl ?: pl.tracks.firstOrNull()?.artworkUrl, pl.name, cornerRadius = 10.dp, modifier = Modifier.size(48.dp))
                                Spacer(modifier = Modifier.width(12.dp))
                                Column {
                                    Text(pl.name, style = MaterialTheme.typography.titleMedium)
                                    Text("${pl.tracks.size} tracks", style = MaterialTheme.typography.bodySmall, color = ext.subtleText)
                                }
                            }
                        }
                    }

                    item {
                        Text("Saved & Device Tracks", style = MaterialTheme.typography.titleMedium.copy(fontWeight = FontWeight.Bold))
                    }
                    if (libraryFilteredTracks.isEmpty()) {
                        item {
                            Text(
                                "No matching songs found in your local, offline, or liked library.",
                                style = MaterialTheme.typography.bodySmall,
                                color = ext.subtleText,
                            )
                        }
                    } else {
                        items(libraryFilteredTracks, key = { "lib_tr_${it.id}" }) { track ->
                            CompactTrackRow(
                                track = track,
                                isLiked = track.id in likedTrackIds,
                                onPlay = { onPlayTrack(track, libraryFilteredTracks) },
                                onPlayNext = { onPlayNext(track) },
                                onAddToQueue = { onAddToQueue(track) },
                                onToggleLike = { onToggleLike(track, track.id in likedTrackIds) },
                            )
                        }
                    }
                }

                SearchScopeTab.SOURCES -> {
                    item {
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            Text("Music Sources", style = MaterialTheme.typography.titleMedium.copy(fontWeight = FontWeight.Bold))
                            TextButton(onClick = onOpenSettings) { Text("Account Settings") }
                        }
                    }
                    val sourceItems = listOf(
                        Triple("Audius Full-Length Audio", "Active · Lossless & Creator Direct Streams", true),
                        Triple("iTunes Regional Catalog", "Active · Search & Official Artwork", true),
                        Triple(
                            "YouTube Music (OAuth)",
                            if (authState.isGuest) "Sign in with Google in Settings to sync playlists & library"
                            else "Connected for ${authState.activeProfile.displayName}",
                            !authState.isGuest,
                        ),
                        Triple("LRCLIB Synced Lyrics", "Active · Timestamped LRC & Word-by-Word", true),
                        Triple("Local & SAF Device Audio", "Active · ${localTracks.size} indexed files", true),
                    )
                    items(sourceItems, key = { it.first }) { (title, desc, ready) ->
                        Surface(
                            shape = RoundedCornerShape(16.dp),
                            color = MaterialTheme.colorScheme.surfaceVariant.copy(alpha = 0.6f),
                            modifier = Modifier.fillMaxWidth(),
                        ) {
                            Row(
                                modifier = Modifier.padding(14.dp),
                                verticalAlignment = Alignment.CenterVertically,
                            ) {
                                Icon(
                                    imageVector = if (ready) Icons.Rounded.CheckCircle else Icons.Rounded.Sensors,
                                    contentDescription = null,
                                    tint = if (ready) ext.accent else ext.subtleText,
                                )
                                Spacer(modifier = Modifier.width(12.dp))
                                Column {
                                    Text(title, style = MaterialTheme.typography.titleSmall.copy(fontWeight = FontWeight.Bold))
                                    Text(desc, style = MaterialTheme.typography.bodySmall, color = ext.subtleText)
                                }
                            }
                        }
                    }
                }
            }
        }
    }
}
