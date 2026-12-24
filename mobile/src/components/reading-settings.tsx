import { Pressable, StyleSheet, Switch, Text, View } from 'react-native';

import { pagesAvailable } from '@/components/book-pages';
import { Glass } from '@/components/glass';
import { Icon, tap, Txt } from '@/components/ui';
import { C, Font, Radius, Space } from '@/constants/theme';
import { HIGHLIGHT_COLORS, highlightColor, type HighlightStyle } from '@/lib/highlight';
import { usePlayer } from '@/state/player';

const STYLES: { id: HighlightStyle; label: string }[] = [
  { id: 'off', label: 'Off' },
  { id: 'marker', label: 'Highlight' },
  { id: 'text', label: 'Coloured text' },
];

/** Settings > Reading: how the page looks and what shows on it. */
export function ReadingSettings() {
  const { settings, changeSettings } = usePlayer();
  const { bright } = highlightColor(settings.highlightColor);
  return (
    <>
      <Txt kind="label">Reading view</Txt>
      <Glass style={styles.card}>
        {pagesAvailable ? (
          <>
            <Choice
              title="Move through the text"
              options={[
                { id: 'scroll', label: 'Scroll' },
                { id: 'flip', label: 'Flip pages' },
              ]}
              value={settings.pages ? 'flip' : 'scroll'}
              onPick={(v) => changeSettings({ pages: v === 'flip' })}
            />
            <Choice
              title="Show documents as"
              detail="Original pages look exactly as they were made. That works for PDFs; other files have no fixed pages, so Cobra shows their text."
              options={[
                { id: 'text', label: 'Text' },
                { id: 'pages', label: 'Original pages' },
              ]}
              value={settings.pdfPages ? 'pages' : 'text'}
              onPick={(v) => changeSettings({ pdfPages: v === 'pages' })}
            />
          </>
        ) : null}
        <View style={styles.line}>
          <View style={{ flex: 1 }}>
            <Txt style={styles.title}>Hide controls while reading</Txt>
            <Txt kind="dim" style={styles.detail}>
              They step aside after a few seconds. Tap the page to bring them back.
            </Txt>
          </View>
          <Switch
            accessibilityLabel="Hide controls while reading"
            value={settings.autoHide}
            onValueChange={(autoHide) => changeSettings({ autoHide })}
            trackColor={{ true: C.accentDeep, false: 'rgba(255,255,255,0.15)' }}
            thumbColor={C.text}
          />
        </View>
      </Glass>

      <Txt kind="label">Follow the words</Txt>
      <Glass style={styles.card}>
        <Text style={styles.sample} accessible={false}>
          {settings.highlight === 'marker' ? (
            <>
              Cobra shows you the <Text style={{ backgroundColor: bright, color: C.accentInk }}>word</Text> it is reading.
            </>
          ) : settings.highlight === 'text' ? (
            <>
              <Text style={{ color: bright }}>Cobra shows you the word</Text> it is reading.
            </>
          ) : (
            'Cobra shows you the word it is reading.'
          )}
        </Text>
        <Choice options={STYLES} value={settings.highlight} onPick={(highlight) => changeSettings({ highlight })} />
        {settings.highlight === 'off' ? null : (
          <View accessibilityRole="radiogroup" style={styles.colors}>
            {HIGHLIGHT_COLORS.map((c) => {
              const on = c.id === settings.highlightColor;
              return (
                <Pressable
                  key={c.id}
                  accessibilityRole="radio"
                  accessibilityLabel={c.name}
                  accessibilityState={{ checked: on }}
                  onPress={() => {
                    tap();
                    changeSettings({ highlightColor: c.id });
                  }}
                  style={[styles.color, on && { borderColor: c.bright }]}>
                  <View style={[styles.dot, { backgroundColor: c.bright }]}>
                    {on ? <Icon name="checkmark" web="check" size={14} color={C.accentInk} /> : null}
                  </View>
                </Pressable>
              );
            })}
          </View>
        )}
      </Glass>
    </>
  );
}

function Choice<T extends string>({
  title,
  detail,
  options,
  value,
  onPick,
}: {
  title?: string;
  detail?: string;
  options: { id: T; label: string }[];
  value: T;
  onPick: (id: T) => void;
}) {
  return (
    <View style={{ gap: Space.s }}>
      {title ? <Txt style={styles.title}>{title}</Txt> : null}
      <View accessibilityRole="radiogroup" style={styles.choice}>
        {options.map((o) => {
          const on = o.id === value;
          return (
            <Pressable
              key={o.id}
              accessibilityRole="radio"
              accessibilityState={{ checked: on }}
              onPress={() => {
                tap();
                onPick(o.id);
              }}
              style={[styles.option, on && styles.optionOn]}>
              <Txt style={{ fontSize: 14, fontWeight: '700', color: on ? C.accentInk : C.textDim }}>{o.label}</Txt>
            </Pressable>
          );
        })}
      </View>
      {detail ? (
        <Txt kind="dim" style={styles.detail}>
          {detail}
        </Txt>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { padding: Space.l, gap: Space.l, borderRadius: Radius.m },
  title: { fontWeight: '700' },
  detail: { fontSize: 12, lineHeight: 17 },
  line: { flexDirection: 'row', alignItems: 'center', gap: Space.m },
  choice: { flexDirection: 'row', padding: 4, borderRadius: Radius.pill, backgroundColor: 'rgba(255,255,255,0.07)' },
  option: { flex: 1, minHeight: 40, alignItems: 'center', justifyContent: 'center', borderRadius: Radius.pill },
  optionOn: { backgroundColor: C.accent },
  sample: { color: C.text, fontSize: 19, lineHeight: 28, fontFamily: Font.serif },
  colors: { flexDirection: 'row', justifyContent: 'space-between' },
  color: { width: 46, height: 46, borderRadius: 23, borderWidth: 2, borderColor: 'transparent', alignItems: 'center', justifyContent: 'center' },
  dot: { width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
});
