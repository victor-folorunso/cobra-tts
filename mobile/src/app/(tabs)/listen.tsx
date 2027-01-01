import { router, useFocusEffect } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import { AccessibilityInfo, FlatList, Pressable, StyleSheet, Text, View } from 'react-native';
import Animated, { FadeIn, FadeOut } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Backdrop } from '@/components/backdrop';
import { neuralAvailable } from '../../../modules/cobra-voice';
import { BookPages, pagesAvailable, type PageInfo } from '@/components/book-pages';
import { Glass } from '@/components/glass';
import { PdfPages } from '@/components/pdf-pages';
import { ReaderControls } from '@/components/reader-controls';
import { StatusFade } from '@/components/status-fade';
import { Button, Icon, tap, Txt } from '@/components/ui';
import { voiceStatusText } from '@/components/voice-status';
import { BottomInset, C, Font, MaxWidth, Radius, Space } from '@/constants/theme';
import { highlightColor, type HighlightStyle } from '@/lib/highlight';
import { cobraVoice } from '@/lib/neural';
import { pagesOpened, pagesOpening } from '@/lib/pages-guard';
import { estimateMinutes } from '@/lib/text';
import { setControlsHidden, useControlsHidden } from '@/state/controls';
import { usePlayer } from '@/state/player';

/** The controls step aside after this long without a touch while Cobra reads. */
const HIDE_AFTER = 5000;

