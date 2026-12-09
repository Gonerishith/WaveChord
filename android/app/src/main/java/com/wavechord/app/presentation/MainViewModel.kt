package com.wavechord.app.presentation

import android.app.Activity
import android.content.Context
import android.net.Uri
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.wavechord.app.audio.AudioEffectsController
import com.wavechord.app.authentication.AuthRepository
import com.wavechord.app.authentication.AuthUiState
import com.wavechord.app.database.CachedLyricsEntity
import com.wavechord.app.database.HistoryDao
import com.wavechord.app.database.LyricsDao
import com.wavechord.app.database.OfflineDao
import com.wavechord.app.database.OfflineTrackEntity
import com.wavechord.app.database.PlaylistDao
import com.wavechord.app.database.PlaylistEntity
import com.wavechord.app.database.PlaylistItemEntity
import com.wavechord.app.database.PreferencesStore
import com.wavechord.app.database.SearchHistoryDao
import com.wavechord.app.database.SearchHistoryEntity
import com.wavechord.app.database.TrackDao
import com.wavechord.app.database.TrackEntity
import com.wavechord.app.downloads.OfflineDownloadWorker
import com.wavechord.app.playback.PlaybackController
import com.wavechord.app.playback.PlaybackUiState
import com.wavechord.app.providers.LocalMediaProvider
import com.wavechord.app.synchronization.AccountSyncManager
import com.wavechord.app.synchronization.SyncState
import com.wavechord.shared.core.AccentPreset
import com.wavechord.shared.core.ArtistStatItem
import com.wavechord.shared.core.GenreStatItem
import com.wavechord.shared.core.HomeFeedSection
import com.wavechord.shared.core.ListeningStatistics
import com.wavechord.shared.core.Lyrics
import com.wavechord.shared.core.LyricsStatus
import com.wavechord.shared.core.Playlist
import com.wavechord.shared.core.ProviderId
import com.wavechord.shared.core.SearchCatalogResult
import com.wavechord.shared.core.ThemeMode
import com.wavechord.shared.core.Track
import com.wavechord.shared.core.TrackStatItem
import com.wavechord.shared.core.UserPreferences
import com.wavechord.shared.lyrics.LrcParser
import com.wavechord.shared.lyrics.LrclibProvider
import com.wavechord.shared.providers.AudiusProvider
import com.wavechord.shared.providers.ItunesCatalogProvider
import com.wavechord.shared.providers.ProviderResult
import com.wavechord.shared.providers.YouTubeAuthorizedProvider
import dagger.hilt.android.lifecycle.HiltViewModel
import dagger.hilt.android.qualifiers.ApplicationContext
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.FlowPreview
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.debounce
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.io.File
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.UUID
import javax.inject.Inject

data class HomeUiState(
    val isLoading: Boolean = true,
    val sections: List<HomeFeedSection> = emptyList(),
    val errorMessage: String? = null,
)

enum class SearchFilter(val label: String) {
    ALL("All"),
    SONGS("Songs"),
    ARTISTS("Artists"),
    ALBUMS("Albums"),
    VIDEOS("Videos"),
}

data class SearchUiState(
    val query: String = "",
    val filter: SearchFilter = SearchFilter.ALL,
    val isSearching: Boolean = false,
    val result: SearchCatalogResult = SearchCatalogResult(),
    val errorMessage: String? = null,
)

