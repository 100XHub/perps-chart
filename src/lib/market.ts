import { defaultWatch, displaySymbol, intervalSpec } from '../defaults';
import type { Candle, Exchange, IntervalId, MarketSymbol, Quote } from '../types';
import { parseKlineRows } from './candles';
import { ratioToPercent } from './format';

export type Query = Record<string, string | number | undefined>;

export function apiErrorMessage(data: unknown): string | null {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return null;
  const record = data as Record<string, unknown>;
  if (typeof record.message === 'string' && record.error === true) return record.message;
  if (typeof record.msg !== 'string' || typeof record.code !== 'number') return null;
  if ('symbols' in record || 'contracts' in record || 'symbol' in record || 'lastPrice' in record) {
    return null;
  }
  return record.msg;
}

function queryString(params: Query): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === '') continue;
    search.set(key, String(value));
  }
  const text = search.toString();
  return text ? `?${text}` : '';
}

export const TOOBIT_STATIC_NOTICE =
  "Toobit Perps requires a server proxy and isn't available on static GitHub Pages yet—use Binance Perps here.";

const BINANCE_DIRECT_HOSTS = ['https://fapi.binance.com', 'https://www.binance.com'];

/**
 * Static hosting (e.g. GitHub Pages) has no /api/ex proxy.
 * - VITE_STATIC_MODE=true forces static mode at build time.
 * - Otherwise we start in proxy mode and switch to direct mode when /api/ex
 *   answers with a 404 or a non-JSON body (what a static host returns).
 */
function envStatic(): boolean {
  try {
    return String(import.meta.env?.VITE_STATIC_MODE ?? '') === 'true';
  } catch {
    return false;
  }
}

function hostedStatically(): boolean {
  try {
    const host = window.location.hostname;
    return host === 'github.io' || host.endsWith('.github.io');
  } catch {
    return false;
  }
}

let directMode = envStatic() || hostedStatically();
let preferredBinanceHost = 0;

export function isStaticMode(): boolean {
  return directMode;
}

export function toobitUnavailable(): boolean {
  return directMode;
}

function tryParse(text: string): { ok: boolean; data: unknown } {
  if (!text) return { ok: true, data: null };
  try {
    return { ok: true, data: JSON.parse(text) };
  } catch {
    return { ok: false, data: null };
  }
}

function checkPayload(response: Response, data: unknown): unknown {
  const message = apiErrorMessage(data);
  if (!response.ok) throw new Error(message || `Market request failed (${response.status})`);
  if (message) throw new Error(message);
  return data;
}

function isRestricted(status: number, text: string): boolean {
  return status === 451 || text.includes('restricted location');
}

function isAbortLike(error: unknown): boolean {
  return error instanceof Error && (error.name === 'AbortError' || error.name === 'TimeoutError');
}

async function fetchBinanceDirect(pathname: string, query: string, signal: AbortSignal): Promise<unknown> {
  let lastError: unknown = null;
  const order = [preferredBinanceHost, 1 - preferredBinanceHost];
  for (const index of order) {
    const host = BINANCE_DIRECT_HOSTS[index];
    try {
      const response = await fetch(`${host}${pathname}${query}`, { signal });
      const text = await response.text();
      if (isRestricted(response.status, text)) {
        lastError = new Error('Binance is not available from this location');
        continue;
      }
      const parsed = tryParse(text);
      if (!parsed.ok) {
        lastError = new Error('Binance returned a non-JSON response');
        continue;
      }
      if (response.status >= 500) {
        lastError = new Error(`Binance request failed (${response.status})`);
        continue;
      }
      preferredBinanceHost = index;
      return checkPayload(response, parsed.data);
    } catch (error) {
      if (isAbortLike(error)) throw error;
      lastError = error;
    }
  }
  throw lastError instanceof Error ? lastError : new Error('Binance request failed');
}

export async function fetchJson(
  exchange: Exchange,
  pathname: string,
  params: Query,
  signal?: AbortSignal,
): Promise<unknown> {
  const timeout = AbortSignal.timeout(20000);
  const composed = signal ? AbortSignal.any([signal, timeout]) : timeout;
  const query = queryString(params);
  if (directMode) {
    if (exchange === 'toobit') throw new Error(TOOBIT_STATIC_NOTICE);
    return fetchBinanceDirect(pathname, query, composed);
  }
  let response: Response;
  try {
    response = await fetch(`/api/ex/${exchange}${pathname}${query}`, { signal: composed });
  } catch (error) {
    if (isAbortLike(error)) throw error;
    directMode = true;
    if (exchange === 'toobit') throw new Error(TOOBIT_STATIC_NOTICE);
    return fetchBinanceDirect(pathname, query, composed);
  }
  const text = await response.text();
  const parsed = tryParse(text);
  const proxyError =
    parsed.data && typeof parsed.data === 'object' && !Array.isArray(parsed.data) && 'error' in (parsed.data as object);
  const proxyMissing = !parsed.ok || (response.status === 404 && !proxyError);
  if (proxyMissing) {
    directMode = true;
    if (exchange === 'toobit') throw new Error(TOOBIT_STATIC_NOTICE);
    return fetchBinanceDirect(pathname, query, composed);
  }
  return checkPayload(response, parsed.data);
}

