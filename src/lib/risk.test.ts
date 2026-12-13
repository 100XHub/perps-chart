import { describe, expect, it } from 'vitest';
import {
  DEFAULT_PLANNER,
  TAKER_FEE,
  computeRisk,
  liquidationBeforeStop,
  liquidationPrice,
  lossPerUnit,
  planQuote,
  profitAtTarget,
} from './risk';

const base = {
  equity: 10_000,
  available: 10_000,
  riskMode: 'percent' as const,
  riskPercent: 1,
  riskUsd: 100,
  orderType: 'market' as const,
  postOnly: false,
  reduceOnly: false,
  mark: 100,
  leverageMode: 'auto' as const,
  leverage: 10,
  reduceQty: null,
};

describe('risk sizing', () => {
  it('sizes a long so the stop, including fees, loses the chosen risk', () => {
    const quote = computeRisk({ ...base, side: 'long', entry: 100, stop: 99, takeProfit: 102 });
    expect(quote.ok).toBe(true);
    expect(quote.blockers).toEqual([]);
    const perUnit = lossPerUnit('long', 100, 99, TAKER_FEE, TAKER_FEE);
    expect(quote.maxLossUsd).toBeCloseTo(quote.qty * perUnit);
    expect(quote.maxLossUsd).toBeLessThanOrEqual(100 + 1e-6);
    expect(quote.maxLossUsd).toBeGreaterThan(99);
    expect(quote.notional).toBeCloseTo(quote.qty * 100);
    expect(quote.targetProfitUsd).toBeCloseTo(profitAtTarget('long', 100, 102, quote.qty, TAKER_FEE, TAKER_FEE));
    expect(quote.targetProfitUsd).toBeGreaterThan(0);
    expect(quote.rr).toBeCloseTo(2);
    expect(liquidationBeforeStop('long', 99, quote.liquidationPrice)).toBe(false);
    expect(quote.leverage).toBeLessThanOrEqual(quote.maxSafeLeverage);
    expect(quote.margin).toBeLessThanOrEqual(10_000);
  });

  it('sizes a short the same way and uses fixed dollar risk', () => {
    const quote = computeRisk({
      ...base,
      side: 'short',
      entry: 100,
      stop: 101,
      takeProfit: 97,
      riskMode: 'fixed',
      riskUsd: 250,
    });
    expect(quote.ok).toBe(true);
    const perUnit = lossPerUnit('short', 100, 101, TAKER_FEE, TAKER_FEE);
    expect(quote.maxLossUsd).toBeLessThanOrEqual(250 + 1e-6);
    expect(quote.maxLossUsd).toBeCloseTo(quote.qty * perUnit);
    expect(quote.maxLossPct).toBeCloseTo((quote.maxLossUsd / 10_000) * 100);
    expect(liquidationBeforeStop('short', 101, quote.liquidationPrice)).toBe(false);
  });

  it('blocks a stop on the wrong side and a take-profit on the wrong side', () => {
    const quote = computeRisk({ ...base, side: 'long', entry: 100, stop: 101, takeProfit: 99 });
    expect(quote.ok).toBe(false);
    expect(quote.blockers.map((item) => item.code)).toEqual(expect.arrayContaining(['sl-wrong-side', 'tp-wrong-side']));
  });

  it('blocks when manual leverage would liquidate before the stop', () => {
    const quote = computeRisk({
      ...base,
      side: 'long',
      entry: 100,
      stop: 99,
      takeProfit: 102,
      leverageMode: 'manual',
      leverage: 125,
    });
    expect(liquidationPrice('long', 100, 125)).toBeGreaterThan(99);
    expect(quote.ok).toBe(false);
    expect(quote.blockers.map((item) => item.code)).toContain('liq-before-sl');
  });

  it('blocks when safe leverage still needs more margin than the balance', () => {
    const quote = computeRisk({
      ...base,
      side: 'long',
      entry: 100,
      stop: 99,
      takeProfit: 102,
      equity: 1_000,
      available: 100,
      riskMode: 'fixed',
      riskUsd: 5_000,
    });
    expect(quote.ok).toBe(false);
    expect(quote.blockers.map((item) => item.code)).toContain('margin-exceeds');
    expect(quote.warnings.join(' ')).toMatch(/equity/i);
  });

  it('blocks a post-only order that would cross and a reduce-only order when flat', () => {
    const cross = computeRisk({
      ...base,
      side: 'long',
      entry: 101,
      stop: 99,
      takeProfit: 104,
      orderType: 'limit',
      postOnly: true,
      mark: 100,
    });
    expect(cross.blockers.map((item) => item.code)).toContain('post-only-cross');
    const marketPost = computeRisk({ ...base, side: 'long', entry: 100, stop: 99, takeProfit: 102, postOnly: true });
    expect(marketPost.blockers.map((item) => item.code)).toContain('post-only-market');
    const reduce = computeRisk({
      ...base,
      side: 'long',
      entry: 100,
      stop: 99,
      takeProfit: 102,
      reduceOnly: true,
      reduceQty: null,
    });
    expect(reduce.ok).toBe(false);
    expect(reduce.blockers.map((item) => item.code)).toContain('reduce-only');
  });

  it('sizes a market plan from the live mark, not the chart entry', () => {
    const quote = planQuote({
      side: 'long',
      chartEntry: 90,
      stop: 99,
      takeProfit: 110,
      mark: 100,
      equity: 10_000,
      available: 10_000,
      prefs: { ...DEFAULT_PLANNER, orderType: 'market', riskMode: 'percent', riskPercent: 0.5 },
      reduceQty: null,
    });
    expect(quote.entry).toBe(100);
    expect(quote.riskAmount).toBeCloseTo(50);
    expect(quote.ok).toBe(true);
  });
});
