import type {
  HistoryEntry,
  Playlist,
  Track,
  YouTubeMusicLibrarySync,
} from '../types/music';

export type MusicFilterContext =
  | 'history'
  | 'recommendation'
  | 'library'
  | 'manual_playlist';

export type MusicClassificationConfidence =
  | 'verified'
  | 'strong'
  | 'ambiguous'
  | 'excluded';

export interface MusicClassificationResult {
  allowed: boolean;
  confidence: MusicClassificationConfidence;
  reason: string;
}

export interface MusicFilterOptions {
  /** Known verified music track IDs or YouTube video IDs (e.g. from VLLM liked music or playlists). */
  knownMusicIds?: Set<string>;
}

export interface RawTvTileSignals {
  isShort: boolean;
  isPodcast: boolean;
  isNonMusicLive: boolean;
  musicVideoType: Track['musicVideoType'];
  hasMusicBadge: boolean;
  hasMusicBrowseTarget: boolean;
}

export interface YtmNextClassificationResult {
  isMusic: boolean;
  musicVideoType: Track['musicVideoType'];
  reason: string;
  verifiedArtist?: string;
  verifiedAlbum?: string;
  verifiedTitle?: string;
  isPodcast?: boolean;
}

/**
 * Normalizes raw InnerTube `musicVideoType` enum strings into WaveChord's compact enum.
 */
export function normalizeMusicVideoType(
  raw: unknown
): Track['musicVideoType'] {
  const val = String(raw || '').toUpperCase().trim();
  if (!val) return undefined;
  if (val === 'ATV' || val === 'MUSIC_VIDEO_TYPE_ATV') return 'ATV';
  if (val === 'OMV' || val === 'MUSIC_VIDEO_TYPE_OMV') return 'OMV';
  if (val === 'UGC' || val === 'MUSIC_VIDEO_TYPE_UGC') return 'UGC';
  if (
    val === 'PRIVATELY_OWNED' ||
    val === 'MUSIC_VIDEO_TYPE_PRIVATELY_OWNED_TRACK'
  ) {
    return 'PRIVATELY_OWNED';
  }
  if (
    val === 'PODCAST_EPISODE' ||
    val === 'MUSIC_VIDEO_TYPE_PODCAST_EPISODE'
  ) {
    return 'PODCAST_EPISODE';
  }
  return 'UNKNOWN';
}

/**
 * Inspects a raw YouTube TV `tileRenderer` (or parsed TV tile) for structural metadata signals
 * before conversion to a Track: Shorts endpoints/badges, Podcast badges, embedded musicVideoType,
 * Official Artist Channel badges, and music artist/album browse links.
 */
