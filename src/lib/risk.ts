import type { Side } from '../types';

/** Binance USDS-M default VIP0 futures fees. */
export const TAKER_FEE = 0.0005;
export const MAKER_FEE = 0.0002;
/** Tier-1 maintenance margin rate used for the isolated liquidation estimate. */
export const MMR = 0.004;
export const MAX_LEVERAGE = 125;
export const LEVERAGE_STEPS = [1, 2, 3, 5, 10, 15, 20, 25, 50, 75, 100, 125] as const;
export const RISK_PRESETS = [0.25, 0.5, 1, 2] as const;

export type RiskMode = 'percent' | 'fixed';
export type OrderTypeName = 'market' | 'limit';
export type LeverageMode = 'auto' | 'manual';

export type PlannerPrefs = {
  riskMode: RiskMode;
  riskPercent: number;
  riskUsd: number;
  orderType: OrderTypeName;
  postOnly: boolean;
  reduceOnly: boolean;
  leverageMode: LeverageMode;
  leverage: number;
};

export const DEFAULT_PLANNER: PlannerPrefs = {
  riskMode: 'percent',
  riskPercent: 1,
  riskUsd: 100,
  orderType: 'market',
  postOnly: false,
  reduceOnly: false,
  leverageMode: 'auto',
  leverage: 10,
};

export type RiskBlocker = {
  code:
    | 'no-price'
    | 'risk-amount'
    | 'sl-wrong-side'
    | 'tp-wrong-side'
    | 'qty-dust'
    | 'liq-before-sl'
    | 'margin-exceeds'
    | 'post-only-market'
    | 'post-only-cross'
    | 'reduce-only';
  message: string;
};

export type RiskQuote = {
  ok: boolean;
  blockers: RiskBlocker[];
  warnings: string[];
  side: Side;
  entry: number;
  stop: number;
  takeProfit: number;
  riskAmount: number;
  qty: number;
  notional: number;
  leverage: number;
  recommendedLeverage: number;
  maxSafeLeverage: number;
  margin: number;
  rr: number;
  maxLossUsd: number;
  maxLossPct: number;
  targetProfitUsd: number;
  targetProfitPct: number;
  liquidationPrice: number;
  entryFeeRate: number;
  exitFeeRate: number;
  estimatedFees: number;
  stopDistance: number;
};

export type RiskInput = {
  side: Side;
  entry: number;
  stop: number;
  takeProfit: number;
  equity: number;
  available: number;
  riskMode: RiskMode;
  riskPercent: number;
  riskUsd: number;
  orderType: OrderTypeName;
  postOnly: boolean;
  reduceOnly: boolean;
  mark: number | null;
  leverageMode: LeverageMode;
  leverage: number;
  /** Open quantity that a reduce-only order can close. Null when flat. */
  reduceQty: number | null;
  mmr?: number;
};

export function quantityStep(price: number): number {
  if (!Number.isFinite(price) || price <= 0) return 0.001;
  if (price >= 10_000) return 0.001;
  if (price >= 100) return 0.01;
  if (price >= 1) return 0.1;
  if (price >= 0.1) return 1;
  return 10;
}

export function floorToStep(value: number, step: number): number {
  if (!Number.isFinite(value) || value <= 0 || step <= 0) return 0;
  const n = Math.floor(value / step + 1e-9) * step;
  return Number(n.toFixed(8));
}

export function snapLeverageDown(value: number): number {
  if (!Number.isFinite(value) || value < 1) return 1;
  let best: number = 1;
  for (const step of LEVERAGE_STEPS) {
    if (step <= value + 1e-9) best = step;
  }
  return best;
}

export function snapLeverageUp(value: number, cap: number): number {
  const capped = Math.min(MAX_LEVERAGE, cap);
  for (const step of LEVERAGE_STEPS) {
    if (step + 1e-9 >= value && step <= capped + 1e-9) return step;
  }
  return snapLeverageDown(capped);
}

export function clampLeverage(value: number): number {
  if (!Number.isFinite(value)) return 1;
  return Math.min(MAX_LEVERAGE, Math.max(1, Math.round(value)));
}

/** Adverse price move plus entry and stop-exit fees, per 1 unit of base asset. */
export function lossPerUnit(side: Side, entry: number, stop: number, entryFee: number, exitFee: number): number {
  const priceLoss = side === 'long' ? entry - stop : stop - entry;
  return priceLoss + entry * entryFee + stop * exitFee;
}

export function profitAtTarget(
  side: Side,
  entry: number,
  takeProfit: number,
  qty: number,
  entryFee: number,
  exitFee: number,
): number {
  const priceGain = side === 'long' ? takeProfit - entry : entry - takeProfit;
  const fees = qty * entry * entryFee + qty * takeProfit * exitFee;
  return qty * priceGain - fees;
}

/**
 * Isolated USDT-M liquidation from entry, size, and isolated margin.
 * Long: (entry·qty − margin) / (qty·(1 − mmr))
 * Short: (entry·qty + margin) / (qty·(1 + mmr))
 */
