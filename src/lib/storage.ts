import { DEFAULT_SETTINGS, defaultWatch } from '../defaults';
import type { ChartSettings, Drawing, Exchange, IntervalId } from '../types';
import { isHexColor } from './format';
import { sanitizeDrawings } from './drawings';
import { DEFAULT_PLANNER, type PlannerPrefs } from './risk';

const PREFIX = 'perps-chart.v1';

export type Session = {
  exchange: Exchange;
  symbol: string;
  interval: IntervalId;
  volume: boolean;
  magnet: boolean;
  drawingsVisible: boolean;
  watchlistOpen: boolean;
  ticketOpen: boolean;
  dockOpen: boolean;
};

export type Backup = {
  version: 1;
  exportedAt: string;
  settings?: ChartSettings;
  watchlists?: Partial<Record<Exchange, string[]>>;
  drawings?: Record<string, Drawing[]>;
};

const DEFAULT_SESSION: Session = {
  exchange: 'binance',
  symbol: 'BTCUSDT',
  interval: '15m',
  volume: true,
  magnet: false,
  drawingsVisible: true,
  watchlistOpen: true,
  ticketOpen: true,
  dockOpen: true,
};

function readJson(key: string): unknown {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function writeJson(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* ignore quota */
  }
}

export function drawingKey(exchange: Exchange, symbol: string): string {
  return `${exchange}:${symbol}`;
}

export function loadDrawings(exchange: Exchange, symbol: string): Drawing[] {
  return sanitizeDrawings(readJson(`${PREFIX}.drawings.${drawingKey(exchange, symbol)}`));
}

export function saveDrawings(exchange: Exchange, symbol: string, drawings: Drawing[]) {
  writeJson(`${PREFIX}.drawings.${drawingKey(exchange, symbol)}`, drawings);
}

function cleanSettings(value: unknown): ChartSettings {
  const source = value && typeof value === 'object' ? (value as Partial<ChartSettings>) : {};
  const next: ChartSettings = { ...DEFAULT_SETTINGS };
  (Object.keys(DEFAULT_SETTINGS) as (keyof ChartSettings)[]).forEach((key) => {
    const incoming = source[key];
    if (typeof DEFAULT_SETTINGS[key] === 'string' && key !== 'crosshairStyle' && key !== 'timezone') {
      if (typeof incoming === 'string' && isHexColor(incoming)) (next[key] as string) = incoming;
      return;
    }
    if (key === 'crosshairStyle' && (incoming === 'solid' || incoming === 'dashed' || incoming === 'dotted')) {
      next.crosshairStyle = incoming;
    }
    if (key === 'gridVisible' && typeof incoming === 'boolean') next.gridVisible = incoming;
    if (key === 'volumeOpacity' && typeof incoming === 'number' && incoming >= 0.05 && incoming <= 1) {
      next.volumeOpacity = incoming;
    }
    if (key === 'timezone' && typeof incoming === 'string') {
      try {
        Intl.DateTimeFormat(undefined, { timeZone: incoming });
        next.timezone = incoming;
      } catch {
        /* keep default */
      }
    }
  });
  return next;
}

export function loadSettings(): ChartSettings {
  return cleanSettings(readJson(`${PREFIX}.settings`));
}

export function saveSettings(settings: ChartSettings) {
  writeJson(`${PREFIX}.settings`, settings);
}

export function loadSession(): Session {
  const raw = readJson(`${PREFIX}.session`);
  if (!raw || typeof raw !== 'object') return { ...DEFAULT_SESSION };
  const item = raw as Partial<Session>;
  const intervals: IntervalId[] = ['1m', '5m', '15m', '30m', '1h', '4h', '1D', '1W'];
  return {
    exchange: item.exchange === 'toobit' ? 'toobit' : 'binance',
    symbol: typeof item.symbol === 'string' && item.symbol ? item.symbol : DEFAULT_SESSION.symbol,
    interval: intervals.includes(item.interval as IntervalId) ? (item.interval as IntervalId) : '15m',
    volume: item.volume !== false,
    magnet: item.magnet === true,
    drawingsVisible: item.drawingsVisible !== false,
    watchlistOpen: item.watchlistOpen !== false,
    ticketOpen: item.ticketOpen !== false,
    dockOpen: item.dockOpen !== false,
  };
}

