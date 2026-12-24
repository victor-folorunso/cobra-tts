import { usePathname } from 'expo-router';
import { NativeTabs } from 'expo-router/native-tabs';

import { MiniPlayer } from '@/components/mini-player';
import { C } from '@/constants/theme';
import { useControlsHidden } from '@/state/controls';
import { usePlayer } from '@/state/player';

/**
 * iOS: the system tab bar. On iOS 26 it is the floating Liquid Glass pill that shrinks
 * while you scroll, with the mini player riding above it.
 */
export default function AppTabs() {
  const { current } = usePlayer();
  const hidden = useControlsHidden();
  // the Listen screen has the full player: two would only stack up
  const mini = usePathname() !== '/listen';
  return (
    <NativeTabs hidden={hidden} tintColor={C.accent} minimizeBehavior="onScrollDown" labelStyle={{ selected: { color: C.accent } }}>
      {current && mini ? (
        <NativeTabs.BottomAccessory>
          <MiniPlayer bare />
        </NativeTabs.BottomAccessory>
      ) : null}
      <NativeTabs.Trigger name="index">
        <NativeTabs.Trigger.Label>Library</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon sf={{ default: 'books.vertical', selected: 'books.vertical.fill' }} />
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="listen">
        <NativeTabs.Trigger.Label>Listen</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon sf={{ default: 'waveform', selected: 'waveform' }} />
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="voices">
        <NativeTabs.Trigger.Label>Voices</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon sf={{ default: 'person.wave.2', selected: 'person.wave.2.fill' }} />
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="settings">
        <NativeTabs.Trigger.Label>Settings</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon sf={{ default: 'gearshape', selected: 'gearshape.fill' }} />
      </NativeTabs.Trigger>
    </NativeTabs>
  );
}
