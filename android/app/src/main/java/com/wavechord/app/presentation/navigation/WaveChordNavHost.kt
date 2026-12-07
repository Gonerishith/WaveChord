package com.wavechord.app.presentation.navigation

import android.graphics.drawable.BitmapDrawable
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Snackbar
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import androidx.hilt.navigation.compose.hiltViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.navigation.compose.NavHost
import androidx.navigation.compose.composable
import androidx.navigation.compose.rememberNavController
import androidx.palette.graphics.Palette
import coil3.ImageLoader
import coil3.request.ImageRequest
import coil3.request.SuccessResult
import coil3.request.allowHardware
import coil3.toBitmap
import com.wavechord.app.presentation.MainViewModel
import com.wavechord.app.presentation.components.BottomNavTab
import com.wavechord.app.presentation.components.FloatingLiquidGlassBottomNav
import com.wavechord.app.presentation.components.FloatingLiquidGlassMiniPlayer
import com.wavechord.app.presentation.onboarding.OnboardingScreen
import com.wavechord.app.presentation.screens.ExploreScreen
import com.wavechord.app.presentation.screens.HomeScreen
import com.wavechord.app.presentation.screens.LibraryScreen
import com.wavechord.app.presentation.screens.ListeningStatsScreen
import com.wavechord.app.presentation.screens.LyricsScreen
import com.wavechord.app.presentation.screens.NowPlayingScreen
import com.wavechord.app.presentation.screens.RadioScreen
import com.wavechord.app.presentation.screens.SearchScreen
import com.wavechord.app.presentation.screens.SettingsScreen
import com.wavechord.app.presentation.theme.WaveChordTheme
import com.wavechord.shared.core.Track
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