export function liquidationPriceFromMargin(side: Side, entry: number, qty: number, margin: number, mmr = MMR): number {
  if (!(qty > 0) || !(entry > 0)) return side === 'long' ? 0 : Number.POSITIVE_INFINITY;
  if (side === 'long') return (entry * qty - margin) / (qty * (1 - mmr));
  return (entry * qty + margin) / (qty * (1 + mmr));
}

export function liquidationPrice(side: Side, entry: number, leverage: number, mmr = MMR): number {
  const L = Math.max(1, leverage);
  const margin = (entry / L);
  return liquidationPriceFromMargin(side, entry, 1, margin, mmr);
}

export function liquidationBeforeStop(side: Side, stop: number, liq: number): boolean {
  if (!Number.isFinite(liq) || !Number.isFinite(stop)) return true;
  if (side === 'long') return liq >= stop;
  return liq <= stop;
}

/** Highest leverage whose estimated liquidation stays a buffer past the stop. */
export function maxSafeLeverage(side: Side, entry: number, stop: number, mmr = MMR): number {
  if (!(entry > 0) || !Number.isFinite(stop)) return 1;
  const buffer = Math.max(entry * 0.002, Math.abs(entry - stop) * 0.25);
  if (side === 'long') {
    const limit = stop - buffer;
    if (limit <= 0) return 1;
    const denom = 1 - (limit * (1 - mmr)) / entry;
    if (denom <= 1e-9) return MAX_LEVERAGE;
    return Math.min(MAX_LEVERAGE, 1 / denom);
  }
  const limit = stop + buffer;
  const denom = (limit * (1 + mmr)) / entry - 1;
  if (denom <= 1e-9) return MAX_LEVERAGE;
  return Math.min(MAX_LEVERAGE, 1 / denom);
}

export function recommendedLeverage(
  side: Side,
  entry: number,
  stop: number,
  notional: number,
  available: number,
  mmr = MMR,
): { recommended: number; maxSafe: number } {
  const cap = maxSafeLeverage(side, entry, stop, mmr);
  const maxSafe = snapLeverageDown(cap);
  const minFit = available > 0 && notional > 0 ? notional / available : Number.POSITIVE_INFINITY;
  if (minFit <= 1) return { recommended: 1, maxSafe };
  if (minFit > cap) return { recommended: maxSafe, maxSafe };
  return { recommended: snapLeverageUp(minFit, cap), maxSafe };
}

export function limitCrosses(side: Side, limit: number, mark: number): boolean {
  if (side === 'long') return limit >= mark;
  return limit <= mark;
}

export function entryFeeRate(orderType: OrderTypeName, postOnly: boolean, side: Side, limit: number, mark: number | null): number {
  if (orderType === 'market') return TAKER_FEE;
  if (postOnly) return MAKER_FEE;
  if (mark != null && limitCrosses(side, limit, mark)) return TAKER_FEE;
  return MAKER_FEE;
}

