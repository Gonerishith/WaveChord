package com.wavechord.app.presentation.screens

import android.net.Uri
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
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
import androidx.compose.material.icons.automirrored.rounded.ArrowBack
import androidx.compose.material.icons.automirrored.rounded.KeyboardArrowRight
import androidx.compose.material.icons.rounded.AccountCircle
import androidx.compose.material.icons.rounded.Add
import androidx.compose.material.icons.rounded.Delete
import androidx.compose.material.icons.rounded.Download
import androidx.compose.material.icons.rounded.Folder
import androidx.compose.material.icons.rounded.FolderOpen
import androidx.compose.material.icons.rounded.History
import androidx.compose.material.icons.rounded.LibraryMusic
import androidx.compose.material.icons.rounded.Sync
import androidx.compose.material.icons.rounded.ThumbUp
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.FilterChip
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.ScrollableTabRow
import androidx.compose.material3.Tab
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
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import coil3.compose.AsyncImage
import com.wavechord.app.authentication.AuthUiState
import com.wavechord.app.presentation.components.ArtworkImage
import com.wavechord.app.presentation.components.CompactTrackRow
import com.wavechord.app.presentation.theme.LocalWaveChordColors
import com.wavechord.shared.core.ListeningStatistics
import com.wavechord.shared.core.Playlist
import com.wavechord.shared.core.ProviderId
import com.wavechord.shared.core.Track
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

enum class LibraryTab(val title: String) {
    PLAYLISTS("Playlists"),
    LIKED("Liked"),
    SONGS("Songs"),
    RECENT("Recent"),
    LOCAL("Local"),
    OFFLINE("Offline"),
    ARTISTS("Artists"),
    ALBUMS("Albums"),
}

enum class LibrarySort(val label: String) {
    NAME("Name"),
    ARTIST("Artist"),
    DURATION("Duration"),
}

@Composable
private fun PlaylistCollageArtwork(
    tracks: List<Track>,
    fallbackUrl: String?,
    alt: String,
    modifier: Modifier = Modifier,
) {
    val artUrls = remember(tracks) {
        tracks.mapNotNull { it.artworkUrl }.distinct().take(4)
    }
    if (artUrls.size >= 4) {
        Column(
            modifier = modifier.clip(RoundedCornerShape(16.dp)),
        ) {
            Row(modifier = Modifier.weight(1f)) {
                ArtworkImage(artUrls[0], alt, cornerRadius = 0.dp, modifier = Modifier.weight(1f).fillMaxSize())
                ArtworkImage(artUrls[1], alt, cornerRadius = 0.dp, modifier = Modifier.weight(1f).fillMaxSize())
            }
            Row(modifier = Modifier.weight(1f)) {
                ArtworkImage(artUrls[2], alt, cornerRadius = 0.dp, modifier = Modifier.weight(1f).fillMaxSize())
                ArtworkImage(artUrls[3], alt, cornerRadius = 0.dp, modifier = Modifier.weight(1f).fillMaxSize())
            }
        }
    } else {
        ArtworkImage(
            url = artUrls.firstOrNull() ?: fallbackUrl,
            contentDescription = alt,
            cornerRadius = 16.dp,
            modifier = modifier,
        )
    }
}

@Composable
private fun LibraryChevronRow(
    icon: ImageVector,
    label: String,
    trailingCount: Int? = null,
    onClick: () -> Unit,
) {
    val ext = LocalWaveChordColors.current
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .clickable(onClick = onClick)
            .padding(horizontal = 16.dp, vertical = 14.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Icon(
            imageVector = icon,
            contentDescription = null,
            modifier = Modifier.size(22.dp),
        )
        Spacer(modifier = Modifier.width(16.dp))
        Text(
            text = label,
            style = MaterialTheme.typography.titleMedium.copy(fontSize = 17.sp),
            modifier = Modifier.weight(1f),
        )
        if (trailingCount != null && trailingCount > 0) {
            Text(
                text = trailingCount.toString(),
                style = MaterialTheme.typography.bodySmall,
                color = ext.subtleText,
            )
            Spacer(modifier = Modifier.width(6.dp))
        }
        Icon(
            imageVector = Icons.AutoMirrored.Rounded.KeyboardArrowRight,
            contentDescription = null,
            tint = ext.subtleText,
            modifier = Modifier.size(22.dp),
        )
    }
}

