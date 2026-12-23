import * as FS from 'expo-file-system/legacy';
import { router } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Backdrop } from '@/components/backdrop';
import { Glass } from '@/components/glass';
import { Button, Icon, tap, Txt } from '@/components/ui';
import { C, MaxWidth, Space } from '@/constants/theme';
import {
  currentDownload,
  isDownloaded,
  MODEL,
  startDownload,
  subscribeDownload,
  totalBytes,
  type DownloadState,
  type VoiceModel,
} from '@/lib/models';
import { createNeuralEngine } from '@/lib/neural';
import { usePlayer } from '@/state/player';

import { neuralAvailable } from '../../modules/cobra-voice';

const WELCOME =
  "Hi, I'm Cobra. From now on I'll read your books, articles and notes to you, right here on your phone, even with no internet.";

type Phase = 'choose' | 'downloading' | 'preparing' | 'ready';

export default function Setup() {
  const { refreshVoice } = usePlayer();
  const supported = neuralAvailable();
  const model: VoiceModel = MODEL;
  const [dl, setDl] = useState<DownloadState>(currentDownload());
  const [phase, setPhase] = useState<Phase>(currentDownload() ? 'downloading' : 'choose');
  const [freeGB, setFreeGB] = useState<number | null>(null);
  const [speakError, setSpeakError] = useState<string | null>(null);
  const engine = useRef<ReturnType<typeof createNeuralEngine> | null>(null);

  useEffect(() => subscribeDownload(setDl), []);
  useEffect(() => {
    FS.getFreeDiskStorageAsync()
      .then((b) => setFreeGB(b / 1e9))
      .catch(() => {});
  }, []);

  const sizeGB = totalBytes(model) / 1e9;
  const lowSpace = freeGB !== null && freeGB < sizeGB + 0.5;

  async function begin() {
    tap();
    setPhase('downloading');
    const ok = (await isDownloaded(model)) || (await startDownload(model));
    if (!ok) {
      setPhase(currentDownload()?.error ? 'downloading' : 'choose');
      return;
    }
    await refreshVoice();
    introduce(model);
  }

  function introduce(m: VoiceModel) {
    setPhase('preparing');
    setSpeakError(null);
    engine.current?.stop();
    engine.current = createNeuralEngine();
    engine.current.speak(WELCOME, {
      rate: 1,
      onDone: () => setPhase('ready'),
      onError: (e) => {
        setSpeakError(e instanceof Error ? e.message : String(e));
        setPhase('ready');
      },
    });
    // the first sentence takes a while: the voice is loading into memory
    setTimeout(() => setPhase((p) => (p === 'preparing' ? 'ready' : p)), 45_000);
  }

  function finish() {
    tap();
    engine.current?.stop();
    router.back();
  }

  const pct = dl && dl.modelId === model.id ? Math.round(dl.progress * 100) : 0;

  return (
    <View style={{ flex: 1, backgroundColor: C.bg }}>
      <Backdrop />
      <SafeAreaView style={{ flex: 1 }}>
        <ScrollView contentContainerStyle={styles.col}>
          <View style={styles.badge}>
            <Icon name="waveform" web="waveform" size={40} color={C.accent} />
          </View>
          <Txt kind="hero" style={{ textAlign: 'center' }}>
            Meet Cobra
          </Txt>
          <Txt kind="dim" style={{ textAlign: 'center', fontSize: 17 }}>
            Cobra reads to you in its own natural voice. The voice lives on your phone, so it works offline and
            nothing you read ever leaves your device.
          </Txt>

          {!supported ? (
            <Glass style={styles.card}>
              <Txt style={{ fontWeight: '700' }}>{"Cobra's voice runs in the iPhone app."}</Txt>
              <Txt kind="dim">Open Cobra on an iPhone to download the voice and start listening.</Txt>
            </Glass>
          ) : phase === 'choose' ? (
            <>
              <Glass style={styles.card} tint="rgba(61,242,176,0.08)">
                <Txt kind="label">One quick download</Txt>
                <Txt style={{ fontSize: 17, fontWeight: '800' }}>
                  {model.name} · {sizeGB.toFixed(1)} GB
                </Txt>
                <Txt kind="dim">
                  You download the voice once. After that Cobra reads anything, anywhere, with no internet and no
                  limits. Wi‑Fi recommended.
                </Txt>
                {lowSpace ? (
                  <Txt style={{ color: C.danger }}>
                    Your phone has {freeGB!.toFixed(1)} GB free. Free up some space first so the voice fits.
                  </Txt>
                ) : null}
              </Glass>
              <Button label={`Download Cobra's voice`} icon="arrow.down.circle.fill" webIcon="download" onPress={begin} />
            </>
          ) : phase === 'downloading' ? (
            <Glass style={styles.card}>
              {dl?.error ? (
                <Pressable onPress={begin}>
                  <Txt style={{ color: C.danger }}>{dl.error}</Txt>
                </Pressable>
              ) : (
                <>
                  <Txt style={{ fontWeight: '800', fontSize: 17 }}>Downloading {model.name}… {pct}%</Txt>
                  <View style={styles.bar}>
                    <View style={[styles.barFill, { width: `${pct}%` }]} />
                  </View>
                  <Txt kind="dim" style={{ fontSize: 13 }}>
                    This takes a few minutes on Wi‑Fi. You can use your phone meanwhile; the download keeps going.
                  </Txt>
                </>
              )}
            </Glass>
          ) : phase === 'preparing' ? (
            <Glass style={styles.card}>
              <Txt style={{ fontWeight: '800', fontSize: 17 }}>{"Cobra's voice is warming up…"}</Txt>
              <Txt kind="dim">The first sentence takes a few seconds while the voice loads.</Txt>
            </Glass>
          ) : (
            <>
              <Glass style={styles.card} tint="rgba(61,242,176,0.08)">
                <Txt style={{ fontWeight: '800', fontSize: 17 }}>{"Cobra's voice is ready."}</Txt>
                {speakError ? (
                  <Txt style={{ color: C.danger }}>{speakError}</Txt>
                ) : (
                  <Txt kind="dim">Open anything from the Library and Cobra reads it in this voice.</Txt>
                )}
              </Glass>
              <Button label="Start listening" icon="play.fill" webIcon="play" onPress={finish} />
              <Pressable onPress={() => introduce(model)} hitSlop={10}>
                <Txt kind="dim" style={{ textAlign: 'center' }}>
                  Hear it again
                </Txt>
              </Pressable>
            </>
          )}

          {phase === 'choose' || phase === 'downloading' || !supported ? (
            <Pressable onPress={finish} hitSlop={12} style={{ marginTop: Space.m }}>
              <Txt kind="dim" style={{ textAlign: 'center' }}>
                {phase === 'downloading' ? 'Keep downloading and look around' : 'Not now'}
              </Txt>
            </Pressable>
          ) : null}
        </ScrollView>
      </SafeAreaView>
    </View>
  );
}

const styles = StyleSheet.create({
  col: {
    padding: Space.xl,
    paddingTop: 64,
    gap: Space.l,
    width: '100%',
    maxWidth: MaxWidth,
    alignSelf: 'center',
  },
  badge: {
    alignSelf: 'center',
    width: 88,
    height: 88,
    borderRadius: 44,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(61,242,176,0.10)',
    borderWidth: 1,
    borderColor: 'rgba(61,242,176,0.35)',
  },
  card: { padding: Space.xl, gap: Space.s },
  bar: { height: 6, borderRadius: 3, backgroundColor: 'rgba(255,255,255,0.08)', overflow: 'hidden' },
  barFill: { height: 6, backgroundColor: C.accent },
});
