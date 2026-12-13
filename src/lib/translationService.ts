/**
 * Translation service for WaveChord synchronized lyrics
 *
 * Preserves original timestamps, keeps Romanization and translation separate,
 * and maintains local caching of translated lyrics.
 */

import type { LyricLine } from '../types/music';

export interface SupportedTranslationLanguage {
  code: string;
  name: string;
  subCode?: string;
}

export const TRANSLATION_LANGUAGES: SupportedTranslationLanguage[] = [
  { code: 'af', name: 'Afrikaans', subCode: 'af' },
  { code: 'sq', name: 'Albanian', subCode: 'sq' },
  { code: 'am', name: 'Amharic', subCode: 'am' },
  { code: 'ar', name: 'Arabic', subCode: 'ar' },
  { code: 'hy', name: 'Armenian', subCode: 'hy' },
  { code: 'as', name: 'Assamese', subCode: 'as' },
  { code: 'ay', name: 'Aymara', subCode: 'ay' },
  { code: 'az', name: 'Azerbaijani', subCode: 'az' },
  { code: 'bn', name: 'Bengali', subCode: 'bn' },
  { code: 'bs', name: 'Bosnian', subCode: 'bs' },
  { code: 'bg', name: 'Bulgarian', subCode: 'bg' },
  { code: 'ca', name: 'Catalan', subCode: 'ca' },
  { code: 'zh-CN', name: 'Chinese (Simplified)', subCode: 'zh' },
  { code: 'zh-TW', name: 'Chinese (Traditional)', subCode: 'zh-TW' },
  { code: 'hr', name: 'Croatian', subCode: 'hr' },
  { code: 'cs', name: 'Czech', subCode: 'cs' },
  { code: 'da', name: 'Danish', subCode: 'da' },
  { code: 'doi', name: 'Dogri', subCode: 'doi' },
  { code: 'nl', name: 'Dutch', subCode: 'nl' },
  { code: 'en', name: 'English', subCode: 'en' },
  { code: 'eo', name: 'Esperanto', subCode: 'eo' },
  { code: 'et', name: 'Estonian', subCode: 'et' },
  { code: 'ee', name: 'Ewe', subCode: 'ee' },
  { code: 'tl', name: 'Tagalog', subCode: 'Filipino' },
  { code: 'fi', name: 'Finnish', subCode: 'fi' },
  { code: 'fr', name: 'French', subCode: 'fr' },
  { code: 'de', name: 'German', subCode: 'de' },
  { code: 'el', name: 'Greek', subCode: 'el' },
  { code: 'gu', name: 'Gujarati', subCode: 'gu' },
  { code: 'he', name: 'Hebrew', subCode: 'he' },
  { code: 'hi', name: 'Hindi', subCode: 'hi' },
  { code: 'hu', name: 'Hungarian', subCode: 'hu' },
  { code: 'is', name: 'Icelandic', subCode: 'is' },
  { code: 'id', name: 'Indonesian', subCode: 'id' },
  { code: 'it', name: 'Italian', subCode: 'it' },
  { code: 'ja', name: 'Japanese', subCode: 'ja' },
  { code: 'kn', name: 'Kannada', subCode: 'kn' },
  { code: 'ko', name: 'Korean', subCode: 'ko' },
  { code: 'ml', name: 'Malayalam', subCode: 'ml' },
  { code: 'mr', name: 'Marathi', subCode: 'mr' },
  { code: 'ne', name: 'Nepali', subCode: 'ne' },
  { code: 'no', name: 'Norwegian', subCode: 'no' },
  { code: 'fa', name: 'Persian', subCode: 'fa' },
  { code: 'pl', name: 'Polish', subCode: 'pl' },
  { code: 'pt', name: 'Portuguese', subCode: 'pt' },
  { code: 'pa', name: 'Punjabi', subCode: 'pa' },
  { code: 'ro', name: 'Romanian', subCode: 'ro' },
  { code: 'ru', name: 'Russian', subCode: 'ru' },
  { code: 'es', name: 'Spanish', subCode: 'es' },
  { code: 'sv', name: 'Swedish', subCode: 'sv' },
  { code: 'ta', name: 'Tamil', subCode: 'ta' },
  { code: 'te', name: 'Telugu', subCode: 'te' },
  { code: 'th', name: 'Thai', subCode: 'th' },
  { code: 'tr', name: 'Turkish', subCode: 'tr' },
  { code: 'uk', name: 'Ukrainian', subCode: 'uk' },
  { code: 'ur', name: 'Urdu', subCode: 'ur' },
  { code: 'vi', name: 'Vietnamese', subCode: 'vi' },
];

export function getLanguageName(code?: string): string {
  if (!code || code === 'app') return 'App language';
  const match = TRANSLATION_LANGUAGES.find(
    (l) => l.code.toLowerCase() === code.toLowerCase()
  );
  return match ? match.name : code.toUpperCase();
}

const translationCache = new Map<string, LyricLine[]>();

/**
 * Translates an array of LyricLines into the target language while
 * strictly preserving every timestamp, index, and order.
 */
export async function translateLyricLines(
  lines: LyricLine[],
  targetLanguage: string
): Promise<LyricLine[]> {
  if (!lines || lines.length === 0) return lines;
  const effectiveLang =
    targetLanguage === 'app'
      ? (typeof navigator !== 'undefined' ? navigator.language.split('-')[0] : 'en')
      : targetLanguage;

  const rawTextKey = lines.map((l) => l.text).join('|||');
  const cacheKey = `${effectiveLang}::${rawTextKey}`;
  if (translationCache.has(cacheKey)) {
    return translationCache.get(cacheKey)!;
  }

  try {
    // Delimit lines with unique token so Google Translate preserves newlines
    const DELIMITER = '\n___LINE___\n';
    const combined = lines.map((l) => l.text).join(DELIMITER);

    const url = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=${encodeURIComponent(
      effectiveLang
    )}&dt=t&q=${encodeURIComponent(combined)}`;

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 6000);

    const res = await fetch(url, { signal: controller.signal });
    clearTimeout(timeout);

    if (!res.ok) {
      throw new Error(`Translation HTTP ${res.status}`);
    }

    const data = await res.json();
    let fullTranslated = '';
    if (Array.isArray(data) && Array.isArray(data[0])) {
      fullTranslated = data[0].map((item: any) => item[0] || '').join('');
    }

    const translatedPieces = fullTranslated.split(/\n?___LINE___\n?/);

    const result: LyricLine[] = lines.map((originalLine, idx) => {
      const transText = translatedPieces[idx]?.trim();
      return {
        ...originalLine,
        text: transText || originalLine.text,
        // Do not attach original word-level timings to translated words, to prevent fabrication
        words: undefined,
      };
    });

    translationCache.set(cacheKey, result);
    return result;
  } catch (err) {
    console.warn('Lyrics translation failed, retaining original timestamps:', err);
    return lines;
  }
}