export function parseRawTvTileMusicSignals(tile: any): RawTvTileSignals {
  const contentType = String(
    tile?.contentType || tile?.content_type || ''
  ).toUpperCase();

  const nav =
    tile?.onSelectCommand ||
    tile?.navigationEndpoint ||
    tile?.endpoint ||
    {};

  const isShortByType =
    contentType.includes('SHORT') ||
    contentType.includes('REEL') ||
    Boolean(nav?.reelWatchEndpoint) ||
    Boolean(nav?.payload?.reelWatchEndpoint) ||
    String(nav?.commandMetadata?.webCommandMetadata?.url || '').includes('/shorts/');

  const overlays = Array.isArray(tile?.header?.tileHeaderRenderer?.thumbnailOverlays)
    ? tile.header.tileHeaderRenderer.thumbnailOverlays
    : Array.isArray(tile?.header?.thumbnail_overlays)
    ? tile.header.thumbnail_overlays
    : [];

  let isShortByOverlay = false;
  let isNonMusicLive = false;
  for (const overlay of overlays) {
    const timeStatus = overlay?.thumbnailOverlayTimeStatusRenderer;
    const style = String(timeStatus?.style || overlay?.style || '').toUpperCase();
    const text = String(
      timeStatus?.text?.simpleText ||
        timeStatus?.text?.runs?.map((r: any) => r?.text || '').join('') ||
        overlay?.text ||
        ''
    )
      .trim()
      .toUpperCase();
    if (style === 'SHORTS' || text === 'SHORTS') {
      isShortByOverlay = true;
    }
    if (style === 'LIVE' || text === 'LIVE') {
      isNonMusicLive = true;
    }
    if (overlay?.thumbnailOverlayBadgeViewModel) {
      const serialized = JSON.stringify(overlay.thumbnailOverlayBadgeViewModel).toUpperCase();
      if (serialized.includes('SHORTS')) isShortByOverlay = true;
    }
  }

  const rawMvType =
    nav?.watchEndpoint?.watchEndpointMusicSupportedConfigs?.watchEndpointMusicConfig
      ?.musicVideoType ||
    nav?.payload?.watchEndpointMusicSupportedConfigs?.watchEndpointMusicConfig
      ?.musicVideoType ||
    tile?.musicVideoType ||
    '';
  const musicVideoType = normalizeMusicVideoType(rawMvType);

  let isPodcast =
    contentType.includes('PODCAST') || musicVideoType === 'PODCAST_EPISODE';
  let hasMusicBadge = false;
  let hasMusicBrowseTarget = false;

  const lines = tile?.metadata?.tileMetadataRenderer?.lines;
  if (Array.isArray(lines)) {
    for (const line of lines) {
      const items = line?.lineRenderer?.items;
      if (!Array.isArray(items)) continue;
      for (const item of items) {
        const badgeStyle = String(
          item?.lineItemRenderer?.badge?.metadataBadgeRenderer?.style || ''
        ).toUpperCase();
        const badgeIcon = String(
          item?.lineItemRenderer?.badge?.metadataBadgeRenderer?.icon?.iconType || ''
        ).toUpperCase();
        const badgeTooltip = String(
          item?.lineItemRenderer?.badge?.metadataBadgeRenderer?.tooltip || ''
        ).toLowerCase();
        if (
          badgeStyle.includes('ARTIST') ||
          badgeIcon === 'MUSIC_NOTE' ||
          badgeIcon === 'OFFICIAL_ARTIST_BADGE' ||
          badgeTooltip.includes('official artist channel')
        ) {
          hasMusicBadge = true;
        }
        if (
          badgeIcon.includes('PODCAST') ||
          badgeTooltip.includes('podcast')
        ) {
          isPodcast = true;
        }
        const runs = item?.lineItemRenderer?.text?.runs;
        if (Array.isArray(runs)) {
          for (const r of runs) {
            const pageType = String(
              r?.navigationEndpoint?.browseEndpoint
                ?.browseEndpointContextSupportedConfigs
                ?.browseEndpointContextMusicConfig?.pageType || ''
            ).toUpperCase();
            if (
              pageType === 'MUSIC_PAGE_TYPE_ARTIST' ||
              pageType === 'MUSIC_PAGE_TYPE_ALBUM'
            ) {
              hasMusicBrowseTarget = true;
            }
            if (pageType.includes('PODCAST')) {
              isPodcast = true;
            }
          }
        }
      }
    }
  }

  return {
    isShort: isShortByType || isShortByOverlay,
    isPodcast,
    isNonMusicLive,
    musicVideoType,
    hasMusicBadge,
    hasMusicBrowseTarget,
  };
}

/**
 * Classifies a raw InnerTube `YTMUSIC /next` response for a given `videoId`.
 *
 * YouTube Music's own `/next` endpoint exposes authoritative music catalog indexing signals:
 * - `musicVideoType`: `MUSIC_VIDEO_TYPE_ATV`, `MUSIC_VIDEO_TYPE_OMV`, `MUSIC_VIDEO_TYPE_PRIVATELY_OWNED_TRACK`
 *   are guaranteed music; `MUSIC_VIDEO_TYPE_PODCAST_EPISODE` is explicitly a podcast (excluded).
 * - `longBylineText.runs`: `MUSIC_PAGE_TYPE_ARTIST` / `MUSIC_PAGE_TYPE_ALBUM` indicate a catalog artist/album.
 * - `Related` tab (`MPTRt_*`) and `Lyrics` tab (`MPLYt_*`):
 *   For ANY video indexed in YouTube Music (including fan-uploaded slowed+reverb, remixes,
 *   mashups, live performances, acoustic sessions, instrumentals, indie & international releases),
 *   YouTube Music assigns a real music entity browseId (e.g. `MPTRt_IqVvtR5G9QV`) and sets `unselectable: false`.
 *   For non-music general YouTube videos (motorcycles, tech reviews, vlogs, promos, tutorials,
 *   gaming, news, nature clips), YouTube Music emits `MPTRt_yv_<videoId>` with `unselectable: true`.
 */
