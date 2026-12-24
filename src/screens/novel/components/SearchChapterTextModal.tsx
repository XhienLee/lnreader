import { useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { HelperText, Text, TextInput } from 'react-native-paper';
import {
  LegendList,
  LegendListRenderItemProps,
} from '@legendapp/list/react-native';
import { getString } from '@i18n/translations';
import { Dialog, SwitchItem } from '@components';
import { useTheme } from '@hooks/persisted';
import { ChapterInfo, NovelInfo } from '@database/types';
import { NovelScreenProps } from '@navigators/types';
import { getDownloadedNovelChapters } from '@database/queries/ChapterQueries';
import {
  buildPattern,
  ChapterTextMatch,
  MIN_CHAPTER_TEXT_QUERY,
  scanChapterTexts,
} from '../utils/searchChapterText';

interface SearchChapterTextModalProps {
  hideModal: () => void;
  modalVisible: boolean;
  navigation: NovelScreenProps['navigation'];
  novel: NovelInfo;
}

const SearchChapterTextModal = ({
  hideModal,
  modalVisible,
  navigation,
  novel,
}: SearchChapterTextModalProps) => {
  const theme = useTheme();
  const inputTheme = useMemo(() => ({ colors: theme }), [theme]);
  const requestIdRef = useRef(0);
  const [text, setText] = useState('');
  const [error, setError] = useState('');
  const [progress, setProgress] = useState<[number, number] | null>(null);
  const [result, setResult] = useState<ChapterTextMatch[] | null>(null);
  const [isRegex, setIsRegex] = useState(false);
  const [nextIndex, setNextIndex] = useState(0);
  const chaptersRef = useRef<ChapterInfo[]>([]);
  const patternRef = useRef<RegExp | null>(null);

  useEffect(() => () => void (requestIdRef.current += 1), []);

  const reset = () => {
    requestIdRef.current += 1;
    setText('');
    setError('');
    setProgress(null);
    setResult(null);
    setIsRegex(false);
    setNextIndex(0);
  };

  const onDismiss = () => {
    reset();
    hideModal();
  };

  const onChangeText = (value: string) => {
    requestIdRef.current += 1;
    setText(value);
    setError('');
    setProgress(null);
    setResult(null);
  };

  const toggleRegex = () => {
    onChangeText(text);
    setIsRegex(current => !current);
  };

  const scanFrom = async (startIndex: number, previous: ChapterTextMatch[]) => {
    const pattern = patternRef.current;
    if (!pattern) {
      return;
    }
    const requestId = ++requestIdRef.current;
    const isCancelled = () => requestId !== requestIdRef.current;
    const chapters = chaptersRef.current;
    setProgress([startIndex, chapters.length]);
    try {
      const scan = await scanChapterTexts({
        chapters,
        startIndex,
        pluginId: novel.pluginId,
        novelId: novel.id,
        pattern,
        isCancelled,
        onProgress: done => {
          if (!isCancelled()) {
            setProgress([done, chapters.length]);
          }
        },
      });
      if (!isCancelled()) {
        setResult([...previous, ...scan.matches]);
        setNextIndex(scan.nextIndex);
        setProgress(null);
      }
    } catch (searchError) {
      if (!isCancelled()) {
        setProgress(null);
        setError(
          searchError instanceof Error
            ? searchError.message
            : String(searchError),
        );
      }
    }
  };

  const onSubmit = async () => {
    const query = text.trim();
    if (query.length < MIN_CHAPTER_TEXT_QUERY) {
      setError(
        getString('novelScreen.searchChapterTextModal.minLength', {
          count: MIN_CHAPTER_TEXT_QUERY,
        }),
      );
      return;
    }

    try {
      patternRef.current = buildPattern(query, isRegex);
    } catch {
      setError(getString('novelScreen.searchChapterTextModal.invalidRegex'));
      return;
    }

    setError('');
    setResult(null);
    const requestId = ++requestIdRef.current;
    try {
      chaptersRef.current = await getDownloadedNovelChapters(novel.id);
    } catch (queryError) {
      setError(
        queryError instanceof Error ? queryError.message : String(queryError),
      );
      return;
    }
    if (requestId !== requestIdRef.current) {
      return;
    }
    if (!chaptersRef.current.length) {
      setError(getString('novelScreen.searchChapterTextModal.noDownloads'));
      return;
    }
    await scanFrom(0, []);
  };

  const openChapter = (match: ChapterTextMatch) => {
    reset();
    hideModal();
    navigation.navigate('Chapter', {
      novel,
      chapter: match.chapter,
      searchText: match.matchText,
    });
  };

  const renderItem = ({
    item,
  }: LegendListRenderItemProps<ChapterTextMatch>) => (
    <Pressable
      accessibilityRole="button"
      android_ripple={{ color: theme.rippleColor }}
      onPress={() => openChapter(item)}
      style={styles.item}
    >
      <Text numberOfLines={1} style={{ color: theme.onSurface }}>
        {item.chapter.name}
      </Text>
      <Text
        numberOfLines={3}
        style={[styles.snippet, { color: theme.onSurfaceVariant }]}
      >
        {item.snippet}
      </Text>
    </Pressable>
  );

  const searching = progress !== null;
  const status = progress
    ? getString('novelScreen.searchChapterTextModal.scanning', {
        done: progress[0],
        total: progress[1],
      })
    : result && !result.length
      ? getString('novelScreen.searchChapterTextModal.noResults')
      : result
        ? getString('novelScreen.searchChapterTextModal.found', {
            count: result.length,
          })
        : '';
  const canShowMore =
    !searching && result !== null && nextIndex < chaptersRef.current.length;

  return (
    <Dialog.Root visible={modalVisible} onDismiss={onDismiss}>
      <Dialog.Header>
        <Dialog.Title>
          {getString('novelScreen.searchChapterTextModal.title')}
        </Dialog.Title>
        <Dialog.Description>
          {getString('novelScreen.searchChapterTextModal.description')}
        </Dialog.Description>
      </Dialog.Header>
      <Dialog.ScrollArea>
        <LegendList
          contentContainerStyle={styles.listContent}
          data={result ?? []}
          estimatedItemSize={80}
          keyboardShouldPersistTaps="handled"
          keyExtractor={item => `chapter_${item.chapter.id}`}
          ListHeaderComponent={
            <View>
              <SwitchItem
                description={getString(
                  'novelScreen.searchChapterTextModal.regexDescription',
                )}
                label={getString('novelScreen.searchChapterTextModal.regex')}
                value={isRegex}
                theme={theme}
                onPress={toggleRegex}
              />
              <View style={styles.inputContainer}>
                <TextInput
                  autoCapitalize="none"
                  autoCorrect={false}
                  error={Boolean(error)}
                  label={getString('novelScreen.searchChapterTextModal.label')}
                  mode="outlined"
                  onChangeText={onChangeText}
                  onSubmitEditing={() => void onSubmit()}
                  returnKeyType="search"
                  theme={inputTheme}
                  value={text}
                />
                {error ? <HelperText type="error">{error}</HelperText> : null}
                {status ? (
                  <HelperText type="info" visible>
                    {status}
                  </HelperText>
                ) : null}
              </View>
            </View>
          }
          recycleItems
          renderItem={renderItem}
          style={styles.list}
        />
      </Dialog.ScrollArea>
      <Dialog.Actions>
        <Dialog.Action onPress={onDismiss} title={getString('common.cancel')} />
        {canShowMore ? (
          <Dialog.Action
            onPress={() => void scanFrom(nextIndex, result ?? [])}
            title={getString('novelScreen.searchChapterTextModal.showMore')}
          />
        ) : null}
        <Dialog.Action
          disabled={searching}
          loading={searching}
          onPress={() => void onSubmit()}
          title={getString('common.search')}
        />
      </Dialog.Actions>
    </Dialog.Root>
  );
};

export default SearchChapterTextModal;

const styles = StyleSheet.create({
  inputContainer: { paddingHorizontal: 24, paddingBottom: 8 },
  item: { paddingHorizontal: 24, paddingVertical: 10 },
  list: { maxHeight: 420 },
  listContent: { paddingBottom: 8 },
  snippet: { fontSize: 13, marginTop: 2 },
});
