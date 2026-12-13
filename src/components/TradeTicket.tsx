import { useEffect, useState } from 'react';
import type { Side } from '../types';
import { formatPrice, formatQty, formatUsd } from '../lib/format';
import type { Position } from '../lib/execution';
import type { PaperAccount } from '../lib/execution';
import { RISK_PRESETS, type PlannerPrefs, type RiskQuote } from '../lib/risk';

type Props = {
  symbolLabel: string;
  base: string;
  tick: number;
  side: Side;
  mark: number | null;
  chartEntry: number | null;
  stop: number | null;
  takeProfit: number | null;
  hasPlan: boolean;
  quote: RiskQuote | null;
  prefs: PlannerPrefs;
  account: PaperAccount;
  position: Position | null;
  engineError: string | null;
  onPrefs: (patch: Partial<PlannerPrefs>) => void;
  onSide: (side: Side) => void;
  onPatch: (patch: { entry?: number; stop?: number; takeProfit?: number }) => void;
  onExecute: () => void;
  onBreakeven: () => void;
  onPartial: (fraction: number) => void;
  onClosePosition: () => void;
  onCollapse: () => void;
};

export function TradeTicket(props: Props) {
  const quote = props.quote;
  const blocked = !quote?.ok;
  const reason = props.engineError || quote?.blockers[0]?.message || null;
  return (
    <aside className="ticket" data-testid="trade-ticket" aria-label="Order ticket">
      <header className="ticket-head">
        <div>
          <strong>Order ticket</strong>
          <span className="paper-pill">Paper</span>
        </div>
        <button type="button" onClick={props.onCollapse} aria-label="Hide order ticket">
          Hide
        </button>
      </header>
      <div className="ticket-scroll">
        <div className="acct-strip">
          <span>Equity <b className="num">{formatUsd(props.account.equity)}</b></span>
          <span>Available <b className="num">{formatUsd(props.account.availableMargin)}</b></span>
          <span>
            uPnL <b className="num" style={{ color: props.account.unrealizedPnl >= 0 ? 'var(--up)' : 'var(--down)' }}>{formatUsd(props.account.unrealizedPnl)}</b>
          </span>
        </div>
        <div className="side-toggle" role="group" aria-label="Trade side">
          <button type="button" className={props.side === 'long' ? 'long on' : 'long'} data-testid="planner-long" onClick={() => props.onSide('long')}>
            Long <kbd>L</kbd>
          </button>
          <button type="button" className={props.side === 'short' ? 'short on' : 'short'} data-testid="planner-short" onClick={() => props.onSide('short')}>
            Short <kbd>S</kbd>
          </button>
        </div>
        <p className="ticket-symbol">{props.symbolLabel}</p>
        {!props.hasPlan ? <p className="hint">Press Long or Short, or draw a position. Entry, stop, and target on the chart size the order.</p> : null}

        <div className="ticket-label">Risk</div>
        <div className="risk-presets">
          {RISK_PRESETS.map((preset) => (
            <button
              key={preset}
              type="button"
              className={props.prefs.riskMode === 'percent' && Math.abs(props.prefs.riskPercent - preset) < 1e-9 ? 'on' : ''}
              onClick={() => props.onPrefs({ riskMode: 'percent', riskPercent: preset })}
            >
              {preset}%
            </button>
          ))}
        </div>
        <div className="ticket-row risk-inputs">
          <label>
            Custom %
            <DraftNumber
              ariaLabel="Custom risk percent"
              value={props.prefs.riskPercent}
              onCommit={(next) => props.onPrefs({ riskMode: 'percent', riskPercent: Math.min(100, Math.max(0.01, next)) })}
            />
          </label>
          <label>
            Fixed $
            <DraftNumber
              ariaLabel="Fixed dollar risk"
              value={props.prefs.riskUsd}
              onCommit={(next) => props.onPrefs({ riskMode: 'fixed', riskUsd: Math.max(0.01, next) })}
            />
          </label>
        </div>

        <div className="ticket-label">Order</div>
        <div className="side-toggle order-type">
          <button type="button" className={props.prefs.orderType === 'market' ? 'on' : ''} onClick={() => props.onPrefs({ orderType: 'market', postOnly: false })}>
            Market
          </button>
          <button type="button" className={props.prefs.orderType === 'limit' ? 'on' : ''} onClick={() => props.onPrefs({ orderType: 'limit' })}>
            Limit
          </button>
        </div>
        <div className="ticket-row">
          <label>
            {props.prefs.orderType === 'market' ? 'Mark' : 'Limit'}
            <PriceField
              ariaLabel={props.prefs.orderType === 'market' ? 'Mark price' : 'Limit price'}
              value={props.prefs.orderType === 'market' ? props.mark : props.chartEntry}
              tick={props.tick}
              readOnly={props.prefs.orderType === 'market' || !props.hasPlan}
              onCommit={(entry) => props.onPatch({ entry })}
            />
          </label>
          <label>
            Stop
            <PriceField ariaLabel="Stop loss" value={props.stop} tick={props.tick} readOnly={!props.hasPlan} onCommit={(stop) => props.onPatch({ stop })} />
          </label>
          <label>
            Target
            <PriceField ariaLabel="Take profit" value={props.takeProfit} tick={props.tick} readOnly={!props.hasPlan} onCommit={(takeProfit) => props.onPatch({ takeProfit })} />
          </label>
        </div>
        <div className="flag-row">
          <label className={props.prefs.orderType === 'market' ? 'off' : ''}>
            <input
              type="checkbox"
              checked={props.prefs.postOnly}
              disabled={props.prefs.orderType === 'market'}
              onChange={(event) => props.onPrefs({ postOnly: event.target.checked })}
            />
            Post-only
          </label>
          <label>
            <input type="checkbox" checked={props.prefs.reduceOnly} onChange={(event) => props.onPrefs({ reduceOnly: event.target.checked })} />
            Reduce-only
          </label>
        </div>

        {quote ? (
          <dl className="quote-grid">
            <div><dt>Size</dt><dd className="num">{formatQty(quote.qty)} {props.base}</dd></div>
            <div><dt>Notional</dt><dd className="num">{formatUsd(quote.notional)}</dd></div>
            <div><dt>R:R</dt><dd className="num">{quote.rr.toFixed(2)}</dd></div>
            <div><dt>Max loss</dt><dd className="num down">{formatUsd(quote.maxLossUsd)} · {quote.maxLossPct.toFixed(2)}%</dd></div>
            <div><dt>Target</dt><dd className="num up">{formatUsd(quote.targetProfitUsd)} · {quote.targetProfitPct.toFixed(2)}%</dd></div>
            <div><dt>Margin</dt><dd className="num">{props.prefs.reduceOnly ? '—' : formatUsd(quote.margin)}</dd></div>
            <div><dt>Liq est.</dt><dd className="num">{Number.isFinite(quote.liquidationPrice) ? formatPrice(quote.liquidationPrice, props.tick) : '—'}</dd></div>
            <div><dt>Fees est.</dt><dd className="num">{formatUsd(quote.estimatedFees, 4)}</dd></div>
          </dl>
        ) : null}

        <div className="ticket-label">Leverage</div>
        <div className="lev-row">
          <button
            type="button"
            className={props.prefs.leverageMode === 'auto' ? 'on' : ''}
            onClick={() => props.onPrefs({ leverageMode: 'auto' })}
          >
            Auto {quote ? `${quote.recommendedLeverage}x` : ''}
          </button>
          <label>
            Manual
            <DraftNumber
              ariaLabel="Manual leverage"
              value={props.prefs.leverageMode === 'manual' ? props.prefs.leverage : quote?.leverage ?? props.prefs.leverage}
              onCommit={(next) => props.onPrefs({ leverageMode: 'manual', leverage: Math.min(125, Math.max(1, Math.round(next))) })}
            />
            <span>x</span>
          </label>
        </div>
        {quote ? <p className="hint">Safe cap {quote.maxSafeLeverage}x. Fees 0.05% taker / 0.02% maker, included in the size. Liq uses 0.40% maintenance, isolated.</p> : null}

        {quote && quote.blockers.length ? (
          <div className="guard block" role="alert">
            {quote.blockers.map((item) => <p key={item.code}>{item.message}</p>)}
          </div>
        ) : null}
        {props.engineError ? <div className="guard block" role="alert"><p>{props.engineError}</p></div> : null}
        {quote && quote.warnings.length ? (
          <div className="guard warn">
            {quote.warnings.map((item) => <p key={item}>{item}</p>)}
          </div>
        ) : null}
      </div>
      <footer className="ticket-foot">
        {props.engineError || (blocked && quote?.blockers[0]) ? <p className="foot-block">{props.engineError || quote?.blockers[0]?.message}</p> : null}
        <button
          type="button"
          className={`ticket-exec ${props.side}`}
          data-testid="execute-trade"
          disabled={blocked || props.mark == null}
          title={reason ?? 'Execute trade'}
          onClick={props.onExecute}
        >
          {props.side === 'long' ? 'Buy / Long' : 'Sell / Short'} · {props.prefs.orderType === 'market' ? 'Market' : 'Limit'}
        </button>
        {props.position ? (
          <div className="manage-row">
            <button type="button" onClick={props.onBreakeven}>BE</button>
            <button type="button" onClick={() => props.onPartial(0.25)}>25%</button>
            <button type="button" onClick={() => props.onPartial(0.5)}>50%</button>
            <button type="button" onClick={() => props.onPartial(0.75)}>75%</button>
            <button type="button" className="danger" onClick={props.onClosePosition}>Close</button>
          </div>
        ) : null}
      </footer>
    </aside>
  );
}