export function classifyYtmNextResponse(
  rawNextData: any,
  videoId: string
): YtmNextClassificationResult {
  const tabs: any[] =
    rawNextData?.contents?.singleColumnMusicWatchNextResultsRenderer
      ?.tabbedRenderer?.watchNextTabbedResultsRenderer?.tabs || [];

  const firstTab = tabs[0]?.tabRenderer;
  const queueContents: any[] =
    firstTab?.content?.musicQueueRenderer?.content?.playlistPanelRenderer
      ?.contents || [];

  const panel =
    queueContents.find(
      (c: any) =>
        c?.playlistPanelVideoRenderer?.videoId === videoId ||
        c?.playlistPanelVideoRenderer?.selected
    )?.playlistPanelVideoRenderer ||
    queueContents[0]?.playlistPanelVideoRenderer ||
    null;

  if (!panel) {
    return {
      isMusic: false,
      musicVideoType: 'UNKNOWN',
      reason: 'ytm_next_missing_panel',
    };
  }

  const rawMvType =
    panel?.navigationEndpoint?.watchEndpoint
      ?.watchEndpointMusicSupportedConfigs?.watchEndpointMusicConfig
      ?.musicVideoType || '';
  const musicVideoType = normalizeMusicVideoType(rawMvType) || 'UNKNOWN';

  const verifiedTitle =
    (Array.isArray(panel?.title?.runs)
      ? panel.title.runs.map((r: any) => String(r?.text || '')).join('').trim()
      : String(panel?.title?.simpleText || '').trim()) || undefined;

  const bylineRuns: any[] = Array.isArray(panel?.longBylineText?.runs)
    ? panel.longBylineText.runs
    : [];

  const artistParts: string[] = [];
  let verifiedAlbum: string | undefined;
  let hasArtistPage = false;
  let hasAlbumPage = false;
  let hasPodcastPage = false;

  for (const run of bylineRuns) {
    const text = String(run?.text || '').trim();
    const pageType = String(
      run?.navigationEndpoint?.browseEndpoint
        ?.browseEndpointContextSupportedConfigs
        ?.browseEndpointContextMusicConfig?.pageType || ''
    ).toUpperCase();
    const browseId = String(
      run?.navigationEndpoint?.browseEndpoint?.browseId || ''
    );

    if (pageType.includes('PODCAST') || browseId.startsWith('MPSPP')) {
      hasPodcastPage = true;
    }
    if (pageType === 'MUSIC_PAGE_TYPE_ARTIST') {
      hasArtistPage = true;
      if (text) artistParts.push(text);
    } else if (pageType === 'MUSIC_PAGE_TYPE_ALBUM' || browseId.startsWith('MPREb_')) {
      hasAlbumPage = true;
      if (text && !verifiedAlbum) verifiedAlbum = text;
    }
  }

  const verifiedArtist =
    artistParts.length > 0 ? Array.from(new Set(artistParts)).join(', ') : undefined;

  // Explicitly exclude podcasts even if they appear inside YouTube Music
  if (musicVideoType === 'PODCAST_EPISODE' || hasPodcastPage) {
    return {
      isMusic: false,
      musicVideoType: 'PODCAST_EPISODE',
      isPodcast: true,
      verifiedTitle,
      reason: 'ytm_podcast_episode_excluded',
    };
  }

  // Inspect Related & Lyrics tabs for YouTube Music music-entity indexing
  let hasSelectableMusicRelatedTab = false;
  let hasSelectableLyricsTab = false;
  let hasFallbackNonMusicRelatedId = false;

  for (const t of tabs) {
    const tr = t?.tabRenderer;
    if (!tr) continue;
    const browseId = String(tr?.endpoint?.browseEndpoint?.browseId || '');
    const unselectable = Boolean(tr?.unselectable);

    if (browseId.startsWith('MPTRt_')) {
      if (browseId.startsWith('MPTRt_yv_')) {
        hasFallbackNonMusicRelatedId = true;
      } else if (!unselectable) {
        hasSelectableMusicRelatedTab = true;
      }
    }
    if (browseId.startsWith('MPLYt_')) {
      if (!browseId.startsWith('MPLYt_yv_') && !unselectable) {
        hasSelectableLyricsTab = true;
      }
    }
  }

  // 1. Official YouTube Music audio track, official music video, or user-uploaded private music track
  if (
    musicVideoType === 'ATV' ||
    musicVideoType === 'OMV' ||
    musicVideoType === 'PRIVATELY_OWNED'
  ) {
    return {
      isMusic: true,
      musicVideoType,
      verifiedTitle,
      verifiedArtist,
      verifiedAlbum,
      reason: `ytm_verified_${musicVideoType.toLowerCase()}`,
    };
  }

  // 2. Linked to an official YouTube Music artist or album entity
  if (hasArtistPage || hasAlbumPage) {
    return {
      isMusic: true,
      musicVideoType,
      verifiedTitle,
      verifiedArtist,
      verifiedAlbum,
      reason: 'ytm_verified_artist_or_album_entity',
    };
  }

  // 3. UGC music video indexed in YouTube Music (slowed+reverb, remixes, mashups, live, acoustic, indie)
  if (hasSelectableMusicRelatedTab || hasSelectableLyricsTab) {
    return {
      isMusic: true,
      musicVideoType,
      verifiedTitle,
      verifiedArtist,
      verifiedAlbum,
      reason: hasSelectableLyricsTab
        ? 'ytm_verified_ugc_lyrics_entity'
        : 'ytm_verified_ugc_music_entity',
    };
  }

  // 4. Explicit non-music fallback entity (`MPTRt_yv_<videoId>` + unselectable)
  if (hasFallbackNonMusicRelatedId) {
    return {
      isMusic: false,
      musicVideoType,
      verifiedTitle,
      reason: 'ytm_unindexed_non_music_video',
    };
  }

  return {
    isMusic: false,
    musicVideoType,
    verifiedTitle,
    reason: 'ytm_unverified_ambiguous_video',
  };
}

