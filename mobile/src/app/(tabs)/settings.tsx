import * as Application from 'expo-application';
import * as Clipboard from 'expo-clipboard';
import * as Device from 'expo-device';
import Slider from '@react-native-community/slider';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Linking, Platform, Pressable, StyleSheet, View } from 'react-native';

import { Glass } from '@/components/glass';
import { ReadingSettings } from '@/components/reading-settings';
import { Button, Icon, Screen, tap, Txt } from '@/components/ui';
import { C, Radius, Space } from '@/constants/theme';
import { startTips, subscribeTips, tip, TIPS, type TipState } from '@/lib/tips';
import { usePlayer } from '@/state/player';

const FEEDBACK_EMAIL = 'victorfolorunsoofficial@gmail.com';
/** Cobra's open-source repository. */
const REPO_URL = 'https://github.com/victor-folorunso/cobra-tts';
const PRIVACY_URL = 'https://victor-folorunso.github.io/apps/cobratts/privacy/';
const CREDITS_URL = `${REPO_URL}/blob/main/mobile/modules/cobra-voice/ios/NOTICE.md`;
const MIN_SPEED = 0.5;
const MAX_SPEED = 3;

function deviceInfo() {
  return [
    `App: Cobra TTS ${Application.nativeApplicationVersion ?? 'dev'} (${Application.nativeBuildVersion ?? '-'})`,
    `Platform: ${Platform.OS} ${Device.osVersion ?? ''}`,
    `Device: ${Device.modelName ?? 'unknown'}`,
  ].join('\n');
}

/** Android's own list of voices for all apps; some phones only have it under Accessibility. */
function openSpeechSettings() {
  Linking.sendIntent('com.android.settings.TTS_SETTINGS')
    .catch(() => Linking.sendIntent('android.settings.ACCESSIBILITY_SETTINGS'))
    .catch(() => Alert.alert('Not found', "Look for “Text-to-speech” in your phone's settings."));
}

