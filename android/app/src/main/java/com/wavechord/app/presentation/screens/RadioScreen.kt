package com.wavechord.app.presentation.screens

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.AccountCircle
import androidx.compose.material.icons.rounded.PlayArrow
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import coil3.compose.AsyncImage
import com.wavechord.app.authentication.AuthUiState
import com.wavechord.app.presentation.HomeUiState
import com.wavechord.app.presentation.components.ArtworkImage
import com.wavechord.app.presentation.theme.LocalWaveChordColors
import com.wavechord.shared.core.Playlist
import com.wavechord.shared.core.Track

private data class FocusStationSpec(
    val id: String,
    val title: String,
    val query: String,
    val subtitle: String,
)

private val FOCUS_STATION_SPECS = listOf(
    FocusStationSpec("focus_mix", "Focus Mix", "deep focus ambient instrumental beats", "Ambient, Chillwave & Study Beats"),
    FocusStationSpec("lofi_study", "Lo-Fi Study", "lofi chill beats piano study", "Lo-Fi Beats, Soft Keys & Vinyl Loops"),
    FocusStationSpec("acoustic_flow", "Acoustic Flow", "acoustic guitar indie folk calm", "Acoustic Strings & Indie Ballads"),
    FocusStationSpec("midnight_synth", "Midnight Drift", "synthwave night electronic chill", "Synthwave, Downtempo & Electronic"),
)

@Composable
fun WaveTripleStackGlyph(
    modifier: Modifier = Modifier,
    color: Color = Color.White,
) {
    Canvas(modifier = modifier) {
        val w = size.width
        val h = size.height
        val stroke = Stroke(width = h * 0.13f, cap = StrokeCap.Round)

        val p1 = Path().apply {
            moveTo(w * 0.18f, h * 0.22f)
            quadraticTo(w * 0.50f, h * 0.34f, w * 0.82f, h * 0.22f)
        }
        val p2 = Path().apply {
            moveTo(w * 0.10f, h * 0.50f)
            quadraticTo(w * 0.50f, h * 0.65f, w * 0.90f, h * 0.50f)
        }
        val p3 = Path().apply {
            moveTo(w * 0.04f, h * 0.80f)
            quadraticTo(w * 0.50f, h * 0.96f, w * 0.96f, h * 0.80f)
        }
        drawPath(p1, color = color, style = stroke)
        drawPath(p2, color = color, style = stroke)
        drawPath(p3, color = color, style = stroke)
    }
}