export function saveSession(session: Session) {
  writeJson(`${PREFIX}.session`, session);
}

function cleanList(value: unknown, exchange: Exchange): string[] {
  if (!Array.isArray(value)) return defaultWatch(exchange);
  const list = value.filter((item): item is string => typeof item === 'string' && item.length > 0 && item.length < 40);
  return list.length ? [...new Set(list)] : defaultWatch(exchange);
}

export function loadWatchlists(): Record<Exchange, string[]> {
  const raw = readJson(`${PREFIX}.watchlists`);
  const record = raw && typeof raw === 'object' ? (raw as Partial<Record<Exchange, unknown>>) : {};
  return {
    binance: cleanList(record.binance, 'binance'),
    toobit: cleanList(record.toobit, 'toobit'),
  };
}

export function saveWatchlists(lists: Record<Exchange, string[]>) {
  writeJson(`${PREFIX}.watchlists`, lists);
}

function finiteIn(value: unknown, min: number, max: number, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max ? value : fallback;
}

export function loadPlanner(): PlannerPrefs {
  const raw = readJson(`${PREFIX}.planner`);
  if (!raw || typeof raw !== 'object') return { ...DEFAULT_PLANNER };
  const item = raw as Partial<PlannerPrefs>;
  return {
    riskMode: item.riskMode === 'fixed' ? 'fixed' : 'percent',
    riskPercent: finiteIn(item.riskPercent, 0.01, 100, DEFAULT_PLANNER.riskPercent),
    riskUsd: finiteIn(item.riskUsd, 0.01, 1e12, DEFAULT_PLANNER.riskUsd),
    orderType: item.orderType === 'limit' ? 'limit' : 'market',
    postOnly: item.postOnly === true,
    reduceOnly: item.reduceOnly === true,
    leverageMode: item.leverageMode === 'manual' ? 'manual' : 'auto',
    leverage: finiteIn(item.leverage, 1, 125, DEFAULT_PLANNER.leverage),
  };
}

export function savePlanner(prefs: PlannerPrefs) {
  writeJson(`${PREFIX}.planner`, prefs);
}

export function exportBackup(): Backup {
  const drawings: Record<string, Drawing[]> = {};
  const marker = `${PREFIX}.drawings.`;
  for (let i = 0; i < localStorage.length; i += 1) {
    const key = localStorage.key(i);
    if (!key?.startsWith(marker)) continue;
    const id = key.slice(marker.length);
    const list = sanitizeDrawings(readJson(key));
    if (list.length) drawings[id] = list;
  }
  return {
    version: 1,
    exportedAt: new Date().toISOString(),
    settings: loadSettings(),
    watchlists: loadWatchlists(),
    drawings,
  };
}

export function importBackup(value: unknown): { settings?: ChartSettings; watchlists?: Record<Exchange, string[]> } {
  if (!value || typeof value !== 'object') throw new Error('Backup is not a JSON object');
  const backup = value as Backup;
  if (backup.version !== 1) throw new Error('Unsupported backup version');
  const drawings = backup.drawings && typeof backup.drawings === 'object' ? backup.drawings : {};
  for (const [key, list] of Object.entries(drawings)) {
    if (!/^(binance|toobit):[A-Z0-9-]{3,40}$/.test(key)) continue;
    writeJson(`${PREFIX}.drawings.${key}`, sanitizeDrawings(list));
  }
  const settings = backup.settings ? cleanSettings(backup.settings) : undefined;
  if (settings) saveSettings(settings);
  let watchlists: Record<Exchange, string[]> | undefined;
  if (backup.watchlists && typeof backup.watchlists === 'object') {
    watchlists = {
      binance: cleanList(backup.watchlists.binance, 'binance'),
      toobit: cleanList(backup.watchlists.toobit, 'toobit'),
    };
    saveWatchlists(watchlists);
  }
  return { settings, watchlists };
}
