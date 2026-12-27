import { router } from 'expo-router';
import { Platform, Pressable, StyleSheet, View } from 'react-native';
import Animated, { FadeIn, FadeInDown, FadeOut, FadeOutDown } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Glass } from '@/components/glass';
import { Icon, tap, Txt } from '@/components/ui';
import { VoiceStatusLine, voiceStatusText } from '@/components/voice-status';
import { C, Radius, Space, TabBarHeight } from '@/constants/theme';
import { usePlayer } from '@/state/player';

const SPEEDS = [0.75, 1, 1.25, 1.5, 2, 2.5, 3];

type Props = {
  hidden: boolean;
  /** "Page 3 of 90 · 12 min left" */
  where: string;
  onHide: () => void;
  onShow: () => void;
};

/** On Android a bar that starts to fade in while Cobra is minimized stays invisible, so there they just appear. */
const SMOOTH = Platform.OS !== 'android';

/**
 * The one player on the Listen screen. Hidden, it shrinks to a slim strip under the text that
 * still pauses and shows the place, so nothing important is ever out of reach.
 */
export function ReaderControls({ hidden, where, onHide, onShow }: Props) {
  const insets = useSafeAreaInsets();
  const { sentences, index, playing, toggle, skip, settings, setRate, voiceStatus } = usePlayer();
  const progress = sentences.length ? (index + 1) / sentences.length : 0;
  const waiting = voiceStatusText(voiceStatus, playing);
  const play = () => {
    tap();
    toggle();
  };

  if (hidden) {
    return (
      <Animated.View key="strip" entering={SMOOTH ? FadeIn.duration(180) : undefined} exiting={SMOOTH ? FadeOut.duration(120) : undefined} style={[styles.dock, { bottom: Math.max(insets.bottom - 10, Space.s) }]}>
        <Glass radius={Radius.pill} strong style={styles.strip}>
          <Pressable accessibilityRole="button" accessibilityLabel={playing ? 'Pause' : 'Play'} onPress={play} hitSlop={6} style={styles.stripButton}>
            <Icon name={playing ? 'pause.fill' : 'play.fill'} web={playing ? 'pause' : 'play_arrow'} size={17} color={C.accent} />
          </Pressable>
          <Pressable accessibilityRole="button" accessibilityLabel={`Show controls. ${where}`} onPress={onShow} style={styles.stripBody}>
            <Txt kind="dim" numberOfLines={1} style={[styles.where, waiting ? { color: C.accent } : null]}>
              {waiting ?? where}
            </Txt>
            <View style={styles.stripButton}>
              <Icon name="chevron.up" web="keyboard_arrow_up" size={15} color={C.textDim} />
            </View>
          </Pressable>
          <View style={[styles.progress, { width: `${progress * 100}%` }]} />
        </Glass>
      </Animated.View>
    );
  }

  const nextSpeed = SPEEDS.find((s) => s > settings.rate) ?? SPEEDS[0];
  return (
    <Animated.View
      key="controls"
      entering={SMOOTH ? FadeInDown.duration(200) : undefined}
      exiting={SMOOTH ? FadeOutDown.duration(140) : undefined}
      pointerEvents="box-none"
      style={[styles.dock, { bottom: insets.bottom + TabBarHeight }]}>
      {waiting ? (
        <Glass radius={Radius.m} strong style={styles.status}>
          <VoiceStatusLine status={voiceStatus} playing={playing} detail />
        </Glass>
      ) : null}
      <Glass radius={Radius.l} strong style={styles.controls}>
        <Pressable accessibilityRole="button" accessibilityLabel="Hide controls" onPress={onHide} hitSlop={{ top: 8 }} style={styles.head}>
          <Txt kind="dim" numberOfLines={1} style={styles.where}>
            {where}
          </Txt>
          <Txt style={styles.hide}>Hide</Txt>
          <Icon name="chevron.down" web="keyboard_arrow_down" size={14} color={C.accent} />
        </Pressable>
        <View style={styles.track}>
          <View style={[styles.trackDone, { width: `${progress * 100}%` }]} />
        </View>
        <View style={styles.row}>
          <Pressable accessibilityRole="button" accessibilityLabel={`Speed ${settings.rate} times`} onPress={() => setRate(nextSpeed)} style={styles.side} hitSlop={8}>
            <Txt style={{ fontWeight: '800', color: C.accent }}>{settings.rate}×</Txt>
          </Pressable>
          <Pressable accessibilityRole="button" accessibilityLabel="Previous sentence" onPress={() => skip(-1)} hitSlop={10} style={styles.ctrl}>
            <Icon name="backward.fill" web="fast_rewind" size={22} />
          </Pressable>
          <Pressable accessibilityRole="button" accessibilityLabel={playing ? 'Pause' : 'Play'} onPress={play} style={styles.playBig}>
            <Icon name={playing ? 'pause.fill' : 'play.fill'} web={playing ? 'pause' : 'play_arrow'} size={28} color={C.accentInk} />
          </Pressable>
          <Pressable accessibilityRole="button" accessibilityLabel="Next sentence" onPress={() => skip(1)} hitSlop={10} style={styles.ctrl}>
            <Icon name="forward.fill" web="fast_forward" size={22} />
          </Pressable>
          <Pressable accessibilityRole="button" accessibilityLabel="Change voice" onPress={() => router.navigate('/voices')} style={styles.side} hitSlop={8}>
            <Icon name="person.wave.2.fill" web="record_voice_over" size={20} color={C.textDim} />
          </Pressable>
        </View>
      </Glass>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  dock: { position: 'absolute', left: 0, right: 0, alignItems: 'center' },
  status: { paddingVertical: Space.s, paddingHorizontal: Space.m, marginBottom: Space.s, width: '92%', maxWidth: 440 },
  controls: { width: '92%', maxWidth: 440, paddingHorizontal: Space.s, paddingBottom: Space.s },
  head: { flexDirection: 'row', alignItems: 'center', gap: 5, minHeight: 34, paddingHorizontal: Space.s },
  where: { flex: 1, fontSize: 12, fontVariant: ['tabular-nums'] },
  hide: { color: C.accent, fontSize: 12, fontWeight: '700' },
  track: { height: 3, borderRadius: 2, marginHorizontal: Space.s, marginBottom: Space.s, backgroundColor: 'rgba(255,255,255,0.12)', overflow: 'hidden' },
  trackDone: { height: 3, backgroundColor: C.accent },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: Space.s },
  ctrl: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center' },
  side: { width: 52, height: 48, alignItems: 'center', justifyContent: 'center' },
  playBig: { width: 60, height: 60, borderRadius: 30, backgroundColor: C.accent, alignItems: 'center', justifyContent: 'center' },
  strip: { flexDirection: 'row', alignItems: 'center', width: '92%', maxWidth: 440, height: 44 },
  stripButton: { width: 48, height: 44, alignItems: 'center', justifyContent: 'center' },
  stripBody: { flex: 1, flexDirection: 'row', alignItems: 'center', height: 44 },
  progress: { position: 'absolute', left: 0, bottom: 0, height: 2, backgroundColor: C.accent, opacity: 0.8 },
});