export async function fetchKlines(
  exchange: Exchange,
  symbol: string,
  interval: IntervalId,
  range: { limit?: number; startTime?: number; endTime?: number },
  signal?: AbortSignal,
): Promise<Candle[]> {
  const spec = intervalSpec(interval);
  const params: Query = {
    symbol,
    interval: exchange === 'binance' ? spec.binance : spec.toobit,
    limit: range.limit ?? 600,
  };
  if (range.startTime != null) params.startTime = Math.floor(range.startTime);
  if (range.endTime != null) params.endTime = Math.floor(range.endTime);
  if (exchange === 'toobit' && params.startTime != null && params.endTime == null) {
    params.endTime = Date.now();
  }
  const path = exchange === 'binance' ? '/fapi/v1/klines' : '/quote/v1/klines';
  const data = await fetchJson(exchange, path, params, signal);
  return parseKlineRows(data);
}

function tickFromFilters(filters: unknown): number {
  if (!Array.isArray(filters)) return 0.01;
  const price = filters.find(
    (item) => item && typeof item === 'object' && (item as { filterType?: string }).filterType === 'PRICE_FILTER',
  ) as { tickSize?: string } | undefined;
  const tick = Number(price?.tickSize);
  return Number.isFinite(tick) && tick > 0 ? tick : 0.01;
}

export function parseBinanceSymbols(data: unknown): MarketSymbol[] {
  const symbols = (data as { symbols?: unknown[] } | null)?.symbols;
  if (!Array.isArray(symbols)) return [];
  const out: MarketSymbol[] = [];
  for (const raw of symbols) {
    if (!raw || typeof raw !== 'object') continue;
    const item = raw as Record<string, unknown>;
    if (item.contractType !== 'PERPETUAL') continue;
    if (item.quoteAsset !== 'USDT') continue;
    if (item.status !== 'TRADING') continue;
    if (item.marginAsset && item.marginAsset !== 'USDT') continue;
    const symbol = String(item.symbol || '');
    if (!symbol.endsWith('USDT')) continue;
    out.push({
      symbol,
      display: symbol,
      base: String(item.baseAsset || symbol.replace(/USDT$/, '')),
      quote: 'USDT',
      tickSize: tickFromFilters(item.filters),
    });
  }
  out.sort((a, b) => a.display.localeCompare(b.display));
  return out;
}

export function parseToobitSymbols(data: unknown): MarketSymbol[] {
  const contracts = (data as { contracts?: unknown[] } | null)?.contracts;
  if (!Array.isArray(contracts)) return [];
  const out: MarketSymbol[] = [];
  for (const raw of contracts) {
    if (!raw || typeof raw !== 'object') continue;
    const item = raw as Record<string, unknown>;
    if (item.status !== 'TRADING' || item.inverse) continue;
    if (item.quoteAsset !== 'USDT' || item.marginToken !== 'USDT') continue;
    const symbol = String(item.symbol || '');
    if (!symbol.endsWith('-SWAP-USDT')) continue;
    const display = displaySymbol(symbol);
    out.push({
      symbol,
      display,
      base: String(item.underlying || display.replace(/USDT$/, '')),
      quote: 'USDT',
      tickSize: tickFromFilters(item.filters),
    });
  }
  out.sort((a, b) => a.display.localeCompare(b.display));
  return out;
}

export async function fetchSymbols(exchange: Exchange, signal?: AbortSignal): Promise<MarketSymbol[]> {
  const data = await fetchJson(
    exchange,
    exchange === 'binance' ? '/fapi/v1/exchangeInfo' : '/api/v1/exchangeInfo',
    {},
    signal,
  );
  const parsed = exchange === 'binance' ? parseBinanceSymbols(data) : parseToobitSymbols(data);
  if (!parsed.length) throw new Error('No active USDT perpetual contracts');
  return parsed;
}

export function fallbackSymbols(exchange: Exchange): MarketSymbol[] {
  return defaultWatch(exchange).map((symbol) => ({
    symbol,
    display: displaySymbol(symbol),
    base: displaySymbol(symbol).replace(/USDT$/, ''),
    quote: 'USDT',
    tickSize: symbol.startsWith('BTC') ? 0.1 : 0.01,
  }));
}

function num(value: unknown): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