// ---------------------------------------------------------------------------
// Secondary Metadata & Content Heuristics (used ONLY for legacy unverified
// client caches or defensive checks when server verification metadata is absent)
// ---------------------------------------------------------------------------

const NON_MUSIC_YOUTUBE_CATEGORIES = new Set([
  'autos & vehicles',
  'comedy',
  'education',
  'film & animation',
  'gaming',
  'howto & style',
  'news & politics',
  'nonprofits & activism',
  'people & blogs',
  'pets & animals',
  'science & technology',
  'sports',
  'travel & events',
]);

const GENERIC_HISTORY_ALBUMS = new Set([
  'recently played',
  'youtube library',
  'youtube',
  'watch history',
  '',
]);

// Strong music channel / recording cues (covers English, Hindi, Telugu, international & indie releases)
const STRONG_MUSIC_ARTIST_REGEX =
  /(?:\s-\s*topic$|\bvevo\b|\brecords\b|\brecordings\b|\bmusic\b|\bmuzzic\b|\bmuzic\b|\bsounds?\b|\bstudios?\s+music\b|\btracks?\b|\bt-series\b|\bsony\s*music\b|\baditya\s*music\b|\blahari\s*music\b|\bsaregama\b|\bzee\s*music\b|\btips\s*official\b|\byrf\b|\bhybe\b|\bsmtown\b|\bjyp\b|\bmonstercat\b|\bncs\b|\btrap\s*nation\b|\bchill\s*nation\b|\bcolors\b|\btiny\s*desk\b|\bvevo\s*dscvr\b)/i;

const STRONG_MUSIC_TITLE_REGEX =
  /(?:\bofficial\s*(?:music\s*)?video\b|\bofficial\s*audio\b|\bofficial\s*lyric(?:s|al)?\s*video\b|\blyric(?:s|al)?\s*video\b|\bfull\s*(?:video\s*)?song\b|\bvideo\s*song\b|\baudio\s*song\b|\bslowed\s*(?:\+|&|and|n)?\s*reverb\b|\bslowed\s*(?:down|to\s*perfection)\b|\bsped\s*up\b|\bnightcore\b|\b8d\s*audio\b|\bbass\s*boosted\b|\bremix\b|\bmashup\b|\bacoustic\b|\bunplugged\b|\binstrumental\b|\bkaraoke\b|\blive\s*(?:performance|session|concert|at\b|from\b|version)\b|\b(?:ost|soundtrack|bgm|theme\s*song)\b|\b(?:feat\.?|ft\.?|prod\.?\s*by)\b|\blo[\s-]?fi\b|\bcover\b|\b(?:mv|m\/v)\b|\b(?:single|ep|album)\b|\bjukebox\b|పాట|గీతం|లిరికల్|गाना|गीत|सॉन्ग)/i;

