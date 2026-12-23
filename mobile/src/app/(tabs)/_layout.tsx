import { router } from 'expo-router';
import { useEffect, useRef } from 'react';

import AppTabs from '@/components/app-tabs';
import { usePlayer } from '@/state/player';

import { neuralAvailable } from '../../../modules/cobra-voice';

export default function TabsLayout() {
  const { voiceChecked, voiceReady } = usePlayer();
  const shown = useRef(false);

  // First open (or the voice was deleted): meet the narrator before anything else.
  useEffect(() => {
    if (voiceChecked && !voiceReady && neuralAvailable() && !shown.current) {
      shown.current = true;
      router.push('/setup');
    }
  }, [voiceChecked, voiceReady]);

  return <AppTabs />;
}
