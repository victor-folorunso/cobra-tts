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
import { cobraVoice } from '@/lib/neural';
import { usePlayer } from '@/state/player';

import { CobraVoice, neuralAvailable } from '../../../modules/cobra-voice';

function testLine({ name, group }: Voice) {
  switch (group) {
    case 'Characters':
      return `${name}, at your service. Shall I read to you?`;
    case 'Spanish':
      return `Hola, soy ${name}. Puedo leer tus libros, artículos y notas en voz alta, incluso sin internet.`;
    case 'French':
      return `Bonjour, je suis ${name}. Je peux lire vos livres, vos articles et vos notes à voix haute, même sans internet.`;
    case 'Italian':
      return `Ciao, sono ${name}. Posso leggere i tuoi libri, articoli e appunti ad alta voce, anche senza internet.`;
    case 'Portuguese (Brazil)':
      return `Olá, eu sou ${name}. Posso ler seus livros, artigos e notas em voz alta, mesmo sem internet.`;
    default:
      return `Hi, I'm ${name}. I can read your books, articles and notes out loud, even with no internet.`;
  }
}

const GROUPS: { name: VoiceGroup; mark: string }[] = [
  { name: 'United States', mark: '🇺🇸' },
  { name: 'United Kingdom', mark: '🇬🇧' },
  { name: 'Characters', mark: '🎭' },
  { name: 'Spanish', mark: '🇪🇸' },
  { name: 'French', mark: '🇫🇷' },
  { name: 'Italian', mark: '🇮🇹' },
  { name: 'Portuguese (Brazil)', mark: '🇧🇷' },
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

  useEffect(() => subscribeDownload(setDl), []);
  useEffect(() => {
    if (supported) refreshDownloaded();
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
    cobraVoice.speak({ text: testLine(v), after: 0 }, {
      rate: settings.rate,
      onDone: done,
      onError: (e) => {
        done();
        setTestError(e instanceof Error ? e.message : String(e));
      },
    });
  }

  if (!supported) {
    return (
      <Screen title="Voices" subtitle="Pick who reads to you.">
        <Glass style={styles.card}>
          <Txt style={{ fontWeight: '700' }}>{"Cobra's voices run in the phone app."}</Txt>
          <Txt kind="dim">Open Cobra on your phone to download a voice and listen.</Txt>
        </Glass>
      </Screen>
    );
  }

  return (
    <Screen title="Voices" subtitle="Pick who reads to you.">
      <Txt kind="label">Voice set</Txt>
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
            const genders = name === 'Characters' ? [undefined] : (['Female', 'Male'] as const).filter((g) => list.some((v) => v.gender === g));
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
    </Screen>
  );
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
