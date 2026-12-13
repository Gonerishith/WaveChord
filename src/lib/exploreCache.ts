import type {
  ExploreCategory,
  ExploreCategoryDetailPayload,
  Track,
} from '../types/music';

const CATEGORIES_KEY = 'wc_explore_categories_v3';
const CATEGORY_DETAIL_INDEX_KEY = 'wc_explore_cat_detail_index_v2';
const CATEGORY_DETAIL_PREFIX = 'wc_explore_cat_detail_v2:';
const PLAYLIST_INDEX_KEY = 'wc_explore_playlist_index_v2';
const PLAYLIST_PREFIX = 'wc_explore_playlist_v2:';

const CATEGORIES_TTL_MS = 6 * 60 * 60 * 1000; // 6 hours
const CATEGORY_DETAIL_TTL_MS = 30 * 60 * 1000; // 30 minutes
const PLAYLIST_TTL_MS = 20 * 60 * 1000; // 20 minutes
const MAX_CACHED_DETAILS = 16;
const MAX_CACHED_PLAYLISTS = 12;

interface CacheEnvelope<T> {
  cachedAt: number;
  data: T;
}

function getStorage(): Storage | null {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return null;
    return window.localStorage;
  } catch {
    return null;
  }
}

function safeReadJson<T>(storage: Storage, key: string): T | null {
  try {
    const raw = storage.getItem(key);
    if (!raw) return null;
    return JSON.parse(raw) as T;
  } catch {
    try {
      storage.removeItem(key);
    } catch {
      // Ignore
    }
    return null;
  }
}

function safeWriteJson(storage: Storage, key: string, value: unknown): boolean {
  try {
    storage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    // QuotaExceededError or private mode restriction — fail gracefully
    return false;
  }
}

export function loadCachedExploreCategories(): {
  categories: ExploreCategory[];
  isFresh: boolean;
} | null {
  const storage = getStorage();
  if (!storage) return null;

  const env = safeReadJson<CacheEnvelope<ExploreCategory[]>>(storage, CATEGORIES_KEY);
  if (!env || !Array.isArray(env.data) || env.data.length === 0) return null;

  const age = Date.now() - Number(env.cachedAt || 0);
  return {
    categories: env.data,
    isFresh: age >= 0 && age < CATEGORIES_TTL_MS,
  };
}

export function saveCachedExploreCategories(categories: ExploreCategory[]): void {
  if (!Array.isArray(categories) || categories.length === 0) return;
  const storage = getStorage();
  if (!storage) return;
  safeWriteJson(storage, CATEGORIES_KEY, {
    cachedAt: Date.now(),
    data: categories,
  } satisfies CacheEnvelope<ExploreCategory[]>);
}

function touchLruIndex(
  storage: Storage,
  indexKey: string,
  itemPrefix: string,
  entryKey: string,
  maxEntries: number
): void {
  const existing = safeReadJson<string[]>(storage, indexKey) || [];
  const next = [entryKey, ...existing.filter((k) => k !== entryKey)];
  while (next.length > maxEntries) {
    const evicted = next.pop();
    if (evicted) {
      try {
        storage.removeItem(`${itemPrefix}${evicted}`);
      } catch {
        // Ignore
      }
    }
  }
  safeWriteJson(storage, indexKey, next);
}

export function loadCachedCategoryDetail(cacheKey: string): {
  payload: ExploreCategoryDetailPayload;
  isFresh: boolean;
} | null {
  const storage = getStorage();
  if (!storage) return null;

  const env = safeReadJson<CacheEnvelope<ExploreCategoryDetailPayload>>(
    storage,
    `${CATEGORY_DETAIL_PREFIX}${cacheKey}`
  );
  if (!env || !env.data || !env.data.category) return null;

  const age = Date.now() - Number(env.cachedAt || 0);
  return {
    payload: env.data,
    isFresh: age >= 0 && age < CATEGORY_DETAIL_TTL_MS,
  };
}

export function saveCachedCategoryDetail(
  cacheKey: string,
  payload: ExploreCategoryDetailPayload
): void {
  const storage = getStorage();
  if (!storage) return;
  const wrote = safeWriteJson(storage, `${CATEGORY_DETAIL_PREFIX}${cacheKey}`, {
    cachedAt: Date.now(),
    data: payload,
  } satisfies CacheEnvelope<ExploreCategoryDetailPayload>);
  if (wrote) {
    touchLruIndex(
      storage,
      CATEGORY_DETAIL_INDEX_KEY,
      CATEGORY_DETAIL_PREFIX,
      cacheKey,
      MAX_CACHED_DETAILS
    );
  }
}

export interface CachedPlaylistData {
  title: string;
  artwork: string;
  tracks: Track[];
}

export function loadCachedPlaylistTracks(cacheKey: string): {
  data: CachedPlaylistData;
  isFresh: boolean;
} | null {
  const storage = getStorage();
  if (!storage) return null;

  const env = safeReadJson<CacheEnvelope<CachedPlaylistData>>(
    storage,
    `${PLAYLIST_PREFIX}${cacheKey}`
  );
  if (!env || !env.data || !Array.isArray(env.data.tracks)) return null;

  const age = Date.now() - Number(env.cachedAt || 0);
  return {
    data: env.data,
    isFresh: age >= 0 && age < PLAYLIST_TTL_MS,
  };
}

export function saveCachedPlaylistTracks(
  cacheKey: string,
  data: CachedPlaylistData
): void {
  if (!data.tracks || data.tracks.length === 0) return;
  const storage = getStorage();
  if (!storage) return;
  const wrote = safeWriteJson(storage, `${PLAYLIST_PREFIX}${cacheKey}`, {
    cachedAt: Date.now(),
    data,
  } satisfies CacheEnvelope<CachedPlaylistData>);
  if (wrote) {
    touchLruIndex(
      storage,
      PLAYLIST_INDEX_KEY,
      PLAYLIST_PREFIX,
      cacheKey,
      MAX_CACHED_PLAYLISTS
    );
  }
}