@OptIn(FlowPreview::class)
@HiltViewModel
class MainViewModel @Inject constructor(
    @ApplicationContext private val appContext: Context,
    private val audiusProvider: AudiusProvider,
    private val itunesProvider: ItunesCatalogProvider,
    private val youTubeProvider: YouTubeAuthorizedProvider,
    private val localMediaProvider: LocalMediaProvider,
    private val lrclibProvider: LrclibProvider,
    val playbackController: PlaybackController,
    val audioEffectsController: AudioEffectsController,
    private val authRepository: AuthRepository,
    private val syncManager: AccountSyncManager,
    private val preferencesStore: PreferencesStore,
    private val trackDao: TrackDao,
    private val playlistDao: PlaylistDao,
    private val historyDao: HistoryDao,
    private val offlineDao: OfflineDao,
    private val lyricsDao: LyricsDao,
    private val searchHistoryDao: SearchHistoryDao,
) : ViewModel() {

    val preferences: StateFlow<UserPreferences> = preferencesStore.preferencesFlow
        .stateIn(viewModelScope, SharingStarted.Eagerly, UserPreferences())

    val playbackState: StateFlow<PlaybackUiState> = playbackController.state
    val authState: StateFlow<AuthUiState> = authRepository.state
    val syncState: StateFlow<SyncState> = syncManager.state

    val likedTracks: StateFlow<List<Track>> = trackDao.observeLikedTracks()
        .map { list -> list.map { it.toDomain() } }
        .stateIn(viewModelScope, SharingStarted.Lazily, emptyList())

    val recentlyPlayed: StateFlow<List<Track>> = historyDao.observeRecentlyPlayedTracks()
        .map { list -> list.map { it.toDomain() } }
        .stateIn(viewModelScope, SharingStarted.Lazily, emptyList())

    val localTracks: StateFlow<List<Track>> = trackDao.observeLocalTracks()
        .map { list -> list.map { it.toDomain() } }
        .stateIn(viewModelScope, SharingStarted.Lazily, emptyList())

    val offlineTracks: StateFlow<List<Track>> = offlineDao.observeCompletedTracks()
        .map { list -> list.map { it.toDomain() } }
        .stateIn(viewModelScope, SharingStarted.Lazily, emptyList())

    val offlineRecords: StateFlow<List<OfflineTrackEntity>> = offlineDao.observeAll()
        .stateIn(viewModelScope, SharingStarted.Lazily, emptyList())

    val totalOfflineBytes: StateFlow<Long> = offlineDao.observeTotalOfflineBytes()
        .stateIn(viewModelScope, SharingStarted.Lazily, 0L)

    val playlists: StateFlow<List<Playlist>> = playlistDao.observePlaylists()
        .map { list ->
            list.map { pl ->
                val tracks = playlistDao.observePlaylistTracks(pl.id).first().map { it.toDomain() }
                Playlist(
                    id = pl.id,
                    name = pl.name,
                    description = pl.description,
                    artworkUrl = pl.artworkUrl ?: tracks.firstOrNull()?.artworkUrl,
                    provider = runCatching { ProviderId.valueOf(pl.provider) }.getOrDefault(ProviderId.LOCAL),
                    tracks = tracks,
                    createdAtEpochMs = pl.createdAtEpochMs,
                    updatedAtEpochMs = pl.updatedAtEpochMs,
                    isReadOnlyRemote = pl.isReadOnlyRemote,
                )
            }
        }
        .stateIn(viewModelScope, SharingStarted.Lazily, emptyList())

    val recentSearches: StateFlow<List<String>> = searchHistoryDao.observeRecent()
        .map { rows -> rows.map { it.query } }
        .stateIn(viewModelScope, SharingStarted.Lazily, emptyList())

    val listeningStats: StateFlow<ListeningStatistics> = combine(
        historyDao.observeTotalListeningMs(),
        historyDao.observeMostPlayedAggregates(),
        historyDao.observeAllHistory(),
    ) { totalMs, topAggs, allHistory ->
        val dayFmt = SimpleDateFormat("EEE", Locale.getDefault())
        val daily = linkedMapOf<String, Int>()
        val now = System.currentTimeMillis()
        var weekly = 0L
        var monthly = 0L
        val artistMap = linkedMapOf<String, Pair<Int, Long>>()
        val genreMap = linkedMapOf<String, Int>()
        val topTracks = mutableListOf<TrackStatItem>()

        for (agg in topAggs) {
            val track = trackDao.getById(agg.trackId)?.toDomain() ?: continue
            topTracks.add(TrackStatItem(track, agg.playCount, agg.totalDurationMs))
            val prevArtist = artistMap[track.artist] ?: (0 to 0L)
            artistMap[track.artist] = (prevArtist.first + agg.playCount) to (prevArtist.second + agg.totalDurationMs)
            val genre = track.genre ?: "Music"
            genreMap[genre] = (genreMap[genre] ?: 0) + agg.playCount
        }

        allHistory.forEach { row ->
            val ageMs = now - row.playedAtEpochMs
            if (ageMs <= 7L * 86_400_000L) {
                weekly += row.listenedDurationMs
                val label = dayFmt.format(Date(row.playedAtEpochMs))
                daily[label] = (daily[label] ?: 0) + (row.listenedDurationMs / 60_000L).toInt().coerceAtLeast(1)
            }
            if (ageMs <= 30L * 86_400_000L) monthly += row.listenedDurationMs
        }

        ListeningStatistics(
            totalListeningMs = totalMs,
            topTracks = topTracks.take(10),
            topArtists = artistMap.entries.map { ArtistStatItem(it.key, it.value.first, it.value.second) }
                .sortedByDescending { it.playCount }.take(8),
            topGenres = genreMap.entries.map { GenreStatItem(it.key, it.value) }
                .sortedByDescending { it.playCount }.take(6),
            dailyMinutes = daily,
            weeklyTotalMs = weekly,
            monthlyTotalMs = monthly,
        )
    }.stateIn(viewModelScope, SharingStarted.Lazily, ListeningStatistics())

    private val _homeState = MutableStateFlow(HomeUiState())
    val homeState: StateFlow<HomeUiState> = _homeState.asStateFlow()

    private val _searchQueryFlow = MutableStateFlow("")
    private val _searchState = MutableStateFlow(SearchUiState())
    val searchState: StateFlow<SearchUiState> = _searchState.asStateFlow()

    private val _lyricsState = MutableStateFlow(
        Lyrics(LyricsStatus.UNAVAILABLE, "None", message = "Play a track to inspect lyrics.")
    )
    val lyricsState: StateFlow<Lyrics> = _lyricsState.asStateFlow()

    init {
        refreshHomeFeed()
        observeDebouncedSearch()
        observeCurrentTrackLyrics()
    }

    fun refreshHomeFeed() {
        viewModelScope.launch {
            _homeState.value = _homeState.value.copy(isLoading = true, errorMessage = null)
            val prefs = preferencesStore.preferencesFlow.first()
            val allSections = mutableListOf<HomeFeedSection>()
            val errors = mutableListOf<String>()

            when (val audiusRes = audiusProvider.getHomeSections(prefs.preferredLanguages, prefs.explicitFilterEnabled)) {
                is ProviderResult.Success -> allSections.addAll(audiusRes.data)
                is ProviderResult.Error -> errors.add(audiusRes.message)
                is ProviderResult.Unavailable -> Unit
            }

            when (val itunesRes = itunesProvider.getHomeSections(prefs.preferredLanguages, prefs.explicitFilterEnabled)) {
                is ProviderResult.Success -> allSections.addAll(itunesRes.data)
                is ProviderResult.Error -> errors.add(itunesRes.message)
                is ProviderResult.Unavailable -> Unit
            }

            _homeState.value = HomeUiState(
                isLoading = false,
                sections = allSections,
                errorMessage = if (allSections.isEmpty()) errors.firstOrNull() ?: "Unable to connect to music catalogs." else null,
            )
        }
    }

    private fun observeDebouncedSearch() {
        viewModelScope.launch {
            _searchQueryFlow
                .debounce(350L)
                .distinctUntilChanged()
                .collect { query ->
                    if (query.isBlank()) {
                        _searchState.value = _searchState.value.copy(isSearching = false, result = SearchCatalogResult(), errorMessage = null)
                    } else {
                        executeSearch(query)
                    }
                }
        }
    }

    fun updateSearchQuery(query: String) {
        _searchState.value = _searchState.value.copy(query = query)
        _searchQueryFlow.value = query
    }

    fun setSearchFilter(filter: SearchFilter) {
        _searchState.value = _searchState.value.copy(filter = filter)
    }

    fun submitSearch(query: String) {
        updateSearchQuery(query)
        if (query.isNotBlank()) {
            viewModelScope.launch(Dispatchers.IO) {
                searchHistoryDao.upsert(SearchHistoryEntity(query.trim(), System.currentTimeMillis()))
            }
            viewModelScope.launch { executeSearch(query) }
        }
    }

    private suspend fun executeSearch(query: String) {
        val trimmed = query.trim()
        if (trimmed.isEmpty()) return
        _searchState.value = _searchState.value.copy(isSearching = true, errorMessage = null)
        val explicit = preferencesStore.preferencesFlow.first().explicitFilterEnabled

        val audiusRes = audiusProvider.search(trimmed, limit = 16, explicitFilter = explicit)
        val itunesRes = itunesProvider.search(trimmed, limit = 16, explicitFilter = explicit)
        val ytRes = youTubeProvider.search(trimmed, limit = 10, explicitFilter = explicit)

        val tracks = mutableListOf<Track>()
        val artists = mutableListOf<com.wavechord.shared.core.Artist>()
        val albums = mutableListOf<com.wavechord.shared.core.Album>()
        val videos = mutableListOf<Track>()
        val notices = mutableListOf<String>()

        listOf(audiusRes, itunesRes, ytRes).forEach { res ->
            when (res) {
                is ProviderResult.Success -> {
                    tracks.addAll(res.data.tracks)
                    artists.addAll(res.data.artists)
                    albums.addAll(res.data.albums)
                    videos.addAll(res.data.videos)
                    notices.addAll(res.data.providerNotices)
                }
                is ProviderResult.Unavailable -> notices.add(res.reason)
                is ProviderResult.Error -> notices.add(res.message)
            }
        }

        _searchState.value = _searchState.value.copy(
            isSearching = false,
            result = SearchCatalogResult(
                tracks = tracks,
                artists = artists.distinctBy { it.name.lowercase() },
                albums = albums.distinctBy { "${it.title}:${it.artist}".lowercase() },
                videos = videos,
                providerNotices = notices.distinct(),
            ),
            errorMessage = if (tracks.isEmpty() && videos.isEmpty() && notices.isNotEmpty()) notices.first() else null,
        )
    }

    fun removeRecentSearch(query: String) {
        viewModelScope.launch(Dispatchers.IO) { searchHistoryDao.delete(query) }
    }

    fun clearSearchHistory() {
        viewModelScope.launch(Dispatchers.IO) { searchHistoryDao.clear() }
    }

    private fun observeCurrentTrackLyrics() {
        viewModelScope.launch {
            playbackController.state
                .map { it.currentTrack }
                .distinctUntilChanged { a, b -> a?.id == b?.id }
                .collect { track ->
                    if (track == null) {
                        _lyricsState.value = Lyrics(LyricsStatus.UNAVAILABLE, "None", message = "Play a track to load lyrics.")
                        return@collect
                    }
                    loadLyricsForTrack(track)
                }
        }
    }

    private suspend fun loadLyricsForTrack(track: Track) = withContext(Dispatchers.IO) {
        val cached = lyricsDao.getByTrackId(track.id)
        if (cached != null) {
            _lyricsState.value = if (cached.status == LyricsStatus.PLAIN.name) {
                Lyrics(LyricsStatus.PLAIN, cached.source, plainText = cached.rawContent)
            } else {
                LrcParser.parseLrc(cached.rawContent, cached.source)
            }
            return@withContext
        }

        val fetched = lrclibProvider.fetchLyrics(track.title, track.artist, track.album, track.durationMs)
        _lyricsState.value = fetched
        if (fetched.status != LyricsStatus.UNAVAILABLE) {
            val raw = fetched.plainText ?: fetched.lines.joinToString("\n") { line ->
                val mins = line.timeMs / 60_000L
                val secs = (line.timeMs % 60_000L) / 1000L
                val cs = (line.timeMs % 1000L) / 10L
                "[%02d:%02d.%02d]%s".format(mins, secs, cs, line.text)
            }
            lyricsDao.upsert(CachedLyricsEntity(track.id, fetched.status.name, fetched.source, raw, System.currentTimeMillis()))
        }
    }

    fun importUserLrcFile(uri: Uri) {
        val track = playbackState.value.currentTrack ?: return
        viewModelScope.launch(Dispatchers.IO) {
            val text = appContext.contentResolver.openInputStream(uri)?.bufferedReader()?.use { it.readText() }
                ?: return@launch
            val parsed = LrcParser.parseLrc(text, "Local LRC File")
            _lyricsState.value = parsed
            lyricsDao.upsert(CachedLyricsEntity(track.id, parsed.status.name, "Local LRC File", text, System.currentTimeMillis()))
        }
    }

    fun scanLocalMusic() {
        viewModelScope.launch { localMediaProvider.scanDeviceMediaStore() }
    }

    fun importLocalFolder(treeUri: Uri) {
        viewModelScope.launch { localMediaProvider.importFolderViaSaf(treeUri) }
    }

    fun createPlaylist(name: String, description: String = "") {
        val clean = name.trim()
        if (clean.isEmpty()) return
        viewModelScope.launch(Dispatchers.IO) {
            val now = System.currentTimeMillis()
            playlistDao.upsertPlaylist(
                PlaylistEntity(
                    id = "local_pl_${UUID.randomUUID()}",
                    name = clean,
                    description = description.trim(),
                    artworkUrl = null,
                    provider = ProviderId.LOCAL.name,
                    createdAtEpochMs = now,
                    updatedAtEpochMs = now,
                    isReadOnlyRemote = false,
                )
            )
        }
    }

    fun renamePlaylist(playlistId: String, newName: String) {
        val clean = newName.trim()
        if (clean.isEmpty()) return
        viewModelScope.launch(Dispatchers.IO) {
            playlistDao.renamePlaylist(playlistId, clean, System.currentTimeMillis())
        }
    }

    fun deletePlaylist(playlistId: String) {
        viewModelScope.launch(Dispatchers.IO) {
            playlistDao.deletePlaylist(playlistId)
        }
    }

    fun addTrackToPlaylist(playlistId: String, track: Track) {
        viewModelScope.launch(Dispatchers.IO) {
            trackDao.upsert(TrackEntity.fromDomain(track))
            val pos = playlistDao.nextPosition(playlistId)
            playlistDao.insertPlaylistItem(PlaylistItemEntity(playlistId, track.id, pos, System.currentTimeMillis()))
        }
    }

    fun removeTrackFromPlaylist(playlistId: String, trackId: String) {
        viewModelScope.launch(Dispatchers.IO) {
            playlistDao.removeTrackFromPlaylist(playlistId, trackId)
        }
    }

    fun downloadTrackOffline(track: Track) {
        viewModelScope.launch {
            trackDao.upsert(TrackEntity.fromDomain(track))
            val wifiOnly = preferencesStore.preferencesFlow.first().wifiOnlyDownloads
            OfflineDownloadWorker.enqueue(appContext, track, wifiOnly)
        }
    }

    fun removeOfflineTrack(trackId: String) {
        viewModelScope.launch(Dispatchers.IO) {
            OfflineDownloadWorker.cancel(appContext, trackId)
            val record = offlineDao.getByTrackId(trackId)
            if (record != null) {
                runCatching { File(Uri.parse(record.localFileUri).path.orEmpty()).delete() }
            }
            offlineDao.deleteByTrackId(trackId)
        }
    }

    fun completeOnboarding(languages: List<String>, genres: List<String>) {
        viewModelScope.launch {
            preferencesStore.update {
                it.copy(
                    onboardingCompleted = true,
                    preferredLanguages = languages.ifEmpty { listOf("English") },
                    favoriteGenres = genres.ifEmpty { listOf("Pop") },
                )
            }
            refreshHomeFeed()
        }
    }

    fun updateTheme(mode: ThemeMode) {
        viewModelScope.launch { preferencesStore.update { it.copy(themeMode = mode) } }
    }

    fun updateAccent(preset: AccentPreset) {
        viewModelScope.launch { preferencesStore.update { it.copy(accentPreset = preset) } }
    }

    fun updatePreferences(transform: (UserPreferences) -> UserPreferences) {
        viewModelScope.launch { preferencesStore.update(transform) }
    }

    fun continueAsGuest() = authRepository.continueAsGuest()

    fun connectGoogle(activity: Activity) {
        viewModelScope.launch { authRepository.connectGoogleAccount(activity) }
    }

    fun switchAccount(accountId: String) = authRepository.switchAccount(accountId)

    fun startSpotifyAuth(context: Context) = authRepository.startSpotifyAuth(context)

    fun handleSpotifyRedirect(uri: Uri) {
        viewModelScope.launch {
            val res = authRepository.completeSpotifyRedirect(uri)
            if (res.isSuccess) syncManager.syncAuthorizedServices()
        }
    }

    fun startYouTubeAuth(context: Context) = authRepository.startYouTubeAuth(context)

    fun handleYouTubeRedirect(uri: Uri) {
        viewModelScope.launch {
            val res = authRepository.completeYouTubeRedirect(uri)
            if (res.isSuccess) syncManager.syncAuthorizedServices()
        }
    }

    fun disconnectSpotify() = authRepository.disconnectSpotify()

    fun signOutGoogle(activity: Activity, accountId: String) {
        viewModelScope.launch { authRepository.signOutProfile(activity, accountId) }
    }

    fun syncAuthorizedAccounts() {
        viewModelScope.launch { syncManager.syncAuthorizedServices() }
    }

    fun clearAuthStatus() = authRepository.clearStatusMessage()

    fun clearHistoryAndCache() {
        viewModelScope.launch(Dispatchers.IO) {
            historyDao.clearHistory()
            lyricsDao.clearAll()
            searchHistoryDao.clear()
        }
    }
}
