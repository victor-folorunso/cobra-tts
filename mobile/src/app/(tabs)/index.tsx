import { router } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Alert, Keyboard, Platform, Pressable, StyleSheet, TextInput, useWindowDimensions, View, type ScrollViewInstance } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Glass } from '@/components/glass';
import { Button, Icon, Screen, tap, Txt, useKeyboardHeight } from '@/components/ui';
import { C, Radius, Space } from '@/constants/theme';
import { useAudiobooks } from '@/lib/audiobook';
import { pickAndImport } from '@/lib/importers';
import { currentDownload, subscribeDownload, type DownloadState } from '@/lib/models';
import type { Doc } from '@/lib/library';
import { estimateMinutes } from '@/lib/text';
import { usePlayer } from '@/state/player';

/** The height of the paste box without its text: the button, the edges and some air. */
const BOX_REST = 130;

function notify(title: string, message: string) {
  if (Platform.OS === 'web') window.alert(`${title}\n\n${message}`);
  else Alert.alert(title, message);
}

export default function Library() {
  const { docs, addDoc, open, removeDoc, current, settings, voiceReady, voiceChecked } = usePlayer();
  const audiobooks = useAudiobooks();
  const [dl, setDl] = useState<DownloadState>(currentDownload());
  useEffect(() => subscribeDownload(setDl), []);
  const [pasting, setPasting] = useState(false);
  const [pasteText, setPasteText] = useState('');
  // the paste box and its button move up to stay above the keyboard
  const scroller = useRef<ScrollViewInstance>(null);
  const boxTop = useRef(0);
  const keyboard = useKeyboardHeight();
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const inputMax = keyboard ? Math.max(90, height - keyboard - insets.top - BOX_REST) : 320;
  useEffect(() => {
    if (!pasting || !keyboard) return;
    const t = setTimeout(() => scroller.current?.scrollTo({ y: Math.max(0, boxTop.current - insets.top - Space.s) }), 60);
    return () => clearTimeout(t);
  }, [pasting, keyboard, insets.top]);
  const [busy, setBusy] = useState(false);
  /** scanned pages read so far */
  const [scan, setScan] = useState<{ done: number; total: number } | null>(null);
  const stopScan = useRef(false);

  async function importFile() {
    if (busy) return;
    try {
      setBusy(true);
      stopScan.current = false;
      const res = await pickAndImport((done, total) => {
        if (!stopScan.current) setScan({ done, total });
        return !stopScan.current;
      });
      if (!res) return;
      const doc = await addDoc(res.title, res.kind, res.text, res.original);
      await open(doc, false);
      router.navigate('/listen');
    } catch (e) {
      notify('Could not open that file', e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
      setScan(null);
    }
  }

  async function savePaste() {
    const text = pasteText.trim();
    if (!text) return;
    const title = text.split(/\s+/).slice(0, 6).join(' ');
    const doc = await addDoc(title, 'pasted', text);
    Keyboard.dismiss();
    setPasteText('');
    setPasting(false);
    scroller.current?.scrollTo({ y: 0, animated: false });
    await open(doc, voiceReady);
    router.navigate('/listen');
  }

  function confirmRemove(doc: Doc) {
    const go = () => removeDoc(doc.id);
    if (Platform.OS === 'web') {
      if (window.confirm(`Remove "${doc.title}"?`)) go();
      return;
    }
    Alert.alert('Remove from library?', audiobooks[doc.id] ? `${doc.title}\n\nIts audiobook is deleted too.` : doc.title, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Remove', style: 'destructive', onPress: go },
    ]);
  }

  return (
    <Screen title="Library" subtitle="Everything you want read to you." scroller={scroller}>
      {voiceChecked && !voiceReady ? (
        <Pressable onPress={() => router.push('/setup')}>
          <Glass style={styles.voiceBanner} tint="rgba(61,242,176,0.12)">
            <Icon name="waveform" web="sparkle" size={24} color={C.accent} />
            <View style={{ flex: 1 }}>
              <Txt style={{ fontWeight: '800' }}>
                {dl && !dl.error ? `Getting Cobra's voice… ${Math.round(dl.progress * 100)}%` : "Get Cobra's voice to start listening"}
              </Txt>
              <Txt kind="dim" style={{ fontSize: 13 }}>
                {dl && !dl.error ? 'It keeps downloading while you look around.' : 'A one-time download. Then it reads offline, forever.'}
              </Txt>
            </View>
            <Icon name="chevron.right" web="chevron_right" size={16} color={C.textDim} />
          </Glass>
        </Pressable>
      ) : null}
      <Glass style={styles.hero}>
        <Txt kind="label" style={{ color: C.accent }}>
          Offline · Free · No account
        </Txt>
        <Txt kind="title" style={{ fontSize: 22 }}>
          Turn any text into listening.
        </Txt>
        <Txt kind="dim">PDFs, Word documents, books, articles and notes, read aloud on your phone.</Txt>
        <View style={styles.heroButtons}>
          <Button label={busy ? 'Opening…' : 'Open a file'} icon="doc.badge.plus" webIcon="plus" onPress={importFile} style={{ flex: 1 }} />
          <Button label="Paste" icon="doc.on.clipboard" webIcon="copy" variant="ghost" onPress={() => setPasting((p) => !p)} />
        </View>
      </Glass>

      {scan ? (
        <Glass style={{ padding: Space.l, gap: Space.m }}>
          <Txt style={{ fontWeight: '800' }}>
            Reading scanned page {Math.min(scan.done + 1, scan.total)} of {scan.total}…
          </Txt>
          <Txt kind="dim">These pages are pictures, so Cobra reads the words off them first. You only wait for this once. Keep Cobra open.</Txt>
          <View style={styles.track}>
            <View style={[styles.fill, { width: `${(scan.done / scan.total) * 100}%` }]} />
          </View>
          <Button
            label="Stop"
            icon="xmark"
            webIcon="close"
            variant="ghost"
            onPress={() => {
              stopScan.current = true;
              setScan(null);
            }}
          />
        </Glass>
      ) : null}

      {pasting ? (
        <View onLayout={(e) => (boxTop.current = e.nativeEvent.layout.y)}>
          <Glass style={{ padding: Space.l, gap: Space.m }}>
            <TextInput
              value={pasteText}
              onChangeText={setPasteText}
              placeholder="Paste or type text to listen to…"
              placeholderTextColor={C.textFaint}
              multiline
              autoFocus
              style={[styles.input, { maxHeight: inputMax, minHeight: Math.min(140, inputMax) }]}
            />
            <Button label="Save and listen" icon="play.fill" webIcon="play" onPress={savePaste} />
          </Glass>
        </View>
      ) : null}

      <Txt kind="label">Your documents</Txt>
      {docs.map((doc) => {
        const active = current?.id === doc.id;
        const book = audiobooks[doc.id];
        const pct = doc.sentences ? Math.round((doc.position / doc.sentences) * 100) : 0;
        return (
          <Pressable
            key={doc.id}
            onPress={async () => {
              tap();
              // Without a voice, open it quietly; the play button leads to the voice setup.
              await open(doc, voiceReady);
              router.navigate('/listen');
            }}
            onLongPress={() => confirmRemove(doc)}
            accessibilityRole="button"
            accessibilityActions={[{ name: 'delete', label: 'Remove from library' }]}
            onAccessibilityAction={() => confirmRemove(doc)}>
            {({ pressed }) => (
              <Glass style={[styles.card, pressed && { transform: [{ scale: 0.985 }] }]} tint={active ? 'rgba(61,242,176,0.10)' : undefined}>
                <View style={[styles.badge, active && { backgroundColor: C.accent }]}>
                  <Txt style={{ fontWeight: '900', color: active ? C.accentInk : C.accent }}>
                    {doc.title.slice(0, 1).toUpperCase()}
                  </Txt>
                </View>
                <View style={{ flex: 1, gap: 2 }}>
                  <Txt numberOfLines={1} style={{ fontWeight: '700' }}>
                    {doc.title}
                  </Txt>
                  <Txt kind="dim" style={{ fontSize: 12 }}>
                    {kindLabel(doc.kind)} · {estimateMinutes(doc.chars, settings.rate)} min{pct > 0 ? ` · ${pct}% read` : ''}
                    {book ? ` · ${book.state === 'ready' ? 'audiobook ready' : `audiobook ${Math.floor((book.done / Math.max(1, book.total)) * 100)}%`}` : ''}
                  </Txt>
                </View>
                <Icon name={active ? 'waveform' : 'play.circle.fill'} web="play" size={26} color={C.accent} />
              </Glass>
            )}
          </Pressable>
        );
      })}
      <Txt kind="dim" style={{ textAlign: 'center', fontSize: 12 }}>
        Long-press a document to remove it.
      </Txt>
    </Screen>
  );
}

