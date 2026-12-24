import NativeFile from '@modules/native-file';
import { ChapterInfo } from '@database/types';
import {
  findSnippet,
  htmlToText,
  MAX_CHAPTER_TEXT_MATCHES,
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
  isCancelled = () => false,
) =>
  scanChapterTexts({
    chapters,
    pluginId: 'p',
    novelId: 1,
    query,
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

describe('findSnippet', () => {
  it('matches case-insensitively and treats the query literally', () => {
    expect(findSnippet('Who is A.B?', 'a.b?')).toBe('Who is A.B?');
    expect(findSnippet('aXb', 'a.b')).toBeNull();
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
    const result = await scan(
      [chapter(10), chapter(20), chapter(30)],
      'DRAGON',
    );
    expect(result.map(m => m.chapter.id)).toEqual([10]);
    expect(result[0].snippet).toContain('dragon');
    expect(readFile).toHaveBeenCalledWith('/novels/p/1/10/index.html');
  });

  it('stops at the match cap', async () => {
    readFile.mockResolvedValue('hit');
    const chapters = Array.from(
      { length: MAX_CHAPTER_TEXT_MATCHES + 50 },
      (_, i) => chapter(i + 1),
    );
    expect(await scan(chapters, 'hit')).toHaveLength(MAX_CHAPTER_TEXT_MATCHES);
  });

  it('stops reading once cancelled', async () => {
    readFile.mockResolvedValue('hit');
    const chapters = Array.from({ length: 40 }, (_, i) => chapter(i + 1));
    expect(await scan(chapters, 'hit', () => true)).toEqual([]);
    expect(readFile).toHaveBeenCalledTimes(8);
  });
});
