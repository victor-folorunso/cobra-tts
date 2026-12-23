import * as Application from 'expo-application';
import * as Clipboard from 'expo-clipboard';
import * as Device from 'expo-device';
import Slider from '@react-native-community/slider';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Linking, Platform, Pressable, StyleSheet, View } from 'react-native';

import { Glass } from '@/components/glass';
import { Button, Icon, Screen, tap, Txt } from '@/components/ui';
import { C, Radius, Space } from '@/constants/theme';
import { subscribeTips, tip } from '@/lib/tips';
import { usePlayer } from '@/state/player';

const FEEDBACK_EMAIL = 'victorfolorunsoofficial@gmail.com';
/** Cobra's open-source repository. */
const REPO_URL = 'https://github.com/victor-folorunso/cobra-tts';
const MIN_SPEED = 0.5;
const MAX_SPEED = 3;

function deviceInfo() {
  return [
    `App: Cobra TTS ${Application.nativeApplicationVersion ?? 'dev'} (${Application.nativeBuildVersion ?? '-'})`,
    `Platform: ${Platform.OS} ${Device.osVersion ?? ''}`,
    `Device: ${Device.modelName ?? 'unknown'}`,
  ].join('\n');
}

export default function Settings() {
  const { settings, setRate, resetVoice } = usePlayer();
  const [copied, setCopied] = useState(false);
  // the value under the finger while sliding; the saved rate otherwise
  const [dragging, setDragging] = useState<number | null>(null);
  const speed = dragging ?? settings.rate;
  const [tips, setTips] = useState<Parameters<Parameters<typeof subscribeTips>[0]>[0] | null>(null);
  const [resetting, setResetting] = useState(false);
  const [resetDone, setResetDone] = useState(false);

  useEffect(() => subscribeTips(setTips), []);

  function confirmReset() {
    const go = async () => {
      setResetting(true);
      setResetDone(false);
      try {
        await resetVoice();
        setResetDone(true);
      } finally {
        setResetting(false);
      }
    };
    if (Platform.OS === 'web') return go();
    Alert.alert(
      'Reset Cobra?',
      'Stops anything Cobra is preparing, deletes the saved audio and reloads the voice. Your library, reading positions and the downloaded voice stay.',
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Reset', style: 'destructive', onPress: go },
      ],
    );
  }

  function sendFeedback() {
    const body = encodeURIComponent(`\n\n---\n${deviceInfo()}`);
    Linking.openURL(`mailto:${FEEDBACK_EMAIL}?subject=${encodeURIComponent('Cobra TTS feedback')}&body=${body}`).catch(() => {});
  }

  return (
    <Screen title="Settings">
      <Txt kind="label">Reading speed</Txt>
      <Glass style={styles.speedCard}>
        <View style={styles.speedHead}>
          <Txt style={{ fontWeight: '800', fontSize: 22 }}>{speed.toFixed(2)}×</Txt>
          {speed !== 1 ? (
            <Pressable
              hitSlop={10}
              onPress={() => {
                tap();
                setRate(1);
              }}>
              <Txt style={{ color: C.accent, fontWeight: '700' }}>Normal speed</Txt>
            </Pressable>
          ) : null}
        </View>
        <Slider
          minimumValue={MIN_SPEED}
          maximumValue={MAX_SPEED}
          step={0.05}
          value={speed}
          onValueChange={(v) => setDragging(Math.round(v * 100) / 100)}
          onSlidingComplete={(v) => {
            setRate(Math.round(v * 100) / 100);
            setDragging(null);
          }}
          minimumTrackTintColor={C.accent}
          maximumTrackTintColor="rgba(255,255,255,0.15)"
          thumbTintColor={C.accent}
        />
        <View style={styles.speedHead}>
          <Txt kind="dim" style={{ fontSize: 12 }}>
            {MIN_SPEED}×
          </Txt>
          <Txt kind="dim" style={{ fontSize: 12 }}>
            {MAX_SPEED}×
          </Txt>
        </View>
      </Glass>

      <Txt kind="label">Support Cobra</Txt>
      <Glass style={[styles.group, { padding: Space.l, gap: Space.m }]}>
        <Txt kind="dim">
          Cobra is free, with no ads and no account, and it always will be. If it helps you, a tip keeps it going. Tips
          unlock nothing extra.
        </Txt>
        {tips && tips.products.length ? (
          <View style={{ flexDirection: 'row', gap: Space.s, flexWrap: 'wrap' }}>
            {tips.products.map((p) => (
              <Pressable
                key={p.id}
                disabled={!!tips.busy}
                onPress={() => {
                  tap();
                  tip(p.id);
                }}
                style={({ pressed }) => [styles.tip, pressed && { opacity: 0.7 }]}>
                {tips.busy === p.id ? (
                  <ActivityIndicator color={C.accentInk} />
                ) : (
                  <>
                    <Txt style={{ fontWeight: '800', color: C.accentInk }}>{p.displayPrice}</Txt>
                    <Txt style={{ fontSize: 11, color: C.accentInk }}>{p.displayName || p.title}</Txt>
                  </>
                )}
              </Pressable>
            ))}
          </View>
        ) : (
          <Txt kind="dim" style={{ fontSize: 12 }}>
            Tips are not available on this phone right now.
          </Txt>
        )}
        {tips?.thanks ? <Txt style={{ color: C.accent, fontWeight: '700' }}>Thank you! That means a lot.</Txt> : null}
        {tips?.error ? <Txt style={{ color: C.danger, fontSize: 12 }}>{tips.error}</Txt> : null}
      </Glass>

      <Txt kind="label">Contribute</Txt>
      <Glass style={styles.group}>
        <Row
          icon="chevron.left.forwardslash.chevron.right"
          web="code"
          title="Cobra is open source"
          detail="Read the code, suggest changes or build features on GitHub."
          onPress={() => Linking.openURL(REPO_URL).catch(() => {})}
        />
        <View style={styles.sep} />
        <Row
          icon="ladybug.fill"
          web="bug"
          title="Report a bug on GitHub"
          detail="Add the diagnostic log from Voices so it can be fixed."
          onPress={() => Linking.openURL(`${REPO_URL}/issues`).catch(() => {})}
        />
      </Glass>

      <Txt kind="label">Help us make Cobra better</Txt>
      <Glass style={styles.group}>
        <Row icon="envelope.fill" web="mail" title="Send feedback" detail="Found a bug or got stuck? I read every message." onPress={sendFeedback} />
        <View style={styles.sep} />
        <Row
          icon="doc.on.doc.fill"
          web="copy"
          title={copied ? 'Copied' : FEEDBACK_EMAIL}
          detail="Copy the address if you have no mail app"
          onPress={async () => {
            await Clipboard.setStringAsync(FEEDBACK_EMAIL);
            setCopied(true);
            setTimeout(() => setCopied(false), 2000);
          }}
        />
      </Glass>

      <Txt kind="label">Troubleshooting</Txt>
      <Glass style={[styles.group, { padding: Space.l, gap: Space.s }]}>
        <Txt style={{ fontWeight: '700' }}>Reset Cobra</Txt>
        <Txt kind="dim" style={{ fontSize: 12 }}>
          Stuck on “Preparing” or acting strangely? This stops everything Cobra is working on, clears its saved audio and
          reloads the voice. Your library and the downloaded voice stay.
        </Txt>
        <Button label={resetting ? 'Resetting…' : 'Reset Cobra'} icon="arrow.counterclockwise" webIcon="refresh" variant="ghost" onPress={confirmReset} />
        {resetDone ? <Txt style={{ color: C.accent, fontSize: 12 }}>Done. Press play to start again.</Txt> : null}
      </Glass>

      <Txt kind="label">About</Txt>
      <Glass style={[styles.group, { padding: Space.l, gap: Space.s }]}>
        <Txt style={{ fontWeight: '700' }}>Cobra TTS</Txt>
        <Txt kind="dim">
          Free and open source. Everything is read on your phone: your documents never leave it, and there is no
          account and no tracking.
        </Txt>
        <Txt kind="mono">{deviceInfo()}</Txt>
      </Glass>
    </Screen>
  );
}

