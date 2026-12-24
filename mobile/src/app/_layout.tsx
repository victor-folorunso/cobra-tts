import { DarkTheme, Stack, ThemeProvider } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useKeepAwake } from 'expo-keep-awake';
import { useEffect } from 'react';

import { C } from '@/constants/theme';
import '@/global.css';
import { startTips } from '@/lib/tips';
import { PlayerProvider } from '@/state/player';

SplashScreen.preventAutoHideAsync();

const theme = {
  ...DarkTheme,
  colors: { ...DarkTheme.colors, background: C.bg, card: C.bg, primary: C.accent, text: C.text },
};

export default function RootLayout() {
  // The screen stays on while Cobra is open (the owner reads along).
  useKeepAwake();
  useEffect(() => {
    SplashScreen.hideAsync();
    // finishes any tip the App Store still holds, and loads the tip prices
    startTips();
  }, []);
  return (
    <ThemeProvider value={theme}>
      <StatusBar style="light" />
      <PlayerProvider>
        <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: C.bg } }}>
          <Stack.Screen name="(tabs)" />
          <Stack.Screen name="setup" options={{ presentation: 'fullScreenModal', gestureEnabled: false }} />
          <Stack.Screen name="audiobook" options={{ presentation: 'modal' }} />
        </Stack>
      </PlayerProvider>
    </ThemeProvider>
  );
}
