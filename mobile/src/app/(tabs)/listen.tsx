import { router } from 'expo-router';
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { FlatList, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Backdrop } from '@/components/backdrop';
import { BookPages, pagesAvailable, type PageInfo } from '@/components/book-pages';
import { Glass } from '@/components/glass';
import { Button, Icon, tap, Txt } from '@/components/ui';
import { VoiceStatusLine, voiceStatusText } from '@/components/voice-status';
import { BottomInset, C, Font, MaxWidth, Radius, Space } from '@/constants/theme';
import { cobraVoice } from '@/lib/neural';
import { estimateMinutes } from '@/lib/text';
import { usePlayer } from '@/state/player';

const SPEEDS = [0.75, 1, 1.25, 1.5, 2, 2.5, 3];

export default function Listen() {
  const insets = useSafeAreaInsets();
  const { current, sentences, paragraphs, index, playing, toggle, seek, skip, settings, setRate, setPages, voiceStatus, voiceError, dismissVoiceError } = usePlayer();
  const waitingText = voiceStatusText(voiceStatus, playing);
  const list = useRef<FlatList<string>>(null);
  const [page, setPage] = useState<PageInfo | null>(null);
  const [returns, setReturns] = useState(0);

  useEffect(() => {
    if (sentences.length && index < sentences.length) {
      list.current?.scrollToIndex({ index, viewPosition: 0.3, animated: true });
    }
  }, [index, sentences.length, settings.pages]);

  if (!current) {
    return (
      <View style={[styles.fill, styles.empty, { paddingTop: insets.top }]}>
        <Backdrop />
        <Icon name="waveform" web="play" size={44} color={C.accent} />
        <Txt kind="title">Nothing playing</Txt>
        <Txt kind="dim" style={{ textAlign: 'center', maxWidth: 280 }}>
          Pick a document from your Library and Cobra will read it to you.
        </Txt>
        <Button label="Go to Library" onPress={() => router.navigate('/')} />
      </View>
    );
  }

  const remaining = sentences.slice(index).join(' ').length;
  const nextSpeed = SPEEDS[(SPEEDS.indexOf(settings.rate) + 1) % SPEEDS.length] ?? 1;

  const inPages = pagesAvailable && settings.pages;
  const actions = (
    <View style={styles.actions}>
      {pagesAvailable ? (
        <Button
          label={inPages ? 'Scroll' : 'Turn pages'}
          icon={inPages ? 'scroll' : 'book'}
          variant="ghost"
          style={styles.action}
          onPress={() => setPages(!inPages)}
        />
      ) : null}
      {pagesAvailable ? (
        <Button
          label="Audiobook"
          icon="square.and.arrow.down"
          variant="ghost"
          style={styles.action}
          onPress={() => router.push({ pathname: '/audiobook', params: { id: current.id } })}
        />
      ) : null}
    </View>
  );
  const problem = voiceError ? (
    <Glass radius={Radius.m} style={styles.errorCard}>
      <Txt>{voiceError}</Txt>
      <Button label="Dismiss" variant="ghost" onPress={dismissVoiceError} />
    </Glass>
  ) : null;

  return (
    <View style={styles.fill}>
      <Backdrop />
      {inPages ? (
        <View style={[styles.book, { paddingTop: insets.top + Space.s, paddingBottom: insets.bottom + 96 + 80 + Space.m }]}>
          {actions}
          {problem}
          <BookPages
            style={styles.pages}
            bookId={current.id}
            sentences={sentences}
            paragraphs={paragraphs}
            index={index}
            returns={returns}
            onPage={setPage}
            onSentence={(i) => {
              tap();
              seek(i);
            }}
          />
          <View style={styles.pageLine}>
            {page && !page.following ? (
              <>
                <Pressable accessibilityRole="button" hitSlop={10} onPress={() => setReturns((n) => n + 1)}>
                  <Txt style={styles.pageLink}>Back to the voice</Txt>
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  hitSlop={10}
                  onPress={() => {
                    tap();
                    seek(page.sentence);
                    setReturns((n) => n + 1);
                  }}>
                  <Txt style={styles.pageLink}>Read from here</Txt>
                </Pressable>
              </>
            ) : (
              <Txt kind="dim" style={{ fontSize: 12 }}>
                {page?.pages ? `Page ${page.page} of ${page.pages} · ` : ''}
                {estimateMinutes(remaining, settings.rate)} min left
              </Txt>
            )}
          </View>
        </View>
      ) : (
      <FlatList
        ref={list}
        data={sentences}
        keyExtractor={(_, i) => String(i)}
        contentContainerStyle={[styles.column, { paddingTop: insets.top + Space.l, paddingBottom: BottomInset + 140 + insets.bottom }]}
        onScrollToIndexFailed={(e) => setTimeout(() => list.current?.scrollToIndex({ index: e.index, animated: false }), 120)}
        ListHeaderComponent={
          <View style={{ gap: 4, marginBottom: Space.l }}>
            <Txt kind="label" style={{ color: C.accent }}>
              Now reading
            </Txt>
            <Txt kind="hero" style={{ fontSize: 28 }} numberOfLines={2}>
              {current.title}
            </Txt>
            <Txt kind="dim">
              {estimateMinutes(remaining, settings.rate)} min left · sentence {index + 1} of {sentences.length}
            </Txt>
            {actions}
            {problem}
          </View>
        }
        extraData={waitingText}
        renderItem={({ item, index: i }) => {
          const active = i === index;
          const waiting = active && !!waitingText;
          return (
            <Pressable
              onPress={() => {
                tap();
                seek(i);
              }}
              style={[styles.sentence, active && styles.sentenceActive]}>
              <Txt style={[styles.reading, { color: active ? C.text : i < index ? C.textFaint : C.textDim }, waiting && styles.readingWaiting]}>
                {active ? <SpokenText text={item} /> : item}
              </Txt>
            </Pressable>
          );
        }}
      />
      )}

      <View pointerEvents="box-none" style={[styles.controlsDock, { bottom: insets.bottom + 96 }]}>
        {waitingText ? (
          <Glass radius={Radius.m} strong style={styles.status}>
            <VoiceStatusLine status={voiceStatus} playing={playing} detail />
          </Glass>
        ) : null}
        <Glass radius={Radius.l} strong style={styles.controls}>
          <Pressable accessibilityRole="button" accessibilityLabel={`Speed ${settings.rate} times`} onPress={() => setRate(nextSpeed)} style={styles.speed} hitSlop={8}>
            <Txt style={{ fontWeight: '800', color: C.accent }}>{settings.rate}×</Txt>
          </Pressable>
          <Pressable accessibilityRole="button" accessibilityLabel="Previous sentence" onPress={() => skip(-1)} hitSlop={10} style={styles.ctrl}>
            <Icon name="backward.fill" web="back" size={22} />
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={playing ? 'Pause' : 'Play'}
            onPress={() => {
              tap();
              toggle();
            }}
            style={styles.playBig}>
            <Icon name={playing ? 'pause.fill' : 'play.fill'} web={playing ? 'pause' : 'play'} size={28} color={C.accentInk} />
          </Pressable>
          <Pressable accessibilityRole="button" accessibilityLabel="Next sentence" onPress={() => skip(1)} hitSlop={10} style={styles.ctrl}>
            <Icon name="forward.fill" web="forward" size={22} />
          </Pressable>
          <Pressable accessibilityRole="button" accessibilityLabel="Change voice" onPress={() => router.navigate('/voices')} style={styles.speed} hitSlop={8}>
            <Icon name="person.wave.2.fill" web="sparkle" size={20} color={C.textDim} />
          </Pressable>
        </Glass>
      </View>
    </View>
  );
}

