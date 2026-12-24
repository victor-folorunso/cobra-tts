import * as Clipboard from 'expo-clipboard';
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { Alert, Platform, Pressable, StyleSheet, View } from 'react-native';

import { Glass } from '@/components/glass';
import { Button, Icon, Screen, tap, Txt } from '@/components/ui';
import { C, Radius, Space } from '@/constants/theme';
import {
  cancelDownload,
  currentDownload,
  deleteModel,
  isDownloaded,
  modelById,
  MODELS,
  sizeText,
  startDownload,
  subscribeDownload,
  voiceOf,
  type DownloadState,
  type Voice,
  type VoiceGroup,
  type VoiceModel,
} from '@/lib/models';
import { clearLog, readLog } from '@/lib/log';
import { cobraVoice, type SpeedResult } from '@/lib/neural';
import { usePlayer } from '@/state/player';

import { CobraVoice, neuralAvailable, type LoadReport, type SpeakRecord } from '../../../modules/cobra-voice';

const testLine = (v: Voice) =>
  v.group === 'Characters'
    ? `${v.name}, at your service. Shall I read to you?`
    : `Hi, I'm ${v.name}. I can read your books, articles and notes out loud, even with no internet.`;

const GROUPS: { name: VoiceGroup; mark: string }[] = [
  { name: 'United States', mark: '🇺🇸' },
  { name: 'United Kingdom', mark: '🇬🇧' },
  { name: 'Characters', mark: '🎭' },
];