function DraftNumber(props: { ariaLabel: string; value: number; onCommit: (value: number) => void }) {
  const [draft, setDraft] = useState(String(props.value));
  const [focused, setFocused] = useState(false);
  useEffect(() => {
    if (!focused) setDraft(String(props.value));
  }, [props.value, focused]);
  return (
    <input
      aria-label={props.ariaLabel}
      inputMode="decimal"
      value={focused ? draft : String(props.value)}
      onFocus={() => {
        setFocused(true);
        setDraft(String(props.value));
      }}
      onBlur={() => setFocused(false)}
      onChange={(event) => {
        const text = event.target.value;
        setDraft(text);
        if (text.trim() === '' || text === '.' || text === '-' || text.endsWith('.')) return;
        const next = Number(text);
        if (Number.isFinite(next)) props.onCommit(next);
      }}
    />
  );
}

function PriceField(props: { ariaLabel: string; value: number | null; tick: number; readOnly?: boolean; onCommit: (value: number) => void }) {
  const text = props.value != null && Number.isFinite(props.value) ? formatPrice(props.value, props.tick) : '';
  const [draft, setDraft] = useState(text);
  const [focused, setFocused] = useState(false);
  useEffect(() => {
    if (!focused) setDraft(text);
  }, [text, focused]);
  return (
    <input
      aria-label={props.ariaLabel}
      inputMode="decimal"
      readOnly={props.readOnly}
      value={focused ? draft : text}
      onFocus={() => {
        setFocused(true);
        setDraft(props.value != null && Number.isFinite(props.value) ? String(props.value) : '');
      }}
      onChange={(event) => setDraft(event.target.value)}
      onBlur={() => {
        setFocused(false);
        const next = Number(draft.replace(/,/g, ''));
        if (Number.isFinite(next) && next > 0) props.onCommit(next);
      }}
      onKeyDown={(event) => {
        if (event.key === 'Enter') (event.target as HTMLInputElement).blur();
      }}
    />
  );
}
