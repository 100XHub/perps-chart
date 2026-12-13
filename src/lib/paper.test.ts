import { describe, expect, it } from 'vitest';
import { historyStats, openRiskUsd } from './execution';
import { PaperExecutionAdapter, type KeyValueStore } from './paper';
import { MAKER_FEE, TAKER_FEE, liquidationPriceFromMargin } from './risk';

function memory(): KeyValueStore {
  const map = new Map<string, string>();
  return {
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => map.set(key, value),
  };
}

function engine(now = () => 1_700_000_000_000) {
  return new PaperExecutionAdapter(memory(), 'paper-test', now);
}

const order = {
  symbol: 'BTCUSDT',
  exchange: 'binance' as const,
  side: 'long' as const,
  type: 'market' as const,
  qty: 1,
  leverage: 10,
  stopLoss: 95,
  takeProfit: 120,
  riskUsd: 10,
};

describe('paper execution', () => {
  it('fills a market order at the current price and keeps the stop and target working', () => {
    const paper = engine();
    const result = paper.placeOrder(order, 100);
    expect(result.ok).toBe(true);
    const position = paper.getPositions()[0];
    expect(position.entryPrice).toBe(100);
    expect(position.qty).toBe(1);
    expect(position.stopLoss).toBe(95);
    expect(position.takeProfit).toBe(120);
    expect(paper.getAccount().walletBalance).toBeCloseTo(10_000 - 100 * TAKER_FEE);
    expect(paper.getOrders().map((item) => item.kind).sort()).toEqual(['stop', 'tp']);
    expect(paper.getAccount().availableMargin).toBeCloseTo(paper.getAccount().walletBalance - position.margin);
  });

  it('ignores a historical wick on the first tick, then stops out when price trades through the stop', () => {
    const paper = engine();
    paper.placeOrder({ ...order, leverage: 5, stopLoss: 95, takeProfit: 120 }, 100);
    paper.onPrice('BTCUSDT', 'binance', { time: 1, high: 110, low: 80, close: 100 });
    expect(paper.getPositions()).toHaveLength(1);
    paper.onPrice('BTCUSDT', 'binance', { time: 2, high: 101, low: 94, close: 96 });
    expect(paper.getPositions()).toHaveLength(0);
    const trade = paper.getHistory()[0];
    expect(trade.reason).toBe('sl');
    expect(trade.exitPrice).toBe(95);
    expect(trade.rMultiple).toBeCloseTo(trade.realizedPnl / 10);
    expect(trade.realizedPnl).toBeLessThan(0);
  });

  it('prefers the stop when one candle trades through both the stop and the target', () => {
    const paper = engine();
    paper.placeOrder({ ...order, leverage: 5, stopLoss: 95, takeProfit: 110 }, 100);
    paper.onPrice('BTCUSDT', 'binance', { time: 1, high: 100, low: 100, close: 100 });
    paper.onPrice('BTCUSDT', 'binance', { time: 2, high: 120, low: 90, close: 100 });
    expect(paper.getHistory()[0].reason).toBe('sl');
    expect(paper.getHistory()[0].exitPrice).toBe(95);
  });

  it('liquidates when the liquidation price is closer than the stop', () => {
    const paper = engine();
    paper.placeOrder({ ...order, qty: 1, leverage: 20, stopLoss: 90, takeProfit: 130 }, 100);
    const liq = paper.getPositions()[0].liquidationPrice;
    expect(liq).toBeCloseTo(liquidationPriceFromMargin('long', 100, 1, 5));
    expect(liq).toBeGreaterThan(90);
    paper.onPrice('BTCUSDT', 'binance', { time: 1, high: 100, low: 100, close: 100 });
    paper.onPrice('BTCUSDT', 'binance', { time: 2, high: 100, low: liq - 1, close: liq - 1 });
    expect(paper.getPositions()).toHaveLength(0);
    expect(paper.getHistory()[0].reason).toBe('liq');
    expect(paper.getHistory()[0].exitPrice).toBeCloseTo(liq);
  });

  it('rests a limit and fills it when a later candle trades through the price', () => {
    const paper = engine();
    paper.onPrice('BTCUSDT', 'binance', { time: 1, high: 110, low: 90, close: 100 });
    const placed = paper.placeOrder({ ...order, type: 'limit', limitPrice: 95, stopLoss: 90, postOnly: true }, 100);
    expect(placed.ok).toBe(true);
    expect(paper.getPositions()).toHaveLength(0);
    expect(paper.getOrders().some((item) => item.kind === 'limit')).toBe(true);
    paper.onPrice('BTCUSDT', 'binance', { time: 1, high: 110, low: 90, close: 100 });
    expect(paper.getPositions()).toHaveLength(0);
    paper.onPrice('BTCUSDT', 'binance', { time: 2, high: 99, low: 94, close: 98 });
    const position = paper.getPositions()[0];
    expect(position.entryPrice).toBe(95);
    expect(paper.getAccount().walletBalance).toBeCloseTo(10_000 - 95 * MAKER_FEE);
    expect(paper.getOrders().some((item) => item.kind === 'limit')).toBe(false);
    expect(paper.getOrders().some((item) => item.kind === 'stop')).toBe(true);
  });

  it('rejects a post-only order that crosses and a reduce-only order when flat', () => {
    const paper = engine();
    const post = paper.placeOrder({ ...order, type: 'limit', limitPrice: 100, postOnly: true }, 100);
    expect(post.ok).toBe(false);
    const reduce = paper.placeOrder({ ...order, reduceOnly: true }, 100);
    expect(reduce.ok).toBe(false);
    expect(paper.getPositions()).toHaveLength(0);
  });

  it('moves the stop to breakeven without giving back a better stop', () => {
    const paper = engine();
    const opened = paper.placeOrder(order, 100);
    expect(opened.ok).toBe(true);
    if (!opened.ok || !opened.positionId) return;
    paper.onPrice('BTCUSDT', 'binance', { time: 1, high: 110, low: 100, close: 110 });
    expect(paper.moveStopToBreakeven(opened.positionId).ok).toBe(true);
    expect(paper.getPositions()[0].stopLoss).toBe(100);
    expect(paper.modifyProtection(opened.positionId, { stopLoss: 105 }).ok).toBe(true);
    expect(paper.moveStopToBreakeven(opened.positionId).ok).toBe(true);
    expect(paper.getPositions()[0].stopLoss).toBe(105);
  });

  it('partially closes, then the remainder can still stop out', () => {
    const paper = engine();
    const opened = paper.placeOrder({ ...order, stopLoss: 93, takeProfit: 140 }, 100);
    expect(opened.ok).toBe(true);
    if (!opened.ok || !opened.positionId) return;
    paper.onPrice('BTCUSDT', 'binance', { time: 1, high: 110, low: 100, close: 110 });
    expect(paper.partialClose(opened.positionId, 0.5).ok).toBe(true);
    const position = paper.getPositions()[0];
    expect(position.qty).toBeCloseTo(0.5);
    expect(position.margin).toBeCloseTo(5);
    const trade = paper.getHistory()[0];
    expect(trade.reason).toBe('partial');
    expect(trade.qty).toBeCloseTo(0.5);
    const gross = 10 * 0.5;
    const exitFee = 110 * 0.5 * TAKER_FEE;
    const entryFeePart = 100 * TAKER_FEE * 0.5;
    expect(trade.realizedPnl).toBeCloseTo(gross - exitFee - entryFeePart);
    expect(trade.realizedPnl).toBeGreaterThan(0);
    paper.onPrice('BTCUSDT', 'binance', { time: 2, high: 110, low: 92, close: 94 });
    expect(paper.getPositions()).toHaveLength(0);
    expect(paper.getHistory()[0].reason).toBe('sl');
  });

  it('closes every position, cancels working orders, and resets the account', () => {
    const paper = engine();
    paper.placeOrder(order, 100);
    paper.placeOrder({ ...order, symbol: 'ETHUSDT', side: 'short', stopLoss: 110, takeProfit: 80 }, 90);
    paper.placeOrder({ ...order, type: 'limit', limitPrice: 90, postOnly: true }, 100);
    expect(paper.getPositions()).toHaveLength(2);
    paper.cancelAll();
    expect(paper.getOrders().filter((item) => item.kind === 'limit')).toHaveLength(0);
    expect(paper.getPositions().every((item) => item.stopLoss == null && item.takeProfit == null)).toBe(true);
    paper.closeAll();
    expect(paper.getPositions()).toHaveLength(0);
    expect(historyStats(paper.getHistory()).count).toBe(2);
    paper.reset();
    expect(paper.getHistory()).toHaveLength(0);
    expect(paper.getAccount().walletBalance).toBe(10_000);
    expect(paper.getAccount().equity).toBe(10_000);
  });

  it('persists the paper book and reloads it', () => {
    const kv = memory();
    const first = new PaperExecutionAdapter(kv, 'paper-test', () => 5);
    first.placeOrder(order, 100);
    first.setStartingBalance(25_000);
    const second = new PaperExecutionAdapter(kv, 'paper-test', () => 6);
    expect(second.getPositions()).toHaveLength(1);
    expect(second.getPositions()[0].entryPrice).toBe(100);
    expect(second.getAccount().walletBalance).toBeCloseTo(10_000 - 100 * TAKER_FEE);
    expect(second.getAccount().startingBalance).toBe(25_000);
    second.reset();
    expect(second.getAccount().walletBalance).toBe(25_000);
    expect(new PaperExecutionAdapter(kv, 'paper-test', () => 7).getPositions()).toHaveLength(0);
  });

  it('rejects a market order that needs more margin than the wallet', () => {
    const paper = engine();
    const result = paper.placeOrder({ ...order, qty: 1_000, leverage: 1 }, 100);
    expect(result.ok).toBe(false);
    expect(paper.getPositions()).toHaveLength(0);
    expect(paper.getAccount().walletBalance).toBe(10_000);
  });

  it('reports open risk from the mark to the stop', () => {
    const paper = engine();
    paper.placeOrder(order, 100);
    paper.onPrice('BTCUSDT', 'binance', { time: 1, high: 100, low: 100, close: 100 });
    const risk = openRiskUsd(paper.getPositions()[0], TAKER_FEE);
    expect(risk).toBeGreaterThan(0);
    paper.onPrice('BTCUSDT', 'binance', { time: 2, high: 110, low: 108, close: 110 });
    const moved = paper.getPositions()[0];
    expect(moved.unrealizedPnl).toBeCloseTo(10);
    expect(moved.roePct).toBeCloseTo(100);
    expect(openRiskUsd(moved, TAKER_FEE)).toBeGreaterThan(risk ?? 0);
  });
});