// Strong non-music video patterns (motorcycles, promos, shorts, vlogs, tutorials, gaming, news, podcasts)
const STRONG_NON_MUSIC_TITLE_REGEX =
  /(?:#shorts?\b|\byoutube\s*shorts?\b|\bmotorcycle\b|\bmotorbike\b|\bsuperbike\b|\bsportbike\b|\bducati\b|\bkawasaki\b|\byamaha\s*r\d\b|\bktm\s*(?:duke|rc)\b|\broyal\s*enfield\b|\bharley[\s-]*davidson\b|\btest\s*ride\b|\btop\s*speed\b|\bexhaust\s*sound\b|\bwalkaround\b|\bdrag\s*race\b|\bcar\s*review\b|\bbike\s*review\b|\bunboxing\b|\bhands[\s-]*on\b|\bfull\s*review\b|\bcamera\s*test\b|\bbenchmark\b|\bcomparison\b|\bvs\.?\s*(?:iphone|samsung|pixel|xiaomi|ducati|bmw|honda)\b|\btutorial\b|\bhow\s+to\b|\bstep\s*by\s*step\b|\bfull\s*course\b|\bcrash\s*course\b|\bexplained\b|\bbeginner(?:'s)?\s*guide\b|\bvlog\b|\bday\s+in\s+(?:my|the)\s+life\b|\bgrwm\b|\bget\s+ready\s+with\s+me\b|\bhaul\b|\bprank\b|\bchallenge\b|\bgameplay\b|\bwalkthrough\b|\bplaythrough\b|\blet'?s\s*play\b|\bspeedrun\b|\bpatch\s*notes\b|\bbreaking\s*news\b|\bnews\s*(?:live|today|update|debate|bulletin)\b|\bpress\s*conference\b|\bpodcast\b|\bep\.?\s*\d+\b|\bepisode\s*\d+\b|\bfull\s*interview\b|\bq\s*&\s*a\b|\bofficial\s*(?:movie\s*|film\s*|game\s*)?trailer\b|\bteaser\s*trailer\b|\bpromo(?:tional)?\s*(?:video|film|ad)\b|\bcommercial\b|\badvertisement\b|\bsponsored\b|\bgiveaway\b|\bworkout\s*routine\b|\brecipe\b|\bcooking\s*with\b|\bhighlights\s*(?:vs|match|game|20\d\d)\b|\bfull\s*match\b|\bstock\s*market\b|\bcrypto\s*(?:news|update)\b)/i;

const STRONG_NON_MUSIC_CHANNEL_REGEX =
  /(?:\bmotors?\b|\bmoto(?:vlogs?|cycle|sport)?\b|\bautocar\b|\bcarwow\b|\btop\s*gear\b|\brevzilla\b|\btech(?:nology|burner|linked)?\b|\bgaming\b|\bgamer\b|\besports?\b|\bnews\b|\bpolitics\b|\bpodcast\b|\bvlogs?\b|\bcooking\b|\bkitchen\b|\bfitness\b|\bfinance\b)/i;

/**
 * Builds a Set of verified music IDs (both Track.id and YouTube videoId)
 * from trusted music sources such as user's liked music (VLLM) and playlists.
 */
export function buildKnownMusicTrackIds(sources: {
  likedTracks?: Track[];
  playlists?: Playlist[];
  ytLikedTracks?: Track[];
}): Set<string> {
  const ids = new Set<string>();
  const add = (t?: Track | null) => {
    if (!t) return;
    if (t.id) ids.add(t.id);
    if (t.videoId) ids.add(t.videoId);
  };
  for (const t of sources.likedTracks || []) add(t);
  for (const t of sources.ytLikedTracks || []) add(t);
  for (const pl of sources.playlists || []) {
    for (const t of pl.tracks || []) add(t);
  }
  return ids;
}

/**
 * Evaluates whether a track should be allowed in WaveChord's music-only
 * history, recents, and recommendation pipelines.
 */
export function classifyTrackForMusicOnly(
  track: Track | null | undefined,
  context: MusicFilterContext = 'history',
  options?: MusicFilterOptions
): MusicClassificationResult {
  if (!track || !track.id || !track.title?.trim()) {
    return { allowed: false, confidence: 'excluded', reason: 'invalid_track' };
  }

  // Manual playlists are ALWAYS preserved as-is so valid user-added songs are never removed
  if (context === 'manual_playlist') {
    return {
      allowed: true,
      confidence: 'verified',
      reason: 'manual_playlist_preserved',
    };
  }

  // Dedicated music providers & local device/NAS music are always music
  if (track.provider !== 'youtube') {
    return {
      allowed: true,
      confidence: 'verified',
      reason: `music_provider_${track.provider}`,
    };
  }

  // Hard metadata exclusions
  if (track.isShort === true) {
    return {
      allowed: false,
      confidence: 'excluded',
      reason: 'youtube_short_excluded',
    };
  }
  if (track.musicVideoType === 'PODCAST_EPISODE') {
    return {
      allowed: false,
      confidence: 'excluded',
      reason: 'podcast_episode_excluded',
    };
  }
  if (track.musicVerified === false) {
    return {
      allowed: false,
      confidence: 'excluded',
      reason: track.musicFilterReason || 'server_verified_non_music',
    };
  }
  if (track.youtubeCategory) {
    const cat = track.youtubeCategory.trim().toLowerCase();
    if (cat === 'music') {
      return {
        allowed: true,
        confidence: 'verified',
        reason: 'youtube_music_category',
      };
    }
    if (NON_MUSIC_YOUTUBE_CATEGORIES.has(cat)) {
      return {
        allowed: false,
        confidence: 'excluded',
        reason: `non_music_category_${cat}`,
      };
    }
  }

  // Authoritative server/catalog positive verification
  if (track.musicVerified === true) {
    return {
      allowed: true,
      confidence: 'verified',
      reason: track.musicFilterReason || 'server_verified_music',
    };
  }
  if (
    track.musicVideoType === 'ATV' ||
    track.musicVideoType === 'OMV' ||
    track.musicVideoType === 'PRIVATELY_OWNED'
  ) {
    return {
      allowed: true,
      confidence: 'verified',
      reason: `music_video_type_${track.musicVideoType.toLowerCase()}`,
    };
  }

  // Already present in user's verified Liked Music or Playlists
  if (
    options?.knownMusicIds &&
    (options.knownMusicIds.has(track.id) ||
      (track.videoId ? options.knownMusicIds.has(track.videoId) : false))
  ) {
    return {
      allowed: true,
      confidence: 'verified',
      reason: 'known_music_library_track',
    };
  }

  // Inspect legacy/unverified YouTube tracks (e.g. cached v3 FEhistory before v4 re-sync)
  const title = track.title.trim();
  const artist = (track.artist || '').trim();
  const album = (track.album || '').trim().toLowerCase();
  const duration = Number(track.duration || 0);

  const hasStrongMusicSignal =
    STRONG_MUSIC_ARTIST_REGEX.test(artist) ||
    STRONG_MUSIC_TITLE_REGEX.test(title);
  const hasStrongNonMusicSignal =
    STRONG_NON_MUSIC_TITLE_REGEX.test(title) ||
    STRONG_NON_MUSIC_CHANNEL_REGEX.test(artist);

  // Explicit Short hashtags or non-music signals without music indicators
  if (/#shorts?\b/i.test(title)) {
    return {
      allowed: false,
      confidence: 'excluded',
      reason: 'short_hashtag_excluded',
    };
  }

  if (hasStrongNonMusicSignal && !hasStrongMusicSignal) {
    return {
      allowed: false,
      confidence: 'excluded',
      reason: 'non_music_content_signal',
    };
  }

  // Legacy unverified `FEhistory` / `FElibrary` TV tiles carry generic fallback album names
  // ("Recently Played" / "YouTube Library") and `musicVerified === undefined`.
  // Fail-closed for these ambiguous general-YouTube items unless they carry clear music signals!
  const isUnverifiedGenericHistoryItem = GENERIC_HISTORY_ALBUMS.has(album);
  if (isUnverifiedGenericHistoryItem) {
    // Reject very long unverified general YouTube videos (>25m podcasts/streams) or ultra-short clips (<15s)
    if (duration > 0 && (duration < 15 || duration > 25 * 60)) {
      return {
        allowed: false,
        confidence: 'excluded',
        reason: 'unverified_non_music_duration',
      };
    }

    if (hasStrongMusicSignal && !hasStrongNonMusicSignal) {
      return {
        allowed: true,
        confidence: 'strong',
        reason: 'legacy_history_strong_music_signal',
      };
    }

    // Cannot reliably classify this unverified general YouTube history item as music -> exclude
    return {
      allowed: false,
      confidence: 'ambiguous',
      reason: 'unverified_general_youtube_history_excluded',
    };
  }

  // Unverified YouTube tracks from dedicated WaveChord / YTM catalog surfaces
  // (e.g. real album title, 'Single', 'Liked Music', 'Music Video', 'YouTube Music Radio',
  // or local WaveChord playback history) are preserved unless explicitly non-music.
  return {
    allowed: true,
    confidence: 'strong',
    reason: 'youtube_catalog_track_preserved',
  };
}

export function isMusicOnlyTrack(
  track: Track | null | undefined,
  context: MusicFilterContext = 'history',
  options?: MusicFilterOptions
): boolean {
  return classifyTrackForMusicOnly(track, context, options).allowed;
}

export function filterMusicOnlyTracks(
  tracks: Track[] | null | undefined,
  context: MusicFilterContext = 'history',
  options?: MusicFilterOptions
): Track[] {
  if (!Array.isArray(tracks) || tracks.length === 0) return [];
  return tracks.filter((t) => isMusicOnlyTrack(t, context, options));
}

export function filterMusicOnlyHistoryEntries(
  entries: HistoryEntry[] | null | undefined,
  options?: MusicFilterOptions
): HistoryEntry[] {
  if (!Array.isArray(entries) || entries.length === 0) return [];
  return entries.filter((entry) =>
    isMusicOnlyTrack(entry?.track, 'history', options)
  );
}

/**
 * Sanitizes a YouTubeMusicLibrarySync payload (including legacy cached v3 payloads)
 * so historyTracks, recommendations, and mixes contain music-only content, while
 * never modifying the user's playlists or deleting original remote data.
 */
export function sanitizeYtMusicLibrarySync(
  lib: YouTubeMusicLibrarySync | null | undefined,
  extraKnownMusicIds?: Set<string>
): YouTubeMusicLibrarySync | null {
  if (!lib) return null;

  const knownMusicIds = new Set<string>(extraKnownMusicIds || []);
  for (const t of lib.likedTracks || []) {
    if (t?.id) knownMusicIds.add(t.id);
    if (t?.videoId) knownMusicIds.add(t.videoId);
  }
  for (const pl of lib.playlists || []) {
    for (const t of pl.tracks || []) {
      if (t?.id) knownMusicIds.add(t.id);
      if (t?.videoId) knownMusicIds.add(t.videoId);
    }
  }

  const filterOpts: MusicFilterOptions = { knownMusicIds };

  const cleanFollowedArtists = filterGenuineMusicArtists(
    lib.followedArtists,
    lib.likedTracks
  );
  const cleanHistory = filterMusicOnlyTracks(
    lib.historyTracks,
    'history',
    filterOpts
  );
  const cleanRecommendations = filterMusicOnlyTracks(
    lib.recommendations,
    'recommendation',
    filterOpts
  );
  const cleanMixes = (lib.mixes || [])
    .map((mix) => {
      const cleanTracks = filterMusicOnlyTracks(
        mix.tracks,
        'recommendation',
        filterOpts
      );
      return {
        ...mix,
        artwork: mix.artwork || cleanTracks[0]?.artwork || '',
        tracks: cleanTracks,
      };
    })
    .filter((mix) => mix.tracks.length > 0);

  return {
    ...lib,
    followedArtists: cleanFollowedArtists,
    historyTracks: cleanHistory,
    recommendations: cleanRecommendations,
    mixes: cleanMixes,
  };
}

const NON_MUSIC_CREATOR_KEYWORDS = [
  'vlog',
  'vlogger',
  'gaming',
  'gamer',
  'esports',
  'gameplay',
  'walkthrough',
  'playthrough',
  'let\'s play',
  'speedrun',
  'tech',
  'technology',
  'unboxing',
  'review',
  'benchmark',
  'comparison',
  'news',
  'politics',
  'podcast',
  'interview',
  'comedy',
  'prank',
  'challenge',
  'reaction',
  'cooking',
  'recipe',
  'kitchen',
  'fitness',
  'workout',
  'gym',
  'finance',
  'crypto',
  'stock market',
  'tutorial',
  'how to',
  'course',
  'coding',
  'programming',
  'science',
  'motors',
  'motovlog',
  'carwow',
  'top gear',
  'vlogs',
];

const NON_MUSIC_CREATOR_REGEX = new RegExp(
  `\\b(${NON_MUSIC_CREATOR_KEYWORDS.join('|')})\\b`,
  'i'
);

const MUSIC_ARTIST_REGEX = /(?:\s-\s*topic$|\bvevo\b|\brecords\b|\brecordings\b|\bmusic\b|\bmuzzic\b|\bmuzic\b|\bsounds?\b|\bband\b|\borchestra\b|\bchoir\b|\bsinger\b|\bcomposer\b|\bproducer\b|\blabel\b|\bstudios?\b|\bt-series\b|\bsony\s*music\b|\baditya\s*music\b|\blahari\s*music\b|\bsaregama\b|\bzee\s*music\b|\btips\b|\byrf\b|\bhybe\b|\bsmtown\b|\bjyp\b|\bmonstercat\b|\bncs\b|\btrap\s*nation\b|\bchill\s*nation\b|\bcolors\b|\btiny\s*desk\b|\bvevo\s*dscvr\b)/i;

export function isGenuineMusicArtist(
  artist: { id?: string; name?: string },
  knownArtistNames?: Set<string>
): boolean {
  if (!artist || !artist.name) return false;
  const name = artist.name.trim();
  const lowerName = name.toLowerCase();
  const id = String(artist.id || '').toLowerCase();

  if (!name || /^unknown artist$/i.test(name)) return false;

  if (knownArtistNames && knownArtistNames.has(lowerName)) {
    return true;
  }

  if (NON_MUSIC_CREATOR_REGEX.test(lowerName)) {
    return false;
  }

  if (
    id.includes('topic') ||
    id.includes('music') ||
    id.includes('art_') ||
    id.includes('femusic_') ||
    id.includes('mptrt_') ||
    MUSIC_ARTIST_REGEX.test(lowerName)
  ) {
    return true;
  }

  return false;
}

export function filterGenuineMusicArtists<T extends { id?: string; name?: string }>(
  artists: T[] | null | undefined,
  knownTracks?: { artist?: string; title?: string }[]
): T[] {
  if (!Array.isArray(artists) || artists.length === 0) return [];
  const knownNames = new Set<string>();
  if (Array.isArray(knownTracks)) {
    for (const t of knownTracks) {
      if (t?.artist) {
        for (const part of t.artist.split(',')) {
          const cleaned = part.trim().toLowerCase();
          if (cleaned && !/^unknown artist$/i.test(cleaned)) {
            knownNames.add(cleaned);
          }
        }
      }
    }
  }
  return artists.filter((a) => isGenuineMusicArtist(a, knownNames));
}

export function isMusicVideoTrack(track: Track | null | undefined): boolean {
  if (!track) return false;
  const isYtVideo = track.provider === 'youtube' || track.playbackStatus === 'official-video';
  const hasVisibleVideo = Boolean(track.capabilities?.requiresVisibleVideo);
  const albumLower = (track.album || '').toLowerCase();
  const isExplicitMvAlbum = albumLower.includes('music video') || albumLower.includes('official video');
  const isOmv = track.musicVideoType === 'OMV' || track.musicVideoType === 'UGC';
  return isYtVideo && (hasVisibleVideo || isExplicitMvAlbum || isOmv || track.playbackStatus === 'official-video');
}

export function filterHomeVideos<T extends { track?: Track; title?: string }>(
  items: T[] | null | undefined,
  hideVideos: boolean
): T[] {
  if (!Array.isArray(items) || items.length === 0) return [];
  if (!hideVideos) return items;
  return items.filter((item) => {
    const track = (item as any).track || item;
    return !isMusicVideoTrack(track);
  });
}

export function getVideoThumbnailAspectClass(squareVideoThumbnails: boolean, isVideo: boolean): string {
  if (squareVideoThumbnails && isVideo) {
    return 'aspect-square object-cover';
  }
  return isVideo ? 'aspect-video object-cover' : 'aspect-square object-cover';
}

