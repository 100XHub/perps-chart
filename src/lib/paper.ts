import type { Exchange } from '../types';
import {
  type ClosedTrade,
  type ExecResult,
  type ExecutionAdapter,
  type ExecutionSnapshot,
  type PaperAccount,
  type PlaceOrderRequest,
  type Position,
  type PriceBar,
  type ProtectionPatch,
  type WorkingOrder,
  unrealizedPnl,
} from './execution';
import { MAKER_FEE, TAKER_FEE, clampLeverage, liquidationPriceFromMargin, limitCrosses } from './risk';

export const DEFAULT_PAPER_BALANCE = 10_000;
const STORAGE_KEY = 'perps-chart.v1.paper';
const QTY_EPS = 1e-10;

export type KeyValueStore = {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
};

type SeenBar = { time: number; high: number; low: number; close: number };

type Persisted = {
  version: 1;
  startingBalance: number;
  walletBalance: number;
  positions: Position[];
  orders: WorkingOrder[];
  history: ClosedTrade[];
};

function emptyAccount(starting = DEFAULT_PAPER_BALANCE): PaperAccount {
  return {
    startingBalance: starting,
    walletBalance: starting,
    equity: starting,
    availableMargin: starting,
    usedMargin: 0,
    unrealizedPnl: 0,
  };
}

function safeLocal(): KeyValueStore {
  if (typeof localStorage === 'undefined') {
    const mem = new Map<string, string>();
    return { getItem: (key) => mem.get(key) ?? null, setItem: (key, value) => mem.set(key, value) };
  }
  return localStorage;
}

let seq = 0;
function nextId(prefix: string, now: number): string {
  seq += 1;
  return `${prefix}-${now.toString(36)}-${seq.toString(36)}`;
}

export class PaperExecutionAdapter implements ExecutionAdapter {
  private starting = DEFAULT_PAPER_BALANCE;
  private wallet = DEFAULT_PAPER_BALANCE;
  private positions: Position[] = [];
  private orders: WorkingOrder[] = [];
  private history: ClosedTrade[] = [];
  private seen = new Map<string, SeenBar>();
  private listeners = new Set<() => void>();
  private snapshot: ExecutionSnapshot;

