package com.wavechord.app.presentation.screens

import android.app.Activity
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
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
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.ArrowBack
import androidx.compose.material.icons.rounded.BarChart
import androidx.compose.material3.Button
import androidx.compose.material3.FilterChip
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Slider
import androidx.compose.material3.Surface
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import com.wavechord.app.authentication.AuthUiState
import com.wavechord.app.presentation.theme.LocalWaveChordColors
import com.wavechord.shared.core.AccentPreset
import com.wavechord.shared.core.AccountType
import com.wavechord.shared.core.AudioQuality
import com.wavechord.shared.core.ListeningStatistics
import com.wavechord.shared.core.ThemeMode
import com.wavechord.shared.core.UserPreferences

@OptIn(ExperimentalLayoutApi::class)
@Composable
fun SettingsScreen(
    authState: AuthUiState,
    preferences: UserPreferences,
    totalOfflineBytes: Long,
    onBack: () -> Unit,
    onOpenStats: () -> Unit,
    onConnectGoogle: (Activity) -> Unit,
    onSwitchAccount: (String) -> Unit,
    onSignOutGoogle: (Activity, String) -> Unit,
    onConnectSpotify: () -> Unit,
    onDisconnectSpotify: () -> Unit,
    onUpdateTheme: (ThemeMode) -> Unit,
    onUpdateAccent: (AccentPreset) -> Unit,
    onUpdatePreferences: ((UserPreferences) -> UserPreferences) -> Unit,
    onClearHistoryAndCache: () -> Unit,
) {
    val context = LocalContext.current
    val activity = context as? Activity
    val ext = LocalWaveChordColors.current

    LazyColumn(
        modifier = Modifier
            .fillMaxSize()
            .background(ext.canvasBackground),
        contentPadding = PaddingValues(start = 16.dp, end = 16.dp, top = 10.dp, bottom = 140.dp),
        verticalArrangement = Arrangement.spacedBy(16.dp),
    ) {
        item {
            Row(
                modifier = Modifier.fillMaxWidth(),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.SpaceBetween,
            ) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    IconButton(onClick = onBack) {
                        Icon(Icons.Rounded.ArrowBack, contentDescription = "Back")
                    }
                    Text("Settings", style = MaterialTheme.typography.headlineSmall)
                }
                TextButton(onClick = onOpenStats) {
                    Icon(Icons.Rounded.BarChart, contentDescription = null)
                    Spacer(modifier = Modifier.padding(2.dp))
                    Text("Listening Stats")
                }
            }
        }

        // Accounts
        item {
            SettingsCard("Accounts & Connected Services") {
                Text("Active Profile: ${authState.activeProfile.displayName}", style = MaterialTheme.typography.titleMedium)
                Text(authState.activeProfile.capabilitiesSummary, style = MaterialTheme.typography.bodySmall, color = ext.subtleText)
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    if (authState.isGuest) {
                        Button(
                            onClick = { activity?.let(onConnectGoogle) },
                            enabled = authState.googleConfigured && activity != null,
                        ) {
                            Text(if (authState.googleConfigured) "Sign in with Google" else "Google Unconfigured")
                        }
                    } else {
                        OutlinedButton(onClick = { activity?.let { onSignOutGoogle(it, authState.activeProfile.id) } }) {
                            Text("Sign Out")
                        }
                    }
                    if (authState.spotifyAccount == null) {
                        OutlinedButton(onClick = onConnectSpotify, enabled = authState.spotifyConfigured) {
                            Text(if (authState.spotifyConfigured) "Connect Spotify" else "Spotify Unconfigured")
                        }
                    } else {
                        OutlinedButton(onClick = onDisconnectSpotify) {
                            Text("Disconnect Spotify (${authState.spotifyAccount.displayName})")
                        }
                    }
                }
                val switchable = authState.linkedAccounts.filter { it.type == AccountType.GOOGLE_PROFILE }
                if (switchable.size > 1) {
                    FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        switchable.forEach { acc ->
                            FilterChip(
                                selected = acc.id == authState.activeProfile.id,
                                onClick = { onSwitchAccount(acc.id) },
                                label = { Text(acc.displayName) },
                            )
                        }
                    }
                }
            }
        }

        // Appearance
        item {
            SettingsCard("Appearance") {
                Text("Theme", style = MaterialTheme.typography.titleMedium)
                FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    ThemeMode.entries.forEach { mode ->
                        FilterChip(
                            selected = preferences.themeMode == mode,
                            onClick = { onUpdateTheme(mode) },
                            label = { Text(mode.name) },
                        )
                    }
                }
                Text("Accent Color", style = MaterialTheme.typography.titleMedium)
                FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    AccentPreset.entries.forEach { preset ->
                        FilterChip(
                            selected = preferences.accentPreset == preset,
                            onClick = { onUpdateAccent(preset) },
                            label = { Text(preset.name.replace('_', ' ')) },
                        )
                    }
                }
                SettingsToggleRow(
                    title = "Frosted Glass Surfaces",
                    checked = preferences.frostedGlassEnabled,
                    onCheckedChange = { v -> onUpdatePreferences { it.copy(frostedGlassEnabled = v) } },
                )
                SettingsToggleRow(
                    title = "Fluid Animations",
                    checked = preferences.animationsEnabled,
                    onCheckedChange = { v -> onUpdatePreferences { it.copy(animationsEnabled = v) } },
                )
            }
        }

        // Playback & Audio Quality
        item {
            SettingsCard("Playback & Audio Quality") {
                Text("Crossfade: ${preferences.audioSettings.crossfadeSeconds}s", style = MaterialTheme.typography.titleMedium)
                Slider(
                    value = preferences.audioSettings.crossfadeSeconds.toFloat(),
                    onValueChange = { v ->
                        onUpdatePreferences { it.copy(audioSettings = it.audioSettings.copy(crossfadeSeconds = v.toInt())) }
                    },
                    valueRange = 0f..12f,
                    steps = 11,
                )
                SettingsToggleRow(
                    title = "Loudness Normalization",
                    checked = preferences.audioSettings.loudnessNormalization,
                    onCheckedChange = { v ->
                        onUpdatePreferences { it.copy(audioSettings = it.audioSettings.copy(loudnessNormalization = v)) }
                    },
                )
                SettingsToggleRow(
                    title = "Automix (Beat-aligned)",
                    checked = preferences.audioSettings.automixEnabled,
                    onCheckedChange = { v ->
                        onUpdatePreferences { it.copy(audioSettings = it.audioSettings.copy(automixEnabled = v)) }
                    },
                )
                SettingsToggleRow(
                    title = "Gapless Playback",
                    checked = preferences.audioSettings.gaplessEnabled,
                    onCheckedChange = { v ->
                        onUpdatePreferences { it.copy(audioSettings = it.audioSettings.copy(gaplessEnabled = v)) }
                    },
                )
                SettingsToggleRow(
                    title = "Skip Silence (16-bit PCM)",
                    checked = preferences.audioSettings.skipSilenceEnabled && preferences.audioSettings.isSkipSilenceCompatible(),
                    onCheckedChange = { v ->
                        onUpdatePreferences { it.copy(audioSettings = it.audioSettings.copy(skipSilenceEnabled = v)) }
                    },
                )
                SettingsToggleRow(
                    title = "Fade Out Before Pausing",
                    checked = preferences.audioSettings.fadeOutBeforePausing,
                    onCheckedChange = { v ->
                        onUpdatePreferences { it.copy(audioSettings = it.audioSettings.copy(fadeOutBeforePausing = v)) }
                    },
                )
                SettingsToggleRow(
                    title = "Spatial Audio",
                    checked = preferences.audioSettings.spatialAudioEnabled,
                    onCheckedChange = { v ->
                        onUpdatePreferences { it.copy(audioSettings = it.audioSettings.copy(spatialAudioEnabled = v)) }
                    },
                )
                Text("Wi-Fi Quality", style = MaterialTheme.typography.titleMedium)
                FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    AudioQuality.entries.forEach { q ->
                        FilterChip(
                            selected = preferences.audioSettings.wifiQuality == q,
                            onClick = { onUpdatePreferences { it.copy(audioSettings = it.audioSettings.copy(wifiQuality = q)) } },
                            label = { Text(q.name) },
                        )
                    }
                }
            }
        }

        // Lyrics
        item {
            SettingsCard("Lyrics") {
                Text("Lyrics Font Size: ${preferences.lyricsFontSizeSp}sp", style = MaterialTheme.typography.titleMedium)
                Slider(
                    value = preferences.lyricsFontSizeSp.toFloat(),
                    onValueChange = { v -> onUpdatePreferences { it.copy(lyricsFontSizeSp = v.toInt()) } },
                    valueRange = 18f..34f,
                )
                SettingsToggleRow(
                    title = "Apple-Style Lyric Motion",
                    checked = preferences.lyricsAnimationsEnabled,
                    onCheckedChange = { v -> onUpdatePreferences { it.copy(lyricsAnimationsEnabled = v) } },
                )
            }
        }

        // Storage & Privacy
        item {
            val mb = totalOfflineBytes / (1024f * 1024f)
            SettingsCard("Storage & Privacy") {
                Text("Offline Audio Used: ${"%.2f".format(mb)} MB", style = MaterialTheme.typography.bodyMedium)
                SettingsToggleRow(
                    title = "Wi-Fi Only Offline Downloads",
                    checked = preferences.wifiOnlyDownloads,
                    onCheckedChange = { v -> onUpdatePreferences { it.copy(wifiOnlyDownloads = v) } },
                )
                SettingsToggleRow(
                    title = "Record Local Listening History",
                    checked = preferences.saveListeningHistory,
                    onCheckedChange = { v -> onUpdatePreferences { it.copy(saveListeningHistory = v) } },
                )
                SettingsToggleRow(
                    title = "Explicit Content Filter",
                    checked = preferences.explicitFilterEnabled,
                    onCheckedChange = { v -> onUpdatePreferences { it.copy(explicitFilterEnabled = v) } },
                )
                OutlinedButton(onClick = onClearHistoryAndCache) {
                    Text("Clear Listening History & Lyrics Cache")
                }
            }
        }

        // About
        item {
            SettingsCard("About WaveChord") {
                Text("WaveChord Android 1.0.0", style = MaterialTheme.typography.titleMedium)
                Text(
                    "Built with Jetpack Compose, Material 3, Media3 ExoPlayer, Room, DataStore, and authorized provider APIs.",
                    style = MaterialTheme.typography.bodySmall,
                    color = ext.subtleText,
                )
            }
        }
    }
}

