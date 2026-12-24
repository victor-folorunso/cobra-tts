import { Redirect, useLocalSearchParams } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { View } from 'react-native';

import { C } from '@/constants/theme';
import { usePlayer } from '@/state/player';

/** Where a tap on the widget lands: opens the document and reads on from where it stopped. */
export default function Continue() {
  const { doc: id } = useLocalSearchParams<{ doc?: string }>();
  const { docs, current, playing, open, toggle, voiceChecked, voiceReady } = usePlayer();
  const [opened, setOpened] = useState(false);
  const started = useRef(false);
  const doc = docs.find((d) => d.id === id);

  useEffect(() => {
    // the library is loaded before the voices are checked
    if (!voiceChecked || !doc || started.current) return;
    started.current = true;
    const go = async () => {
      if (current?.id !== doc.id) await open(doc, voiceReady);
      else if (!playing && voiceReady) toggle();
      setOpened(true);
    };
    go().catch(() => setOpened(true));
  }, [voiceChecked, voiceReady, doc, current, playing, open, toggle]);

  if (voiceChecked && !doc) return <Redirect href="/" />;
  if (opened) return <Redirect href="/listen" />;
  return <View style={{ flex: 1, backgroundColor: C.bg }} />;
}
