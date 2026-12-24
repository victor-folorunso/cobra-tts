import {
  fetchProducts,
  finishTransaction,
  initConnection,
  purchaseErrorListener,
  purchaseUpdatedListener,
  requestPurchase,
  type Product,
} from 'expo-iap';
import { Platform } from 'react-native';

import { errorText, log } from '@/lib/log';

/**
 * Optional tips that support Cobra. They unlock nothing: Cobra stays 100% free. Consumable
 * App Store purchases, so someone can tip more than once. Prices always come from the App
 * Store; until it returns them the tips cannot be tapped.
 */
export const TIPS = [
  { sku: 'com.wonderperk.cobratts.tip.small', name: 'Thank you for your work' },
  { sku: 'com.wonderperk.cobratts.tip.medium', name: 'A coffee for your work' },
  { sku: 'com.wonderperk.cobratts.tip.large', name: 'A year of App Store fees', personal: true },
  { sku: 'com.wonderperk.cobratts.tip.sponsor', name: 'Sponsor the Cobra project', personal: true },
];
const TIP_SKUS = TIPS.map((t) => t.sku);

/** `thanks` is the tip that was just given; the `personal` ones offer a thank-you email. */
export type TipState = { products: Product[]; loading: boolean; busy: string | null; thanks: string | null; error: string | null };
let state: TipState = { products: [], loading: false, busy: null, thanks: null, error: null };
const listeners = new Set<(s: TipState) => void>();
const emit = (patch: Partial<TipState>) => {
  state = { ...state, ...patch };
  listeners.forEach((l) => l(state));
};

let started: Promise<void> | null = null;
let listening = false;

/** Connects to the App Store once, loads the tips and finishes any tip left unfinished. */
export function startTips() {
  if (Platform.OS !== 'ios') return Promise.resolve();
  if (!started) {
    started = (async () => {
      emit({ loading: true });
      if (!listening) listenForPurchases();
      await initConnection();
      const found = (await fetchProducts({ skus: TIP_SKUS, type: 'in-app' })) ?? [];
      const products = (found as Product[]).filter((p) => TIP_SKUS.includes(p.id));
      log(`tips available: ${products.length}`);
      emit({ products });
      if (!products.length) started = null; // so "Try again" asks the App Store again
    })()
      .catch((e) => {
        log(`tips unavailable: ${errorText(e)}`);
        started = null;
      })
      .finally(() => emit({ loading: false }));
  }
  return started ?? Promise.resolve();
}

function listenForPurchases() {
  listening = true;
  purchaseUpdatedListener(async (purchase) => {
    try {
      await finishTransaction({ purchase, isConsumable: true });
      log(`tip received: ${purchase.productId}`);
      emit({ busy: null, thanks: purchase.productId, error: null });
    } catch (e) {
      log(`tip could not be finished: ${errorText(e)}`);
      emit({ busy: null });
    }
  });
  purchaseErrorListener((error) => {
    const cancelled = error.code === 'user-cancelled';
    if (!cancelled) log(`tip failed: ${error.code} ${error.message}`);
    emit({ busy: null, error: cancelled ? null : 'The App Store could not complete the tip. Nothing was charged.' });
  });
}

export function subscribeTips(l: (s: TipState) => void) {
  listeners.add(l);
  l(state);
  return () => {
    listeners.delete(l);
  };
}

export async function tip(sku: string) {
  emit({ busy: sku, thanks: null, error: null });
  try {
    await requestPurchase({ request: { apple: { sku } }, type: 'in-app' });
  } catch (e) {
    if ((e as { code?: string })?.code === 'user-cancelled') return emit({ busy: null });
    log(`tip request failed: ${errorText(e)}`);
    emit({ busy: null, error: 'The App Store could not start the tip. Nothing was charged.' });
  }
}
