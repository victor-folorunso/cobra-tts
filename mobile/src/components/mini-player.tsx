import { router, usePathname } from 'expo-router';
import { Pressable, StyleSheet, View } from 'react-native';

import { Glass } from '@/components/glass';
import { Icon, tap, Txt } from '@/components/ui';
import { voiceStatusText } from '@/components/voice-status';
import { C, Radius, Space } from '@/constants/theme';
import { usePlayer } from '@/state/player';

/** "Now reading" bar. On iOS 26 it sits in the tab bar's accessory slot, like Music. */
export function MiniPlayer({ bare }: { bare?: boolean }) {
  const { current, sentences, index, playing, toggle, voiceStatus } = usePlayer();
  const path = usePathname();
  // the Listen screen has its own big controls
  if (!current || (!bare && path === '/listen')) return null;
  const progress = sentences.length ? (index + 1) / sentences.length : 0;
  const waiting = voiceStatusText(voiceStatus, playing);

  const body = (
    <Pressable style={styles.row} onPress={() => router.navigate('/listen')}>
      <View style={styles.cover}>
        <Txt style={{ color: C.accentInk, fontWeight: '900' }}>{current.title.slice(0, 1).toUpperCase()}</Txt>
      </View>
      <View style={{ flex: 1 }}>
        <Txt numberOfLines={1} style={{ fontWeight: '700', fontSize: 14 }}>
          {current.title}
        </Txt>
        <Txt kind="dim" numberOfLines={1} style={[{ fontSize: 12 }, waiting ? styles.waiting : null]}>
          {waiting ?? sentences[index] ?? ''}
        </Txt>
      </View>
      <Pressable
        hitSlop={12}
        accessibilityRole="button"
        accessibilityLabel={playing ? 'Pause' : 'Play'}
        onPress={() => {
          tap();
          toggle();
        }}
        style={styles.play}>
        <Icon name={playing ? 'pause.fill' : 'play.fill'} web={playing ? 'pause' : 'play_arrow'} size={18} color={C.text} />
      </Pressable>
      <View style={[styles.progress, { width: `${progress * 100}%` }]} />
    </Pressable>
  );

  if (bare) return body;
  return (
    <Glass radius={Radius.pill} strong style={styles.floating}>
      {body}
    </Glass>
  );
}

const styles = StyleSheet.create({
  floating: { marginHorizontal: Space.l },
  row: { flexDirection: 'row', alignItems: 'center', gap: Space.m, paddingHorizontal: Space.m, paddingVertical: Space.s, flex: 1 },
  cover: { width: 34, height: 34, borderRadius: 10, backgroundColor: C.accent, alignItems: 'center', justifyContent: 'center' },
  play: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  waiting: { color: C.accent, fontWeight: '700' },
  progress: { position: 'absolute', left: 0, bottom: 0, height: 2, backgroundColor: C.accent, opacity: 0.8 },
});
