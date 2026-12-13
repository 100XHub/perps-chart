import { useSyncExternalStore } from 'react';
import type { ExecutionSnapshot } from './execution';
import type { PaperExecutionAdapter } from './paper';

export function usePaper(adapter: PaperExecutionAdapter): ExecutionSnapshot {
  return useSyncExternalStore(
    (listener) => adapter.subscribe(listener),
    () => adapter.getSnapshot(),
    () => adapter.getSnapshot(),
  );
}
