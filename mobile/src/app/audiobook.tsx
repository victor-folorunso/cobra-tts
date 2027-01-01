import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import * as Sharing from 'expo-sharing';
import { Alert, PermissionsAndroid, Platform, ScrollView, Share, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Backdrop } from '@/components/backdrop';
import { Glass } from '@/components/glass';
import { Button, Icon, Txt } from '@/components/ui';
import { C, MaxWidth, Space } from '@/constants/theme';
import {
  audiobookFile,
  audiobookMB,
  continueAudiobook,
  deleteAudiobook,
  pauseAudiobook,
  startAudiobook,
  timeText,
  useAudiobooks,
  useMinutesLeft,
} from '@/lib/audiobook';
import { errorText } from '@/lib/log';
import { modelById, voiceOf } from '@/lib/models';
import { estimateMinutes } from '@/lib/text';
import { usePlayer } from '@/state/player';

/** On Android, and from iOS 26 on, Cobra can finish an audiobook while other apps are open. */
const RUNS_IN_BACKGROUND = Platform.OS === 'android' || (Platform.OS === 'ios' && parseInt(String(Platform.Version), 10) >= 26);

/** React Native's own share sheet cannot send files on Android. */
const share = (file: string): Promise<unknown> =>
  Platform.OS === 'android' ? Sharing.shareAsync(file, { mimeType: 'audio/mp4', dialogTitle: 'Save or share' }) : Share.share({ url: file });

/** Android 13 and later show the progress outside Cobra only if the person agrees. The audiobook is made either way. */
async function askToShowProgress() {
  if (Platform.OS !== 'android' || Number(Platform.Version) < 33) return;
  await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS).catch(() => {});
}