  constructor(
    private kv: KeyValueStore = safeLocal(),
    private storageKey = STORAGE_KEY,
    private now: () => number = () => Date.now(),
  ) {
    this.snapshot = { account: emptyAccount(), positions: [], orders: [], history: [] };
    this.hydrate();
    this.snapshot = this.buildSnapshot();
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  getSnapshot(): ExecutionSnapshot {
    return this.snapshot;
  }

  getAccount(): PaperAccount {
    return this.snapshot.account;
  }

  getPositions(): Position[] {
    return this.snapshot.positions;
  }

  getOrders(): WorkingOrder[] {
    return this.snapshot.orders;
  }

  getHistory(): ClosedTrade[] {
    return this.snapshot.history;
  }

  setStartingBalance(amount: number): ExecResult {
    if (!(amount > 0) || amount > 1e12) return { ok: false, error: 'Enter a starting balance above zero.' };
    this.starting = amount;
    if (this.positions.length === 0 && this.orders.length === 0) this.wallet = amount;
    this.publish(true);
    return { ok: true };
  }

  reset(): void {
    this.positions = [];
    this.orders = [];
    this.history = [];
    this.wallet = this.starting;
    this.seen.clear();
    this.publish(true);
  }

  placeOrder(req: PlaceOrderRequest, mark: number): ExecResult {
    const error = validateRequest(req, mark);
    if (error) return { ok: false, error };
    const leverage = clampLeverage(req.leverage);
    const prepared: PlaceOrderRequest = { ...req, leverage, qty: req.qty };
    if (req.type === 'market') return this.fillNow(prepared, mark, TAKER_FEE);
    const limit = req.limitPrice ?? Number.NaN;
    if (!(limit > 0)) return { ok: false, error: 'Limit price is required.' };
    if (req.postOnly && limitCrosses(req.side, limit, mark)) {
      return { ok: false, error: 'Post-only order would cross the market.' };
    }
    if (!req.postOnly && limitCrosses(req.side, limit, mark)) {
      const fill = req.side === 'long' ? Math.min(limit, mark) : Math.max(limit, mark);
      return this.fillNow(prepared, fill, TAKER_FEE);
    }
    const order: WorkingOrder = {
      id: nextId('ord', this.now()),
      symbol: req.symbol,
      exchange: req.exchange,
      kind: 'limit',
      side: req.side,
      qty: req.qty,
      price: limit,
      reduceOnly: req.reduceOnly === true,
      postOnly: req.postOnly === true,
      leverage,
      positionId: null,
      stopLoss: req.stopLoss ?? null,
      takeProfit: req.takeProfit ?? null,
      riskUsd: req.riskUsd ?? 0,
      createdAt: this.now(),
    };
    this.orders.push(order);
    this.publish(true);
    return { ok: true, orderId: order.id };
  }

  modifyProtection(positionId: string, patch: ProtectionPatch): ExecResult {
    const pos = this.positions.find((item) => item.id === positionId);
    if (!pos) return { ok: false, error: 'Position not found.' };
    if (patch.stopLoss !== undefined && patch.stopLoss != null) {
      const bad = pos.side === 'long' ? !(patch.stopLoss < pos.markPrice) : !(patch.stopLoss > pos.markPrice);
      if (bad) return { ok: false, error: 'Stop is already through the market.' };
      pos.stopLoss = patch.stopLoss;
    } else if (patch.stopLoss === null) pos.stopLoss = null;
    if (patch.takeProfit !== undefined && patch.takeProfit != null) {
      const bad = pos.side === 'long' ? !(patch.takeProfit > pos.markPrice) : !(patch.takeProfit < pos.markPrice);
      if (bad) return { ok: false, error: 'Take profit is already through the market.' };
      pos.takeProfit = patch.takeProfit;
    } else if (patch.takeProfit === null) pos.takeProfit = null;
    pos.liquidationPrice = liquidationPriceFromMargin(pos.side, pos.entryPrice, pos.qty, pos.margin);
    this.syncProtection(pos);
    this.publish(true);
    return { ok: true, positionId: pos.id };
  }

  moveStopToBreakeven(positionId: string): ExecResult {
    const pos = this.positions.find((item) => item.id === positionId);
    if (!pos) return { ok: false, error: 'Position not found.' };
    const current = pos.stopLoss;
    const next = pos.side === 'long'
      ? Math.max(current ?? Number.NEGATIVE_INFINITY, pos.entryPrice)
      : Math.min(current ?? Number.POSITIVE_INFINITY, pos.entryPrice);
    if (current != null && next === current) return { ok: true, positionId: pos.id };
    return this.modifyProtection(positionId, { stopLoss: next });
  }

  partialClose(positionId: string, fraction: number): ExecResult {
    const pos = this.positions.find((item) => item.id === positionId);
    if (!pos) return { ok: false, error: 'Position not found.' };
    if (!(fraction > 0) || fraction > 1) return { ok: false, error: 'Close fraction must be between 0 and 1.' };
    if (fraction >= 0.999) return this.closePosition(positionId);
    const qty = pos.qty * fraction;
    this.realize(pos, qty, pos.markPrice, 'partial', TAKER_FEE);
    this.publish(true);
    return { ok: true, positionId };
  }

  closePosition(positionId: string): ExecResult {
    const pos = this.positions.find((item) => item.id === positionId);
    if (!pos) return { ok: false, error: 'Position not found.' };
    this.realize(pos, pos.qty, pos.markPrice, 'manual', TAKER_FEE);
    this.publish(true);
    return { ok: true };
  }

  closeAll(): ExecResult {
    for (const pos of [...this.positions]) this.realize(pos, pos.qty, pos.markPrice, 'manual', TAKER_FEE);
    this.publish(true);
    return { ok: true };
  }

  cancelOrder(orderId: string): ExecResult {
    const order = this.orders.find((item) => item.id === orderId);
    if (!order) return { ok: false, error: 'Order not found.' };
    this.dropOrder(order);
    this.publish(true);
    return { ok: true };
  }

  cancelAll(symbol?: string): ExecResult {
    for (const order of [...this.orders]) {
      if (symbol && order.symbol !== symbol) continue;
      this.dropOrder(order);
    }
    this.publish(true);
    return { ok: true };
  }

  onPrice(symbol: string, exchange: Exchange, bar: PriceBar): void {
    if (!(bar.close > 0)) return;
    const key = `${exchange}:${symbol}`;
    const prev = this.seen.get(key) ?? null;
    let high = bar.close;
    let low = bar.close;
    if (prev && prev.time === bar.time) {
      if (bar.high > prev.high) high = bar.high;
      if (bar.low < prev.low) low = bar.low;
      high = Math.max(high, bar.close);
      low = Math.min(low, bar.close);
    } else if (prev && prev.time !== bar.time) {
      high = bar.high;
      low = bar.low;
    }
    this.seen.set(key, { time: bar.time, high: bar.high, low: bar.low, close: bar.close });

    let marks = false;
    let structural = false;
    const markPositions = () => {
      for (const pos of this.positions) {
        if (pos.symbol !== symbol || pos.exchange !== exchange) continue;
        const upnl = unrealizedPnl(pos.side, pos.entryPrice, bar.close, pos.qty);
        const roe = pos.margin > 0 ? (upnl / pos.margin) * 100 : 0;
        if (pos.markPrice !== bar.close || pos.unrealizedPnl !== upnl || pos.roePct !== roe) {
          pos.markPrice = bar.close;
          pos.unrealizedPnl = upnl;
          pos.roePct = roe;
          marks = true;
        }
      }
    };
    markPositions();
    if (this.fillLimits(symbol, exchange, high, low)) structural = true;
    if (this.applyProtection(symbol, exchange, high, low)) structural = true;
    markPositions();
    if (structural || marks) this.publish(structural);
  }

  private fillLimits(symbol: string, exchange: Exchange, high: number, low: number): boolean {
    const pending = this.orders.filter((order) => order.kind === 'limit' && order.symbol === symbol && order.exchange === exchange);
    let changed = false;
    for (const order of pending) {
      const hit = order.side === 'long' ? low <= order.price : high >= order.price;
      if (!hit) continue;
      this.orders = this.orders.filter((item) => item.id !== order.id);
      const before = this.positions.length;
      const result = this.fillNow(orderToRequest(order), order.price, MAKER_FEE, false);
      if (!result.ok && this.positions.length === before) this.orders.push(order);
      changed = true;
    }
    return changed;
  }

  private applyProtection(symbol: string, exchange: Exchange, high: number, low: number): boolean {
    let changed = false;
    for (const pos of [...this.positions]) {
      if (pos.symbol !== symbol || pos.exchange !== exchange) continue;
      const liqHit = pos.side === 'long' ? low <= pos.liquidationPrice : high >= pos.liquidationPrice;
      const slHit = pos.stopLoss != null && (pos.side === 'long' ? low <= pos.stopLoss : high >= pos.stopLoss);
      const tpHit = pos.takeProfit != null && (pos.side === 'long' ? high >= pos.takeProfit : low <= pos.takeProfit);
      const liqCloser = pos.stopLoss == null
        || (pos.side === 'long' ? pos.liquidationPrice > pos.stopLoss : pos.liquidationPrice < pos.stopLoss);
      if (liqHit && liqCloser) {
        this.realize(pos, pos.qty, pos.liquidationPrice, 'liq', TAKER_FEE);
        changed = true;
      } else if (slHit && pos.stopLoss != null) {
        this.realize(pos, pos.qty, pos.stopLoss, 'sl', TAKER_FEE);
        changed = true;
      } else if (tpHit && pos.takeProfit != null) {
        this.realize(pos, pos.qty, pos.takeProfit, 'tp', TAKER_FEE);
        changed = true;
      }
    }
    return changed;
  }

  private fillNow(req: PlaceOrderRequest, fillPrice: number, feeRate: number, publish = true): ExecResult {
    if (!(fillPrice > 0) || !(req.qty > 0)) return { ok: false, error: 'Nothing to fill.' };
    const existing = this.positions.find((item) => item.symbol === req.symbol && item.exchange === req.exchange);
    if (req.reduceOnly && (!existing || existing.side === req.side)) {
      return { ok: false, error: 'Reduce-only needs an opposite position.' };
    }
    if (existing && existing.side !== req.side) {
      const closeQty = Math.min(req.qty, existing.qty);
      this.realize(existing, closeQty, fillPrice, 'manual', feeRate);
      const remain = req.qty - closeQty;
      if (remain > QTY_EPS && !req.reduceOnly) {
        const opened = this.openPosition({ ...req, qty: remain }, fillPrice, feeRate);
        if (!opened.ok) {
          if (publish) this.publish(true);
          return opened;
        }
        if (publish) this.publish(true);
        return opened;
      }
      if (publish) this.publish(true);
      return { ok: true };
    }
    if (existing && existing.side === req.side) {
      const added = this.addToPosition(existing, req, fillPrice, feeRate);
      if (added.ok && publish) this.publish(true);
      return added;
    }
    const opened = this.openPosition(req, fillPrice, feeRate);
    if (opened.ok && publish) this.publish(true);
    return opened;
  }

  private openPosition(req: PlaceOrderRequest, fillPrice: number, feeRate: number): ExecResult {
    const fee = Math.abs(fillPrice * req.qty) * feeRate;
    const margin = Math.abs(fillPrice * req.qty) / req.leverage;
    if (fee + margin > this.freeMargin() + 1e-8) return { ok: false, error: 'Not enough available margin.' };
    this.wallet -= fee;
    const pos = this.makePosition(req, fillPrice, fee, margin);
    this.positions.push(pos);
    this.syncProtection(pos);
    return { ok: true, positionId: pos.id };
  }

  private addToPosition(pos: Position, req: PlaceOrderRequest, fillPrice: number, feeRate: number): ExecResult {
    const fee = Math.abs(fillPrice * req.qty) * feeRate;
    const addMargin = Math.abs(fillPrice * req.qty) / req.leverage;
    if (fee + addMargin > this.freeMargin() + 1e-8) return { ok: false, error: 'Not enough available margin.' };
    this.wallet -= fee;
    const nextQty = pos.qty + req.qty;
    pos.entryPrice = (pos.entryPrice * pos.qty + fillPrice * req.qty) / nextQty;
    pos.qty = nextQty;
    pos.openedQty += req.qty;
    pos.margin += addMargin;
    pos.entryFee += fee;
    pos.feesPaid += fee;
    pos.initialRiskUsd += req.riskUsd ?? 0;
    pos.leverage = pos.margin > 0 ? (pos.entryPrice * pos.qty) / pos.margin : req.leverage;
    if (req.stopLoss != null) pos.stopLoss = req.stopLoss;
    if (req.takeProfit != null) pos.takeProfit = req.takeProfit;
    pos.markPrice = fillPrice;
    pos.unrealizedPnl = unrealizedPnl(pos.side, pos.entryPrice, fillPrice, pos.qty);
    pos.roePct = pos.margin > 0 ? (pos.unrealizedPnl / pos.margin) * 100 : 0;
    pos.liquidationPrice = liquidationPriceFromMargin(pos.side, pos.entryPrice, pos.qty, pos.margin);
    this.syncProtection(pos);
    return { ok: true, positionId: pos.id };
  }

  private makePosition(req: PlaceOrderRequest, fillPrice: number, fee: number, margin: number): Position {
    const now = this.now();
    return {
      id: nextId('pos', now),
      symbol: req.symbol,
      exchange: req.exchange,
      side: req.side,
      qty: req.qty,
      entryPrice: fillPrice,
      markPrice: fillPrice,
      leverage: req.leverage,
      margin,
      stopLoss: req.stopLoss ?? null,
      takeProfit: req.takeProfit ?? null,
      liquidationPrice: liquidationPriceFromMargin(req.side, fillPrice, req.qty, margin),
      unrealizedPnl: 0,
      roePct: 0,
      openedAt: now,
      feesPaid: fee,
      entryFee: fee,
      initialRiskUsd: req.riskUsd ?? 0,
      openedQty: req.qty,
    };
  }

  private realize(pos: Position, qty: number, exit: number, reason: ClosedTrade['reason'], feeRate: number): void {
    const closeQty = Math.min(qty, pos.qty);
    if (!(closeQty > QTY_EPS) || !(exit > 0)) return;
    const fraction = closeQty / pos.qty;
    const entryFeePart = pos.entryFee * fraction;
    const gross = unrealizedPnl(pos.side, pos.entryPrice, exit, closeQty);
    const exitFee = Math.abs(exit * closeQty) * feeRate;
    const released = pos.margin * fraction;
    let walletDelta = gross - exitFee;
    if (walletDelta < -released) walletDelta = -released;
    if (this.wallet + walletDelta < 0) walletDelta = -this.wallet;
    this.wallet += walletDelta;
    const sliceRisk = pos.openedQty > 0 ? pos.initialRiskUsd * (closeQty / pos.openedQty) : 0;
    const economic = gross - exitFee - entryFeePart;
    this.history.unshift({
      id: nextId('trd', this.now()),
      symbol: pos.symbol,
      exchange: pos.exchange,
      side: pos.side,
      qty: closeQty,
      entryPrice: pos.entryPrice,
      exitPrice: exit,
      realizedPnl: economic,
      fees: entryFeePart + exitFee,
      rMultiple: sliceRisk > 0 ? economic / sliceRisk : null,
      openedAt: pos.openedAt,
      closedAt: this.now(),
      reason,
    });
    if (this.history.length > 500) this.history.length = 500;
    pos.qty -= closeQty;
    pos.margin -= released;
    pos.entryFee -= entryFeePart;
    pos.feesPaid += exitFee;
    if (pos.qty <= QTY_EPS) {
      this.positions = this.positions.filter((item) => item.id !== pos.id);
      this.orders = this.orders.filter((order) => order.positionId !== pos.id);
      return;
    }
    pos.unrealizedPnl = unrealizedPnl(pos.side, pos.entryPrice, pos.markPrice, pos.qty);
    pos.roePct = pos.margin > 0 ? (pos.unrealizedPnl / pos.margin) * 100 : 0;
    pos.liquidationPrice = liquidationPriceFromMargin(pos.side, pos.entryPrice, pos.qty, pos.margin);
    this.syncProtection(pos);
  }

  private syncProtection(pos: Position): void {
    this.orders = this.orders.filter((order) => !(order.positionId === pos.id && (order.kind === 'stop' || order.kind === 'tp')));
    const now = this.now();
    if (pos.stopLoss != null) {
      this.orders.push({
        id: nextId('sl', now),
        symbol: pos.symbol,
        exchange: pos.exchange,
        kind: 'stop',
        side: pos.side,
        qty: pos.qty,
        price: pos.stopLoss,
        reduceOnly: true,
        postOnly: false,
        leverage: pos.leverage,
        positionId: pos.id,
        stopLoss: pos.stopLoss,
        takeProfit: null,
        riskUsd: 0,
        createdAt: now,
      });
    }
    if (pos.takeProfit != null) {
      this.orders.push({
        id: nextId('tp', now),
        symbol: pos.symbol,
        exchange: pos.exchange,
        kind: 'tp',
        side: pos.side,
        qty: pos.qty,
        price: pos.takeProfit,
        reduceOnly: true,
        postOnly: false,
        leverage: pos.leverage,
        positionId: pos.id,
        stopLoss: null,
        takeProfit: pos.takeProfit,
        riskUsd: 0,
        createdAt: now,
      });
    }
  }

  private dropOrder(order: WorkingOrder): void {
    this.orders = this.orders.filter((item) => item.id !== order.id);
    if (!order.positionId) return;
    const pos = this.positions.find((item) => item.id === order.positionId);
    if (!pos) return;
    if (order.kind === 'stop') pos.stopLoss = null;
    if (order.kind === 'tp') pos.takeProfit = null;
  }

  private freeMargin(): number {
    return this.wallet - this.usedMargin();
  }

  private usedMargin(): number {
    let used = 0;
    for (const pos of this.positions) used += pos.margin;
    return used;
  }

  private account(): PaperAccount {
    let unrealized = 0;
    let used = 0;
    for (const pos of this.positions) {
      unrealized += pos.unrealizedPnl;
      used += pos.margin;
    }
    return {
      startingBalance: this.starting,
      walletBalance: this.wallet,
      equity: this.wallet + unrealized,
      availableMargin: Math.max(0, this.wallet - used),
      usedMargin: used,
      unrealizedPnl: unrealized,
    };
  }

  private buildSnapshot(): ExecutionSnapshot {
    return {
      account: this.account(),
      positions: this.positions.map((item) => ({ ...item })),
      orders: this.orders.map((item) => ({ ...item })),
      history: this.history.map((item) => ({ ...item })),
    };
  }

  private publish(structural: boolean): void {
    this.snapshot = this.buildSnapshot();
    if (structural) this.persist();
    for (const listener of this.listeners) listener();
  }

  private persist(): void {
    const payload: Persisted = {
      version: 1,
      startingBalance: this.starting,
      walletBalance: this.wallet,
      positions: this.positions,
      orders: this.orders,
      history: this.history,
    };
    try {
      this.kv.setItem(this.storageKey, JSON.stringify(payload));
    } catch {
      /* ignore quota */
    }
  }

  private hydrate(): void {
    let raw: unknown = null;
    try {
      const text = this.kv.getItem(this.storageKey);
      raw = text ? JSON.parse(text) : null;
    } catch {
      raw = null;
    }
    if (!raw || typeof raw !== 'object') return;
    const saved = raw as Partial<Persisted>;
    if (saved.version !== 1) return;
    if (typeof saved.startingBalance === 'number' && saved.startingBalance > 0) this.starting = saved.startingBalance;
    if (typeof saved.walletBalance === 'number' && Number.isFinite(saved.walletBalance)) this.wallet = saved.walletBalance;
    this.positions = Array.isArray(saved.positions) ? saved.positions.filter(isPosition) : [];
    this.orders = Array.isArray(saved.orders) ? saved.orders.filter(isOrder) : [];
    this.history = Array.isArray(saved.history) ? saved.history.filter(isTrade).slice(0, 500) : [];
  }
}

function validateRequest(req: PlaceOrderRequest, mark: number): string | null {
  if (!req.symbol || (req.exchange !== 'binance' && req.exchange !== 'toobit')) return 'Missing symbol.';
  if (req.side !== 'long' && req.side !== 'short') return 'Missing side.';
  if (!(req.qty > 0) || !Number.isFinite(req.qty)) return 'Quantity must be above zero.';
  if (!(mark > 0) || !Number.isFinite(mark)) return 'Waiting for a live price.';
  if (!(req.leverage > 0)) return 'Leverage must be at least 1.';
  if (req.postOnly && req.type === 'market') return 'Post-only applies to limit orders.';
  return null;
}

function orderToRequest(order: WorkingOrder): PlaceOrderRequest {
  return {
    symbol: order.symbol,
    exchange: order.exchange,
    side: order.side,
    type: 'limit',
    qty: order.qty,
    limitPrice: order.price,
    stopLoss: order.stopLoss,
    takeProfit: order.takeProfit,
    leverage: order.leverage,
    postOnly: order.postOnly,
    reduceOnly: order.reduceOnly,
    riskUsd: order.riskUsd,
  };
}

function isFiniteNum(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function isPosition(value: unknown): value is Position {
  if (!value || typeof value !== 'object') return false;
  const pos = value as Position;
  return typeof pos.id === 'string' && typeof pos.symbol === 'string'
    && (pos.exchange === 'binance' || pos.exchange === 'toobit')
    && (pos.side === 'long' || pos.side === 'short')
    && isFiniteNum(pos.qty) && pos.qty > 0
    && isFiniteNum(pos.entryPrice)
    && isFiniteNum(pos.margin);
}

function isOrder(value: unknown): value is WorkingOrder {
  if (!value || typeof value !== 'object') return false;
  const order = value as WorkingOrder;
  return typeof order.id === 'string'
    && (order.kind === 'limit' || order.kind === 'stop' || order.kind === 'tp')
    && (order.side === 'long' || order.side === 'short')
    && isFiniteNum(order.price)
    && isFiniteNum(order.qty);
}

function isTrade(value: unknown): value is ClosedTrade {
  if (!value || typeof value !== 'object') return false;
  const trade = value as ClosedTrade;
  return typeof trade.id === 'string' && isFiniteNum(trade.realizedPnl) && isFiniteNum(trade.qty);
}