@Composable
fun LibraryScreen(
    authState: AuthUiState,
    listeningStats: ListeningStatistics,
    playlists: List<Playlist>,
    likedTracks: List<Track>,
    recentlyPlayed: List<Track>,
    localTracks: List<Track>,
    offlineTracks: List<Track>,
    onOpenStats: () -> Unit,
    onOpenSettings: () -> Unit,
    onPlayTrack: (Track, List<Track>) -> Unit,
    onPlayNext: (Track) -> Unit,
    onAddToQueue: (Track) -> Unit,
    onToggleLike: (Track, Boolean) -> Unit,
    onCreatePlaylist: (String) -> Unit,
    onDeletePlaylist: (String) -> Unit,
    onScanLocalMedia: () -> Unit,
    onImportLocalFolder: (Uri) -> Unit,
    onSyncAccounts: () -> Unit,
    onRemoveOffline: (String) -> Unit,
) {
    val ext = LocalWaveChordColors.current
    var selectedTab by remember { mutableStateOf<LibraryTab?>(null) }
    var sortOrder by remember { mutableStateOf(LibrarySort.NAME) }
    var filterText by remember { mutableStateOf("") }
    var showCreateDialog by remember { mutableStateOf(false) }
    var newPlaylistName by remember { mutableStateOf("") }

    val safLauncher = rememberLauncherForActivityResult(
        ActivityResultContracts.OpenDocumentTree()
    ) { uri ->
        if (uri != null) onImportLocalFolder(uri)
    }

    val likedIds = remember(likedTracks) { likedTracks.map { it.id }.toSet() }
    val allSongs = remember(likedTracks, recentlyPlayed, localTracks, offlineTracks) {
        (likedTracks + recentlyPlayed + localTracks + offlineTracks).distinctBy { it.id }
    }

    val totalMinutes = remember(listeningStats) {
        (listeningStats.totalListeningMs / 60_000L).toInt()
    }
    val totalPlays = remember(listeningStats) {
        listeningStats.topTracks.sumOf { it.playCount }
    }
    val memberSince = remember(authState.activeProfile.connectedAtEpochMs) {
        val ts = if (authState.activeProfile.connectedAtEpochMs > 0L) {
            authState.activeProfile.connectedAtEpochMs
        } else {
            System.currentTimeMillis()
        }
        SimpleDateFormat("MM/yy", Locale.getDefault()).format(Date(ts))
    }

    fun applyFilterAndSort(tracks: List<Track>): List<Track> {
        val filtered = if (filterText.isBlank()) tracks
        else tracks.filter {
            it.title.contains(filterText, ignoreCase = true) ||
                it.artist.contains(filterText, ignoreCase = true) ||
                it.album.contains(filterText, ignoreCase = true)
        }
        return when (sortOrder) {
            LibrarySort.NAME -> filtered.sortedBy { it.title.lowercase() }
            LibrarySort.ARTIST -> filtered.sortedBy { it.artist.lowercase() }
            LibrarySort.DURATION -> filtered.sortedByDescending { it.durationMs }
        }
    }

    if (selectedTab == null) {
        // OVERVIEW MODE matching BitChord Reference Screenshots 3 & 4
        LazyColumn(
            modifier = Modifier
                .fillMaxSize()
                .background(ext.canvasBackground),
            contentPadding = PaddingValues(bottom = 172.dp),
            verticalArrangement = Arrangement.spacedBy(20.dp),
        ) {
            // Top Frosted History + Profile Capsule + Bold Library Header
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
                        Row(
                            modifier = Modifier
                                .clip(CircleShape)
                                .background(MaterialTheme.colorScheme.surfaceVariant.copy(alpha = 0.65f))
                                .border(1.dp, ext.glassBorder, CircleShape)
                                .padding(horizontal = 6.dp, vertical = 4.dp),
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            IconButton(
                                onClick = { selectedTab = LibraryTab.RECENT },
                                modifier = Modifier.size(36.dp),
                            ) {
                                Icon(Icons.Rounded.History, contentDescription = "Listening history")
                            }
                            Box(
                                modifier = Modifier
                                    .width(1.dp)
                                    .height(20.dp)
                                    .background(ext.glassBorder),
                            )
                            Spacer(modifier = Modifier.width(6.dp))
                            Box(
                                modifier = Modifier
                                    .size(34.dp)
                                    .clip(CircleShape)
                                    .background(MaterialTheme.colorScheme.surface)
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
                                    Icon(
                                        Icons.Rounded.AccountCircle,
                                        contentDescription = "Account Profile",
                                        modifier = Modifier.size(20.dp),
                                    )
                                }
                            }
                        }
                    }

                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.SpaceBetween,
                    ) {
                        Text(
                            text = "Library",
                            style = MaterialTheme.typography.displaySmall.copy(
                                fontWeight = FontWeight.ExtraBold,
                                fontSize = 32.sp,
                            ),
                        )
                        Row {
                            IconButton(onClick = onSyncAccounts) {
                                Icon(Icons.Rounded.Sync, contentDescription = "Sync connected accounts")
                            }
                            IconButton(onClick = { showCreateDialog = true }) {
                                Icon(Icons.Rounded.Add, contentDescription = "Create playlist")
                            }
                        }
                    }
                }
            }

            // Your Listening Experience Gradient Stat Cards
            item {
                LazyRow(
                    contentPadding = PaddingValues(horizontal = 16.dp),
                    horizontalArrangement = Arrangement.spacedBy(14.dp),
                ) {
                    item {
                        Box(
                            modifier = Modifier
                                .width(310.dp)
                                .height(188.dp)
                                .clip(RoundedCornerShape(20.dp))
                                .background(
                                    Brush.linearGradient(
                                        listOf(Color(0xFF131B2E), Color(0xFF193A52), Color(0xFF101722))
                                    )
                                )
                                .border(1.dp, Color.White.copy(alpha = 0.12f), RoundedCornerShape(20.dp))
                                .clickable(onClick = onOpenStats)
                                .padding(18.dp),
                        ) {
                            Column(
                                modifier = Modifier.fillMaxSize(),
                                verticalArrangement = Arrangement.SpaceBetween,
                            ) {
                                Row(
                                    modifier = Modifier.fillMaxWidth(),
                                    horizontalArrangement = Arrangement.SpaceBetween,
                                    verticalAlignment = Alignment.CenterVertically,
                                ) {
                                    Text(
                                        text = "YOUR LISTENING EXPERIENCE",
                                        color = Color.White.copy(alpha = 0.78f),
                                        fontSize = 11.sp,
                                        fontWeight = FontWeight.SemiBold,
                                        letterSpacing = 1.1.sp,
                                    )
                                    WaveTripleStackGlyph(
                                        modifier = Modifier.size(width = 28.dp, height = 20.dp),
                                    )
                                }
                                Column {
                                    Text(
                                        text = "%,d".format(totalMinutes),
                                        color = Color.White,
                                        fontSize = 36.sp,
                                        fontWeight = FontWeight.Bold,
                                    )
                                    Text(
                                        text = "MINUTES LISTENED",
                                        color = Color.White.copy(alpha = 0.78f),
                                        fontSize = 11.sp,
                                        letterSpacing = 1.sp,
                                    )
                                }
                                Row(
                                    modifier = Modifier.fillMaxWidth(),
                                    horizontalArrangement = Arrangement.SpaceBetween,
                                    verticalAlignment = Alignment.Bottom,
                                ) {
                                    Column(modifier = Modifier.weight(1f)) {
                                        Text(
                                            text = authState.activeProfile.displayName.uppercase(),
                                            color = Color.White,
                                            fontSize = 12.sp,
                                            fontWeight = FontWeight.Bold,
                                            maxLines = 1,
                                            overflow = TextOverflow.Ellipsis,
                                        )
                                        Text(
                                            text = "%,d plays · All time".format(totalPlays),
                                            color = Color.White.copy(alpha = 0.72f),
                                            fontSize = 11.sp,
                                        )
                                    }
                                    Column(horizontalAlignment = Alignment.End) {
                                        Text(
                                            text = "MEMBER SINCE",
                                            color = Color.White.copy(alpha = 0.6f),
                                            fontSize = 10.sp,
                                        )
                                        Text(
                                            text = memberSince,
                                            color = Color.White,
                                            fontSize = 13.sp,
                                            fontWeight = FontWeight.SemiBold,
                                        )
                                    }
                                }
                            }
                        }
                    }

                    item {
                        val topTrack = listeningStats.topTracks.firstOrNull()
                        Box(
                            modifier = Modifier
                                .width(276.dp)
                                .height(188.dp)
                                .clip(RoundedCornerShape(20.dp))
                                .background(
                                    Brush.linearGradient(
                                        listOf(Color(0xFF1E1730), Color(0xFF32214A), Color(0xFF181822))
                                    )
                                )
                                .border(1.dp, Color.White.copy(alpha = 0.12f), RoundedCornerShape(20.dp))
                                .clickable(onClick = onOpenStats)
                                .padding(18.dp),
                        ) {
                            Column(
                                modifier = Modifier.fillMaxSize(),
                                verticalArrangement = Arrangement.SpaceBetween,
                            ) {
                                Row(
                                    modifier = Modifier.fillMaxWidth(),
                                    horizontalArrangement = Arrangement.SpaceBetween,
                                    verticalAlignment = Alignment.CenterVertically,
                                ) {
                                    Text(
                                        text = "YOUR LISTENING EXPERIENCE",
                                        color = Color.White.copy(alpha = 0.78f),
                                        fontSize = 11.sp,
                                        fontWeight = FontWeight.SemiBold,
                                        letterSpacing = 1.1.sp,
                                    )
                                    WaveTripleStackGlyph(
                                        modifier = Modifier.size(width = 28.dp, height = 20.dp),
                                    )
                                }
                                Column {
                                    Text(
                                        text = topTrack?.track?.title ?: "No plays yet",
                                        color = Color.White,
                                        fontSize = 22.sp,
                                        fontWeight = FontWeight.Bold,
                                        maxLines = 2,
                                        overflow = TextOverflow.Ellipsis,
                                    )
                                    Spacer(modifier = Modifier.height(4.dp))
                                    Text(
                                        text = "TOP SONG",
                                        color = Color.White.copy(alpha = 0.78f),
                                        fontSize = 11.sp,
                                        letterSpacing = 1.sp,
                                    )
                                }
                                Text(
                                    text = topTrack?.let { "${it.track.artist} · ${it.playCount} plays" }
                                        ?: "Play music to see stats",
                                    color = Color.White.copy(alpha = 0.78f),
                                    fontSize = 12.sp,
                                    maxLines = 1,
                                    overflow = TextOverflow.Ellipsis,
                                )
                            }
                        }
                    }
                }
            }

            // Hairline-Divided Chevron Rows
            item {
                Column(modifier = Modifier.fillMaxWidth()) {
                    HorizontalDivider(color = ext.glassBorder)
                    LibraryChevronRow(
                        icon = Icons.Rounded.Download,
                        label = "Downloads",
                        trailingCount = offlineTracks.size,
                        onClick = { selectedTab = LibraryTab.OFFLINE },
                    )
                    HorizontalDivider(color = ext.glassBorder)
                    LibraryChevronRow(
                        icon = Icons.Rounded.Folder,
                        label = "Local Music",
                        trailingCount = localTracks.size,
                        onClick = { selectedTab = LibraryTab.LOCAL },
                    )
                    HorizontalDivider(color = ext.glassBorder)
                    LibraryChevronRow(
                        icon = Icons.Rounded.LibraryMusic,
                        label = "Playlists",
                        trailingCount = playlists.size,
                        onClick = { selectedTab = LibraryTab.PLAYLISTS },
                    )
                    HorizontalDivider(color = ext.glassBorder)
                    LibraryChevronRow(
                        icon = Icons.Rounded.Sync,
                        label = "Connected Accounts",
                        onClick = onOpenSettings,
                    )
                    HorizontalDivider(color = ext.glassBorder)
                }
            }

            // On Device Carousel
            item {
                Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                    Text(
                        text = "On Device",
                        style = MaterialTheme.typography.titleLarge.copy(fontWeight = FontWeight.Bold),
                        modifier = Modifier.padding(horizontal = 16.dp),
                    )
                    LazyRow(
                        contentPadding = PaddingValues(horizontal = 16.dp),
                        horizontalArrangement = Arrangement.spacedBy(14.dp),
                    ) {
                        item {
                            Column(
                                modifier = Modifier
                                    .width(156.dp)
                                    .clickable { selectedTab = LibraryTab.LIKED },
                            ) {
                                Box(
                                    modifier = Modifier
                                        .size(156.dp)
                                        .clip(RoundedCornerShape(16.dp))
                                        .background(
                                            Brush.linearGradient(
                                                listOf(Color(0xFF9C6BF6), Color(0xFFBF6BE6), Color(0xFFE45CAF))
                                            )
                                        ),
                                    contentAlignment = Alignment.Center,
                                ) {
                                    Icon(
                                        imageVector = Icons.Rounded.ThumbUp,
                                        contentDescription = "Liked songs",
                                        tint = Color.White,
                                        modifier = Modifier.size(64.dp),
                                    )
                                }
                                Spacer(modifier = Modifier.height(6.dp))
                                Text("Liked songs", style = MaterialTheme.typography.titleSmall.copy(fontWeight = FontWeight.Bold))
                                Text("Saved playlist · ${likedTracks.size}", style = MaterialTheme.typography.bodySmall, color = ext.subtleText)
                            }
                        }

                        item {
                            Column(
                                modifier = Modifier
                                    .width(156.dp)
                                    .clickable { selectedTab = LibraryTab.LOCAL },
                            ) {
                                PlaylistCollageArtwork(
                                    tracks = localTracks,
                                    fallbackUrl = localTracks.firstOrNull()?.artworkUrl,
                                    alt = "Local Music",
                                    modifier = Modifier.size(156.dp),
                                )
                                Spacer(modifier = Modifier.height(6.dp))
                                Text("Local Music", style = MaterialTheme.typography.titleSmall.copy(fontWeight = FontWeight.Bold))
                                Text("${localTracks.size} tracks on device", style = MaterialTheme.typography.bodySmall, color = ext.subtleText)
                            }
                        }

                        item {
                            Column(
                                modifier = Modifier
                                    .width(156.dp)
                                    .clickable { selectedTab = LibraryTab.OFFLINE },
                            ) {
                                PlaylistCollageArtwork(
                                    tracks = offlineTracks,
                                    fallbackUrl = offlineTracks.firstOrNull()?.artworkUrl,
                                    alt = "Offline Downloads",
                                    modifier = Modifier.size(156.dp),
                                )
                                Spacer(modifier = Modifier.height(6.dp))
                                Text("Offline Downloads", style = MaterialTheme.typography.titleSmall.copy(fontWeight = FontWeight.Bold))
                                Text("${offlineTracks.size} cached tracks", style = MaterialTheme.typography.bodySmall, color = ext.subtleText)
                            }
                        }
                    }
                }
            }

            // Playlists Horizontal Carousel
            item {
                Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                    Text(
                        text = "Playlists",
                        style = MaterialTheme.typography.titleLarge.copy(fontWeight = FontWeight.Bold),
                        modifier = Modifier.padding(horizontal = 16.dp),
                    )
                    LazyRow(
                        contentPadding = PaddingValues(horizontal = 16.dp),
                        horizontalArrangement = Arrangement.spacedBy(14.dp),
                    ) {
                        items(playlists, key = { it.id }) { pl ->
                            Column(
                                modifier = Modifier
                                    .width(156.dp)
                                    .clickable {
                                        if (pl.tracks.isNotEmpty()) {
                                            onPlayTrack(pl.tracks.first(), pl.tracks)
                                        } else {
                                            selectedTab = LibraryTab.PLAYLISTS
                                        }
                                    },
                            ) {
                                PlaylistCollageArtwork(
                                    tracks = pl.tracks,
                                    fallbackUrl = pl.artworkUrl,
                                    alt = pl.name,
                                    modifier = Modifier.size(156.dp),
                                )
                                Spacer(modifier = Modifier.height(6.dp))
                                Text(
                                    text = pl.name,
                                    style = MaterialTheme.typography.titleSmall.copy(fontWeight = FontWeight.Bold),
                                    maxLines = 1,
                                    overflow = TextOverflow.Ellipsis,
                                )
                                Text(
                                    text = "${pl.tracks.size} tracks",
                                    style = MaterialTheme.typography.bodySmall,
                                    color = ext.subtleText,
                                )
                            }
                        }

                        item {
                            Column(
                                modifier = Modifier
                                    .width(156.dp)
                                    .clickable { selectedTab = LibraryTab.LIKED },
                            ) {
                                Box(
                                    modifier = Modifier
                                        .size(156.dp)
                                        .clip(RoundedCornerShape(16.dp))
                                        .background(
                                            Brush.linearGradient(
                                                listOf(Color(0xFF9C6BF6), Color(0xFFBF6BE6), Color(0xFFE45CAF))
                                            )
                                        ),
                                    contentAlignment = Alignment.Center,
                                ) {
                                    Icon(
                                        imageVector = Icons.Rounded.ThumbUp,
                                        contentDescription = "Liked Music",
                                        tint = Color.White,
                                        modifier = Modifier.size(64.dp),
                                    )
                                }
                                Spacer(modifier = Modifier.height(6.dp))
                                Text("Liked Music", style = MaterialTheme.typography.titleSmall.copy(fontWeight = FontWeight.Bold))
                                Text("Auto playlist · ${likedTracks.size}", style = MaterialTheme.typography.bodySmall, color = ext.subtleText)
                            }
                        }
                    }
                }
            }

            // Artists Horizontal Carousel
            val artists = remember(allSongs) { allSongs.groupBy { it.artist }.entries.toList() }
            if (artists.isNotEmpty()) {
                item {
                    Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                        Text(
                            text = "Artists",
                            style = MaterialTheme.typography.titleLarge.copy(fontWeight = FontWeight.Bold),
                            modifier = Modifier.padding(horizontal = 16.dp),
                        )
                        LazyRow(
                            contentPadding = PaddingValues(horizontal = 16.dp),
                            horizontalArrangement = Arrangement.spacedBy(14.dp),
                        ) {
                            items(artists.take(12), key = { it.key }) { (artist, tracks) ->
                                Column(
                                    modifier = Modifier
                                        .width(156.dp)
                                        .clickable { tracks.firstOrNull()?.let { onPlayTrack(it, tracks) } },
                                ) {
                                    ArtworkImage(
                                        url = tracks.firstOrNull()?.artworkUrl,
                                        contentDescription = artist,
                                        cornerRadius = 16.dp,
                                        modifier = Modifier.size(156.dp),
                                    )
                                    Spacer(modifier = Modifier.height(6.dp))
                                    Text(
                                        text = artist,
                                        style = MaterialTheme.typography.titleSmall.copy(fontWeight = FontWeight.Bold),
                                        maxLines = 1,
                                        overflow = TextOverflow.Ellipsis,
                                    )
                                    Text(
                                        text = "${tracks.size} ${if (tracks.size == 1) "song" else "songs"}",
                                        style = MaterialTheme.typography.bodySmall,
                                        color = ext.subtleText,
                                    )
                                }
                            }
                        }
                    }
                }
            }
        }
    } else {
        // DETAIL SUBVIEW MODE with Back button + Full List & Sort Tools
        val activeTab = selectedTab!!
        Column(
            modifier = Modifier
                .fillMaxSize()
                .background(ext.canvasBackground),
        ) {
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(horizontal = 8.dp, vertical = 8.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.SpaceBetween,
            ) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    IconButton(onClick = { selectedTab = null }) {
                        Icon(Icons.AutoMirrored.Rounded.ArrowBack, contentDescription = "Back to Library")
                    }
                    Text(activeTab.title, style = MaterialTheme.typography.headlineSmall)
                }
                Row {
                    IconButton(onClick = onSyncAccounts) {
                        Icon(Icons.Rounded.Sync, contentDescription = "Sync connected music services")
                    }
                    IconButton(onClick = { showCreateDialog = true }) {
                        Icon(Icons.Rounded.Add, contentDescription = "Create playlist")
                    }
                }
            }

            ScrollableTabRow(
                selectedTabIndex = activeTab.ordinal,
                containerColor = ext.canvasBackground,
                edgePadding = 16.dp,
            ) {
                LibraryTab.entries.forEach { tab ->
                    Tab(
                        selected = activeTab == tab,
                        onClick = { selectedTab = tab },
                        text = { Text(tab.title) },
                    )
                }
            }

            OutlinedTextField(
                value = filterText,
                onValueChange = { filterText = it },
                placeholder = { Text("Search within library...") },
                singleLine = true,
                shape = RoundedCornerShape(14.dp),
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(horizontal = 16.dp, vertical = 8.dp),
            )

            LazyRow(
                contentPadding = PaddingValues(horizontal = 16.dp),
                horizontalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                items(LibrarySort.entries) { sort ->
                    FilterChip(
                        selected = sortOrder == sort,
                        onClick = { sortOrder = sort },
                        label = { Text("Sort: ${sort.label}") },
                    )
                }
            }

            LazyColumn(
                modifier = Modifier.fillMaxSize(),
                contentPadding = PaddingValues(start = 16.dp, end = 16.dp, top = 8.dp, bottom = 172.dp),
                verticalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                when (activeTab) {
                    LibraryTab.PLAYLISTS -> {
                        val filteredPlaylists = playlists.filter {
                            filterText.isBlank() || it.name.contains(filterText, ignoreCase = true)
                        }
                        if (filteredPlaylists.isEmpty()) {
                            item {
                                Text(
                                    "No playlists yet. Tap + to create a local playlist or connect Spotify in Settings.",
                                    style = MaterialTheme.typography.bodySmall,
                                    color = ext.subtleText,
                                    modifier = Modifier.padding(vertical = 16.dp),
                                )
                            }
                        } else {
                            items(filteredPlaylists, key = { it.id }) { pl ->
                                Row(
                                    modifier = Modifier
                                        .fillMaxWidth()
                                        .clip(RoundedCornerShape(12.dp))
                                        .clickable {
                                            pl.tracks.firstOrNull()?.let { onPlayTrack(it, pl.tracks) }
                                        }
                                        .padding(vertical = 8.dp, horizontal = 4.dp),
                                    verticalAlignment = Alignment.CenterVertically,
                                ) {
                                    PlaylistCollageArtwork(
                                        tracks = pl.tracks,
                                        fallbackUrl = pl.artworkUrl,
                                        alt = pl.name,
                                        modifier = Modifier.size(52.dp),
                                    )
                                    Spacer(modifier = Modifier.width(12.dp))
                                    Column(modifier = Modifier.weight(1f)) {
                                        Text(pl.name, style = MaterialTheme.typography.titleMedium)
                                        Text(
                                            text = buildString {
                                                append("${pl.tracks.size} tracks")
                                                append(if (pl.provider == ProviderId.LOCAL) " · Local" else " · ${pl.provider.name}")
                                            },
                                            style = MaterialTheme.typography.bodySmall,
                                            color = ext.subtleText,
                                        )
                                    }
                                    if (!pl.isReadOnlyRemote) {
                                        IconButton(onClick = { onDeletePlaylist(pl.id) }) {
                                            Icon(Icons.Rounded.Delete, contentDescription = "Delete playlist", tint = ext.subtleText)
                                        }
                                    }
                                }
                            }
                        }
                    }

                    LibraryTab.LOCAL -> {
                        item {
                            Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.fillMaxWidth()) {
                                OutlinedButton(onClick = onScanLocalMedia, modifier = Modifier.weight(1f)) {
                                    Text("Scan Device Audio")
                                }
                                OutlinedButton(onClick = { safLauncher.launch(null) }, modifier = Modifier.weight(1f)) {
                                    Icon(Icons.Rounded.FolderOpen, contentDescription = null, modifier = Modifier.size(16.dp))
                                    Spacer(modifier = Modifier.width(6.dp))
                                    Text("Add Folder")
                                }
                            }
                        }
                        val list = applyFilterAndSort(localTracks)
                        items(list, key = { it.id }) { track ->
                            CompactTrackRow(
                                track = track,
                                isLiked = track.id in likedIds,
                                onPlay = { onPlayTrack(track, list) },
                                onPlayNext = { onPlayNext(track) },
                                onAddToQueue = { onAddToQueue(track) },
                                onToggleLike = { onToggleLike(track, track.id in likedIds) },
                            )
                        }
                    }

                    LibraryTab.OFFLINE -> {
                        val list = applyFilterAndSort(offlineTracks)
                        if (list.isEmpty()) {
                            item {
                                Text(
                                    "No downloaded tracks yet. Only explicitly creator-permitted tracks can be saved offline.",
                                    style = MaterialTheme.typography.bodySmall,
                                    color = ext.subtleText,
                                    modifier = Modifier.padding(vertical = 16.dp),
                                )
                            }
                        } else {
                            items(list, key = { it.id }) { track ->
                                Row(verticalAlignment = Alignment.CenterVertically) {
                                    Column(modifier = Modifier.weight(1f)) {
                                        CompactTrackRow(
                                            track = track,
                                            isLiked = track.id in likedIds,
                                            onPlay = { onPlayTrack(track, list) },
                                            onPlayNext = { onPlayNext(track) },
                                            onAddToQueue = { onAddToQueue(track) },
                                            onToggleLike = { onToggleLike(track, track.id in likedIds) },
                                        )
                                    }
                                    IconButton(onClick = { onRemoveOffline(track.id) }) {
                                        Icon(Icons.Rounded.Delete, contentDescription = "Remove offline download", tint = ext.subtleText)
                                    }
                                }
                            }
                        }
                    }

                    LibraryTab.ARTISTS -> {
                        val artists = allSongs.groupBy { it.artist }
                        items(artists.entries.toList(), key = { it.key }) { (artist, tracks) ->
                            Row(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .clickable { tracks.firstOrNull()?.let { onPlayTrack(it, tracks) } }
                                    .padding(vertical = 8.dp),
                                verticalAlignment = Alignment.CenterVertically,
                            ) {
                                ArtworkImage(tracks.firstOrNull()?.artworkUrl, artist, cornerRadius = 24.dp, modifier = Modifier.size(48.dp))
                                Spacer(modifier = Modifier.width(12.dp))
                                Column {
                                    Text(artist, style = MaterialTheme.typography.titleMedium)
                                    Text("${tracks.size} tracks in library", style = MaterialTheme.typography.bodySmall, color = ext.subtleText)
                                }
                            }
                        }
                    }

                    LibraryTab.ALBUMS -> {
                        val albums = allSongs.groupBy { it.album }
                        items(albums.entries.toList(), key = { it.key }) { (album, tracks) ->
                            Row(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .clickable { tracks.firstOrNull()?.let { onPlayTrack(it, tracks) } }
                                    .padding(vertical = 8.dp),
                                verticalAlignment = Alignment.CenterVertically,
                            ) {
                                ArtworkImage(tracks.firstOrNull()?.artworkUrl, album, cornerRadius = 10.dp, modifier = Modifier.size(48.dp))
                                Spacer(modifier = Modifier.width(12.dp))
                                Column {
                                    Text(album, style = MaterialTheme.typography.titleMedium)
                                    Text("${tracks.firstOrNull()?.artist ?: ""} · ${tracks.size} tracks", style = MaterialTheme.typography.bodySmall, color = ext.subtleText)
                                }
                            }
                        }
                    }

                    else -> {
                        val source = when (activeTab) {
                            LibraryTab.LIKED -> likedTracks
                            LibraryTab.RECENT -> recentlyPlayed
                            else -> allSongs
                        }
                        val list = applyFilterAndSort(source)
                        items(list, key = { it.id }) { track ->
                            CompactTrackRow(
                                track = track,
                                isLiked = track.id in likedIds,
                                onPlay = { onPlayTrack(track, list) },
                                onPlayNext = { onPlayNext(track) },
                                onAddToQueue = { onAddToQueue(track) },
                                onToggleLike = { onToggleLike(track, track.id in likedIds) },
                            )
                        }
                    }
                }
            }
        }
    }

    if (showCreateDialog) {
        AlertDialog(
            onDismissRequest = { showCreateDialog = false },
            title = { Text("Create Playlist") },
            text = {
                OutlinedTextField(
                    value = newPlaylistName,
                    onValueChange = { newPlaylistName = it },
                    placeholder = { Text("Playlist name") },
                    singleLine = true,
                )
            },
            confirmButton = {
                Button(onClick = {
                    onCreatePlaylist(newPlaylistName)
                    newPlaylistName = ""
                    showCreateDialog = false
                }) { Text("Create") }
            },
            dismissButton = {
                TextButton(onClick = { showCreateDialog = false }) { Text("Cancel") }
            },
        )
    }
}
