import { usePathname } from 'expo-router';
import { Tabs, TabList, TabSlot, TabTrigger, type TabTriggerSlotProps } from 'expo-router/ui';
import type { ComponentProps } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Glass } from '@/components/glass';
import { MiniPlayer } from '@/components/mini-player';
import { Icon, tap, Txt } from '@/components/ui';
import { C, MaxWidth, Radius, Space } from '@/constants/theme';
import { useControlsHidden } from '@/state/controls';

const TABS = [
  { name: 'index', href: '/', label: 'Library', sf: 'books.vertical.fill', web: 'menu_book' },
  { name: 'listen', href: '/listen', label: 'Listen', sf: 'waveform', web: 'graphic_eq' },
  { name: 'voices', href: '/voices', label: 'Voices', sf: 'person.wave.2.fill', web: 'record_voice_over' },
  { name: 'settings', href: '/settings', label: 'Settings', sf: 'gearshape.fill', web: 'settings' },
] as const;

/** Floating glass pill nav for Android and web (iOS uses the system's Liquid Glass bar). */
export default function PillTabs() {
  const insets = useSafeAreaInsets();
  const hidden = useControlsHidden();
  const here = usePathname();
  return (
    <Tabs>
      <TabSlot style={{ flex: 1 }} />
      <View pointerEvents="box-none" style={[styles.dock, { paddingBottom: insets.bottom + Space.m }, hidden && { display: 'none' }]}>
        <MiniPlayer />
        <Glass radius={Radius.pill} strong style={styles.pill}>
          {TABS.map((t) => (
            <TabTrigger key={t.name} name={t.name} asChild>
              <PillButton sf={t.sf} web={t.web} current={here === t.href}>
                {t.label}
              </PillButton>
            </TabTrigger>
          ))}
        </Glass>
      </View>
      {/* expo-router only learns about tabs listed directly in here; the buttons above open them by name */}
      <TabList style={{ display: 'none' }}>
        {TABS.map((t) => (
          <TabTrigger key={t.name} name={t.name} href={t.href} />
        ))}
      </TabList>
    </Tabs>
  );
}

type PillButtonProps = Omit<TabTriggerSlotProps, 'ref'> &
  Pick<ComponentProps<typeof Pressable>, 'ref'> & { sf: string; web: string; current: boolean };

function PillButton({ children, isFocused: _, current, sf, web, onPress, ...props }: PillButtonProps) {
  const color = current ? C.accent : C.textDim;
  return (
    <Pressable
      {...props}
      accessibilityState={{ selected: current }}
      onPress={(e) => {
        tap();
        onPress?.(e);
      }}
      style={({ pressed }) => [styles.tab, current && styles.tabActive, pressed && { opacity: 0.7 }]}>
      <Icon name={sf} web={web} size={19} color={color} />
      <Txt style={{ color, fontSize: 11, fontWeight: '700' }}>{children}</Txt>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  dock: { position: 'absolute', left: 0, right: 0, bottom: 0, gap: Space.s, alignItems: 'stretch', maxWidth: MaxWidth, width: '100%', alignSelf: 'center' },
  pill: { flexDirection: 'row', marginHorizontal: Space.xl, padding: 6, justifyContent: 'space-between' },
  tab: { flex: 1, alignItems: 'center', gap: 2, paddingVertical: 7, borderRadius: Radius.pill },
  tabActive: { backgroundColor: 'rgba(61,242,176,0.12)' },
});
