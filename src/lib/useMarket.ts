import { useSyncExternalStore } from 'react';
import { MarketController, type Snapshot } from './feed';

export function useMarketSnapshot(controller: MarketController): Snapshot {
  return useSyncExternalStore(
    (listener) => controller.subscribe(listener),
    () => controller.getSnapshot(),
    () => controller.getSnapshot(),
  );
}
