import { useState } from 'react';
import { displaySymbol } from '../defaults';
import { formatChange, formatPrice } from '../lib/format';
import type { MarketSymbol, Quote } from '../types';
import { SymbolSearch } from './SymbolSearch';

type Props = {
  open: boolean;
  symbols: string[];
  catalog: MarketSymbol[];
  quotes: Record<string, Quote>;
  active: string;
  up: string;
  down: string;
  onSelect: (symbol: string) => void;
  onAdd: (symbol: string) => void;
  onRemove: (symbol: string) => void;
};

export function Watchlist(props: Props) {
  const [adding, setAdding] = useState(false);
  if (!props.open) return null;
  return (
    <aside className="watchlist" data-testid="watchlist">
      <div className="watch-head">
        <strong>Watchlist</strong>
        <button type="button" onClick={() => setAdding((open) => !open)}>
          Add
        </button>
      </div>
      {adding ? (
        <div className="watch-search">
          <SymbolSearch
            symbols={props.catalog}
            placeholder="Add a contract"
            onClose={() => setAdding(false)}
            onSelect={(item) => {
              props.onAdd(item.symbol);
              setAdding(false);
            }}
          />
        </div>
      ) : null}
      <div className="watch-rows">
        {props.symbols.map((symbol) => {
          const quote = props.quotes[symbol];
          const meta = props.catalog.find((item) => item.symbol === symbol);
          const tick = meta?.tickSize ?? (symbol.startsWith('BTC') ? 0.1 : 0.01);
          const up = (quote?.changePercent ?? 0) >= 0;
          return (
            <div key={symbol} className={symbol === props.active ? 'watch-row active' : 'watch-row'}>
              <button type="button" onClick={() => props.onSelect(symbol)}>
                <span className="watch-sym">{displaySymbol(symbol)}</span>
                <span className="watch-px num">{quote ? formatPrice(quote.last, tick) : '—'}</span>
                <span className="watch-chg num" style={{ color: quote ? (up ? props.up : props.down) : undefined }}>
                  {quote ? formatChange(quote.changePercent) : '—'}
                </span>
              </button>
              <button type="button" className="watch-x" aria-label={`Remove ${displaySymbol(symbol)}`} onClick={() => props.onRemove(symbol)}>
                ×
              </button>
            </div>
          );
        })}
      </div>
    </aside>
  );
}
