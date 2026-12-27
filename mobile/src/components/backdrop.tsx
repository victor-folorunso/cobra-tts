import { LinearGradient } from 'expo-linear-gradient';
import { Platform, StyleSheet, View } from 'react-native';

import { C } from '@/constants/theme';

/** Dark backdrop with two soft colour glows, so the glass above has something to refract. */
export function Backdrop() {
  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="none">
      <LinearGradient colors={[C.bg, C.bgDeep]} style={StyleSheet.absoluteFill} />
      <View style={[styles.glow, glow(C.glowA), { top: -140, left: -120 }]} />
      <View style={[styles.glow, glow(C.glowB), { top: 260, right: -160 }]} />
      <LinearGradient
        colors={['transparent', 'rgba(3,4,6,0.85)']}
        style={[StyleSheet.absoluteFill, { top: '55%' }]}
      />
    </View>
  );
}

/** Android has no blurred glass over the glow to soften its edge, so it fades out by itself. */
const glow = (color: string) =>
  Platform.OS === 'android' ? { experimental_backgroundImage: `radial-gradient(circle, ${color} 0%, transparent 70%)` } : { backgroundColor: color };

const styles = StyleSheet.create({
  glow: { position: 'absolute', width: 380, height: 380, borderRadius: 190, opacity: 0.45 },
});