export default function AudiobookScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { docs, settings, voiceReady } = usePlayer();
  const insets = useSafeAreaInsets();
  const books = useAudiobooks();
  const minutesLeft = useMinutesLeft();
  const [error, setError] = useState<string | null>(null);

  const doc = docs.find((d) => d.id === id);
  if (!doc) return <View style={styles.fill} />;

  const model = modelById(settings.modelId);
  const voice = voiceOf(model, settings.voices[model.id]);
  const book = books[doc.id];
  const other = Object.values(books).find((b) => b.state === 'making' && b.docId !== doc.id);
  const madeWith = book ? voiceOf(modelById(book.modelId), book.voiceId) : voice;
  const pct = book ? Math.floor((book.done / Math.max(1, book.total)) * 100) : 0;

  const attempt = (work: Promise<unknown>) => {
    setError(null);
    work.catch((e) => setError(errorText(e)));
  };
  const make = () => attempt(askToShowProgress().then(() => startAudiobook(doc, model.id, voice.id)));

  function confirm(title: string, message: string, action: string, go: () => void) {
    Alert.alert(title, message, [
      { text: 'Keep it', style: 'cancel' },
      { text: action, style: 'destructive', onPress: go },
    ]);
  }

  return (
    <View style={styles.fill}>
      <Backdrop />
      <ScrollView contentContainerStyle={[styles.column, { paddingBottom: insets.bottom + Space.xl }]}>
        <View style={{ gap: 4 }}>
          <Txt kind="label" style={{ color: C.accent }}>
            Audiobook
          </Txt>
          <Txt kind="hero" style={{ fontSize: 28 }} numberOfLines={3}>
            {doc.title}
          </Txt>
        </View>

        {!book ? (
          <Glass style={styles.card}>
            <Txt style={styles.strong}>Read by {voice.name}</Txt>
            <Txt kind="dim">
              {model.name} · about {timeText(estimateMinutes(doc.chars))} · {audiobookMB(doc)} MB
            </Txt>
            <Txt kind="dim">
              Cobra saves the whole document as one sound file. Play it anywhere, or send it to someone.{' '}
              {RUNS_IN_BACKGROUND
                ? Platform.OS === 'android'
                  ? 'You can use other apps while it works.'
                  : 'You can use other apps while it works, and follow it on your Lock Screen.'
                : 'Keep Cobra open while it works. If it stops, it carries on from there.'}
            </Txt>
            {voiceReady ? (
              <>
                <Button label="Make the audiobook" icon="waveform" webIcon="play" onPress={make} />
                <Button
                  label="Choose another voice"
                  variant="ghost"
                  onPress={() => {
                    router.back();
                    router.navigate('/voices');
                  }}
                />
              </>
            ) : (
              <Button label="Download a voice first" icon="arrow.down.circle.fill" webIcon="download" onPress={() => router.push('/setup')} />
            )}
            {other ? <Txt kind="dim">This pauses “{other.title}”. You can continue that one later.</Txt> : null}
          </Glass>
        ) : book.state === 'ready' ? (
          <Glass style={styles.card} tint="rgba(61,242,176,0.08)">
            <View style={styles.row}>
              <Icon name="checkmark.circle.fill" web="check" size={26} color={C.accent} />
              <Txt style={styles.strong}>Your audiobook is ready</Txt>
            </View>
            <Txt kind="dim">
              Read by {madeWith.name} · {timeText(Math.max(1, Math.round((book.seconds ?? 0) / 60)))}
            </Txt>
            <Button label="Save or share" icon="square.and.arrow.up" webIcon="copy" onPress={() => attempt(share(audiobookFile(book)))} />
            <Button
              label="Make it again with another voice"
              variant="ghost"
              onPress={() =>
                confirm('Make it again?', `The one read by ${madeWith.name} is deleted from Cobra. Copies you saved elsewhere stay.`, 'Delete and start over', () =>
                  attempt(deleteAudiobook(doc.id)),
                )
              }
            />
          </Glass>
        ) : (
          <Glass style={styles.card}>
            <Txt style={styles.strong}>{book.state === 'making' ? `Making your audiobook… ${pct}%` : `Paused at ${pct}%`}</Txt>
            <View style={styles.bar}>
              <View style={[styles.barFill, { width: `${pct}%` }]} />
            </View>
            <Txt kind="dim">
              Read by {madeWith.name}
              {book.state === 'making' ? ` · ${minutesLeft ? `about ${timeText(minutesLeft)} left` : 'working out how long it takes'}` : ''}
            </Txt>
            {book.error ? <Txt style={{ color: C.danger }}>{book.error}</Txt> : null}
            {book.state === 'making' ? (
              <>
                <Txt kind="dim">
                  {RUNS_IN_BACKGROUND
                    ? 'You can use other apps or keep reading in Cobra. Swiping Cobra away stops it.'
                    : 'Keep Cobra open. You can keep reading while it works.'}
                </Txt>
                <Button label="Pause" icon="pause.fill" webIcon="pause" variant="ghost" onPress={() => pauseAudiobook()} />
              </>
            ) : (
              <Button label="Continue" icon="play.fill" webIcon="play" onPress={() => attempt(continueAudiobook(doc.id))} />
            )}
            <Button
              label="Delete"
              variant="ghost"
              onPress={() => confirm('Delete this audiobook?', 'What Cobra made so far is lost.', 'Delete', () => attempt(deleteAudiobook(doc.id)))}
            />
          </Glass>
        )}
        {error ? <Txt style={{ color: C.danger }}>{error}</Txt> : null}
        <Button label="Close" variant="ghost" onPress={() => router.back()} />
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1, backgroundColor: C.bg },
  column: { padding: Space.xl, paddingTop: Space.xxl, gap: Space.l, width: '100%', maxWidth: MaxWidth, alignSelf: 'center' },
  card: { padding: Space.xl, gap: Space.m },
  row: { flexDirection: 'row', alignItems: 'center', gap: Space.s },
  strong: { fontWeight: '800', fontSize: 17 },
  bar: { height: 6, borderRadius: 3, backgroundColor: 'rgba(255,255,255,0.08)', overflow: 'hidden' },
  barFill: { height: 6, backgroundColor: C.accent },
});