function kindLabel(kind: Doc['kind']) {
  return {
    text: 'Text',
    markdown: 'Markdown',
    html: 'Web page',
    epub: 'EPUB book',
    pdf: 'PDF',
    docx: 'Word document',
    odt: 'OpenDocument',
    rtf: 'Rich text',
    pptx: 'Slides',
    pasted: 'Pasted',
    sample: 'Guide',
  }[kind];
}

const styles = StyleSheet.create({
  voiceBanner: { flexDirection: 'row', alignItems: 'center', gap: Space.m, padding: Space.l },
  hero: { padding: Space.xl, gap: Space.s },
  track: { height: 6, borderRadius: 3, backgroundColor: 'rgba(255,255,255,0.10)', overflow: 'hidden' },
  fill: { height: 6, borderRadius: 3, backgroundColor: C.accent },
  heroButtons: { flexDirection: 'row', gap: Space.s, marginTop: Space.m },
  input: { color: C.text, fontSize: 16, textAlignVertical: 'top' },
  card: { flexDirection: 'row', alignItems: 'center', gap: Space.m, padding: Space.m, borderRadius: Radius.m },
  badge: { width: 44, height: 44, borderRadius: 13, backgroundColor: 'rgba(61,242,176,0.12)', alignItems: 'center', justifyContent: 'center' },
});
