import { describe, expect, it } from 'vitest';
import { coordinateOnIndex, floatLogicalAt, mergeCandles, parseKlineRows } from './candles';
import { formatDateTime, ratioToPercent } from './format';
import { apiErrorMessage, filterSymbols, parseBinanceQuotes, parseBinanceSymbols, parseFunding, parseToobitQuotes, parseToobitSymbols } from './market';
import type { MarketSymbol } from '../types';

describe('klines', () => {
  it('parses and dedupes exchange rows', () => {
    const candles = parseKlineRows([
      [1_700_000_000_000, '10', '12', '9', '11', '4'],
      [1_700_000_060_000, '11', '13', '10', '12', '5'],
      [1_700_000_060_000, '11', '14', '10', '13', '6'],
    ]);
    expect(candles).toHaveLength(2);
    expect(candles[1]).toMatchObject({ time: 1_700_000_060, close: 13, volume: 6 });
  });

  it('places a time between candles instead of on the left edge', () => {
    const xAt = (index: number) => index * 10;
    expect(coordinateOnIndex(2, xAt)).toBe(20);
    expect(coordinateOnIndex(2.5, xAt)).toBe(25);
    expect(floatLogicalAt(25, 3, xAt)).toBeCloseTo(2.5);
  });

  it('lets newer bars replace the same open time', () => {
    const merged = mergeCandles(
      [{ time: 10, open: 1, high: 2, low: 1, close: 1, volume: 1 }],
      [{ time: 10, open: 1, high: 3, low: 1, close: 2, volume: 4 }],
    );
    expect(merged).toHaveLength(1);
    expect(merged[0].close).toBe(2);
  });
});

describe('symbols and quotes', () => {
  it('keeps Binance USDT perpetuals only', () => {
    const symbols = parseBinanceSymbols({
      symbols: [
        { symbol: 'BTCUSDT', contractType: 'PERPETUAL', quoteAsset: 'USDT', marginAsset: 'USDT', status: 'TRADING', baseAsset: 'BTC', filters: [{ filterType: 'PRICE_FILTER', tickSize: '0.10' }] },
        { symbol: 'BTCUSDT_241227', contractType: 'CURRENT_QUARTER', quoteAsset: 'USDT', status: 'TRADING', baseAsset: 'BTC', filters: [] },
        { symbol: 'BTCUSDC', contractType: 'PERPETUAL', quoteAsset: 'USDC', status: 'TRADING', baseAsset: 'BTC', filters: [] },
      ],
    });
    expect(symbols.map((item) => item.symbol)).toEqual(['BTCUSDT']);
    expect(symbols[0].tickSize).toBeCloseTo(0.1);
  });

  it('keeps Toobit linear USDT swaps and reads ratio percent', () => {
    const symbols = parseToobitSymbols({
      contracts: [
        { symbol: 'BTC-SWAP-USDT', status: 'TRADING', inverse: false, quoteAsset: 'USDT', marginToken: 'USDT', underlying: 'BTC', filters: [{ filterType: 'PRICE_FILTER', tickSize: '0.1' }] },
        { symbol: 'BTC-SWAP', status: 'TRADING', inverse: true, quoteAsset: 'USDT', marginToken: 'BTC', underlying: 'BTC', filters: [] },
      ],
    });
    expect(symbols[0]).toMatchObject({ symbol: 'BTC-SWAP-USDT', display: 'BTCUSDT', base: 'BTC' });
    const quotes = parseToobitQuotes([{ s: 'BTC-SWAP-USDT', c: '47816.5', o: '46494', h: '48277', l: '46459', qv: '1000', pcp: '0.0284' }]);
    expect(quotes['BTC-SWAP-USDT'].changePercent).toBeCloseTo(2.84, 1);
    expect(ratioToPercent(2.84, 100, 102.84)).toBeCloseTo(2.84, 2);
  });

  it('reads Binance percent and funding', () => {
    const quotes = parseBinanceQuotes({ symbol: 'ETHUSDT', lastPrice: '2000', openPrice: '1900', highPrice: '2100', lowPrice: '1800', priceChangePercent: '5.2', quoteVolume: '42' });
    expect(quotes.ETHUSDT.changePercent).toBeCloseTo(5.2);
    expect(parseFunding('binance', { lastFundingRate: '0.0001', nextFundingTime: 123 }, 'BTCUSDT')?.rate).toBeCloseTo(0.0001);
    expect(apiErrorMessage({ code: 0, msg: 'restricted location' })).toMatch(/restricted/);
    expect(apiErrorMessage([{ code: 0 }])).toBeNull();
  });

  it('ranks search matches', () => {
    const symbols: MarketSymbol[] = [
      { symbol: 'SOLUSDT', display: 'SOLUSDT', base: 'SOL', quote: 'USDT', tickSize: 0.01 },
      { symbol: 'BTCUSDT', display: 'BTCUSDT', base: 'BTC', quote: 'USDT', tickSize: 0.1 },
      { symbol: 'ETHUSDT', display: 'ETHUSDT', base: 'ETH', quote: 'USDT', tickSize: 0.01 },
    ];
    expect(filterSymbols(symbols, 'bt', ['BTCUSDT', 'ETHUSDT']).map((item) => item.display)).toEqual(['BTCUSDT']);
    expect(filterSymbols(symbols, '', ['ETHUSDT', 'BTCUSDT'])[0].display).toBe('ETHUSDT');
  });
});

describe('timezones', () => {
  it('formats the same instant differently in Budapest and Tokyo', () => {
    const sec = Date.UTC(2026, 11, 12, 12, 0, 0) / 1000;
    const budapest = formatDateTime(sec, 'Europe/Budapest');
    const tokyo = formatDateTime(sec, 'Asia/Tokyo');
    expect(budapest).not.toBe(tokyo);
    expect(budapest).toContain('13:00');
    expect(tokyo).toContain('21:00');
  });
});
