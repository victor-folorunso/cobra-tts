import { requireNativeModule, requireNativeView } from 'expo';
import { useEffect, useSyncExternalStore, type ComponentType } from 'react';
import { PixelRatio, Platform, type NativeSyntheticEvent, type StyleProp, type ViewStyle } from 'react-native';

import { neuralAvailable } from '../../modules/cobra-voice';
import { highlightColor, type HighlightStyle } from '@/lib/highlight';
import { cobraVoice } from '@/lib/neural';

export type PageInfo = {
  page: number;
  /** 0 until the whole book is laid out */
  pages: number;
  /** the pages turn with the voice */
  following: boolean;
  /** the first sentence on the page */
  sentence: number;
};

type NativeProps = {
  book: string;
  place: number[];
  fontSize: number;
  returns: number;
  highlight: HighlightStyle;
  highlightColor: string;
  quiet: boolean;
  onBlank: () => void;
  onSentence: (e: NativeSyntheticEvent<{ index: number }>) => void;
  onPage: (e: NativeSyntheticEvent<PageInfo>) => void;
  style?: StyleProp<ViewStyle>;
};

/** Pages that turn like paper use iOS's own page curl, so they exist on iPhone only. */
export const pagesAvailable = Platform.OS === 'ios' && neuralAvailable();
const NativePages = pagesAvailable ? (requireNativeView('CobraPages') as ComponentType<NativeProps>) : null;

export function BookPages({
  bookId,
  sentences,
  paragraphs,
  index,
  returns,
  highlight,
  color,
  quiet,
  onBlank,
  onSentence,
  onPage,
  style,
}: {
  bookId: string;
  sentences: string[];
  paragraphs: number[];
  index: number;
  /** raise it to go back to the place being read */
  returns: number;
  highlight: HighlightStyle;
  color: string;
  /** the controls are hidden: a tap only asks for them */
  quiet: boolean;
  onBlank: () => void;
  onSentence: (index: number) => void;
  onPage: (info: PageInfo) => void;
  style?: StyleProp<ViewStyle>;
}) {
  const word = useSyncExternalStore(cobraVoice.onWord, cobraVoice.spokenWord, () => null);
  const id = `${bookId}:${sentences.length}`;
  useEffect(() => {
    // the text goes over once; after that only the place being read does
    requireNativeModule('CobraPages').setBook(id, sentences, paragraphs);
  }, [id, sentences, paragraphs]);
  if (!NativePages) return null;
  const spoken = word && word.text === sentences[index] ? word : null;
  const { bright, ink } = highlightColor(color);
  return (
    <NativePages
      style={style}
      book={id}
      place={[index, spoken?.start ?? -1, spoken?.end ?? -1]}
      fontSize={20 * Math.min(PixelRatio.getFontScale(), 1.6)}
      returns={returns}
      highlight={highlight}
      highlightColor={highlight === 'text' ? ink : bright}
      quiet={quiet}
      onBlank={onBlank}
      onSentence={(e) => onSentence(e.nativeEvent.index)}
      onPage={(e) => onPage(e.nativeEvent)}
    />
  );
}
