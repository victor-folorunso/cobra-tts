import { requireNativeView } from 'expo';
import { useEffect, useMemo, useState, useSyncExternalStore, type ComponentType } from 'react';
import { type NativeSyntheticEvent, type StyleProp, type ViewStyle } from 'react-native';

import { pagesAvailable, type PageInfo } from '@/components/book-pages';
import { highlightColor, type HighlightStyle } from '@/lib/highlight';
import { originalPdf, pdfScan, readPdfPages } from '@/lib/library';
import { cobraVoice } from '@/lib/neural';
import { findPlaces, type PdfPlaces } from '@/lib/pdf-places';

type NativeProps = {
  file: string;
  /** where the words are on scanned pages */
  scan: string;
  turns: boolean;
  sentence: number[];
  word: number[];
  spot: number[];
  highlight: HighlightStyle;
  highlightColor: string;
  returns: number;
  quiet: boolean;
  onPlace: (e: NativeSyntheticEvent<{ page: number; char: number }>) => void;
  onPage: (e: NativeSyntheticEvent<{ page: number; pages: number; following: boolean }>) => void;
  onBlank: () => void;
  onProblem: () => void;
  style?: StyleProp<ViewStyle>;
};

const NativePdf = pagesAvailable ? (requireNativeView('CobraPdf') as ComponentType<NativeProps>) : null;
const NONE: number[] = [];

/** The PDF as it was made, scrolled or turned, with the words being read marked on it. */
export function PdfPages({
  docId,
  sentences,
  index,
  turns,
  highlight,
  color,
  returns,
  quiet,
  onSentence,
  onPage,
  onBlank,
  onProblem,
  style,
}: {
  docId: string;
  sentences: string[];
  index: number;
  turns: boolean;
  highlight: HighlightStyle;
  color: string;
  returns: number;
  quiet: boolean;
  onSentence: (index: number) => void;
  onPage: (info: PageInfo) => void;
  onBlank: () => void;
  onProblem: () => void;
  style?: StyleProp<ViewStyle>;
}) {
  const word = useSyncExternalStore(cobraVoice.onWord, cobraVoice.spokenWord, () => null);
  const [found, setFound] = useState<{ sentences: string[]; places: PdfPlaces } | null>(null);
  useEffect(() => {
    let gone = false;
    readPdfPages(docId)
      .then((pages) => {
        if (!gone) setFound({ sentences, places: findPlaces(pages, sentences) });
      })
      .catch(onProblem);
    return () => {
      gone = true;
    };
  }, [docId, sentences, onProblem]);
  const places = found?.sentences === sentences ? found.places : null;

  const scan = useMemo(() => pdfScan(docId), [docId]);

  const whole = useMemo(() => {
    if (!places) return NONE;
    // a sentence that is not on the page keeps the place of the one before it
    for (let i = index; i >= 0; i--) {
      const at = places.sentence(i);
      if (at.length) return i === index ? at : at.slice(0, 3);
    }
    return NONE;
  }, [places, index]);
  const onThePage = useMemo(() => !!places?.sentence(index).length, [places, index]);
  const spoken = places && word && word.text === sentences[index] ? word : null;
  const said = spoken ? places!.part(index, spoken.start, spoken.end) : NONE;
  const painted = !onThePage || !spoken ? NONE : highlight === 'text' ? places!.part(index, 0, spoken.end) : said;

  if (!NativePdf) return null;
  const { bright, ink } = highlightColor(color);
  return (
    <NativePdf
      style={style}
      file={originalPdf(docId)}
      scan={scan}
      turns={turns}
      sentence={onThePage ? whole : NONE}
      word={painted}
      spot={said.length ? said : whole}
      highlight={highlight}
      highlightColor={highlight === 'text' ? ink : bright}
      returns={returns}
      quiet={quiet}
      onPlace={(e) => {
        if (places) onSentence(places.sentenceAt(e.nativeEvent.page, e.nativeEvent.char));
      }}
      onPage={(e) => onPage({ ...e.nativeEvent, sentence: places?.sentenceAt(e.nativeEvent.page - 1, 0) ?? index })}
      onBlank={onBlank}
      onProblem={onProblem}
    />
  );
}
