import NativeFile from '@modules/native-file';
import { NOVEL_STORAGE } from '@utils/Storages';
import { ChapterInfo } from '@database/types';

export const MIN_CHAPTER_TEXT_QUERY = 2;
export const CHAPTER_TEXT_PAGE_SIZE = 50;
const READ_CONCURRENCY = 8;
const SNIPPET_BEFORE = 40;
const SNIPPET_AFTER = 80;

const ENTITIES: Record<string, string> = {
  nbsp: ' ',
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  '#39': "'",
};

export const htmlToText = (html: string) =>
  html
    .replace(/<(script|style)[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&(nbsp|amp|lt|gt|quot|#39);/g, (_, name) => ENTITIES[name])
    .replace(/\s+/g, ' ')
    .trim();

/** Throws on an invalid pattern, or one that matches empty text. */
export const buildPattern = (query: string, isRegex: boolean) => {
  const pattern = new RegExp(
    isRegex ? query : query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'),
    'i',
  );
  if (pattern.test('')) {
    throw new Error('empty match');
  }
  return pattern;
};

export const findMatch = (text: string, pattern: RegExp) => {
  const match = pattern.exec(text);
  if (!match) {
    return null;
  }
  const start = Math.max(0, match.index - SNIPPET_BEFORE);
  const end = match.index + match[0].length + SNIPPET_AFTER;
  return {
    matchText: match[0],
    snippet: `${start > 0 ? '…' : ''}${text.slice(start, end)}${
      end < text.length ? '…' : ''
    }`,
  };
};

export interface ChapterTextMatch {
  chapter: ChapterInfo;
  snippet: string;
  matchText: string;
}

interface ScanOptions {
  chapters: ChapterInfo[];
  startIndex: number;
  pluginId: string;
  novelId: number;
  pattern: RegExp;
  isCancelled: () => boolean;
  onProgress: (done: number) => void;
}

/**
 * Scans from `startIndex` until a page of matches is found. `nextIndex` is where
 * to resume, and equals `chapters.length` when the scan is finished.
 */
// shortcut: reads every downloaded chapter on each search, add an FTS index if
// this proves too slow for very large novels.
export const scanChapterTexts = async ({
  chapters,
  startIndex,
  pluginId,
  novelId,
  pattern,
  isCancelled,
  onProgress,
}: ScanOptions) => {
  const matches: ChapterTextMatch[] = [];
  let next = startIndex;
  while (next < chapters.length && matches.length < CHAPTER_TEXT_PAGE_SIZE) {
    const batch = chapters.slice(next, next + READ_CONCURRENCY);
    const found = await Promise.all(
      batch.map(async chapter => {
        try {
          const html = await NativeFile.readFile(
            `${NOVEL_STORAGE}/${pluginId}/${novelId}/${chapter.id}/index.html`,
          );
          return findMatch(htmlToText(html), pattern);
        } catch {
          return null;
        }
      }),
    );
    if (isCancelled()) {
      return { matches, nextIndex: startIndex };
    }
    found.forEach((match, index) => {
      if (match) {
        matches.push({ chapter: batch[index], ...match });
      }
    });
    next += batch.length;
    onProgress(next);
  }
  return { matches, nextIndex: next };
};