export function parseBinanceQuotes(data: unknown): Record<string, Quote> {
  const rows = Array.isArray(data) ? data : data ? [data] : [];
  const out: Record<string, Quote> = {};
  for (const raw of rows) {
    if (!raw || typeof raw !== 'object') continue;
    const item = raw as Record<string, unknown>;
    const symbol = String(item.symbol || '');
    if (!symbol) continue;
    out[symbol] = {
      symbol,
      last: num(item.lastPrice),
      open: num(item.openPrice),
      high: num(item.highPrice),
      low: num(item.lowPrice),
      changePercent: num(item.priceChangePercent),
      quoteVolume: num(item.quoteVolume),
    };
  }
  return out;
}

export function parseToobitQuotes(data: unknown): Record<string, Quote> {
  const rows = Array.isArray(data) ? data : data ? [data] : [];
  const out: Record<string, Quote> = {};
  for (const raw of rows) {
    if (!raw || typeof raw !== 'object') continue;
    const item = raw as Record<string, unknown>;
    const symbol = String(item.s || item.symbol || '');
    if (!symbol) continue;
    const open = num(item.o);
    const last = num(item.c);
    out[symbol] = {
      symbol,
      last,
      open,
      high: num(item.h),
      low: num(item.l),
      changePercent: ratioToPercent(num(item.pcp), open, last),
      quoteVolume: num(item.qv),
    };
  }
  return out;
}

export async function fetchQuotes(exchange: Exchange, signal?: AbortSignal): Promise<Record<string, Quote>> {
  const data = await fetchJson(
    exchange,
    exchange === 'binance' ? '/fapi/v1/ticker/24hr' : '/quote/v1/contract/ticker/24hr',
    {},
    signal,
  );
  return exchange === 'binance' ? parseBinanceQuotes(data) : parseToobitQuotes(data);
}

export type Funding = { rate: number; nextTime: number | null };

export function parseFunding(exchange: Exchange, data: unknown, symbol: string): Funding | null {
  if (exchange === 'binance') {
    const item = (Array.isArray(data) ? data[0] : data) as Record<string, unknown> | null;
    if (!item || typeof item !== 'object') return null;
    const rate = Number(item.lastFundingRate);
    if (!Number.isFinite(rate)) return null;
    const next = Number(item.nextFundingTime);
    return { rate, nextTime: Number.isFinite(next) ? next : null };
  }
  const rows = Array.isArray(data) ? data : [];
  const item = rows.find((row) => row && typeof row === 'object' && (row as { symbol?: string }).symbol === symbol) as
    | Record<string, unknown>
    | undefined;
  const picked = item ?? (rows[0] as Record<string, unknown> | undefined);
  if (!picked) return null;
  const rate = Number(picked.rate);
  if (!Number.isFinite(rate)) return null;
  const next = Number(picked.nextFundingTime);
  return { rate, nextTime: Number.isFinite(next) ? next : null };
}

export async function fetchFunding(exchange: Exchange, symbol: string, signal?: AbortSignal): Promise<Funding | null> {
  const data = await fetchJson(
    exchange,
    exchange === 'binance' ? '/fapi/v1/premiumIndex' : '/api/v1/futures/fundingRate',
    { symbol },
    signal,
  );
  return parseFunding(exchange, data, symbol);
}

export function filterSymbols(symbols: MarketSymbol[], query: string, popular: string[]): MarketSymbol[] {
  const needle = query.trim().toUpperCase().replace(/[-_\s/]/g, '');
  if (!needle) {
    const rank = new Map(popular.map((symbol, index) => [symbol, index]));
    return symbols
      .slice()
      .sort((a, b) => {
        const ar = rank.has(a.display) ? rank.get(a.display)! : 1000;
        const br = rank.has(b.display) ? rank.get(b.display)! : 1000;
        if (ar !== br) return ar - br;
        return a.display.localeCompare(b.display);
      })
      .slice(0, 80);
  }
  const scored: { symbol: MarketSymbol; score: number }[] = [];
  for (const symbol of symbols) {
    const display = symbol.display.toUpperCase();
    const raw = symbol.symbol.toUpperCase().replace(/-/g, '');
    const base = symbol.base.toUpperCase();
    let score = 0;
    if (display === needle || base === needle) score = 100;
    else if (display.startsWith(needle) || base.startsWith(needle)) score = 80;
    else if (display.includes(needle) || raw.includes(needle)) score = 40;
    else continue;
    scored.push({ symbol, score });
  }
  scored.sort((a, b) => b.score - a.score || a.symbol.display.localeCompare(b.symbol.display));
  return scored.slice(0, 80).map((item) => item.symbol);
}

export function binanceStreamUrl(symbol: string, interval: string, variant: number): string {
  const streams = `${symbol.toLowerCase()}@kline_${interval}/${symbol.toLowerCase()}@markPrice@1s`;
  if (variant % 2 === 0) return `wss://fstream.binance.com/market/stream?streams=${streams}`;
  return `wss://fstream.binance.com/stream?streams=${streams}`;
}

export const TOOBIT_WS = 'wss://stream.toobit.com/quote/ws/v1';
