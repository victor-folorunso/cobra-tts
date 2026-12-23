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
 * App Store purchases, so someone can tip more than once. The buttons appear only once
 * the App Store returns these products.
 */
export const TIP_SKUS = ['com.wonderperk.cobratts.tip.small', 'com.wonderperk.cobratts.tip.medium', 'com.wonderperk.cobratts.tip.large'];

type TipState = { products: Product[]; busy: string | null; thanks: boolean; error: string | null };
let state: TipState = { products: [], busy: null, thanks: false, error: null };
const listeners = new Set<(s: TipState) => void>();
const emit = (patch: Partial<TipState>) => {
  state = { ...state, ...patch };
  listeners.forEach((l) => l(state));
};

let started: Promise<void> | null = null;

/** Connects to the App Store once, loads the tips and finishes any tip left unfinished. */
export function startTips() {
  if (Platform.OS !== 'ios') return Promise.resolve();
  if (!started) {
    started = (async () => {
      purchaseUpdatedListener(async (purchase) => {
        try {
          await finishTransaction({ purchase, isConsumable: true });
          log(`tip received: ${purchase.productId}`);
          emit({ busy: null, thanks: true, error: null });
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
      await initConnection();
      const found = (await fetchProducts({ skus: TIP_SKUS, type: 'in-app' })) ?? [];
      const products = (found as Product[])
        .filter((p) => TIP_SKUS.includes(p.id))
        .sort((a, b) => (a.price ?? 0) - (b.price ?? 0));
      log(`tips available: ${products.length}`);
      emit({ products });
    })().catch((e) => {
      log(`tips unavailable: ${errorText(e)}`);
      started = null;
    });
  }
  return started;
}

export function subscribeTips(l: (s: TipState) => void) {
  listeners.add(l);
  l(state);
  return () => {
    listeners.delete(l);
  };
}

export async function tip(sku: string) {
  emit({ busy: sku, thanks: false, error: null });
  try {
    await requestPurchase({ request: { apple: { sku } }, type: 'in-app' });
  } catch (e) {
    log(`tip request failed: ${errorText(e)}`);
    emit({ busy: null, error: 'The App Store could not start the tip. Nothing was charged.' });
  }
}