function Row({ icon, web, title, detail, onPress }: { icon: string; web: string; title: string; detail: string; onPress: () => void }) {
  return (
    <Pressable
      onPress={() => {
        tap();
        onPress();
      }}
      style={({ pressed }) => [styles.row, pressed && { opacity: 0.7 }]}>
      <View style={styles.rowIcon}>
        <Icon name={icon} web={web} size={17} color={C.accent} />
      </View>
      <View style={{ flex: 1 }}>
        <Txt style={{ fontWeight: '700' }}>{title}</Txt>
        <Txt kind="dim" style={{ fontSize: 12 }}>
          {detail}
        </Txt>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  speedCard: { padding: Space.l, gap: Space.s, borderRadius: Radius.m },
  speedHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  tip: { backgroundColor: C.accent, borderRadius: Radius.m, paddingHorizontal: 16, paddingVertical: 10, alignItems: 'center', minWidth: 90 },
  group: { borderRadius: Radius.m },
  row: { flexDirection: 'row', alignItems: 'center', gap: Space.m, padding: Space.l },
  rowIcon: { width: 34, height: 34, borderRadius: 10, backgroundColor: 'rgba(61,242,176,0.12)', alignItems: 'center', justifyContent: 'center' },
  sep: { height: StyleSheet.hairlineWidth, backgroundColor: C.glassBorder, marginLeft: 62 },
});
