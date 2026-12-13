import type { Candle } from '../types';

export function parseKlineRows(data: unknown): Candle[] {
  if (!Array.isArray(data)) return [];
  const out: Candle[] = [];
  for (const row of data) {
    if (!Array.isArray(row) || row.length < 6) continue;
    const timeMs = Number(row[0]);
    const open = Number(row[1]);
    const high = Number(row[2]);
    const low = Number(row[3]);
    const close = Number(row[4]);
    const volume = Number(row[5]);
    const time = Math.floor(timeMs / 1000);
    if (![time, open, high, low, close, volume].every(Number.isFinite)) continue;
    if (time <= 0 || high < low) continue;
    out.push({ time, open, high, low, close, volume });
  }
  out.sort((a, b) => a.time - b.time);
  const deduped: Candle[] = [];
  for (const candle of out) {
    const prev = deduped[deduped.length - 1];
    if (prev && prev.time === candle.time) deduped[deduped.length - 1] = candle;
    else deduped.push(candle);
  }
  return deduped;
}

/** Incoming bars replace existing bars with the same open time. */
export function mergeCandles(existing: Candle[], incoming: Candle[]): Candle[] {
  if (!incoming.length) return existing;
  if (!existing.length) return incoming.slice().sort((a, b) => a.time - b.time);
  const map = new Map<number, Candle>();
  for (const candle of existing) map.set(candle.time, candle);
  for (const candle of incoming) map.set(candle.time, candle);
  return [...map.values()].sort((a, b) => a.time - b.time);
}

export function findCandle(candles: Candle[], time: number): Candle | null {
  let lo = 0;
  let hi = candles.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const candle = candles[mid];
    if (candle.time === time) return candle;
    if (candle.time < time) lo = mid + 1;
    else hi = mid - 1;
  }
  return null;
}

export function timeToLogical(time: number, candles: Candle[], intervalSec: number): number {
  if (!candles.length) return 0;
  const step = Math.max(1, intervalSec);
  if (time <= candles[0].time) return (time - candles[0].time) / step;
  const lastIndex = candles.length - 1;
  const last = candles[lastIndex].time;
  if (time >= last) return lastIndex + (time - last) / step;
  let lo = 0;
  let hi = lastIndex;
  while (lo < hi - 1) {
    const mid = (lo + hi) >> 1;
    if (candles[mid].time <= time) lo = mid;
    else hi = mid;
  }
  const span = candles[hi].time - candles[lo].time || step;
  return lo + (time - candles[lo].time) / span;
}

export function logicalToTime(logical: number, candles: Candle[], intervalSec: number): number {
  if (!candles.length) return Math.floor(Date.now() / 1000);
  const step = Math.max(1, intervalSec);
  if (logical <= 0) return candles[0].time + logical * step;
  const lastIndex = candles.length - 1;
  if (logical >= lastIndex) return candles[lastIndex].time + (logical - lastIndex) * step;
  const index = Math.floor(logical);
  const frac = logical - index;
  const t0 = candles[index].time;
  const t1 = candles[Math.min(lastIndex, index + 1)].time;
  return t0 + frac * (t1 - t0 || step);
}

/** Map a fractional bar index to an x, because the chart only accepts integer indexes. */
export function coordinateOnIndex(logical: number, xAtInteger: (index: number) => number | null): number | null {
  if (!Number.isFinite(logical)) return null;
  const i0 = Math.floor(logical);
  const frac = logical - i0;
  const x0 = xAtInteger(i0);
  if (x0 == null || !Number.isFinite(x0)) return null;
  if (frac < 1e-8) return x0;
  const x1 = xAtInteger(i0 + 1);
  if (x1 == null || !Number.isFinite(x1)) return x0;
  return x0 + (x1 - x0) * frac;
}

/** Invert integer bar coordinates so a freehand point can sit between candles. */
export function floatLogicalAt(x: number, rough: number, xAtInteger: (index: number) => number | null): number {
  if (!Number.isFinite(x) || !Number.isFinite(rough)) return rough;
  let index = Math.floor(rough);
  for (let step = 0; step < 8; step += 1) {
    const left = xAtInteger(index);
    const right = xAtInteger(index + 1);
    if (left == null || right == null || !Number.isFinite(left) || !Number.isFinite(right)) return rough;
    const lo = Math.min(left, right);
    const hi = Math.max(left, right);
    if (x >= lo - 0.5 && x <= hi + 0.5) {
      const span = right - left;
      if (Math.abs(span) < 1e-6) return index;
      return index + (x - left) / span;
    }
    index += x > right ? 1 : -1;
  }
  return rough;
}

export function nearestCandle(candles: Candle[], time: number): Candle | null {
  if (!candles.length) return null;
  let lo = 0;
  let hi = candles.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (candles[mid].time < time) lo = mid + 1;
    else hi = mid;
  }
  const next = candles[lo];
  const prev = candles[Math.max(0, lo - 1)];
  if (!prev) return next;
  return Math.abs(prev.time - time) <= Math.abs(next.time - time) ? prev : next;
}
