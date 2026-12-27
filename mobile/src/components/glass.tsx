import { BlurView } from 'expo-blur';
import { GlassView, isLiquidGlassAvailable } from 'expo-glass-effect';
import type { ReactNode } from 'react';
import { Platform, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import { C, Radius } from '@/constants/theme';

const liquid = Platform.OS === 'ios' && isLiquidGlassAvailable();

/** Text runs under the floating bars, and on Android nothing blurs it. */
const floating = Platform.OS === 'android' ? 'rgba(18,23,27,0.96)' : C.glassFillStrong;

type Props = {
  children?: ReactNode;
  style?: StyleProp<ViewStyle>;
  radius?: number;
  strong?: boolean;
  tint?: string;
  interactive?: boolean;
};

/**
 * A glass surface. iOS 26+: Apple's Liquid Glass. Elsewhere: a blur with a hairline
 * border and a soft fill, so it still reads as glass on Android, older iPhones and web.
 */
export function Glass({ children, style, radius = Radius.l, strong, tint, interactive }: Props) {
  if (liquid) {
    return (
      <GlassView
        glassEffectStyle="regular"
        colorScheme="dark"
        tintColor={tint}
        isInteractive={interactive}
        style={[{ borderRadius: radius, overflow: 'hidden' }, style]}>
        {children}
      </GlassView>
    );
  }
  return (
    <View style={[{ borderRadius: radius, overflow: 'hidden' }, styles.border, style]}>
      <BlurView intensity={40} tint="dark" style={StyleSheet.absoluteFill} />
      <View
        style={[
          StyleSheet.absoluteFill,
          { backgroundColor: tint ?? (strong ? floating : C.glassFill) },
        ]}
      />
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  border: { borderWidth: StyleSheet.hairlineWidth, borderColor: C.glassBorder },
});
