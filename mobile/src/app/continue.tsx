import { Redirect, useLocalSearchParams } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { View } from 'react-native';

import { C } from '@/constants/theme';
import { usePlayer } from '@/state/player';

/** Where a tap on the widget lands: shows the document where it stopped. The widget's own button plays. */
export default function Continue() {
  const { doc: id } = useLocalSearchParams<{ doc?: string }>();
  const { docs, current, open, voiceChecked } = usePlayer();
  const [opened, setOpened] = useState(false);
  const started = useRef(false);
  const doc = docs.find((d) => d.id === id);

  useEffect(() => {
    // the library is loaded before the voices are checked
    if (!voiceChecked || !doc || started.current) return;
    started.current = true;
    const go = async () => {
      if (current?.id !== doc.id) await open(doc, false);
      setOpened(true);
    };
    go().catch(() => setOpened(true));
  }, [voiceChecked, doc, current, open]);

  if (voiceChecked && !doc) return <Redirect href="/" />;
  if (opened) return <Redirect href="/listen" />;
  return <View style={{ flex: 1, backgroundColor: C.bg }} />;
}