export default function Listen() {
  const insets = useSafeAreaInsets();
  const { current, sentences, paragraphs, titles, index, playing, seek, settings, changeSettings, voiceStatus, voiceError, dismissVoiceError, pagesGaveUp } = usePlayer();
  const waiting = !!voiceStatusText(voiceStatus, playing);
  const list = useRef<FlatList<string>>(null);
  const [page, setPage] = useState<PageInfo | null>(null);
  const [returns, setReturns] = useState(0);
  const [pdfProblem, setPdfProblem] = useState<string | null>(null);
  const { hidden, mayHide, touched, show, hide } = useControls(playing, waiting, settings.autoHide);
  const dragFrom = useRef(0);

  const docId = current?.id;
  const inPdf = pagesAvailable && !!current?.original && settings.pdfPages && pdfProblem !== docId;
  const inPages = pagesAvailable && !inPdf && settings.pages;
  const scrolling = !inPdf && !inPages;

  // marks that pages are opening; `turned` clears it once one shows
  const opening = !!docId && !scrolling;
  useLayoutEffect(() => {
    if (!opening) return;
    pagesOpening();
    return pagesOpened;
  }, [opening, docId, inPdf, settings.pages]);

  useEffect(() => {
    if (scrolling && sentences.length && index < sentences.length) {
      list.current?.scrollToIndex({ index, viewPosition: 0.3, animated: true });
    }
  }, [index, sentences.length, scrolling]);

  const noPdf = useCallback(() => setPdfProblem(docId ?? null), [docId]);

  if (!current) {
    return (
      <View style={[styles.fill, styles.empty, { paddingTop: insets.top }]}>
        <Backdrop />
        <Icon name="waveform" web="graphic_eq" size={44} color={C.accent} />
        <Txt kind="title">Nothing playing</Txt>
        <Txt kind="dim" style={{ textAlign: 'center', maxWidth: 280 }}>
          Pick a document from your Library and Cobra will read it to you.
        </Txt>
        <Button label="Go to Library" onPress={() => router.navigate('/')} />
      </View>
    );
  }

  const left = `${estimateMinutes(sentences.slice(index).join(' ').length, settings.rate)} min left`;
  const where = !scrolling && page?.pages ? `Page ${page.page} of ${page.pages} · ${left}` : `Sentence ${index + 1} of ${sentences.length} · ${left}`;
  const color = highlightColor(settings.highlightColor);

  const pick = (i: number) => {
    tap();
    seek(i);
  };
  const turned = (info: PageInfo) => {
    pagesOpened();
    setPage(info);
    // turning ahead by hand is reading: get out of the way
    if (!info.following && mayHide) hide();
  };
  const views = (
    <View style={styles.views}>
      {pagesAvailable && current.original ? (
        <ViewButton
          label={inPdf ? 'Text' : 'Original'}
          icon={inPdf ? 'text.alignleft' : 'doc.richtext'}
          web="description"
          onPress={() => {
            setPage(null);
            setPdfProblem(null);
            changeSettings({ pdfPages: !inPdf });
          }}
        />
      ) : null}
      {pagesAvailable ? (
        <ViewButton
          label={settings.pages ? 'Scroll' : 'Flip pages'}
          icon={settings.pages ? 'scroll' : 'book'}
          web="menu_book"
          onPress={() => {
            setPage(null);
            changeSettings({ pages: !settings.pages });
          }}
        />
      ) : null}
      {neuralAvailable() ? (
        <ViewButton label="Audiobook" icon="square.and.arrow.down" web="download" onPress={() => router.push({ pathname: '/audiobook', params: { id: current.id } })} />
      ) : null}
    </View>
  );
  const problem = voiceError ? (
    <Glass radius={Radius.m} strong style={styles.errorCard}>
      <Txt>{voiceError}</Txt>
      <Button label="Dismiss" variant="ghost" onPress={dismissVoiceError} />
    </Glass>
  ) : null;
  const pageProps = {
    style: styles.fill,
    index,
    sentences,
    returns,
    highlight: settings.highlight,
    color: settings.highlightColor,
    quiet: hidden,
    onSentence: pick,
    onPage: turned,
    onBlank: () => (hidden ? show() : hide()),
  };

  return (
    <View style={styles.fill} onTouchStart={touched}>
      <Backdrop />
      <StatusBar style="light" hidden={hidden} animated />
      {scrolling ? (
        <FlatList
          ref={list}
          data={sentences}
          keyExtractor={(_, i) => String(i)}
          contentContainerStyle={[styles.column, { paddingTop: insets.top + Space.l, paddingBottom: BottomInset + 140 + insets.bottom }]}
          onScrollToIndexFailed={(e) => setTimeout(() => list.current?.scrollToIndex({ index: e.index, animated: false }), 120)}
          onScrollBeginDrag={(e) => {
            dragFrom.current = e.nativeEvent.contentOffset.y;
          }}
          onScrollEndDrag={(e) => {
            const moved = e.nativeEvent.contentOffset.y - dragFrom.current;
            if (moved < -24) show();
            else if (moved > 24 && mayHide) hide();
          }}
          ListHeaderComponent={
            <View style={{ gap: 4, marginBottom: Space.l }}>
              <Txt kind="label" style={{ color: C.accent }}>
                Now reading
              </Txt>
              <Txt kind="hero" style={{ fontSize: 28 }} numberOfLines={2}>
                {current.title}
              </Txt>
              {views}
              {problem}
              {pagesGaveUp ? <Txt kind="dim">The pages could not open last time, so here is the text to scroll. You can try them again above.</Txt> : null}
              {pdfProblem === docId ? <Txt kind="dim">The original pages of this PDF could not be shown, so here is its text.</Txt> : null}
            </View>
          }
          extraData={[waiting, hidden, settings]}
          renderItem={({ item, index: i }) => {
            const active = i === index;
            const plain = settings.highlight === 'off';
            return (
              <Pressable
                onPress={() => (hidden ? show() : pick(i))}
                style={[styles.sentence, i > 0 && paragraphs[i] !== paragraphs[i - 1] && styles.paragraph, titles[i] && i > 0 && styles.part, active && settings.highlight === 'marker' && { backgroundColor: `${color.bright}1A` }]}>
                <Txt style={[styles.reading, titles[i] && styles.title, { color: plain || active ? C.text : i < index ? C.textFaint : C.textDim }, active && waiting && styles.readingWaiting]}>
                  {active && !plain ? <SpokenText text={item} look={settings.highlight} color={color.bright} /> : item}
                </Txt>
              </Pressable>
            );
          }}
        />
      ) : (
        // the pages keep their size when the controls come and go, so the text never jumps
        <View style={[styles.book, { paddingTop: insets.top + Space.xs, paddingBottom: Math.max(insets.bottom - 10, Space.s) + 44 + Space.s }]}>
          {inPdf ? (
            <PdfPages {...pageProps} docId={current.id} turns={settings.pages} onProblem={noPdf} />
          ) : (
            <BookPages {...pageProps} bookId={current.id} paragraphs={paragraphs} />
          )}
        </View>
      )}
      {scrolling && !hidden ? <StatusFade /> : null}

      {!scrolling && (!hidden || problem) ? (
        <Animated.View entering={FadeIn.duration(180)} exiting={FadeOut.duration(120)} pointerEvents="box-none" style={[styles.top, { paddingTop: insets.top + Space.s }]}>
          {hidden ? null : (
            <Glass radius={Radius.l} strong style={styles.topBar}>
              <Txt numberOfLines={1} style={{ fontWeight: '700' }}>
                {current.title}
              </Txt>
              {views}
            </Glass>
          )}
          {problem}
        </Animated.View>
      ) : null}

      {!scrolling && page && !page.following ? (
        <View pointerEvents="box-none" style={[styles.away, { bottom: insets.bottom + (hidden ? 52 : 250) }]}>
          <Glass radius={Radius.pill} strong style={styles.awayPill}>
            <Pressable accessibilityRole="button" style={styles.awayButton} onPress={() => setReturns((n) => n + 1)}>
              <Txt style={styles.link}>Back to the voice</Txt>
            </Pressable>
            <View style={styles.awaySep} />
            <Pressable
              accessibilityRole="button"
              style={styles.awayButton}
              onPress={() => {
                pick(page.sentence);
                setReturns((n) => n + 1);
              }}>
              <Txt style={styles.link}>Read from here</Txt>
            </Pressable>
          </Glass>
        </View>
      ) : null}

      <ReaderControls hidden={hidden} where={where} onHide={hide} onShow={show} />
    </View>
  );
}

