import { useEffect, useMemo, useRef, useState } from 'react';
import { POPULAR } from '../defaults';
import { filterSymbols } from '../lib/market';
import type { MarketSymbol } from '../types';

type Props = {
  symbols: MarketSymbol[];
  onSelect: (symbol: MarketSymbol) => void;
  onClose: () => void;
  placeholder?: string;
};

export function SymbolSearch({ symbols, onSelect, onClose, placeholder = 'Search USDT perps' }: Props) {
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const results = useMemo(() => filterSymbols(symbols, query, POPULAR), [symbols, query]);

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  useEffect(() => {
    setActive(0);
  }, [query]);

  useEffect(() => {
    const onPointer = (event: PointerEvent) => {
      const target = event.target;
      if (target instanceof Node && inputRef.current?.closest('.symbol-pop')?.contains(target)) return;
      onClose();
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    document.addEventListener('pointerdown', onPointer, true);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onPointer, true);
      document.removeEventListener('keydown', onKey);
    };
  }, [onClose]);

  return (
    <div className="symbol-pop" data-testid="symbol-search">
      <input
        ref={inputRef}
        value={query}
        placeholder={placeholder}
        aria-label="Search symbols"
        onChange={(event) => setQuery(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'ArrowDown') {
            event.preventDefault();
            setActive((value) => Math.min(results.length - 1, value + 1));
          } else if (event.key === 'ArrowUp') {
            event.preventDefault();
            setActive((value) => Math.max(0, value - 1));
          } else if (event.key === 'Enter' && results[active]) {
            event.preventDefault();
            onSelect(results[active]);
          }
        }}
      />
      <div className="symbol-list" role="listbox">
        {results.length === 0 ? <div className="symbol-empty">No matching contracts</div> : null}
        {results.map((symbol, index) => (
          <button
            key={symbol.symbol}
            type="button"
            role="option"
            className={index === active ? 'active' : ''}
            onMouseEnter={() => setActive(index)}
            onClick={() => onSelect(symbol)}
          >
            <span>
              <strong>{symbol.display}</strong>
              {symbol.symbol !== symbol.display ? <small>{symbol.symbol}</small> : null}
            </span>
            <em>{symbol.base}</em>
          </button>
        ))}
      </div>
      <div className="symbol-foot">{symbols.length ? `${symbols.length} contracts` : 'Loading contracts…'}</div>
    </div>
  );
}
