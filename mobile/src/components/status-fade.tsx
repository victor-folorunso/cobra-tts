import { LinearGradient } from 'expo-linear-gradient';
import { Platform } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { C } from '@/constants/theme';

/** Android draws text scrolled to the top straight over the clock; this fades it out there. iOS blurs it by itself. */
export function StatusFade() {
  const { top } = useSafeAreaInsets();
  if (Platform.OS !== 'android' || !top) return null;
  return (
    <LinearGradient
      pointerEvents="none"
      colors={[C.bg, `${C.bg}E6`, `${C.bg}00`]}
      locations={[0, 0.65, 1]}
      style={{ position: 'absolute', top: 0, left: 0, right: 0, height: top + 14 }}
    />
  );
}