@Composable
fun WaveChordRoot(viewModel: MainViewModel = hiltViewModel()) {
    val preferences by viewModel.preferences.collectAsStateWithLifecycle()
    val playback by viewModel.playbackState.collectAsStateWithLifecycle()
    val authState by viewModel.authState.collectAsStateWithLifecycle()
    val homeState by viewModel.homeState.collectAsStateWithLifecycle()
    val searchState by viewModel.searchState.collectAsStateWithLifecycle()
    val recentSearches by viewModel.recentSearches.collectAsStateWithLifecycle()
    val likedTracks by viewModel.likedTracks.collectAsStateWithLifecycle()
    val recentlyPlayed by viewModel.recentlyPlayed.collectAsStateWithLifecycle()
    val localTracks by viewModel.localTracks.collectAsStateWithLifecycle()
    val offlineTracks by viewModel.offlineTracks.collectAsStateWithLifecycle()
    val playlists by viewModel.playlists.collectAsStateWithLifecycle()
    val lyrics by viewModel.lyricsState.collectAsStateWithLifecycle()
    val stats by viewModel.listeningStats.collectAsStateWithLifecycle()
    val totalOfflineBytes by viewModel.totalOfflineBytes.collectAsStateWithLifecycle()
    val eqBands by viewModel.audioEffectsController.bands.collectAsStateWithLifecycle()
    val outputInfo by viewModel.audioEffectsController.outputInfo.collectAsStateWithLifecycle()
    val sleepSec by viewModel.playbackController.crossfadeManager.sleepTimerRemainingSec.collectAsStateWithLifecycle()
    val stopAfterTrack by viewModel.playbackController.crossfadeManager.stopAfterCurrentTrack.collectAsStateWithLifecycle()

    val context = LocalContext.current
    var dynamicAccent by remember { mutableStateOf<Color?>(null) }
    var playlistPickerTrack by remember { mutableStateOf<Track?>(null) }

    // Extract vibrant artwork accent color using Coil + Palette KTX
    LaunchedEffect(playback.currentTrack?.artworkUrl) {
        val url = playback.currentTrack?.artworkUrl
        if (url.isNullOrBlank()) {
            dynamicAccent = null
            return@LaunchedEffect
        }
        dynamicAccent = withContext(Dispatchers.IO) {
            runCatching {
                val loader = ImageLoader(context)
                val req = ImageRequest.Builder(context)
                    .data(url)
                    .allowHardware(false)
                    .build()
                val result = loader.execute(req)
                if (result is SuccessResult) {
                    val bmp = (result.image as? BitmapDrawable)?.bitmap ?: result.image.toBitmap()
                    val palette = Palette.from(bmp).generate()
                    val rgb = palette.getVibrantColor(
                        palette.getMutedColor(0xFFF43F5E.toInt())
                    )
                    Color(rgb)
                } else null
            }.getOrNull()
        }
    }

    val likedIds = remember(likedTracks) { likedTracks.map { it.id }.toSet() }

    WaveChordTheme(
        themeMode = preferences.themeMode,
        accentPreset = preferences.accentPreset,
        dynamicArtworkColor = dynamicAccent,
    ) {
        if (!preferences.onboardingCompleted) {
            OnboardingScreen(
                authState = authState,
                onConnectGoogle = { activity -> viewModel.connectGoogle(activity) },
                onConnectSpotify = { viewModel.startSpotifyAuth(context) },
                onContinueGuest = { viewModel.continueAsGuest() },
                onScanLocalMedia = { viewModel.scanLocalMusic() },
                onFinish = { langs, genres -> viewModel.completeOnboarding(langs, genres) },
            )
            return@WaveChordTheme
        }

        val navController = rememberNavController()
        var currentTab by remember { mutableStateOf(BottomNavTab.HOME) }
        var showNowPlaying by remember { mutableStateOf(false) }
        var showLyrics by remember { mutableStateOf(false) }

        Box(modifier = Modifier.fillMaxSize()) {
            Scaffold(
                containerColor = Color.Transparent,
            ) { innerPadding ->
                Box(
                    modifier = Modifier
                        .fillMaxSize()
                        .statusBarsPadding()
                        .padding(innerPadding),
                ) {
                    NavHost(
                        navController = navController,
                        startDestination = "home",
                    ) {
                        composable("home") {
                            currentTab = BottomNavTab.HOME
                            HomeScreen(
                                homeState = homeState,
                                authState = authState,
                                recentlyPlayed = recentlyPlayed,
                                likedTrackIds = likedIds,
                                onRefresh = { viewModel.refreshHomeFeed() },
                                onOpenSettings = { navController.navigate("settings") },
                                onPlayTrack = { t, q -> viewModel.playbackController.playTrack(t, q) },
                                onPlayNext = { t -> viewModel.playbackController.addToQueue(t, playNext = true) },
                                onAddToQueue = { t -> viewModel.playbackController.addToQueue(t, playNext = false) },
                                onToggleLike = { t, liked -> viewModel.playbackController.toggleLike(t, liked) },
                                onAddToPlaylist = { t -> playlistPickerTrack = t },
                                onDownloadOffline = { t -> viewModel.downloadTrackOffline(t) },
                                onQuickSearch = { q ->
                                    viewModel.submitSearch(q)
                                    currentTab = BottomNavTab.SEARCH
                                    navController.navigate("search") { launchSingleTop = true }
                                },
                            )
                        }
                        composable("discover") {
                            currentTab = BottomNavTab.DISCOVER
                            ExploreScreen(
                                homeState = homeState,
                                authState = authState,
                                likedTrackIds = likedIds,
                                onOpenSettings = { navController.navigate("settings") },
                                onPlayTrack = { t, q -> viewModel.playbackController.playTrack(t, q) },
                                onPlayNext = { t -> viewModel.playbackController.addToQueue(t, playNext = true) },
                                onAddToQueue = { t -> viewModel.playbackController.addToQueue(t, playNext = false) },
                                onToggleLike = { t, liked -> viewModel.playbackController.toggleLike(t, liked) },
                                onAddToPlaylist = { t -> playlistPickerTrack = t },
                                onDownloadOffline = { t -> viewModel.downloadTrackOffline(t) },
                                onQuickSearch = { q ->
                                    viewModel.submitSearch(q)
                                    currentTab = BottomNavTab.SEARCH
                                    navController.navigate("search") { launchSingleTop = true }
                                },
                            )
                        }
                        composable("radio") {
                            currentTab = BottomNavTab.RADIO
                            RadioScreen(
                                homeState = homeState,
                                authState = authState,
                                likedTracks = likedTracks,
                                recentlyPlayed = recentlyPlayed,
                                onOpenSettings = { navController.navigate("settings") },
                                onPlayTrack = { t, q -> viewModel.playbackController.playTrack(t, q) },
                                onQuickSearch = { q ->
                                    viewModel.submitSearch(q)
                                    currentTab = BottomNavTab.SEARCH
                                    navController.navigate("search") { launchSingleTop = true }
                                },
                            )
                        }
                        composable("library") {
                            currentTab = BottomNavTab.LIBRARY
                            LibraryScreen(
                                authState = authState,
                                listeningStats = stats,
                                playlists = playlists,
                                likedTracks = likedTracks,
                                recentlyPlayed = recentlyPlayed,
                                localTracks = localTracks,
                                offlineTracks = offlineTracks,
                                onOpenStats = { navController.navigate("stats") },
                                onOpenSettings = { navController.navigate("settings") },
                                onPlayTrack = { t, q -> viewModel.playbackController.playTrack(t, q) },
                                onPlayNext = { t -> viewModel.playbackController.addToQueue(t, playNext = true) },
                                onAddToQueue = { t -> viewModel.playbackController.addToQueue(t, playNext = false) },
                                onToggleLike = { t, liked -> viewModel.playbackController.toggleLike(t, liked) },
                                onCreatePlaylist = { name -> viewModel.createPlaylist(name) },
                                onDeletePlaylist = { id -> viewModel.deletePlaylist(id) },
                                onScanLocalMedia = { viewModel.scanLocalMusic() },
                                onImportLocalFolder = { uri -> viewModel.importLocalFolder(uri) },
                                onSyncAccounts = { viewModel.syncAuthorizedAccounts() },
                                onRemoveOffline = { id -> viewModel.removeOfflineTrack(id) },
                            )
                        }
                        composable("search") {
                            currentTab = BottomNavTab.SEARCH
                            SearchScreen(
                                searchState = searchState,
                                authState = authState,
                                recentSearches = recentSearches,
                                likedTracks = likedTracks,
                                playlists = playlists,
                                localTracks = localTracks,
                                offlineTracks = offlineTracks,
                                likedTrackIds = likedIds,
                                onQueryChange = { viewModel.updateSearchQuery(it) },
                                onSubmitQuery = { viewModel.submitSearch(it) },
                                onSelectFilter = { viewModel.setSearchFilter(it) },
                                onRemoveRecentSearch = { viewModel.removeRecentSearch(it) },
                                onClearHistory = { viewModel.clearSearchHistory() },
                                onOpenSettings = { navController.navigate("settings") },
                                onPlayTrack = { t, q -> viewModel.playbackController.playTrack(t, q) },
                                onPlayNext = { t -> viewModel.playbackController.addToQueue(t, playNext = true) },
                                onAddToQueue = { t -> viewModel.playbackController.addToQueue(t, playNext = false) },
                                onToggleLike = { t, liked -> viewModel.playbackController.toggleLike(t, liked) },
                                onAddToPlaylist = { t -> playlistPickerTrack = t },
                                onDownloadOffline = { t -> viewModel.downloadTrackOffline(t) },
                            )
                        }
                        composable("settings") {
                            SettingsScreen(
                                authState = authState,
                                preferences = preferences,
                                totalOfflineBytes = totalOfflineBytes,
                                onBack = { navController.popBackStack() },
                                onOpenStats = { navController.navigate("stats") },
                                onConnectGoogle = { activity -> viewModel.connectGoogle(activity) },
                                onSwitchAccount = { id -> viewModel.switchAccount(id) },
                                onSignOutGoogle = { activity, id -> viewModel.signOutGoogle(activity, id) },
                                onConnectSpotify = { viewModel.startSpotifyAuth(context) },
                                onDisconnectSpotify = { viewModel.disconnectSpotify() },
                                onUpdateTheme = { viewModel.updateTheme(it) },
                                onUpdateAccent = { viewModel.updateAccent(it) },
                                onUpdatePreferences = { viewModel.updatePreferences(it) },
                                onClearHistoryAndCache = { viewModel.clearHistoryAndCache() },
                            )
                        }
                        composable("stats") {
                            ListeningStatsScreen(
                                stats = stats,
                                onBack = { navController.popBackStack() },
                            )
                        }
                    }
                }
            }

            // Floating Liquid Glass Mini-Player + Bottom Nav Dock
            if (!showNowPlaying && !showLyrics) {
                Column(
                    modifier = Modifier
                        .align(Alignment.BottomCenter)
                        .fillMaxWidth()
                        .navigationBarsPadding()
                        .padding(horizontal = 12.dp, vertical = 10.dp),
                ) {
                    val activeTrack = playback.currentTrack
                    if (activeTrack != null) {
                        val progress = if (playback.durationMs > 0) {
                            playback.positionMs.toFloat() / playback.durationMs.toFloat()
                        } else 0f
                        FloatingLiquidGlassMiniPlayer(
                            track = activeTrack,
                            isPlaying = playback.isPlaying,
                            progressFraction = progress,
                            onOpenNowPlaying = { showNowPlaying = true },
                            onTogglePlayPause = { viewModel.playbackController.togglePlayPause() },
                            onNext = { viewModel.playbackController.nextTrack() },
                            modifier = Modifier.padding(bottom = 8.dp),
                        )
                    }
                    FloatingLiquidGlassBottomNav(
                        selectedTab = currentTab,
                        onSelectTab = { tab ->
                            currentTab = tab
                            val route = when (tab) {
                                BottomNavTab.HOME -> "home"
                                BottomNavTab.DISCOVER -> "discover"
                                BottomNavTab.RADIO -> "radio"
                                BottomNavTab.LIBRARY -> "library"
                                BottomNavTab.SEARCH -> "search"
                            }
                            navController.navigate(route) {
                                popUpTo("home") { saveState = true }
                                launchSingleTop = true
                                restoreState = true
                            }
                        },
                    )
                }
            }

            // Fullscreen Now Playing Overlay
            if (showNowPlaying && playback.currentTrack != null && !showLyrics) {
                NowPlayingScreen(
                    playback = playback,
                    isLiked = playback.currentTrack?.id in likedIds,
                    lyrics = lyrics,
                    lyricsOffsetMs = preferences.lyricsOffsetMs,
                    lyricsFontSizeSp = preferences.lyricsFontSizeSp,
                    lyricsAnimationsEnabled = preferences.lyricsAnimationsEnabled,
                    audioSettings = preferences.audioSettings,
                    eqBands = eqBands,
                    outputInfo = outputInfo,
                    sleepRemainingSec = sleepSec,
                    stopAfterTrack = stopAfterTrack,
                    dominantColor = dynamicAccent ?: Color(0xFFF43F5E),
                    onMinimize = { showNowPlaying = false },
                    onOpenFullLyrics = { showLyrics = true },
                    onTogglePlayPause = { viewModel.playbackController.togglePlayPause() },
                    onNext = { viewModel.playbackController.nextTrack() },
                    onPrevious = { viewModel.playbackController.previousTrack() },
                    onSeek = { viewModel.playbackController.seekTo(it) },
                    onToggleShuffle = { viewModel.playbackController.toggleShuffle() },
                    onCycleRepeat = { viewModel.playbackController.cycleRepeatMode() },
                    onToggleLike = {
                        playback.currentTrack?.let { t ->
                            viewModel.playbackController.toggleLike(t, t.id in likedIds)
                        }
                    },
                    onPlayFromQueue = { t -> viewModel.playbackController.playTrack(t, playback.queue) },
                    onClearQueue = { viewModel.playbackController.clearQueue() },
                    onUpdateAudioSettings = { next ->
                        viewModel.updatePreferences { it.copy(audioSettings = next) }
                        viewModel.audioEffectsController.applySettings(next)
                    },
                    onStartSleepTimer = { mins ->
                        viewModel.playbackController.crossfadeManager.startSleepTimer(mins) {
                            viewModel.playbackController.togglePlayPause()
                        }
                    },
                    onCancelSleepTimer = { viewModel.playbackController.crossfadeManager.cancelSleepTimer() },
                    onToggleStopAfterTrack = {
                        viewModel.playbackController.crossfadeManager.setStopAfterCurrentTrack(it)
                    },
                    onAdjustLyricsOffset = { next -> viewModel.updatePreferences { it.copy(lyricsOffsetMs = next) } },
                    onUpdateLyricsFontSize = { next -> viewModel.updatePreferences { it.copy(lyricsFontSizeSp = next) } },
                    onImportLrcFile = { uri -> viewModel.importUserLrcFile(uri) },
                )
            }

            // Fullscreen Synced Lyrics Overlay
            if (showLyrics && playback.currentTrack != null) {
                val track = playback.currentTrack!!
                LyricsScreen(
                    trackTitle = track.title,
                    trackArtist = track.artist,
                    artworkUrl = track.artworkUrl,
                    externalUrl = track.externalUrl,
                    isLiked = track.id in likedIds,
                    dominantColor = dynamicAccent ?: Color(0xFFF43F5E),
                    lyrics = lyrics,
                    currentPositionMs = playback.positionMs,
                    lyricsOffsetMs = preferences.lyricsOffsetMs,
                    fontSizeSp = preferences.lyricsFontSizeSp,
                    animationsEnabled = preferences.lyricsAnimationsEnabled,
                    onBack = { showLyrics = false },
                    onToggleLike = { viewModel.playbackController.toggleLike(track, track.id in likedIds) },
                    onSeekTo = { viewModel.playbackController.seekTo(it) },
                    onAdjustOffset = { next -> viewModel.updatePreferences { it.copy(lyricsOffsetMs = next) } },
                    onImportLrcFile = { uri -> viewModel.importUserLrcFile(uri) },
                )
            }

            // Policy / Auth Status Notice Snackbar
            val notice = playback.policyNotice ?: authState.statusMessage
            if (notice != null) {
                Snackbar(
                    modifier = Modifier
                        .align(Alignment.TopCenter)
                        .statusBarsPadding()
                        .padding(16.dp),
                    action = {
                        TextButton(onClick = {
                            viewModel.playbackController.dismissPolicyNotice()
                            viewModel.clearAuthStatus()
                        }) { Text("OK") }
                    },
                ) {
                    Text(notice)
                }
            }
        }

        // Add-to-Playlist Picker Dialog
        playlistPickerTrack?.let { targetTrack ->
            val editablePlaylists = playlists.filterNot { it.isReadOnlyRemote }
            AlertDialog(
                onDismissRequest = { playlistPickerTrack = null },
                title = { Text("Add to Playlist") },
                text = {
                    Column {
                        if (editablePlaylists.isEmpty()) {
                            Text("No local playlists yet. Create one in Library.")
                        } else {
                            editablePlaylists.forEach { pl ->
                                Row(
                                    modifier = Modifier
                                        .fillMaxWidth()
                                        .clickable {
                                            viewModel.addTrackToPlaylist(pl.id, targetTrack)
                                            playlistPickerTrack = null
                                        }
                                        .padding(vertical = 10.dp),
                                ) {
                                    Text(pl.name, style = MaterialTheme.typography.titleMedium)
                                    Spacer(modifier = Modifier.width(8.dp))
                                    Text("(${pl.tracks.size})", style = MaterialTheme.typography.bodySmall)
                                }
                            }
                        }
                    }
                },
                confirmButton = {
                    TextButton(onClick = { playlistPickerTrack = null }) { Text("Close") }
                },
            )
        }
    }
}