@Composable
fun ListeningStatsScreen(
    stats: ListeningStatistics,
    onBack: () -> Unit,
) {
    val ext = LocalWaveChordColors.current
    val totalMinutes = stats.totalListeningMs / 60_000L
    val weeklyMinutes = stats.weeklyTotalMs / 60_000L
    val monthlyMinutes = stats.monthlyTotalMs / 60_000L

    LazyColumn(
        modifier = Modifier
            .fillMaxSize()
            .background(ext.canvasBackground),
        contentPadding = PaddingValues(start = 16.dp, end = 16.dp, top = 10.dp, bottom = 140.dp),
        verticalArrangement = Arrangement.spacedBy(16.dp),
    ) {
        item {
            Row(verticalAlignment = Alignment.CenterVertically) {
                IconButton(onClick = onBack) {
                    Icon(Icons.Rounded.ArrowBack, contentDescription = "Back")
                }
                Text("Listening Statistics", style = MaterialTheme.typography.headlineSmall)
            }
        }
        item {
            SettingsCard("Recorded Activity") {
                Text("Total Listening Time: $totalMinutes min", style = MaterialTheme.typography.titleMedium)
                Text("Past 7 Days: $weeklyMinutes min · Past 30 Days: $monthlyMinutes min", style = MaterialTheme.typography.bodySmall, color = ext.subtleText)
                if (stats.dailyMinutes.isEmpty()) {
                    Text("Play tracks for at least 3 seconds to build real listening statistics.", style = MaterialTheme.typography.bodySmall, color = ext.subtleText)
                } else {
                    stats.dailyMinutes.forEach { (day, mins) ->
                        Text("$day: $mins min", style = MaterialTheme.typography.bodySmall)
                    }
                }
            }
        }
        if (stats.topTracks.isNotEmpty()) {
            item {
                SettingsCard("Most Played Songs") {
                    stats.topTracks.forEach { item ->
                        Text("${item.track.title} — ${item.track.artist} (${item.playCount} plays)", style = MaterialTheme.typography.bodySmall)
                    }
                }
            }
        }
        if (stats.topArtists.isNotEmpty()) {
            item {
                SettingsCard("Top Artists") {
                    stats.topArtists.forEach { item ->
                        Text("${item.artistName} (${item.playCount} plays)", style = MaterialTheme.typography.bodySmall)
                    }
                }
            }
        }
    }
}

@Composable
private fun SettingsCard(
    title: String,
    content: @Composable () -> Unit,
) {
    Surface(
        modifier = Modifier.fillMaxWidth(),
        shape = RoundedCornerShape(18.dp),
        color = MaterialTheme.colorScheme.surface,
    ) {
        Column(
            modifier = Modifier.padding(16.dp),
            verticalArrangement = Arrangement.spacedBy(10.dp),
        ) {
            Text(title, style = MaterialTheme.typography.titleLarge)
            content()
        }
    }
}

@Composable
private fun SettingsToggleRow(
    title: String,
    checked: Boolean,
    onCheckedChange: (Boolean) -> Unit,
) {
    Row(
        modifier = Modifier.fillMaxWidth(),
        horizontalArrangement = Arrangement.SpaceBetween,
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Text(title, style = MaterialTheme.typography.bodyMedium, modifier = Modifier.weight(1f))
        Switch(checked = checked, onCheckedChange = onCheckedChange)
    }
}
