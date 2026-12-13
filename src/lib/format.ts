import { TickMarkType } from 'lightweight-charts';

export function decimalsFromTick(tick: number): number {
  if (!Number.isFinite(tick) || tick <= 0) return 2;
  const fixed = tick.toFixed(12).replace(/0+$/, '').replace(/\.$/, '');
  const dot = fixed.indexOf('.');
  if (dot === -1) return 0;
  return Math.min(8, fixed.length - dot - 1);
}

export function formatPrice(value: number, tick = 0.01): string {
  if (!Number.isFinite(value)) return '—';
  const digits = decimalsFromTick(tick);
  return value.toLocaleString('en-US', {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
}

export function formatVolume(value: number): string {
  if (!Number.isFinite(value)) return '—';
  const abs = Math.abs(value);
  const sign = value < 0 ? '-' : '';
  if (abs >= 1e12) return `${sign}${(abs / 1e12).toFixed(2)}T`;
  if (abs >= 1e9) return `${sign}${(abs / 1e9).toFixed(2)}B`;
  if (abs >= 1e6) return `${sign}${(abs / 1e6).toFixed(2)}M`;
  if (abs >= 1e3) return `${sign}${(abs / 1e3).toFixed(2)}K`;
  return `${sign}${abs.toFixed(2)}`;
}

export function formatUsd(value: number, digits = 2): string {
  if (!Number.isFinite(value)) return '—';
  const abs = Math.abs(value).toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits });
  return value < 0 ? `−$${abs}` : `$${abs}`;
}

export function formatQty(value: number): string {
  if (!Number.isFinite(value)) return '—';
  const abs = Math.abs(value);
  const digits = abs >= 1000 ? 2 : abs >= 1 ? 3 : abs >= 0.01 ? 4 : 6;
  const text = abs.toLocaleString('en-US', { maximumFractionDigits: digits });
  return value < 0 ? `−${text}` : text;
}

export function formatR(value: number | null): string {
  if (value == null || !Number.isFinite(value)) return '—';
  const sign = value > 0 ? '+' : '';
  return `${sign}${value.toFixed(2)}R`;
}

export function formatChange(pct: number): string {
  if (!Number.isFinite(pct)) return '—';
  const sign = pct > 0 ? '+' : '';
  return `${sign}${pct.toFixed(2)}%`;
}

export function formatFunding(rate: number): string {
  if (!Number.isFinite(rate)) return '—';
  return `${(rate * 100).toFixed(4)}%`;
}

export function formatCountdown(targetMs: number, now = Date.now()): string {
  const delta = targetMs - now;
  if (!Number.isFinite(delta)) return '';
  if (delta <= 0) return 'soon';
  const hours = Math.floor(delta / 3_600_000);
  const minutes = Math.floor((delta % 3_600_000) / 60_000);
  if (hours > 0) return `${hours}h ${minutes}m`;
  return `${minutes}m`;
}

export function formatDateTime(sec: number, timeZone: string): string {
  const date = new Date(sec * 1000);
  try {
    return new Intl.DateTimeFormat('en-GB', {
      timeZone,
      year: 'numeric',
      month: 'short',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    }).format(date);
  } catch {
    return date.toISOString().slice(0, 16).replace('T', ' ');
  }
}

export function formatTick(sec: number, tickType: TickMarkType, timeZone: string): string {
  const date = new Date(sec * 1000);
  const base: Intl.DateTimeFormatOptions = { timeZone, hourCycle: 'h23' };
  try {
    if (tickType === TickMarkType.Year) base.year = 'numeric';
    else if (tickType === TickMarkType.Month) base.month = 'short';
    else if (tickType === TickMarkType.DayOfMonth) {
      base.day = '2-digit';
      base.month = 'short';
    } else {
      base.hour = '2-digit';
      base.minute = '2-digit';
    }
    return new Intl.DateTimeFormat('en-GB', base).format(date);
  } catch {
    return formatDateTime(sec, 'UTC');
  }
}

export function hexToRgba(hex: string, alpha: number): string {
  const raw = hex.replace('#', '').trim();
  const full = raw.length === 3 ? raw.split('').map((ch) => ch + ch).join('') : raw;
  const value = Number.parseInt(full, 16);
  if (!Number.isFinite(value) || full.length !== 6) return `rgba(120,123,134,${alpha})`;
  const r = (value >> 16) & 255;
  const g = (value >> 8) & 255;
  const b = value & 255;
  return `rgba(${r},${g},${b},${alpha})`;
}

export function isHexColor(value: string): boolean {
  return /^#[0-9a-fA-F]{6}$/.test(value);
}

/** Toobit sends pcp as a ratio (0.0284 = 2.84%). Binance sends percent already. */
export function ratioToPercent(ratio: number, open: number, last: number): number {
  if (Number.isFinite(open) && open !== 0 && Number.isFinite(last)) {
    const fromPrices = ((last - open) / open) * 100;
    if (!Number.isFinite(ratio)) return fromPrices;
    const asRatio = Math.abs(ratio * 100 - fromPrices);
    const asPercent = Math.abs(ratio - fromPrices);
    return asRatio <= asPercent ? ratio * 100 : ratio;
  }
  if (!Number.isFinite(ratio)) return 0;
  return Math.abs(ratio) <= 2 ? ratio * 100 : ratio;
}
