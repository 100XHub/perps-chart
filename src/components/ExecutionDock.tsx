import { useEffect, useState } from 'react';
import { displaySymbol } from '../defaults';
import { formatChange, formatDateTime, formatPrice, formatQty, formatR, formatUsd } from '../lib/format';
import { historyStats, openRiskUsd, type ClosedTrade, type Position, type WorkingOrder } from '../lib/execution';
import type { PaperAccount } from '../lib/execution';
import { TAKER_FEE } from '../lib/risk';
import type { Exchange } from '../types';

type Tab = 'positions' | 'orders' | 'history';

type Props = {
  open: boolean;
  onToggle: () => void;
  account: PaperAccount;
  positions: Position[];
  orders: WorkingOrder[];
  history: ClosedTrade[];
  activeSymbol: string;
  activeExchange: Exchange;
  tickFor: (symbol: string) => number;
  timezone: string;
  up: string;
  down: string;
  onStartingBalance: (amount: number) => void;
  onReset: () => void;
  onBreakeven: (id: string) => void;
  onPartial: (id: string, fraction: number) => void;
  onClose: (id: string) => void;
  onCloseAll: () => void;
  onCancel: (id: string) => void;
  onCancelAll: () => void;
};

export function ExecutionDock(props: Props) {
  const [tab, setTab] = useState<Tab>('positions');
  const [confirm, setConfirm] = useState(false);
  const [balance, setBalance] = useState(String(props.account.startingBalance));
  useEffect(() => {
    setBalance(String(props.account.startingBalance));
  }, [props.account.startingBalance]);
  const stats = historyStats(props.history);
  const kindLabel: Record<WorkingOrder['kind'], string> = { limit: 'Limit', stop: 'Stop', tp: 'Target' };

  return (
    <section className={props.open ? 'dock' : 'dock collapsed'} data-testid="execution-dock" aria-label="Execution">
      <header className="dock-head">
        <button type="button" className="dock-toggle" aria-expanded={props.open} onClick={props.onToggle}>
          {props.open ? '▾' : '▸'} Execution
        </button>
        <span className="paper-pill">Paper</span>
        <div className="dock-tabs" role="tablist">
          <button type="button" role="tab" aria-selected={tab === 'positions'} className={tab === 'positions' ? 'on' : ''} data-testid="dock-tab-positions" onClick={() => { setTab('positions'); if (!props.open) props.onToggle(); }}>
            Positions {props.positions.length}
          </button>
          <button type="button" role="tab" aria-selected={tab === 'orders'} className={tab === 'orders' ? 'on' : ''} data-testid="dock-tab-orders" onClick={() => { setTab('orders'); if (!props.open) props.onToggle(); }}>
            Orders {props.orders.length}
          </button>
          <button type="button" role="tab" aria-selected={tab === 'history'} className={tab === 'history' ? 'on' : ''} data-testid="dock-tab-history" onClick={() => { setTab('history'); if (!props.open) props.onToggle(); }}>
            History {props.history.length}
          </button>
        </div>
        <div className="dock-actions">
          <span className="muted">Equity <b className="num">{formatUsd(props.account.equity)}</b></span>
          <label className="start-bal">
            Start
            <input
              aria-label="Starting balance"
              inputMode="decimal"
              value={balance}
              onChange={(event) => setBalance(event.target.value)}
              onBlur={() => {
                const next = Number(balance.replace(/,/g, ''));
                if (Number.isFinite(next) && next > 0) props.onStartingBalance(next);
                else setBalance(String(props.account.startingBalance));
              }}
              onKeyDown={(event) => {
                if (event.key === 'Enter') (event.target as HTMLInputElement).blur();
              }}
            />
          </label>
          <button type="button" disabled={!props.positions.length} onClick={props.onCloseAll}>Close all</button>
          <button type="button" disabled={!props.orders.length} onClick={props.onCancelAll}>Cancel all</button>
          <button type="button" onClick={() => setConfirm((value) => !value)}>Reset</button>
          {confirm ? (
            <span className="dock-confirm">
              Reset paper account?
              <button type="button" onClick={() => setConfirm(false)}>No</button>
              <button
                type="button"
                className="danger"
                onClick={() => {
                  setConfirm(false);
                  props.onReset();
                }}
              >
                Reset
              </button>
            </span>
          ) : null}
        </div>
      </header>
      {props.open ? (
        <div className="dock-body" role="tabpanel">
          {tab === 'positions' ? (
            props.positions.length === 0 ? <p className="dock-empty">No open positions. Fills, stops, and targets follow the active chart.</p> : (
              <table>
                <thead>
                  <tr>
                    <th>Symbol</th><th>Side</th><th>Size</th><th>Entry</th><th>Mark</th><th>Liq</th><th>SL</th><th>TP</th><th>uPnL</th><th>ROE</th><th>Risk</th><th />
                  </tr>
                </thead>
                <tbody>
                  {props.positions.map((pos) => {
                    const tick = props.tickFor(pos.symbol);
                    const live = pos.symbol === props.activeSymbol && pos.exchange === props.activeExchange;
                    const risk = openRiskUsd(pos, TAKER_FEE);
                    const color = pos.unrealizedPnl >= 0 ? props.up : props.down;
                    return (
                      <tr key={pos.id} className={live ? 'live' : ''}>
                        <td>{displaySymbol(pos.symbol)}{live ? '' : <em className="muted"> frozen</em>}</td>
                        <td style={{ color: pos.side === 'long' ? props.up : props.down }}>{pos.side === 'long' ? 'Long' : 'Short'}</td>
                        <td className="num">{formatQty(pos.qty)}</td>
                        <td className="num">{formatPrice(pos.entryPrice, tick)}</td>
                        <td className="num">{formatPrice(pos.markPrice, tick)}</td>
                        <td className="num">{formatPrice(pos.liquidationPrice, tick)}</td>
                        <td className="num">{pos.stopLoss == null ? '—' : formatPrice(pos.stopLoss, tick)}</td>
                        <td className="num">{pos.takeProfit == null ? '—' : formatPrice(pos.takeProfit, tick)}</td>
                        <td className="num" style={{ color }}>{formatUsd(pos.unrealizedPnl)}</td>
                        <td className="num" style={{ color }}>{formatChange(pos.roePct)}</td>
                        <td className="num">{risk == null ? '—' : formatUsd(risk)}</td>
                        <td className="row-actions">
                          <button type="button" onClick={() => props.onBreakeven(pos.id)}>BE</button>
                          <button type="button" onClick={() => props.onPartial(pos.id, 0.25)}>25%</button>
                          <button type="button" onClick={() => props.onPartial(pos.id, 0.5)}>50%</button>
                          <button type="button" onClick={() => props.onPartial(pos.id, 0.75)}>75%</button>
                          <button type="button" className="danger" onClick={() => props.onClose(pos.id)}>Close</button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )
          ) : null}
          {tab === 'orders' ? (
            props.orders.length === 0 ? <p className="dock-empty">No working orders.</p> : (
              <table>
                <thead>
                  <tr>
                    <th>Symbol</th><th>Type</th><th>Side</th><th>Qty</th><th>Price</th><th>Flags</th><th />
                  </tr>
                </thead>
                <tbody>
                  {props.orders.map((order) => (
                    <tr key={order.id}>
                      <td>{displaySymbol(order.symbol)}</td>
                      <td>{kindLabel[order.kind]}</td>
                      <td style={{ color: order.side === 'long' ? props.up : props.down }}>{order.side === 'long' ? 'Long' : 'Short'}</td>
                      <td className="num">{formatQty(order.qty)}</td>
                      <td className="num">{formatPrice(order.price, props.tickFor(order.symbol))}</td>
                      <td className="muted">{[order.reduceOnly ? 'Reduce' : '', order.postOnly ? 'Post' : ''].filter(Boolean).join(' · ') || '—'}</td>
                      <td><button type="button" onClick={() => props.onCancel(order.id)}>Cancel</button></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )
          ) : null}
          {tab === 'history' ? (
            <>
              <div className="hist-stats">
                <span>Trades <b className="num">{stats.count}</b></span>
                <span>Win rate <b className="num">{stats.count ? `${(stats.winRate * 100).toFixed(1)}%` : '—'}</b></span>
                <span>Net <b className="num" style={{ color: stats.net >= 0 ? props.up : props.down }}>{formatUsd(stats.net)}</b></span>
                <span>Fees <b className="num">{formatUsd(stats.fees)}</b></span>
              </div>
              {props.history.length === 0 ? <p className="dock-empty">Closed trades land here with R, fees, and realized PnL.</p> : (
                <table>
                  <thead>
                    <tr>
                      <th>Time</th><th>Symbol</th><th>Side</th><th>Qty</th><th>Entry</th><th>Exit</th><th>PnL</th><th>R</th><th>Fees</th><th>Reason</th>
                    </tr>
                  </thead>
                  <tbody>
                    {props.history.map((trade) => (
                      <tr key={trade.id}>
                        <td>{formatDateTime(trade.closedAt / 1000, props.timezone)}</td>
                        <td>{displaySymbol(trade.symbol)}</td>
                        <td style={{ color: trade.side === 'long' ? props.up : props.down }}>{trade.side === 'long' ? 'Long' : 'Short'}</td>
                        <td className="num">{formatQty(trade.qty)}</td>
                        <td className="num">{formatPrice(trade.entryPrice, props.tickFor(trade.symbol))}</td>
                        <td className="num">{formatPrice(trade.exitPrice, props.tickFor(trade.symbol))}</td>
                        <td className="num" style={{ color: trade.realizedPnl >= 0 ? props.up : props.down }}>{formatUsd(trade.realizedPnl)}</td>
                        <td className="num">{formatR(trade.rMultiple)}</td>
                        <td className="num">{formatUsd(trade.fees)}</td>
                        <td>{trade.reason}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