export function computeRisk(input: RiskInput): RiskQuote {
  const mmr = input.mmr ?? MMR;
  const side = input.side;
  const entry = input.entry;
  const stop = input.stop;
  const takeProfit = input.takeProfit;
  const blockers: RiskBlocker[] = [];
  const warnings: string[] = [];
  const opening = !input.reduceOnly;
  const mark = input.mark;
  const feeRate = entryFeeRate(input.orderType, input.postOnly, side, entry, mark);
  const exitFeeRate = TAKER_FEE;

  if (!(entry > 0) || !Number.isFinite(entry)) {
    blockers.push({ code: 'no-price', message: 'Waiting for a live price.' });
  }
  if (input.postOnly && input.orderType === 'market') {
    blockers.push({ code: 'post-only-market', message: 'Post-only applies to limit orders.' });
  }
  if (input.postOnly && input.orderType === 'limit' && mark != null && entry > 0 && limitCrosses(side, entry, mark)) {
    blockers.push({ code: 'post-only-cross', message: 'Post-only order would cross the market.' });
  }

  const slWrong = !(entry > 0) || (side === 'long' ? !(stop < entry) : !(stop > entry));
  const tpWrong = !(entry > 0) || (side === 'long' ? !(takeProfit > entry) : !(takeProfit < entry));
  if (opening && slWrong) blockers.push({ code: 'sl-wrong-side', message: 'Stop is on the wrong side of entry.' });
  if (opening && tpWrong) blockers.push({ code: 'tp-wrong-side', message: 'Take profit is on the wrong side of entry.' });
  if (input.reduceOnly && !(input.reduceQty != null && input.reduceQty > 0)) {
    blockers.push({ code: 'reduce-only', message: 'Reduce-only needs an open position to close.' });
  }

  const equity = Number.isFinite(input.equity) ? input.equity : 0;
  const riskAmount = input.riskMode === 'fixed' ? input.riskUsd : equity * (input.riskPercent / 100);
  if (!(riskAmount > 0)) blockers.push({ code: 'risk-amount', message: 'Set a risk amount above zero.' });
  if (riskAmount > equity && equity > 0) warnings.push('Risk is larger than account equity.');

  const perUnit = entry > 0 && !slWrong ? lossPerUnit(side, entry, stop, feeRate, exitFeeRate) : 0;
  let qty = perUnit > 0 && riskAmount > 0 ? floorToStep(riskAmount / perUnit, quantityStep(entry)) : 0;
  if (input.reduceOnly && input.reduceQty != null && input.reduceQty > 0 && qty > input.reduceQty) {
    qty = floorToStep(input.reduceQty, quantityStep(entry));
    warnings.push('Size capped at the open position.');
  }
  if (opening && qty <= 0 && !slWrong && riskAmount > 0 && entry > 0) {
    blockers.push({ code: 'qty-dust', message: 'Position size rounds to zero. Increase risk or tighten the stop.' });
  }
  if (input.reduceOnly && qty <= 0 && input.reduceQty != null && input.reduceQty > 0) {
    blockers.push({ code: 'qty-dust', message: 'Position size rounds to zero. Increase risk or tighten the stop.' });
  }

  const notional = qty > 0 && entry > 0 ? qty * entry : 0;
  const available = Number.isFinite(input.available) ? Math.max(0, input.available) : 0;
  const { recommended, maxSafe } = entry > 0 && !slWrong
    ? recommendedLeverage(side, entry, stop, notional, available, mmr)
    : { recommended: 1, maxSafe: 1 };
  const leverage = input.leverageMode === 'manual' ? clampLeverage(input.leverage) : recommended;
  const margin = opening && leverage > 0 ? notional / leverage : 0;
  const liq = opening && entry > 0 && qty > 0 ? liquidationPrice(side, entry, leverage, mmr) : Number.NaN;

  if (opening && !slWrong && entry > 0 && qty > 0 && liquidationBeforeStop(side, stop, liq)) {
    blockers.push({
      code: 'liq-before-sl',
      message: `Estimated liquidation (${formatPlain(liq)}) is hit before the stop.`,
    });
  }
  if (opening && qty > 0 && margin > available + 1e-6) {
    blockers.push({
      code: 'margin-exceeds',
      message: `Required margin ${formatMoney(margin)} exceeds available ${formatMoney(available)}.`,
    });
  }
  if (input.leverageMode === 'manual' && leverage > maxSafe && !slWrong) {
    warnings.push(`Manual leverage is above the safe ${maxSafe}x cap for this stop.`);
  }

  const maxLossUsd = perUnit > 0 ? qty * perUnit : 0;
  const targetProfitUsd = qty > 0 && !tpWrong ? profitAtTarget(side, entry, takeProfit, qty, feeRate, exitFeeRate) : 0;
  const riskDist = Math.abs(entry - stop);
  const rewardDist = Math.abs(takeProfit - entry);
  const rr = riskDist > 0 ? rewardDist / riskDist : 0;
  if (opening && rr > 0 && rr < 1) warnings.push('Reward is smaller than risk.');

  const estimatedFees = qty > 0 && entry > 0 ? qty * entry * feeRate + qty * (Number.isFinite(stop) ? stop : entry) * exitFeeRate : 0;

  return {
    ok: blockers.length === 0 && qty > 0,
    blockers,
    warnings,
    side,
    entry,
    stop,
    takeProfit,
    riskAmount,
    qty,
    notional,
    leverage,
    recommendedLeverage: recommended,
    maxSafeLeverage: maxSafe,
    margin,
    rr,
    maxLossUsd,
    maxLossPct: equity > 0 ? (maxLossUsd / equity) * 100 : 0,
    targetProfitUsd,
    targetProfitPct: equity > 0 ? (targetProfitUsd / equity) * 100 : 0,
    liquidationPrice: liq,
    entryFeeRate: feeRate,
    exitFeeRate,
    estimatedFees,
    stopDistance: riskDist,
  };
}

function formatPlain(value: number): string {
  if (!Number.isFinite(value)) return '—';
  return value.toLocaleString('en-US', { maximumFractionDigits: 4 });
}

function formatMoney(value: number): string {
  if (!Number.isFinite(value)) return '—';
  return `$${value.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export function planQuote(args: {
  side: Side;
  chartEntry: number;
  stop: number;
  takeProfit: number;
  mark: number | null;
  equity: number;
  available: number;
  prefs: PlannerPrefs;
  reduceQty: number | null;
}): RiskQuote {
  const entry = args.prefs.orderType === 'market' ? (args.mark ?? Number.NaN) : args.chartEntry;
  return computeRisk({
    side: args.side,
    entry,
    stop: args.stop,
    takeProfit: args.takeProfit,
    equity: args.equity,
    available: args.available,
    riskMode: args.prefs.riskMode,
    riskPercent: args.prefs.riskPercent,
    riskUsd: args.prefs.riskUsd,
    orderType: args.prefs.orderType,
    postOnly: args.prefs.postOnly,
    reduceOnly: args.prefs.reduceOnly,
    mark: args.mark,
    leverageMode: args.prefs.leverageMode,
    leverage: args.prefs.leverage,
    reduceQty: args.reduceQty,
  });
}