/**
 * When the controls show. They hide a few seconds into reading, on scrolling down and with the
 * Hide button; a tap, scrolling up or pausing brings them back. With VoiceOver on they stay.
 */
function useControls(playing: boolean, waiting: boolean, auto: boolean) {
  const hidden = useControlsHidden();
  const [touches, setTouches] = useState(0);
  const [focused, setFocused] = useState(false);
  const [reader, setReader] = useState(false);

  useEffect(() => {
    AccessibilityInfo.isScreenReaderEnabled().then(setReader).catch(() => {});
    const sub = AccessibilityInfo.addEventListener('screenReaderChanged', setReader);
    return () => sub.remove();
  }, []);

  useFocusEffect(
    useCallback(() => {
      setFocused(true);
      return () => {
        setFocused(false);
        setControlsHidden(false);
      };
    }, []),
  );

  // pausing brings them back
  useEffect(() => {
    if (!playing) setControlsHidden(false);
  }, [playing]);

  const mayHide = auto && !reader;
  useEffect(() => {
    if (!mayHide || !focused || !playing || waiting || hidden) return;
    const timer = setTimeout(() => setControlsHidden(true), HIDE_AFTER);
    return () => clearTimeout(timer);
  }, [mayHide, focused, playing, waiting, hidden, touches]);

  return {
    hidden,
    mayHide,
    touched: () => setTouches((n) => n + 1),
    show: () => setControlsHidden(false),
    hide: () => setControlsHidden(true),
  };
}

function ViewButton({ label, icon, web, onPress }: { label: string; icon: string; web: string; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      onPress={() => {
        tap();
        onPress();
      }}
      style={({ pressed }) => [styles.view, pressed && { opacity: 0.7 }]}>
      <Icon name={icon} web={web} size={15} color={C.accent} />
      <Txt style={{ fontSize: 13, fontWeight: '700' }}>{label}</Txt>
    </Pressable>
  );
}

/** The sentence being read: the word being spoken is marked, or the letters change colour as they are said. */
function SpokenText({ text, look, color }: { text: string; look: HighlightStyle; color: string }) {
  const word = useSyncExternalStore(cobraVoice.onWord, cobraVoice.spokenWord, () => null);
  if (word?.text !== text) return text;
  if (look === 'text') {
    return (
      <>
        <Text style={{ color }}>{text.slice(0, word.end)}</Text>
        {text.slice(word.end)}
      </>
    );
  }
  return (
    <>
      {text.slice(0, word.start)}
      <Text style={{ color: C.accentInk, backgroundColor: color }}>{text.slice(word.start, word.end)}</Text>
      {text.slice(word.end)}
    </>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1, backgroundColor: C.bg },
  empty: { alignItems: 'center', justifyContent: 'center', gap: Space.m, padding: Space.xl },
  views: { flexDirection: 'row', flexWrap: 'wrap', gap: Space.s, marginTop: Space.s },
  view: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    minHeight: 36,
    paddingHorizontal: Space.m,
    borderRadius: Radius.pill,
    backgroundColor: 'rgba(255,255,255,0.08)',
  },
  book: { flex: 1, paddingHorizontal: Space.s, width: '100%', maxWidth: MaxWidth, alignSelf: 'center' },
  top: { position: 'absolute', top: 0, left: 0, right: 0, alignItems: 'center', gap: Space.s },
  topBar: { width: '92%', maxWidth: 440, padding: Space.m },
  away: { position: 'absolute', left: 0, right: 0, alignItems: 'center' },
  awayPill: { flexDirection: 'row', alignItems: 'center' },
  awayButton: { minHeight: 44, paddingHorizontal: Space.l, justifyContent: 'center' },
  awaySep: { width: StyleSheet.hairlineWidth, height: 20, backgroundColor: C.textFaint },
  link: { color: C.accent, fontWeight: '700', fontSize: 13 },
  column: { paddingHorizontal: Space.l, width: '100%', maxWidth: MaxWidth, alignSelf: 'center' },
  sentence: { paddingVertical: 6, paddingHorizontal: Space.s, borderRadius: Radius.s, marginHorizontal: -Space.s },
  paragraph: { marginTop: Space.m },
  part: { marginTop: Space.xl },
  title: { fontSize: 24, fontWeight: '700' },
  readingWaiting: { opacity: 0.55 },
  errorCard: { padding: Space.m, gap: Space.s, marginTop: Space.s, width: '92%', maxWidth: 440 },
  reading: { fontSize: 21, lineHeight: 31, fontFamily: Font.serif },
});
