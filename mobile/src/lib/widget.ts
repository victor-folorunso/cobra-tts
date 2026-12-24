import { requireOptionalNativeModule } from 'expo';

import { errorText, log } from '@/lib/log';

/** What the Continue reading widget shows. */
export type WidgetReading = {
  /** empty until something has been opened */
  title: string;
  docId: string;
  /** 0 to 1 */
  progress: number;
  minutesLeft: number;
  playing: boolean;
  /** a voice is on the phone, so the widget's button can play */
  ready: boolean;
};

type CobraWidgetNative = {
  show(reading: WidgetReading): void;
  /** what the button asked for, once */
  take(): 'play' | 'pause' | null;
  /** it has happened, or cannot */
  done(): void;
  addListener(event: 'onAsk', listener: () => void): { remove(): void };
};

/** null where there is no widget: web, and Android for now. */
const native = requireOptionalNativeModule<CobraWidgetNative>('CobraWidget');

let shown = '';

export function showInWidget(reading: WidgetReading) {
  const now = JSON.stringify(reading);
  if (!native || now === shown) return;
  try {
    native.show(reading);
    shown = now;
  } catch (e) {
    log(`widget not updated: ${errorText(e)}`);
  }
}

/** Answers the widget's button, also when a press is what started the app. */
export function onWidgetAsk(answer: (ask: 'play' | 'pause') => void) {
  if (!native) return () => {};
  const look = () => {
    const ask = native.take();
    if (ask) answer(ask);
  };
  const sub = native.addListener('onAsk', look);
  look();
  return () => sub.remove();
}

export const widgetDone = () => native?.done();