export default function Settings() {
  const { settings, setRate, resetVoice } = usePlayer();
  const [copied, setCopied] = useState(false);
  // the value under the finger while sliding; the saved rate otherwise
  const [dragging, setDragging] = useState<number | null>(null);
  const speed = dragging ?? settings.rate;
  const [tips, setTips] = useState<TipState | null>(null);
  const [resetting, setResetting] = useState(false);
  const [resetDone, setResetDone] = useState(false);

  useEffect(() => subscribeTips(setTips), []);
  const thanked = TIPS.find((t) => t.sku === tips?.thanks);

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
      'Stops anything Cobra is preparing, deletes the saved audio, reloads the voice and goes back to scrolling text. Your library, reading positions and the downloaded voice stay.',
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Reset', style: 'destructive', onPress: go },
      ],
    );
  }

  /** Opens the person's own mail app; without one, copies the address instead. */
  function email(subject: string, body: string) {
    Linking.openURL(`mailto:${FEEDBACK_EMAIL}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`).catch(async () => {
      await Clipboard.setStringAsync(FEEDBACK_EMAIL);
      Alert.alert('No mail app found', `The address was copied, so you can write from anywhere: ${FEEDBACK_EMAIL}`);
    });
  }

  const sendFeedback = () => email('Cobra TTS feedback', `\n\n---\n${deviceInfo()}`);
  const askForThanks = (name: string) => email(`Cobra: ${name}`, 'Hi Victor, I just supported Cobra.\n\nMy name: ');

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

      <ReadingSettings />

      {Platform.OS === 'android' ? (
        <>
          <Txt kind="label">Your phone’s voice</Txt>
          <Glass style={styles.group}>
            <Row
              icon="speaker.wave.2.fill"
              web="record_voice_over"
              title="Use Cobra in other apps"
              detail="Opens your phone’s text-to-speech settings. Choose Cobra TTS as the preferred engine, and other apps read with the voice you picked here."
              onPress={openSpeechSettings}
            />
          </Glass>
        </>
      ) : null}

      {/* tips go through the App Store */}
      {Platform.OS !== 'android' ? (
        <>
          <Txt kind="label">Support Cobra</Txt>
          <Glass style={[styles.group, { padding: Space.l, gap: Space.m }]}>
            <Txt kind="dim">
              Cobra is free, with no ads and no account, and it always will be. If it helps you, a tip keeps it going. Tips
              unlock nothing extra.
            </Txt>
            {TIPS.map((t) => {
              const price = tips?.products.find((p) => p.id === t.sku)?.displayPrice;
              return (
                <Pressable
                  key={t.sku}
                  accessibilityRole="button"
                  disabled={!price || !!tips?.busy}
                  onPress={() => {
                    tap();
                    tip(t.sku);
                  }}
                  style={({ pressed }) => [styles.tip, pressed && { opacity: 0.7 }]}>
                  <Txt style={{ flex: 1, fontWeight: '700' }}>{t.name}</Txt>
                  {price ? (
                    <View style={styles.price}>
                      {tips?.busy === t.sku ? (
                        <ActivityIndicator size="small" color={C.accentInk} />
                      ) : (
                        <Txt style={{ fontWeight: '800', color: C.accentInk }}>{price}</Txt>
                      )}
                    </View>
                  ) : null}
                </Pressable>
              );
            })}
            {tips && !tips.products.length ? (
              tips.loading ? (
                <Txt kind="dim" style={{ fontSize: 12 }}>
                  Getting prices from the App Store…
                </Txt>
              ) : (
                <Pressable accessibilityRole="button" hitSlop={10} onPress={() => startTips()}>
                  <Txt kind="dim" style={{ fontSize: 12 }}>
                    The App Store did not send the prices. <Txt style={styles.link}>Try again</Txt>
                  </Txt>
                </Pressable>
              )
            ) : null}
            {thanked ? (
              <View style={{ gap: Space.s }}>
                <Txt style={{ color: C.accent, fontWeight: '700' }}>Thank you! That means a lot.</Txt>
                {thanked.personal ? (
                  <>
                    <Txt kind="dim">
                      Would you like a personal thank-you email from Victor? Send a short email and he will reply to that address. This is
                      optional.
                    </Txt>
                    <Button label="Get a thank-you email" icon="envelope.fill" webIcon="mail" onPress={() => askForThanks(thanked.name)} />
                  </>
                ) : null}
              </View>
            ) : null}
            {tips?.error ? <Txt style={{ color: C.danger, fontSize: 12 }}>{tips.error}</Txt> : null}
          </Glass>
        </>
      ) : null}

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
          detail="Say what you did and what happened, so it can be fixed."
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
          reloads the voice. Documents open as scrolling text again. Your library and the downloaded voice stay.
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
        <Txt kind="dim" style={{ fontSize: 12 }}>Version {Application.nativeApplicationVersion ?? 'preview'}</Txt>
        <View style={{ flexDirection: 'row', gap: Space.xl, marginTop: Space.s }}>
          <Pressable accessibilityRole="link" hitSlop={10} onPress={() => Linking.openURL(PRIVACY_URL).catch(() => {})}>
            <Txt style={styles.link}>Privacy policy</Txt>
          </Pressable>
          <Pressable accessibilityRole="link" hitSlop={10} onPress={() => Linking.openURL(CREDITS_URL).catch(() => {})}>
            <Txt style={styles.link}>Credits and licences</Txt>
          </Pressable>
        </View>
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
  tip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.m,
    minHeight: 52,
    paddingLeft: Space.l,
    paddingRight: Space.s,
    borderRadius: Radius.m,
    backgroundColor: 'rgba(61,242,176,0.10)',
  },
  price: { backgroundColor: C.accent, borderRadius: Radius.m, paddingHorizontal: 14, minHeight: 36, minWidth: 76, alignItems: 'center', justifyContent: 'center' },
  link: { color: C.accent, fontWeight: '700', fontSize: 13 },
  group: { borderRadius: Radius.m },
  row: { flexDirection: 'row', alignItems: 'center', gap: Space.m, padding: Space.l },
  rowIcon: { width: 34, height: 34, borderRadius: 10, backgroundColor: 'rgba(61,242,176,0.12)', alignItems: 'center', justifyContent: 'center' },
  sep: { height: StyleSheet.hairlineWidth, backgroundColor: C.glassBorder, marginLeft: 62 },
});
