import NativeFile from '@modules/native-file';
import { NOVEL_STORAGE } from '@utils/Storages';
import { ChapterInfo } from '@database/types';

export const MIN_CHAPTER_TEXT_QUERY = 2;
export const MAX_CHAPTER_TEXT_MATCHES = 200;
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

export const findSnippet = (text: string, query: string) => {
  const escaped = query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const match = new RegExp(escaped, 'i').exec(text);
  if (!match) {
    return null;
  }
  const start = Math.max(0, match.index - SNIPPET_BEFORE);
  const end = match.index + match[0].length + SNIPPET_AFTER;
  return `${start > 0 ? '…' : ''}${text.slice(start, end)}${
    end < text.length ? '…' : ''
  }`;
};

export interface ChapterTextMatch {
  chapter: ChapterInfo;
  snippet: string;
}

interface ScanOptions {
  chapters: ChapterInfo[];
  pluginId: string;
  novelId: number;
  query: string;
  isCancelled: () => boolean;
  onProgress: (done: number) => void;
}

// shortcut: reads every downloaded chapter on each search, add an FTS index if
// this proves too slow for very large novels.
export const scanChapterTexts = async ({
  chapters,
  pluginId,
  novelId,
  query,
  isCancelled,
  onProgress,
}: ScanOptions): Promise<ChapterTextMatch[]> => {
  const matches: ChapterTextMatch[] = [];
  for (let i = 0; i < chapters.length; i += READ_CONCURRENCY) {
    const batch = chapters.slice(i, i + READ_CONCURRENCY);
    const snippets = await Promise.all(
      batch.map(async chapter => {
        try {
          const html = await NativeFile.readFile(
            `${NOVEL_STORAGE}/${pluginId}/${novelId}/${chapter.id}/index.html`,
          );
          return findSnippet(htmlToText(html), query);
        } catch {
          return null;
        }
      }),
    );
    if (isCancelled()) {
      return matches;
    }
    snippets.forEach((snippet, index) => {
      if (snippet && matches.length < MAX_CHAPTER_TEXT_MATCHES) {
        matches.push({ chapter: batch[index], snippet });
      }
    });
    onProgress(Math.min(i + READ_CONCURRENCY, chapters.length));
    if (matches.length >= MAX_CHAPTER_TEXT_MATCHES) {
      break;
    }
  }
  return matches;
};
