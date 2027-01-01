import * as Haptics from 'expo-haptics';
import { SymbolView, type SymbolViewProps } from 'expo-symbols';
import { useEffect, useState, type ReactNode, type RefObject } from 'react';
import {
  Keyboard,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  type StyleProp,
  type TextProps,
  type ScrollViewInstance,
  type ViewStyle,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Backdrop } from '@/components/backdrop';
import { StatusFade } from '@/components/status-fade';
import { BottomInset, C, Font, MaxWidth, Radius, Space } from '@/constants/theme';

export function tap() {
  if (Platform.OS !== 'web') Haptics.selectionAsync().catch(() => {});
}

type TxtProps = TextProps & { kind?: 'hero' | 'title' | 'body' | 'dim' | 'label' | 'mono' };

export function Txt({ kind = 'body', style, ...rest }: TxtProps) {
  return <Text style={[styles[kind], style]} {...rest} />;
}

/** Our short names for symbols that Google's set, used on Android and web, calls something else. */
const MATERIAL: Record<string, string> = {
  play: 'play_arrow',
  waveform: 'graphic_eq',
  sparkle: 'auto_awesome',
  copy: 'content_copy',
  plus: 'add',
  bug: 'bug_report',
};

export function Icon({
  name,
  web,
  size = 20,
  color = C.text,
}: {
  name: SymbolViewProps['name'] & string;
  web?: string;
  size?: number;
  color?: string;
}) {
  const material = (MATERIAL[web ?? ''] ?? web ?? 'circle') as never;
  return (
    <SymbolView
      name={{ ios: name as never, android: material, web: material }}
      size={size}
      tintColor={color}
      fallback={<Text style={{ color, fontSize: size * 0.8 }}>{fallbackGlyph(web)}</Text>}
    />
  );
}

function fallbackGlyph(name?: string) {
  const map: Record<string, string> = {
    play: '▶',
    pause: '❚❚',
    back: '⟲',
    forward: '⟳',
    plus: '+',
    doc: '▤',
    close: '✕',
    mail: '✉',
    copy: '⧉',
    sparkle: '✦',
    check: '✓',
    trash: '⌫',
  };
  return (name && map[name]) || '•';
}

/** How much of the screen the keyboard covers: neither phone moves the page out of its way by itself. */
export function useKeyboardHeight() {
  const [height, setHeight] = useState(0);
  useEffect(() => {
    const shown = Keyboard.addListener('keyboardDidShow', (e) => setHeight(e.endCoordinates.height));
    const hidden = Keyboard.addListener('keyboardDidHide', () => setHeight(0));
    return () => {
      shown.remove();
      hidden.remove();
    };
  }, []);
  return height;
}

/** A screen: backdrop, safe area, scrollable, centred content column. */
export function Screen({
  title,
  subtitle,
  right,
  children,
  scroll = true,
  scroller,
}: {
  title: string;
  subtitle?: string;
  right?: ReactNode;
  children: ReactNode;
  scroll?: boolean;
  scroller?: RefObject<ScrollViewInstance | null>;
}) {
  const insets = useSafeAreaInsets();
  const keyboard = useKeyboardHeight();
  const header = (
    <View style={styles.header}>
      <View style={{ flex: 1 }}>
        <Txt kind="hero">{title}</Txt>
        {subtitle ? <Txt kind="dim">{subtitle}</Txt> : null}
      </View>
      {right}
    </View>
  );
  const pad = { paddingTop: insets.top + Space.l, paddingBottom: BottomInset + insets.bottom + keyboard };
  return (
    <View style={{ flex: 1, backgroundColor: C.bg }}>
      <Backdrop />
      {scroll ? (
        <ScrollView
          ref={scroller}
          contentContainerStyle={[styles.column, pad]}
          contentInsetAdjustmentBehavior="never"
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag">
          {header}
          {children}
        </ScrollView>
      ) : (
        <View style={[styles.column, pad, { flex: 1 }]}>
          {header}
          {children}
        </View>
      )}
      {scroll ? <StatusFade /> : null}
    </View>
  );
}

export function Button({
  label,
  icon,
  webIcon,
  onPress,
  variant = 'accent',
  style,
}: {
  label: string;
  icon?: string;
  webIcon?: string;
  onPress: () => void;
  variant?: 'accent' | 'ghost';
  style?: StyleProp<ViewStyle>;
}) {
  const accent = variant === 'accent';
  return (
    <Pressable
      accessibilityRole="button"
      onPress={() => {
        tap();
        onPress();
      }}
      style={({ pressed }) => [
        styles.button,
        accent ? styles.buttonAccent : styles.buttonGhost,
        pressed && { opacity: 0.75, transform: [{ scale: 0.98 }] },
        style,
      ]}>
      {icon ? <Icon name={icon} web={webIcon} size={17} color={accent ? C.accentInk : C.text} /> : null}
      <Txt style={{ color: accent ? C.accentInk : C.text, fontWeight: '700', fontSize: 15 }}>{label}</Txt>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  column: { paddingHorizontal: Space.l, width: '100%', maxWidth: MaxWidth, alignSelf: 'center', gap: Space.l },
  header: { flexDirection: 'row', alignItems: 'flex-end', gap: Space.m, marginBottom: Space.s },
  hero: { color: C.text, fontSize: 34, fontWeight: '800', letterSpacing: -0.8, fontFamily: Font.display },
  title: { color: C.text, fontSize: 18, fontWeight: '700', letterSpacing: -0.2 },
  body: { color: C.text, fontSize: 16, lineHeight: 23 },
  dim: { color: C.textDim, fontSize: 14, lineHeight: 20 },
  label: { color: C.textFaint, fontSize: 12, fontWeight: '700', letterSpacing: 1.2, textTransform: 'uppercase' },
  mono: { color: C.textDim, fontSize: 12, fontFamily: Platform.select({ ios: 'Menlo', default: 'monospace' }) },
  button: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Space.s,
    paddingVertical: 13,
    paddingHorizontal: Space.xl,
    borderRadius: Radius.pill,
  },
  buttonAccent: { backgroundColor: C.accent },
  buttonGhost: { backgroundColor: 'rgba(255,255,255,0.08)', borderWidth: StyleSheet.hairlineWidth, borderColor: C.glassBorder },
});