export default function Voices() {
  const { settings, refreshVoice, voiceReady, playing, pause, chooseVoice } = usePlayer();
  const supported = neuralAvailable();
  const model = modelById(settings.modelId);
  const voice = voiceOf(model, settings.voices[model.id]);
  const [downloaded, setDownloaded] = useState<Record<string, boolean>>({});
  const [dl, setDl] = useState<DownloadState>(currentDownload());
  /** voice being tried out */
  const [trying, setTrying] = useState<string | null>(null);
  const [testError, setTestError] = useState<string | null>(null);
  const [speed, setSpeed] = useState<SpeedResult | null>(null);
  const [speedProgress, setSpeedProgress] = useState<number | null>(null);
  const [report, setReport] = useState<LoadReport | null>(() => (supported ? CobraVoice!.lastLoadReport() : null));
  const [crash, setCrash] = useState<SpeakRecord | null>(() => (supported ? CobraVoice!.lastSpeakCrash() : null));
  const [logNote, setLogNote] = useState<string | null>(null);
  const [logLines, setLogLines] = useState(() => countLines(readLog()));

  useEffect(() => subscribeDownload(setDl), []);
  useEffect(() => {
    if (!supported) return;
    refreshDownloaded();
    const t = setInterval(() => {
      setReport(CobraVoice!.lastLoadReport());
      setLogLines(countLines(readLog()));
    }, 2000);
    return () => clearInterval(t);
  }, [supported]);

  async function refreshDownloaded() {
    const found = await Promise.all(MODELS.map(async (m) => [m.id, await isDownloaded(m)] as const));
    setDownloaded(Object.fromEntries(found));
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
      if (playing) pause();
      cobraVoice.stop();
      await CobraVoice?.unload();
      await deleteModel(m);
      await refreshDownloaded();
      await refreshVoice();
    };
    const warn = MODELS.some((x) => x !== m && downloaded[x.id])
      ? 'You can download it again any time.'
      : 'Cobra cannot read until you download a voice again.';
    if (Platform.OS === 'web') return go();
    Alert.alert(`Delete ${m.name}?`, warn, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: go },
    ]);
  }

  function select(m: VoiceModel) {
    if (m.id === model.id) return;
    tap();
    setSpeed(null);
    chooseVoice(m.id);
  }

  /** Picks a voice and lets it introduce itself. */
  function tryVoice(v: Voice) {
    tap();
    setTestError(null);
    if (playing) pause();
    chooseVoice(model.id, v.id);
    setTrying(v.id);
    const done = () => setTrying((t) => (t === v.id ? null : t));
    cobraVoice.speak(testLine(v), {
      rate: settings.rate,
      onDone: done,
      onError: (e) => {
        done();
        setTestError(e instanceof Error ? e.message : String(e));
      },
    });
  }

  async function runSpeedTest() {
    tap();
    setTestError(null);
    if (playing) pause();
    setTrying(null);
    setSpeed(null);
    setSpeedProgress(0);
    try {
      await cobraVoice.speedTest((p, soFar) => {
        setSpeedProgress(p);
        setSpeed(soFar);
      });
    } catch (e) {
      setTestError(e instanceof Error ? e.message : String(e));
    } finally {
      setSpeedProgress(null);
    }
  }

  if (!supported) {
    return (
      <Screen title="Voices" subtitle="Pick who reads to you.">
        <Glass style={styles.card}>
          <Txt style={{ fontWeight: '700' }}>{"Cobra's voices run in the iPhone app."}</Txt>
          <Txt kind="dim">Open Cobra on an iPhone to download a voice and listen.</Txt>
        </Glass>
      </Screen>
    );
  }

  return (
    <Screen title="Voices" subtitle="Pick who reads to you.">
      <Txt kind="label">Voice model</Txt>
      {!voiceReady && !dl ? (
        <Button label="Set up a voice" icon="arrow.down.circle.fill" webIcon="download" onPress={() => router.push('/setup')} />
      ) : null}

      {MODELS.map((m) => {
        const isDown = downloaded[m.id];
        const mine = dl && dl.modelId === m.id ? dl : null;
        const selected = voiceReady && isDown && m.id === model.id;
        return (
          <Pressable key={m.id} onPress={() => select(m)} onLongPress={() => confirmDelete(m)} disabled={!isDown}>
            <Glass style={styles.model} tint={selected ? 'rgba(61,242,176,0.10)' : undefined}>
              <View style={{ flex: 1, gap: 2 }}>
                <Txt style={{ fontWeight: '800', fontSize: 17 }}>{m.name}</Txt>
                <Txt kind="dim" style={{ fontSize: 12 }}>
                  {m.tagline}
                </Txt>
                {isDown ? (
                  <Txt kind="dim" style={{ fontSize: 11 }}>
                    {selected ? 'Reading with this one' : 'Tap to use it'} · {m.voices.length} voices · hold to delete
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
                selected ? <Icon name="checkmark.circle.fill" web="check" size={26} color={C.accent} /> : null
              ) : (
                <Button
                  label={mine?.error ? 'Retry' : `Get · ${sizeText(m)}`}
                  variant="ghost"
                  onPress={() => (dl && !dl.error && dl.modelId !== m.id ? undefined : get(m))}
                />
              )}
            </Glass>
          </Pressable>
        );
      })}

      {voiceReady
        ? GROUPS.map(({ name, mark }) => {
            const list = model.voices.filter((v) => v.group === name);
            if (!list.length) return null;
            const genders = name === 'Characters' ? [undefined] : (['Female', 'Male'] as const);
            return (
              <Glass key={name} style={styles.card}>
                <Txt style={{ fontWeight: '800', fontSize: 17 }}>
                  {mark} {name}
                </Txt>
                {genders.map((gender) => (
                  <View key={gender ?? 'all'} style={{ gap: Space.s }}>
                    {gender ? <Txt kind="label">{gender}</Txt> : null}
                    <View style={styles.chips}>
                      {list
                        .filter((v) => v.gender === gender)
                        .map((v) => (
                          <Pressable
                            key={v.id}
                            onPress={() => tryVoice(v)}
                            accessibilityRole="button"
                            accessibilityState={{ selected: v.id === voice.id, busy: v.id === trying }}
                            style={[styles.chip, v.id === voice.id && styles.chipOn]}>
                            <Txt style={{ fontWeight: '700', color: v.id === voice.id ? C.accent : C.text }}>
                              {v.name}
                              {v.id === trying ? ' …' : ''}
                            </Txt>
                          </Pressable>
                        ))}
                    </View>
                  </View>
                ))}
              </Glass>
            );
          })
        : null}
      {testError ? <Txt style={{ color: C.danger, textAlign: 'center' }}>{testError}</Txt> : null}

      {crash ? (
        <Glass style={styles.card} tint="rgba(255,107,107,0.10)">
          <Txt style={{ color: C.danger, fontWeight: '700' }}>Last time, iOS closed Cobra while it was speaking.</Txt>
          <Txt kind="mono" style={{ fontSize: 12 }}>
            {crash.voice ? `${crash.model} · ${crash.voice} · ` : ''}
            {crash.chars} characters · {crash.background ? 'minimized' : 'in front'} · free {crash.availableMB} MB
          </Txt>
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
            {report.model ? `${report.model} · ` : ''}free then {report.availableMB} MB
          </Txt>
        </Glass>
      ) : null}

      {voiceReady ? (
        <Glass style={styles.card}>
          <Txt style={{ fontWeight: '700' }}>Speed test</Txt>
          <Txt kind="dim" style={{ fontSize: 12 }}>
            Makes speech for one minute without playing it. Minimize Cobra halfway through to measure that too.
          </Txt>
          {speed ? (
            <Txt kind="mono" style={{ fontSize: 12 }}>
              In front {times(speed.front)} · minimized {times(speed.minimized)} · phone {speed.heat}
            </Txt>
          ) : null}
          <Button
            label={speedProgress === null ? `Test ${model.name}` : `Testing… ${Math.round(speedProgress * 100)}%`}
            variant="ghost"
            onPress={() => (speedProgress === null ? runSpeedTest() : cobraVoice.stop())}
          />
        </Glass>
      ) : null}

      <Glass style={styles.card}>
        <Txt style={{ fontWeight: '700' }}>Diagnostic log</Txt>
        <Txt kind="dim" style={{ fontSize: 12 }}>
          What Cobra did, step by step: loading, each sentence, memory, errors. Copy it and paste it into your message when
          something goes wrong. It includes the first words of each sentence, so clear it first if that is private. {logLines} lines.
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

function times(speed: number | null) {
  return speed === null ? 'not measured' : `${speed.toFixed(1)}× playback`;
}

function countLines(text: string) {
  return text ? text.split('\n').filter((l) => l.trim()).length : 0;
}

const styles = StyleSheet.create({
  card: { padding: Space.xl, gap: Space.s },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: Space.s },
  chip: {
    paddingHorizontal: 14,
    minHeight: 44,
    justifyContent: 'center',
    borderRadius: 22,
    backgroundColor: 'rgba(255,255,255,0.06)',
    borderWidth: 1,
    borderColor: 'transparent',
  },
  chipOn: { borderColor: C.accent, backgroundColor: 'rgba(61,242,176,0.10)' },
  model: { flexDirection: 'row', alignItems: 'center', gap: Space.m, padding: Space.l, borderRadius: Radius.m },
  side: { alignItems: 'center', minWidth: 56 },
  bar: { height: 4, borderRadius: 2, backgroundColor: 'rgba(255,255,255,0.08)', marginTop: 8, overflow: 'hidden' },
  barFill: { height: 4, backgroundColor: C.accent },
});
