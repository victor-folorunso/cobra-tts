import { ActivityIndicator, StyleSheet, View } from 'react-native';

import { Txt } from '@/components/ui';
import { C, Space } from '@/constants/theme';
import type { VoiceStatus } from '@/lib/speech';

/** Words for what Cobra is doing before sound starts; null once it is speaking. */
export function voiceStatusText(status: VoiceStatus, playing: boolean): string | null {
  if (!playing) return null;
  if (status === 'loading') return "Loading Cobra's voice…";
  if (status === 'preparing') return 'Preparing the next sentence…';
  return null;
}

/** A spinner and a line of text while the voice loads or prepares a sentence. */
export function VoiceStatusLine({ status, playing, detail }: { status: VoiceStatus; playing: boolean; detail?: boolean }) {
  const text = voiceStatusText(status, playing);
  if (!text) return null;
  return (
    <View style={styles.row} accessibilityLiveRegion="polite" accessibilityRole="text">
      <ActivityIndicator size="small" color={C.accent} />
      <View style={{ flexShrink: 1 }}>
        <Txt style={styles.text}>{text}</Txt>
        {detail && status === 'loading' ? (
          <Txt kind="dim" style={styles.detail}>
            The very first time takes up to a minute. After that it is quick.
          </Txt>
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: Space.s },
  text: { fontWeight: '700', color: C.accent, fontSize: 15 },
  detail: { fontSize: 12 },
});
