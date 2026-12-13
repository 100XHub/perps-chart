import type { ChartSettings, Exchange, IntervalId } from './types';

export const POPULAR = ['BTCUSDT', 'ETHUSDT', 'SOLUSDT', 'XRPUSDT', 'DOGEUSDT', 'SUIUSDT', 'BNBUSDT'];

export const TIMEZONES = [
  'Europe/Budapest',
  'UTC',
  'Europe/London',
  'Europe/Berlin',
  'Europe/Paris',
  'America/New_York',
  'America/Chicago',
  'America/Los_Angeles',
  'Asia/Dubai',
  'Asia/Singapore',
  'Asia/Hong_Kong',
  'Asia/Tokyo',
  'Australia/Sydney',
];

export const DEFAULT_SETTINGS: ChartSettings = {
  upBody: '#26a69a',
  downBody: '#ef5350',
  upBorder: '#26a69a',
  downBorder: '#ef5350',
  upWick: '#26a69a',
  downWick: '#ef5350',
  background: '#131722',
  grid: '#2a2e39',
  gridVisible: true,
  crosshair: '#758696',
  crosshairStyle: 'dashed',
  volumeOpacity: 0.55,
  timezone: 'Europe/Budapest',
};

export type IntervalSpec = {
  id: IntervalId;
  label: string;
  binance: string;
  toobit: string;
  sec: number;
};

export const INTERVALS: IntervalSpec[] = [
  { id: '1m', label: '1m', binance: '1m', toobit: '1m', sec: 60 },
  { id: '5m', label: '5m', binance: '5m', toobit: '5m', sec: 300 },
  { id: '15m', label: '15m', binance: '15m', toobit: '15m', sec: 900 },
  { id: '30m', label: '30m', binance: '30m', toobit: '30m', sec: 1800 },
  { id: '1h', label: '1h', binance: '1h', toobit: '1h', sec: 3600 },
  { id: '4h', label: '4h', binance: '4h', toobit: '4h', sec: 14400 },
  { id: '1D', label: '1D', binance: '1d', toobit: '1d', sec: 86400 },
  { id: '1W', label: '1W', binance: '1w', toobit: '1w', sec: 604800 },
];

export function intervalSpec(id: IntervalId): IntervalSpec {
  return INTERVALS.find((item) => item.id === id) ?? INTERVALS[2];
}

export function defaultWatch(exchange: Exchange): string[] {
  if (exchange === 'toobit') return POPULAR.map((symbol) => `${symbol.slice(0, -4)}-SWAP-USDT`);
  return [...POPULAR];
}

export function baseAsset(symbol: string): string {
  if (symbol.includes('-SWAP-')) return symbol.split('-')[0] || symbol;
  if (symbol.endsWith('USDT')) return symbol.slice(0, -4);
  return symbol;
}

export function displaySymbol(symbol: string): string {
  return symbol.replace('-SWAP-', '');
}

export function convertSymbol(symbol: string, to: Exchange): string {
  if (to === 'binance') return symbol.includes('-SWAP-') ? symbol.replace('-SWAP-', '') : symbol;
  if (symbol.includes('-SWAP-')) return symbol;
  if (symbol.endsWith('USDT')) return `${symbol.slice(0, -4)}-SWAP-USDT`;
  return symbol;
}
