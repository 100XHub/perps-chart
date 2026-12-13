import type { Exchange, Side } from '../types';

export type OrderKind = 'limit' | 'stop' | 'tp';
export type CloseReason = 'sl' | 'tp' | 'manual' | 'partial' | 'liq';

export type PriceBar = {
  time: number;
  high: number;
  low: number;
  close: number;
};

export type PlaceOrderRequest = {
  symbol: string;
  exchange: Exchange;
  side: Side;
  type: 'market' | 'limit';
  qty: number;
  limitPrice?: number;
  stopLoss?: number | null;
  takeProfit?: number | null;
  leverage: number;
  postOnly?: boolean;
  reduceOnly?: boolean;
  riskUsd?: number;
};

export type ExecResult = { ok: true; positionId?: string; orderId?: string } | { ok: false; error: string };

export type PaperAccount = {
  startingBalance: number;
  walletBalance: number;
  equity: number;
  availableMargin: number;
  usedMargin: number;
  unrealizedPnl: number;
};

export type Position = {
  id: string;
  symbol: string;
  exchange: Exchange;
  side: Side;
  qty: number;
  entryPrice: number;
  markPrice: number;
  leverage: number;
  margin: number;
  stopLoss: number | null;
  takeProfit: number | null;
  liquidationPrice: number;
  unrealizedPnl: number;
  roePct: number;
  openedAt: number;
  feesPaid: number;
  entryFee: number;
  initialRiskUsd: number;
  openedQty: number;
};

export type WorkingOrder = {
  id: string;
  symbol: string;
  exchange: Exchange;
  kind: OrderKind;
  side: Side;
  qty: number;
  price: number;
  reduceOnly: boolean;
  postOnly: boolean;
  leverage: number;
  positionId: string | null;
  stopLoss: number | null;
  takeProfit: number | null;
  riskUsd: number;
  createdAt: number;
};

export type ClosedTrade = {
  id: string;
  symbol: string;
  exchange: Exchange;
  side: Side;
  qty: number;
  entryPrice: number;
  exitPrice: number;
  realizedPnl: number;
  fees: number;
  rMultiple: number | null;
  openedAt: number;
  closedAt: number;
  reason: CloseReason;
};

export type ExecutionSnapshot = {
  account: PaperAccount;
  positions: Position[];
  orders: WorkingOrder[];
  history: ClosedTrade[];
};

export type ProtectionPatch = {
  stopLoss?: number | null;
  takeProfit?: number | null;
};

/**
 * Exchange-shaped execution port. Paper fills it today; a Binance USDS-M
 * testnet or Toobit adapter can implement the same methods without a UI rewrite.
 */
export interface ExecutionAdapter {
  subscribe(listener: () => void): () => void;
  getSnapshot(): ExecutionSnapshot;
  getAccount(): PaperAccount;
  getPositions(): Position[];
  getOrders(): WorkingOrder[];
  getHistory(): ClosedTrade[];
  setStartingBalance(amount: number): ExecResult;
  reset(): void;
  placeOrder(req: PlaceOrderRequest, mark: number): ExecResult;
  modifyProtection(positionId: string, patch: ProtectionPatch): ExecResult;
  moveStopToBreakeven(positionId: string): ExecResult;
  partialClose(positionId: string, fraction: number): ExecResult;
  closePosition(positionId: string): ExecResult;
  closeAll(): ExecResult;
  cancelOrder(orderId: string): ExecResult;
  cancelAll(symbol?: string): ExecResult;
  onPrice(symbol: string, exchange: Exchange, bar: PriceBar): void;
}

export function unrealizedPnl(side: Side, entry: number, mark: number, qty: number): number {
  if (side === 'long') return (mark - entry) * qty;
  return (entry - mark) * qty;
}

/** Dollars still at risk if the stop fills from the current mark, after the exit fee. */
export function openRiskUsd(position: Pick<Position, 'side' | 'qty' | 'markPrice' | 'stopLoss'>, exitFeeRate: number): number | null {
  if (position.stopLoss == null || !(position.qty > 0)) return null;
  const gross = unrealizedPnl(position.side, position.markPrice, position.stopLoss, position.qty);
  const exitFee = Math.abs(position.stopLoss * position.qty) * exitFeeRate;
  return Math.max(0, -gross + exitFee);
}

export function historyStats(trades: ClosedTrade[]): { count: number; wins: number; winRate: number; net: number; fees: number } {
  let wins = 0;
  let net = 0;
  let fees = 0;
  for (const trade of trades) {
    if (trade.realizedPnl > 0) wins += 1;
    net += trade.realizedPnl;
    fees += trade.fees;
  }
  return {
    count: trades.length,
    wins,
    winRate: trades.length ? wins / trades.length : 0,
    net,
    fees,
  };
}
