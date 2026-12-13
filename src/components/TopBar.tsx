import { useState } from 'react';
import { INTERVALS, displaySymbol } from '../defaults';
import { formatChange, formatCountdown, formatFunding, formatPrice, formatUsd, formatVolume } from '../lib/format';
import type { ChartSettings, ConnStatus, Exchange, IntervalId, MarketSymbol } from '../types';
import { IconSettings } from './icons';
import { SymbolSearch } from './SymbolSearch';

type Props = {
  exchange: Exchange;
  onExchange: (exchange: Exchange) => void;
  symbol: string;
  symbols: MarketSymbol[];
  onSymbol: (symbol: string) => void;
  interval: IntervalId;
  onInterval: (interval: IntervalId) => void;
  volumeOn: boolean;
  onVolume: () => void;
  onSettings: () => void;
  watchlistOpen: boolean;
  onWatchlist: () => void;
  ticketOpen: boolean;
  onTicket: () => void;
  equity: number;
  status: ConnStatus;
  detail: string;
  last: number | null;
  changePercent: number | null;
  quoteVolume: number | null;
  funding: number | null;
  nextFundingTime: number | null;
  tick: number;
  settings: ChartSettings;
};

export function TopBar(props: Props) {
  const [searchOpen, setSearchOpen] = useState(false);
  const up = (props.changePercent ?? 0) >= 0;
  const priceColor = up ? props.settings.upBody : props.settings.downBody;
  const statusTitle = props.detail || (props.status === 'live' ? 'Live market data' : props.status);

  return (
    <header className="topbar">
      <div className="brand" aria-hidden="true">
        <span className="brand-mark" />
        PERPS
      </div>
      <div className="seg" role="tablist" aria-label="Exchange">
        <button
          type="button"
          data-testid="exchange-binance"
          className={props.exchange === 'binance' ? 'on' : ''}
          onClick={() => props.onExchange('binance')}
        >
          Binance Perps
        </button>
        <button
          type="button"
          data-testid="exchange-toobit"
          className={props.exchange === 'toobit' ? 'on' : ''}
          onClick={() => props.onExchange('toobit')}
        >
          Toobit Perps
        </button>
      </div>
      <div className="symbol-wrap">
        <button
          type="button"
          className="symbol-btn"
          data-testid="symbol-button"
          onClick={() => setSearchOpen((open) => !open)}
        >
          <strong>{displaySymbol(props.symbol)}</strong>
          <span>Perp</span>
          <i>▾</i>
        </button>
        {searchOpen ? (
          <SymbolSearch
            symbols={props.symbols}
            onClose={() => setSearchOpen(false)}
            onSelect={(item) => {
              props.onSymbol(item.symbol);
              setSearchOpen(false);
            }}
          />
        ) : null}
      </div>
      <div className="intervals" role="toolbar" aria-label="Timeframe">
        {INTERVALS.map((item) => (
          <button
            key={item.id}
            type="button"
            data-testid={`interval-${item.id}`}
            className={props.interval === item.id ? 'on' : ''}
            onClick={() => props.onInterval(item.id)}
          >
            {item.label}
          </button>
        ))}
      </div>
      <button
        type="button"
        data-testid="volume-toggle"
        className={props.volumeOn ? 'chip on' : 'chip'}
        aria-pressed={props.volumeOn}
        onClick={props.onVolume}
      >
        Volume
      </button>
      <div className="stats">
        <span className="stat-price num" style={{ color: props.last == null ? undefined : priceColor }} data-testid="last-price">
          {props.last == null ? '—' : formatPrice(props.last, props.tick)}
        </span>
        <span className="num" style={{ color: props.changePercent == null ? undefined : priceColor }} data-testid="change">
          {props.changePercent == null ? '—' : formatChange(props.changePercent)}
        </span>
        <span className="muted">
          Vol <b className="num">{props.quoteVolume == null ? '—' : formatVolume(props.quoteVolume)}</b>
        </span>
        <span className="muted" data-testid="funding">
          Funding <b className="num">{props.funding == null ? '—' : formatFunding(props.funding)}</b>
          {props.nextFundingTime ? <em> {formatCountdown(props.nextFundingTime)}</em> : null}
        </span>
      </div>
      <div className="top-actions">
        <span className={`badge ${props.status}`} data-testid="status-badge" title={statusTitle}>
          <i />
          {props.status === 'live' ? 'Live' : props.status === 'reconnecting' ? 'Reconnecting' : props.status === 'offline' ? 'Offline' : 'Connecting'}
        </span>
        <button type="button" className="icon-btn" data-testid="settings-button" aria-label="Chart settings" onClick={props.onSettings}>
          <IconSettings />
        </button>
        <span className="muted" data-testid="equity">
          Equity <b className="num">{formatUsd(props.equity)}</b>
        </span>
        <button
          type="button"
          className={props.ticketOpen ? 'chip on' : 'chip'}
          aria-pressed={props.ticketOpen}
          onClick={props.onTicket}
        >
          Ticket
        </button>
        <button
          type="button"
          className={props.watchlistOpen ? 'chip on' : 'chip'}
          aria-pressed={props.watchlistOpen}
          onClick={props.onWatchlist}
        >
          Watchlist
        </button>
      </div>
    </header>
  );
}