@Composable
fun RadioScreen(
    homeState: HomeUiState,
    authState: AuthUiState,
    likedTracks: List<Track>,
    recentlyPlayed: List<Track>,
    onOpenSettings: () -> Unit,
    onPlayTrack: (Track, List<Track>) -> Unit,
    onQuickSearch: (String) -> Unit,
) {
    val ext = LocalWaveChordColors.current

    val allTracks = remember(homeState.sections) {
        homeState.sections.flatMap { it.tracks }.distinctBy { it.id }
    }
    val supermixTracks = remember(likedTracks, recentlyPlayed, allTracks) {
        (likedTracks + recentlyPlayed + allTracks).distinctBy { it.id }
    }

    val yourMixes: List<Playlist> = remember(homeState.sections) {
        val explicitMixes = homeState.sections.flatMap { it.playlists }
        if (explicitMixes.isNotEmpty()) explicitMixes
        else {
            homeState.sections.filter { it.tracks.isNotEmpty() }.take(4).mapIndexed { idx, sec ->
                Playlist(
                    id = "radio_mix_$idx",
                    name = "My Mix ${idx + 1}",
                    description = sec.tracks.map { it.artist }.distinct().take(4).joinToString(", "),
                    artworkUrl = sec.tracks.firstOrNull()?.artworkUrl,
                    tracks = sec.tracks,
                )
            }
        }
    }

    val focusArtPool = remember(allTracks) {
        allTracks.mapNotNull { it.artworkUrl }.distinct()
    }

    LazyColumn(
        modifier = Modifier
            .fillMaxSize()
            .background(ext.canvasBackground),
        contentPadding = PaddingValues(bottom = 172.dp),
        verticalArrangement = Arrangement.spacedBy(24.dp),
    ) {
        // Top Header + Avatar Ring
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
                    text = "Radio",
                    style = MaterialTheme.typography.displaySmall.copy(
                        fontWeight = FontWeight.ExtraBold,
                        fontSize = 32.sp,
                    ),
                )
            }
        }

        // Top 2 Signature Square Tiles: My Supermix & Liked Music
        item {
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(horizontal = 16.dp),
                horizontalArrangement = Arrangement.spacedBy(14.dp),
            ) {
                Box(
                    modifier = Modifier
                        .weight(1f)
                        .aspectRatio(1f)
                        .clip(RoundedCornerShape(20.dp))
                        .background(
                            Brush.linearGradient(
                                listOf(Color(0xFFD17A83), Color(0xFF7F75A5), Color(0xFF3B5577))
                            )
                        )
                        .clickable {
                            supermixTracks.firstOrNull()?.let { onPlayTrack(it, supermixTracks) }
                        }
                        .padding(16.dp),
                ) {
                    WaveTripleStackGlyph(
                        modifier = Modifier
                            .size(width = 62.dp, height = 44.dp)
                            .align(Alignment.Center),
                    )
                    Text(
                        text = "My Supermix",
                        color = Color.White,
                        fontWeight = FontWeight.SemiBold,
                        fontSize = 14.sp,
                        modifier = Modifier.align(Alignment.BottomCenter),
                    )
                }

                Box(
                    modifier = Modifier
                        .weight(1f)
                        .aspectRatio(1f)
                        .clip(RoundedCornerShape(20.dp))
                        .background(
                            Brush.linearGradient(
                                listOf(Color(0xFF7464F0), Color(0xFFB466D8), Color(0xFFA63689))
                            )
                        )
                        .clickable {
                            likedTracks.firstOrNull()?.let { onPlayTrack(it, likedTracks) }
                        }
                        .padding(16.dp),
                ) {
                    WaveTripleStackGlyph(
                        modifier = Modifier
                            .size(width = 62.dp, height = 44.dp)
                            .align(Alignment.Center),
                    )
                    Text(
                        text = "Liked Music",
                        color = Color.White,
                        fontWeight = FontWeight.SemiBold,
                        fontSize = 14.sp,
                        modifier = Modifier.align(Alignment.BottomCenter),
                    )
                }
            }
        }

        // Your Mixes: Tall Portrait Cards with Play Badge & Smoked Footer
        if (yourMixes.isNotEmpty()) {
            item {
                Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                    Text(
                        text = "Your Mixes",
                        style = MaterialTheme.typography.titleLarge.copy(fontWeight = FontWeight.Bold),
                        modifier = Modifier.padding(horizontal = 16.dp),
                    )
                    LazyRow(
                        contentPadding = PaddingValues(horizontal = 16.dp),
                        horizontalArrangement = Arrangement.spacedBy(14.dp),
                    ) {
                        itemsIndexed(yourMixes, key = { _, mix -> mix.id }) { idx, mix ->
                            val numStr = String.format("%02d", idx + 1)
                            val artistsSummary = remember(mix) {
                                val derived = mix.tracks.map { it.artist }.distinct().take(4).joinToString(", ")
                                derived.ifBlank { mix.description.ifBlank { "Personalized mix" } }
                            }
                            Column(
                                modifier = Modifier
                                    .width(226.dp)
                                    .clip(RoundedCornerShape(18.dp))
                                    .background(MaterialTheme.colorScheme.surfaceVariant)
                                    .border(1.dp, ext.glassBorder, RoundedCornerShape(18.dp))
                                    .clickable {
                                        mix.tracks.firstOrNull()?.let { onPlayTrack(it, mix.tracks) }
                                    },
                            ) {
                                Box(
                                    modifier = Modifier
                                        .fillMaxWidth()
                                        .height(206.dp),
                                ) {
                                    ArtworkImage(
                                        url = mix.artworkUrl ?: mix.tracks.firstOrNull()?.artworkUrl,
                                        contentDescription = mix.name,
                                        cornerRadius = 0.dp,
                                        modifier = Modifier.fillMaxSize(),
                                    )
                                    Box(
                                        modifier = Modifier
                                            .fillMaxSize()
                                            .background(
                                                Brush.verticalGradient(
                                                    listOf(
                                                        Color.Black.copy(alpha = 0.25f),
                                                        Color.Transparent,
                                                        Color.Black.copy(alpha = 0.78f),
                                                    )
                                                )
                                            ),
                                    )
                                    Box(
                                        modifier = Modifier
                                            .padding(12.dp)
                                            .size(28.dp)
                                            .clip(CircleShape)
                                            .background(Color.Black.copy(alpha = 0.35f))
                                            .border(1.dp, Color.White.copy(alpha = 0.3f), CircleShape)
                                            .align(Alignment.TopStart),
                                        contentAlignment = Alignment.Center,
                                    ) {
                                        Icon(
                                            imageVector = Icons.Rounded.PlayArrow,
                                            contentDescription = "Play mix",
                                            tint = Color.White,
                                            modifier = Modifier.size(16.dp),
                                        )
                                    }
                                    Row(
                                        modifier = Modifier
                                            .fillMaxWidth()
                                            .align(Alignment.BottomStart)
                                            .padding(horizontal = 14.dp, vertical = 10.dp),
                                        horizontalArrangement = Arrangement.SpaceBetween,
                                        verticalAlignment = Alignment.Bottom,
                                    ) {
                                        Text(
                                            text = "My Mix",
                                            color = Color.White,
                                            fontSize = 24.sp,
                                            fontWeight = FontWeight.Light,
                                        )
                                        Text(
                                            text = numStr,
                                            color = Color.White.copy(alpha = 0.9f),
                                            fontSize = 24.sp,
                                            fontWeight = FontWeight.SemiBold,
                                        )
                                    }
                                }

                                Column(
                                    modifier = Modifier
                                        .fillMaxWidth()
                                        .background(Color(0xFF2D3036))
                                        .padding(14.dp),
                                    verticalArrangement = Arrangement.spacedBy(3.dp),
                                ) {
                                    Text(
                                        text = "My Mix ${idx + 1}",
                                        color = Color.White,
                                        fontWeight = FontWeight.Bold,
                                        fontSize = 15.sp,
                                        maxLines = 1,
                                        overflow = TextOverflow.Ellipsis,
                                    )
                                    Text(
                                        text = artistsSummary,
                                        color = Color.White.copy(alpha = 0.75f),
                                        fontSize = 12.sp,
                                        maxLines = 2,
                                        overflow = TextOverflow.Ellipsis,
                                    )
                                }
                            }
                        }
                    }
                }
            }
        }

        // Focus Radio Carousel
        item {
            Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                Text(
                    text = "Focus",
                    style = MaterialTheme.typography.titleLarge.copy(fontWeight = FontWeight.Bold),
                    modifier = Modifier.padding(horizontal = 16.dp),
                )
                LazyRow(
                    contentPadding = PaddingValues(horizontal = 16.dp),
                    horizontalArrangement = Arrangement.spacedBy(14.dp),
                ) {
                    itemsIndexed(FOCUS_STATION_SPECS, key = { _, s -> s.id }) { idx, spec ->
                        val art = if (focusArtPool.isNotEmpty()) focusArtPool[idx % focusArtPool.size] else null
                        Column(
                            modifier = Modifier
                                .width(166.dp)
                                .clickable { onQuickSearch(spec.query) },
                        ) {
                            Box(
                                modifier = Modifier
                                    .size(166.dp)
                                    .clip(RoundedCornerShape(16.dp)),
                            ) {
                                ArtworkImage(
                                    url = art,
                                    contentDescription = spec.title,
                                    cornerRadius = 16.dp,
                                    modifier = Modifier.fillMaxSize(),
                                )
                                Box(
                                    modifier = Modifier
                                        .padding(10.dp)
                                        .size(28.dp)
                                        .clip(CircleShape)
                                        .background(Color.Black.copy(alpha = 0.4f))
                                        .border(1.dp, Color.White.copy(alpha = 0.3f), CircleShape)
                                        .align(Alignment.TopStart),
                                    contentAlignment = Alignment.Center,
                                ) {
                                    Icon(
                                        imageVector = Icons.Rounded.PlayArrow,
                                        contentDescription = "Launch Focus Mix",
                                        tint = Color.White,
                                        modifier = Modifier.size(16.dp),
                                    )
                                }
                            }
                            Spacer(modifier = Modifier.height(6.dp))
                            Text(
                                text = spec.title,
                                style = MaterialTheme.typography.titleSmall.copy(fontWeight = FontWeight.Bold),
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis,
                            )
                            Text(
                                text = spec.subtitle,
                                style = MaterialTheme.typography.bodySmall,
                                color = ext.subtleText,
                                maxLines = 2,
                                overflow = TextOverflow.Ellipsis,
                            )
                        }
                    }
                }
            }
        }
    }
}