/** The sentence being read, with the word being spoken lit up. */
function SpokenText({ text }: { text: string }) {
  const word = useSyncExternalStore(cobraVoice.onWord, cobraVoice.spokenWord, () => null);
  if (word?.text !== text) return text;
  return (
    <>
      {text.slice(0, word.start)}
      <Text style={styles.word}>{text.slice(word.start, word.end)}</Text>
      {text.slice(word.end)}
    </>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1, backgroundColor: C.bg },
  empty: { alignItems: 'center', justifyContent: 'center', gap: Space.m, padding: Space.xl },
  actions: { flexDirection: 'row', gap: Space.s, marginTop: Space.s },
  action: { paddingVertical: 9, paddingHorizontal: Space.l },
  book: { flex: 1, paddingHorizontal: Space.m, gap: Space.s, width: '100%', maxWidth: MaxWidth, alignSelf: 'center' },
  pages: { flex: 1 },
  pageLine: { flexDirection: 'row', justifyContent: 'center', gap: Space.xl, minHeight: 22 },
  pageLink: { color: C.accent, fontWeight: '700', fontSize: 13 },
  column: { paddingHorizontal: Space.l, width: '100%', maxWidth: MaxWidth, alignSelf: 'center' },
  sentence: { paddingVertical: 6, paddingHorizontal: Space.s, borderRadius: Radius.s, marginHorizontal: -Space.s },
  sentenceActive: { backgroundColor: 'rgba(61,242,176,0.10)' },
  word: { color: C.accentInk, backgroundColor: C.accent },
  readingWaiting: { opacity: 0.55 },
  errorCard: { padding: Space.m, gap: Space.s, marginTop: Space.s },
  status: { paddingVertical: Space.s, paddingHorizontal: Space.m, marginBottom: Space.s, width: '92%', maxWidth: 440 },
  reading: { fontSize: 21, lineHeight: 31, fontFamily: Font.serif },
  controlsDock: { position: 'absolute', left: 0, right: 0, alignItems: 'center' },
  controls: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: Space.s, padding: Space.s, width: '92%', maxWidth: 440 },
  ctrl: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center' },
  speed: { width: 52, height: 48, alignItems: 'center', justifyContent: 'center' },
  playBig: { width: 64, height: 64, borderRadius: 32, backgroundColor: C.accent, alignItems: 'center', justifyContent: 'center' },
});
