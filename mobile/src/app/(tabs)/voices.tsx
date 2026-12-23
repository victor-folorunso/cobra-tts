import * as Clipboard from 'expo-clipboard';
import { router } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Alert, Platform, Pressable, StyleSheet, View } from 'react-native';

import { Glass } from '@/components/glass';
import { Button, Icon, Screen, tap, Txt } from '@/components/ui';
import { C, Radius, Space } from '@/constants/theme';
import {
  cancelDownload,
  currentDownload,
  deleteModel,
  isDownloaded,
  MODEL,
  startDownload,
  subscribeDownload,
  totalBytes,
  type DownloadState,
  type VoiceModel,
} from '@/lib/models';
import { clearLog, readLog } from '@/lib/log';
import { createNeuralEngine, voiceStats } from '@/lib/neural';
import { usePlayer } from '@/state/player';

import { CobraVoice, neuralAvailable, type LoadReport, type SpeakCrash, type SpeakStats } from '../../../modules/cobra-voice';

const TEST_LINE = "Hi, I'm Cobra. I read your books, articles and notes out loud, right here on your phone, even with no internet.";

export default function Voices() {
  const { settings, refreshVoice, voiceReady } = usePlayer();
  const supported = neuralAvailable();
  const memMB = supported ? CobraVoice!.deviceMemoryMB() : 0;
  const [downloaded, setDownloaded] = useState<Record<string, boolean>>({});
  const [dl, setDl] = useState<DownloadState>(currentDownload());
  const [testing, setTesting] = useState(false);
  const [testError, setTestError] = useState<string | null>(null);
  const [speed, setSpeed] = useState<number | null>(null);
  const [report, setReport] = useState<LoadReport | null>(() => (supported ? CobraVoice!.lastLoadReport() : null));
  const [crash, setCrash] = useState<SpeakCrash | null>(() => (supported ? CobraVoice!.lastSpeakCrash() : null));
  const [freeMB, setFreeMB] = useState(() => (supported ? CobraVoice!.availableMemoryMB() : 0));
  const [lastSpeak, setLastSpeak] = useState<SpeakStats | null>(() => (supported ? CobraVoice!.lastSpeakStats() : null));
  const [logNote, setLogNote] = useState<string | null>(null);
  const [logLines, setLogLines] = useState(() => countLines(readLog()));

  useEffect(() => subscribeDownload(setDl), []);
  useEffect(() => {
    if (!supported) return;
    refreshDownloaded();
    const l = (s: { audioMs: number; computeMs: number }) => setSpeed(s.audioMs / s.computeMs);
    voiceStats.listeners.add(l);
    const t = setInterval(() => {
      setFreeMB(CobraVoice!.availableMemoryMB());
      setReport(CobraVoice!.lastLoadReport());
      setLastSpeak(CobraVoice!.lastSpeakStats());
      setLogLines(countLines(readLog()));
    }, 2000);
    return () => {
      voiceStats.listeners.delete(l);
      clearInterval(t);
    };
  }, [supported]);

  async function refreshDownloaded() {
    setDownloaded({ [MODEL.id]: await isDownloaded(MODEL) });
  }

  async function get(m: VoiceModel) {
    tap();
    const ok = await startDownload(m);
    await refreshDownloaded();
    if (ok) await refreshVoice();
  }

  async function copyLog() {
    tap();
    const text = readLog();
    if (!text.trim()) {
      setLogNote('The log is empty.');
      return;
    }
    // the newest part is what matters; very long logs are cut from the top
    const max = 60_000;
    await Clipboard.setStringAsync(text.length > max ? `…(older lines left out)\n${text.slice(-max)}` : text);
    setLogNote('Copied. Paste it into your message.');
  }

  function confirmClearLog() {
    const go = () => {
      clearLog();
      setLogLines(0);
      setLogNote('Log cleared.');
    };
    if (Platform.OS === 'web') return go();
    Alert.alert('Clear the log?', 'Copy it first if you still need to send it.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Clear', style: 'destructive', onPress: go },
    ]);
  }

  function confirmDelete(m: VoiceModel) {
    const go = async () => {
      await CobraVoice?.unload();
      await deleteModel(m);
      await refreshDownloaded();
      await refreshVoice();
    };
    const warn = 'Cobra cannot read until you download the voice again.';
    if (Platform.OS === 'web') return go();
    Alert.alert(`Delete ${m.name}?`, warn, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: go },
    ]);
  }

  const testEngine = useRef<ReturnType<typeof createNeuralEngine> | null>(null);
  function testVoice() {
    tap();
    setTesting(true);
    setTestError(null);
    testEngine.current?.stop();
    testEngine.current = createNeuralEngine();
    testEngine.current.speak(TEST_LINE, {
      rate: settings.rate,
      onDone: () => setTesting(false),
      onError: (e) => {
        setTesting(false);
        setTestError(e instanceof Error ? e.message : String(e));
      },
    });
  }

  if (!supported) {
    return (
      <Screen title="Voices" subtitle="Cobra's own voice, on your phone.">
        <Glass style={styles.card}>
          <Txt style={{ fontWeight: '700' }}>{"Cobra's voice runs in the iPhone app."}</Txt>
          <Txt kind="dim">Open Cobra on an iPhone to download the voice and listen.</Txt>
        </Glass>
      </Screen>
    );
  }

  return (
    <Screen title="Voices" subtitle="Cobra's own voice, on your phone.">
      <Glass style={styles.card} tint="rgba(61,242,176,0.08)">
        <View style={styles.head}>
          <Icon name="sparkles" web="sparkle" size={22} color={C.accent} />
          <Txt kind="title">Cobra Neural</Txt>
        </View>
        <Txt kind="dim">
          Built on a language model and running entirely on your phone. It understands what it reads, so questions,
          pauses and messy punctuation sound human. Works offline once downloaded.
        </Txt>
        <Txt kind="mono">
          This phone: {(memMB / 1024).toFixed(1)} GB · Cobra may use {(freeMB / 1024).toFixed(2)} GB more right now
        </Txt>
        {lastSpeak ? (
          <Txt kind="mono" style={{ fontSize: 12 }}>
            Last sentence: {lastSpeak.frames} frames in {(lastSpeak.computeMs / 1000).toFixed(1)} s · lowest free {lastSpeak.lowestMB} MB · voice peak{' '}
            {lastSpeak.mlxPeakMB} MB{lastSpeak.stoppedAt ? ` · stopped while ${lastSpeak.stoppedAt}` : ''}
            {lastSpeak.decoderError ? ` · decoder error, used the backup decoder` : ''}
            {lastSpeak.error ? ` · error: ${lastSpeak.error}` : ''}
          </Txt>
        ) : null}
      </Glass>

      {!voiceReady && !dl ? (
        <Button label="Set up Cobra's voice" icon="arrow.down.circle.fill" webIcon="download" onPress={() => router.push('/setup')} />
      ) : null}

      {[MODEL].map((m) => {
        const isDown = downloaded[m.id];
        const mine = dl && dl.modelId === m.id ? dl : null;
        const selected = voiceReady && isDown;
        const mayNotFit = memMB > 0 && memMB < m.minMemoryMB;
        return (
          <Pressable key={m.id} onLongPress={() => isDown && confirmDelete(m)} disabled={!isDown}>
            <Glass style={styles.model} tint={selected ? 'rgba(61,242,176,0.10)' : undefined}>
              <View style={{ flex: 1, gap: 2 }}>
                <Txt style={{ fontWeight: '800', fontSize: 17 }}>{m.name}</Txt>
                <Txt kind="dim" style={{ fontSize: 12 }}>
                  {m.tagline}
                </Txt>
                {mayNotFit && !isDown ? (
                  <Txt style={{ color: C.textDim, fontSize: 12 }}>Larger than this phone is made for. You can still try it.</Txt>
                ) : null}
                {isDown ? (
                  <Txt kind="dim" style={{ fontSize: 11 }}>
                    Downloaded · hold to delete
                  </Txt>
                ) : null}
                {mine?.error ? (
                  <Txt style={{ color: C.danger, fontSize: 12 }}>{mine.error}</Txt>
                ) : mine ? (
                  <View style={styles.bar}>
                    <View style={[styles.barFill, { width: `${Math.round(mine.progress * 100)}%` }]} />
                  </View>
                ) : null}
              </View>
              {mine && !mine.error ? (
                <Pressable onPress={() => cancelDownload()} style={styles.side}>
                  <Txt style={{ color: C.accent, fontWeight: '800' }}>{Math.round(mine.progress * 100)}%</Txt>
                  <Txt kind="dim" style={{ fontSize: 11 }}>
                    Cancel
                  </Txt>
                </Pressable>
              ) : isDown ? (
                <Icon name="checkmark.circle.fill" web="check" size={26} color={C.accent} />
              ) : (
                <Button
                  label={mine?.error ? 'Retry' : `Get · ${(totalBytes(m) / 1e9).toFixed(1)} GB`}
                  variant="ghost"
                  onPress={() => (dl && !dl.error && dl.modelId !== m.id ? undefined : get(m))}
                />
              )}
            </Glass>
          </Pressable>
        );
      })}

      {crash ? (
        <Glass style={styles.card} tint="rgba(255,107,107,0.10)">
          <Txt style={{ color: C.danger, fontWeight: '700' }}>Last time, iOS closed Cobra while it was speaking.</Txt>
          <Txt kind="mono" style={{ fontSize: 12 }}>
            {crash.chars} characters · limit {crash.frameLimit} · free {crash.availableMB} MB
          </Txt>
          {crash.stage ? (
            <Txt kind="mono" style={{ fontSize: 12 }}>
              {crash.stage}
              {crash.stage === 'decoding' ? ` frame ${crash.frame} of ${crash.of}` : crash.stage === 'generating' ? ` frame ${crash.frame}` : ''} ·{' '}
              {((crash.elapsedMs ?? 0) / 1000).toFixed(1)} s in · free then {crash.availableMB} MB (lowest {crash.lowestMB}, at start {crash.startMB}) · voice{' '}
              {crash.mlxActiveMB} MB (peak {crash.mlxPeakMB})
            </Txt>
          ) : null}
          <Txt kind="dim" style={{ fontSize: 12 }}>
            {`“${crash.start}”`}
          </Txt>
          <Button
            label="Dismiss"
            variant="ghost"
            onPress={() => {
              CobraVoice!.clearSpeakCrash();
              setCrash(null);
            }}
          />
        </Glass>
      ) : null}

      {report && report.stage !== 'ready' ? (
        <Glass style={styles.card} tint="rgba(255,107,107,0.10)">
          <Txt style={{ color: C.danger, fontWeight: '700' }}>
            {report.stage === 'loading' ? 'Last time, iOS closed Cobra while the voice was loading.' : 'The voice failed to load last time.'}
          </Txt>
          <Txt kind="mono" style={{ fontSize: 12 }}>
            free then {report.availableMB} MB · voice used {report.mlxActiveMB} MB (peak {report.mlxPeakMB} MB)
          </Txt>
        </Glass>
      ) : null}

      {voiceReady ? (
        <>
          <Button label={testing ? 'Preparing the voice…' : 'Hear this voice'} icon="play.fill" webIcon="play" onPress={testVoice} />
          {testError ? <Txt style={{ color: C.danger, textAlign: 'center' }}>{testError}</Txt> : null}
          {speed ? (
            <Txt kind="dim" style={{ textAlign: 'center', fontSize: 12 }}>
              This phone makes speech at {speed.toFixed(2)}× real time{speed < 1 ? ' — Cobra prepares sentences ahead to keep up.' : '.'}
            </Txt>
          ) : null}
        </>
      ) : null}

      <Glass style={styles.card}>
        <Txt style={{ fontWeight: '700' }}>Diagnostic log</Txt>
        <Txt kind="dim" style={{ fontSize: 12 }}>
          What Cobra did, step by step: loading, each sentence, memory, errors. Copy it and paste it into your message when
          something goes wrong. {logLines} lines.
        </Txt>
        <View style={{ flexDirection: 'row', gap: Space.s }}>
          <Button label="Copy log" icon="doc.on.doc" webIcon="copy" onPress={copyLog} />
          <Button label="Clear" variant="ghost" onPress={confirmClearLog} />
        </View>
        {logNote ? (
          <Txt kind="dim" style={{ fontSize: 12 }}>
            {logNote}
          </Txt>
        ) : null}
      </Glass>
    </Screen>
  );
}

function countLines(text: string) {
  return text ? text.split('\n').filter((l) => l.trim()).length : 0;
}

const styles = StyleSheet.create({
  card: { padding: Space.xl, gap: Space.s },
  head: { flexDirection: 'row', alignItems: 'center', gap: Space.s },
  model: { flexDirection: 'row', alignItems: 'center', gap: Space.m, padding: Space.l, borderRadius: Radius.m },
  side: { alignItems: 'center', minWidth: 56 },
  bar: { height: 4, borderRadius: 2, backgroundColor: 'rgba(255,255,255,0.08)', marginTop: 8, overflow: 'hidden' },
  barFill: { height: 4, backgroundColor: C.accent },
});
