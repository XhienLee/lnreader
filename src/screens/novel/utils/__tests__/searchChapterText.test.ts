import NativeFile from '@modules/native-file';
import { ChapterInfo } from '@database/types';
import {
  buildPattern,
  CHAPTER_TEXT_PAGE_SIZE,
  findMatch,
  htmlToText,
  scanChapterTexts,
} from '../searchChapterText';

jest.mock('@modules/native-file', () => ({
  __esModule: true,
  default: { readFile: jest.fn() },
}));
jest.mock('@utils/Storages', () => ({ NOVEL_STORAGE: '/novels' }));

const readFile = NativeFile.readFile as jest.Mock;
const chapter = (id: number) => ({ id, name: `Ch ${id}` }) as ChapterInfo;
const scan = (
  chapters: ChapterInfo[],
  query: string,
  startIndex = 0,
  isCancelled = () => false,
) =>
  scanChapterTexts({
    chapters,
    startIndex,
    pluginId: 'p',
    novelId: 1,
    pattern: buildPattern(query, false),
    isCancelled,
    onProgress: jest.fn(),
  });

describe('htmlToText', () => {
  it('drops tags, scripts and decodes common entities', () => {
    expect(
      htmlToText('<p>Tom&nbsp;&amp; <b>Jerry</b></p><script>var x=1</script>'),
    ).toBe('Tom & Jerry');
  });
});

describe('buildPattern and findMatch', () => {
  it('treats plain text literally and ignores case', () => {
    expect(
      findMatch('Who is A.B?', buildPattern('a.b?', false))?.matchText,
    ).toBe('A.B?');
    expect(findMatch('aXb', buildPattern('a.b', false))).toBeNull();
  });

  it('supports regex and reports the matched text', () => {
    expect(
      findMatch('The king of 12 realms', buildPattern('\\d+ realms', true))
        ?.matchText,
    ).toBe('12 realms');
  });

  it('rejects invalid patterns and ones that match empty text', () => {
    expect(() => buildPattern('(', true)).toThrow();
    expect(() => buildPattern('a*', true)).toThrow();
  });
});

describe('scanChapterTexts', () => {
  beforeEach(() => readFile.mockReset());

  it('returns matching chapters and skips unreadable files', async () => {
    readFile.mockImplementation(async (path: string) => {
      if (path.includes('/20/')) {
        throw new Error('missing');
      }
      return path.includes('/10/')
        ? '<p>The dragon wakes</p>'
        : '<p>Nothing here</p>';
    });
    const { matches, nextIndex } = await scan(
      [chapter(10), chapter(20), chapter(30)],
      'DRAGON',
    );
    expect(matches.map(m => m.chapter.id)).toEqual([10]);
    expect(matches[0].snippet).toContain('dragon');
    expect(nextIndex).toBe(3);
    expect(readFile).toHaveBeenCalledWith('/novels/p/1/10/index.html');
  });

  it('pauses after a page of matches and resumes from nextIndex', async () => {
    readFile.mockResolvedValue('hit');
    const chapters = Array.from(
      { length: CHAPTER_TEXT_PAGE_SIZE * 2 },
      (_, i) => chapter(i + 1),
    );
    const first = await scan(chapters, 'hit');
    expect(first.nextIndex).toBeLessThan(chapters.length);
    const second = await scan(chapters, 'hit', first.nextIndex);
    expect(second.matches[0].chapter.id).toBe(first.nextIndex + 1);
  });

  it('stops reading once cancelled', async () => {
    readFile.mockResolvedValue('hit');
    const chapters = Array.from({ length: 40 }, (_, i) => chapter(i + 1));
    const { matches } = await scan(chapters, 'hit', 0, () => true);
    expect(matches).toEqual([]);
    expect(readFile).toHaveBeenCalledTimes(8);
  });
});
