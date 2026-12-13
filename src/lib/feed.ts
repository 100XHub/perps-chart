import { intervalSpec } from '../defaults';
import type { Candle, ConnStatus, Exchange, IntervalId, MarketSymbol, Quote } from '../types';
import { mergeCandles } from './candles';
import {
  TOOBIT_WS,
  binanceStreamUrl,
  fallbackSymbols,
  fetchFunding,
  fetchKlines,
  fetchQuotes,
  fetchSymbols,
  toobitUnavailable,
  TOOBIT_STATIC_NOTICE,
  type Funding,
} from './market';

export type Snapshot = {
  status: ConnStatus;
  detail: string;
  error: string | null;
  symbols: MarketSymbol[];
  quotes: Record<string, Quote>;
  last: number | null;
  changePercent: number | null;
  quoteVolume: number | null;
  funding: number | null;
  nextFundingTime: number | null;
  candleCount: number;
};

type ResetMode = 'initial' | 'replace';

export type ChartHooks = {
  onReset: (candles: Candle[], mode: ResetMode) => void;
  onPrepend: (candles: Candle[], added: number) => void;
  onUpdate: (candle: Candle) => void;
};

type Params = { exchange: Exchange; symbol: string; interval: IntervalId };

function isAbort(error: unknown): boolean {
  return error instanceof Error && error.name === 'AbortError';
}

function emptySnap(): Snapshot {
  return {
    status: 'connecting',
    detail: 'Connecting',
    error: null,
    symbols: [],
    quotes: {},
    last: null,
    changePercent: null,
    quoteVolume: null,
    funding: null,
    nextFundingTime: null,
    candleCount: 0,
  };
}

export class MarketController {
  private params: Params;
  private gen = 0;
  private candles: Candle[] = [];
  private ws: WebSocket | null = null;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private silenceTimer: ReturnType<typeof setTimeout> | null = null;
  private quoteTimer: ReturnType<typeof setInterval> | null = null;
  private pollTimer: ReturnType<typeof setInterval> | null = null;
  private pubTimer: ReturnType<typeof setTimeout> | null = null;
  private stopped = true;
  private attempt = 0;
  private variant = 0;
  private preferredVariant: number | null = null;
  private gotMessage = false;
  private everLive = false;
  private historyExhausted = false;
  private loadingOlder = false;
  private hooks: ChartHooks | null = null;
  private listeners = new Set<() => void>();
  private snap: Snapshot = emptySnap();
  private quotes: Record<string, Quote> = {};
  private symbols: MarketSymbol[] = [];
  private symbolCache = new Map<Exchange, MarketSymbol[]>();
  private funding: Funding | null = null;
  private status: ConnStatus = 'connecting';
  private detail = 'Connecting';
  private error: string | null = null;
  private abort: AbortController | null = null;
  private onVis = () => {
    if (document.visibilityState !== 'visible' || this.stopped) return;
    void this.gapFill(this.gen);
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) this.scheduleReconnect(200);
  };

  constructor(initial: Params) {
    this.params = initial;
    this.snap = this.buildSnap();
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  getSnapshot(): Snapshot {
    return this.snap;
  }

  getCandles(): Candle[] {
    return this.candles;
  }

  getSymbolMeta(): MarketSymbol | undefined {
    return this.symbols.find((item) => item.symbol === this.params.symbol);
  }

  setChartHooks(hooks: ChartHooks | null) {
    this.hooks = hooks;
  }

  setParams(params: Params) {
    this.params = params;
  }

  start() {
    this.stopInternals();
    this.stopped = false;
    const gen = ++this.gen;
    this.candles = [];
    this.hooks?.onReset([], 'initial');
    this.historyExhausted = false;
    this.loadingOlder = false;
    this.error = null;
    this.funding = null;
    this.quotes = {};
    this.status = 'connecting';
    this.detail = 'Loading history';
    this.attempt = 0;
    this.gotMessage = false;
    this.publish();
    this.abort = new AbortController();
    void this.bootstrap(gen);
    this.quoteTimer = setInterval(() => {
      if (!document.hidden) void this.refreshQuotes(gen);
    }, 8000);
    this.pollTimer = setInterval(() => {
      if (document.hidden || this.status === 'live') return;
      void this.pollTail(gen);
    }, 3000);
    document.addEventListener('visibilitychange', this.onVis);
  }

  stop() {
    this.stopped = true;
    this.gen += 1;
    this.stopInternals();
  }

  reload() {
    this.symbolCache.delete(this.params.exchange);
    this.start();
  }

  async loadOlder() {
    if (this.loadingOlder || this.historyExhausted || this.stopped || this.blockedByStatic()) return;
    const first = this.candles[0];
    if (!first) return;
    this.loadingOlder = true;
    const gen = this.gen;
    const { exchange, symbol, interval } = this.params;
    const spec = intervalSpec(interval);
    try {
      const endTime = first.time * 1000 - 1;
      const startTime = endTime - spec.sec * 1000 * 1000;
      const rows = await fetchKlines(exchange, symbol, interval, { startTime, endTime, limit: 1000 }, this.abort?.signal);
      if (gen !== this.gen) return;
      const older = rows.filter((candle) => candle.time < first.time);
      const inRange = rows.filter((candle) => candle.time * 1000 <= endTime);
      if (!older.length) {
        if (!rows.length || inRange.length) this.historyExhausted = true;
        return;
      }
      const prevCount = this.candles.length;
      this.candles = mergeCandles(older, this.candles);
      const added = this.candles.length - prevCount;
      this.hooks?.onPrepend(this.candles, added);
      this.publishSoon();
    } catch (error) {
      if (!isAbort(error) && !this.candles.length) {
        this.error = error instanceof Error ? error.message : 'History request failed';
        this.publish();
      }
    } finally {
      this.loadingOlder = false;
    }
  }

  private stopInternals() {
    this.abort?.abort();
    this.abort = null;
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
    if (this.silenceTimer) clearTimeout(this.silenceTimer);
    if (this.quoteTimer) clearInterval(this.quoteTimer);
    if (this.pollTimer) clearInterval(this.pollTimer);
    if (this.pubTimer) clearTimeout(this.pubTimer);
    this.reconnectTimer = null;
    this.silenceTimer = null;
    this.quoteTimer = null;
    this.pollTimer = null;
    this.pubTimer = null;
    if (this.ws) {
      this.ws.onopen = null;
      this.ws.onmessage = null;
      this.ws.onclose = null;
      this.ws.onerror = null;
      this.ws.close();
      this.ws = null;
    }
    document.removeEventListener('visibilitychange', this.onVis);
  }

  private blockedByStatic(): boolean {
    return this.params.exchange === 'toobit' && toobitUnavailable();
  }

  private showStaticNotice() {
    this.candles = [];
    this.hooks?.onReset([], 'replace');
    this.error = TOOBIT_STATIC_NOTICE;
    this.status = 'offline';
    this.detail = 'Unavailable on static hosting';
    this.publish();
  }

  private async bootstrap(gen: number) {
    if (this.blockedByStatic()) {
      this.showStaticNotice();
      return;
    }
    await Promise.all([this.ensureSymbols(gen), this.loadHistory(gen), this.refreshQuotes(gen)]);
    if (gen !== this.gen || this.stopped) return;
    this.openSocket(gen);
  }

  private async ensureSymbols(gen: number) {
    const { exchange } = this.params;
    const cached = this.symbolCache.get(exchange);
    if (cached) {
      this.symbols = cached;
      this.publish();
      return;
    }
    try {
      const list = await fetchSymbols(exchange, this.abort?.signal);
      if (gen !== this.gen) return;
      this.symbolCache.set(exchange, list);
      this.symbols = list;
    } catch (error) {
      if (gen !== this.gen || isAbort(error)) return;
      this.symbols = fallbackSymbols(exchange);
      this.detail = error instanceof Error ? error.message : 'Symbol list unavailable';
    }
    this.publish();
  }

  private async loadHistory(gen: number) {
    const { exchange, symbol, interval } = this.params;
    try {
      const rows = await fetchKlines(exchange, symbol, interval, { limit: interval === '1m' ? 720 : 500 }, this.abort?.signal);
      if (gen !== this.gen) return;
      if (!rows.length) throw new Error(`No candles for ${symbol}`);
      this.candles = rows;
      this.error = null;
      this.hooks?.onReset(rows, 'initial');
      this.publish();
    } catch (error) {
      if (gen !== this.gen || isAbort(error)) return;
      this.error = error instanceof Error ? error.message : 'History request failed';
      this.status = 'offline';
      if (this.blockedByStatic()) {
        this.showStaticNotice();
        return;
      }
      this.detail = this.error;
      this.publish();
    }
  }

  private async refreshQuotes(gen: number) {
    const { exchange, symbol } = this.params;
    try {
      const [quotes, funding] = await Promise.all([
        fetchQuotes(exchange, this.abort?.signal),
        fetchFunding(exchange, symbol, this.abort?.signal).catch(() => null),
      ]);
      if (gen !== this.gen) return;
      this.quotes = quotes;
      if (funding) this.funding = funding;
      this.publishSoon();
    } catch (error) {
      if (!isAbort(error) && gen === this.gen && !this.candles.length) {
        this.error = error instanceof Error ? error.message : 'Ticker request failed';
        this.publish();
      }
    }
  }

  private async gapFill(gen: number) {
    const { exchange, symbol, interval } = this.params;
    const last = this.candles[this.candles.length - 1];
    try {
      if (!last) {
        await this.loadHistory(gen);
        return;
      }
      let cursor = last.time * 1000;
      const end = Date.now();
      for (let i = 0; i < 6; i += 1) {
        const rows = await fetchKlines(
          exchange,
          symbol,
          interval,
          { startTime: cursor, endTime: end, limit: 1000 },
          this.abort?.signal,
        );
        if (gen !== this.gen) return;
        if (!rows.length) break;
        this.mergeTail(rows);
        if (rows.length < 1000) break;
        const next = rows[rows.length - 1].time * 1000 + 1;
        if (next <= cursor) break;
        cursor = next;
      }
    } catch (error) {
      if (!isAbort(error) && gen === this.gen && !this.candles.length) {
        this.error = error instanceof Error ? error.message : 'Gap fill failed';
        this.publish();
      }
    }
  }

  private async pollTail(gen: number) {
    if (this.status === 'live' || this.blockedByStatic()) return;
    const { exchange, symbol, interval } = this.params;
    const spec = intervalSpec(interval);
    const last = this.candles[this.candles.length - 1];
    try {
      const rows = await fetchKlines(
        exchange,
        symbol,
        interval,
        last
          ? { startTime: (last.time - spec.sec * 2) * 1000, endTime: Date.now(), limit: 10 }
          : { limit: 200 },
        this.abort?.signal,
      );
      if (gen !== this.gen || !rows.length) return;
      if (!this.candles.length) {
        this.candles = rows;
        this.hooks?.onReset(rows, 'initial');
      } else {
        this.mergeTail(rows);
      }
      if (this.status === 'offline') {
        this.status = 'reconnecting';
        this.detail = 'Live socket down · REST updates';
      }
      this.publishSoon();
    } catch {
      /* REST poll is best-effort while the socket reconnects */
    }
  }

  private mergeTail(rows: Candle[]) {
    const prevLast = this.candles[this.candles.length - 1]?.time ?? 0;
    const merged = mergeCandles(this.candles, rows);
    this.candles = merged;
    const tail = merged.filter((candle) => candle.time >= prevLast);
    if (!this.hooks) return;
    if (!prevLast) {
      this.hooks.onReset(merged, 'initial');
      return;
    }
    const gap = merged.some((candle, index) => {
      if (!index || candle.time >= prevLast) return false;
      return candle.time - merged[index - 1].time > intervalSpec(this.params.interval).sec * 1.5;
    });
    if (gap) this.hooks.onReset(merged, 'replace');
    else for (const candle of tail) this.hooks.onUpdate(candle);
    this.publishSoon();
  }

  private applyBar(bar: Candle) {
    const last = this.candles[this.candles.length - 1];
    if (!last) {
      this.candles = [bar];
      this.hooks?.onReset(this.candles, 'initial');
    } else if (bar.time < last.time) {
      return;
    } else if (bar.time === last.time) {
      this.candles[this.candles.length - 1] = bar;
      this.hooks?.onUpdate(bar);
    } else {
      this.candles.push(bar);
      this.hooks?.onUpdate(bar);
    }
    this.publishSoon();
  }

  private openSocket(gen: number) {
    if (gen !== this.gen || this.stopped) return;
    if (this.blockedByStatic()) {
      this.showStaticNotice();
      return;
    }
    const { exchange, symbol, interval } = this.params;
    const spec = intervalSpec(interval);
    const variant = this.preferredVariant ?? this.variant;
    const url = exchange === 'binance' ? binanceStreamUrl(symbol, spec.binance, variant) : TOOBIT_WS;
    let socket: WebSocket;
    try {
      socket = new WebSocket(url);
    } catch {
      this.scheduleReconnect(1000);
      return;
    }
    this.ws = socket;
    this.gotMessage = false;
    socket.onopen = () => {
      if (gen !== this.gen || socket !== this.ws) return;
      this.status = this.everLive ? 'reconnecting' : 'connecting';
      this.detail = 'Waiting for ticks';
      this.publish();
      if (exchange === 'toobit') {
        socket.send(
          JSON.stringify({
            symbol,
            topic: `kline_${spec.toobit}`,
            event: 'sub',
            params: { binary: false },
          }),
        );
      }
      this.silenceTimer = setTimeout(() => {
        if (this.gotMessage || socket !== this.ws) return;
        this.preferredVariant = null;
        this.variant = (variant + 1) % 2;
        socket.close();
      }, 6000);
    };
    socket.onmessage = (event) => {
      if (gen !== this.gen || socket !== this.ws) return;
      this.handleMessage(String(event.data), socket, variant);
    };
    socket.onerror = () => {
      /* close handler reconnects */
    };
    socket.onclose = () => {
      if (gen !== this.gen || socket !== this.ws || this.stopped) return;
      this.ws = null;
      this.status = 'reconnecting';
      this.detail = 'Reconnecting';
      this.publish();
      const delay = Math.min(30_000, 800 * 2 ** Math.min(this.attempt, 5));
      this.attempt += 1;
      this.scheduleReconnect(this.gotMessage ? delay : Math.min(delay, 700));
    };
  }

  private scheduleReconnect(delay: number) {
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
    const gen = this.gen;
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      this.openSocket(gen);
    }, delay);
  }

  private handleMessage(raw: string, socket: WebSocket, variant: number) {
    let msg: unknown;
    try {
      msg = JSON.parse(raw);
    } catch {
      return;
    }
    if (!msg || typeof msg !== 'object') return;
    const record = msg as Record<string, unknown>;
    if ('ping' in record) {
      socket.send(JSON.stringify({ pong: record.ping }));
      return;
    }
    const data = (record.data && typeof record.data === 'object' && !Array.isArray(record.data)
      ? record.data
      : record) as Record<string, unknown>;
    const klineMessage = data.e === 'kline' || (record.topic === 'kline' && Array.isArray(record.data));
    const useful = klineMessage || data.e === 'markPriceUpdate';
    if (!this.gotMessage && useful) {
      this.gotMessage = true;
      this.everLive = true;
      this.attempt = 0;
      this.preferredVariant = variant;
      this.status = 'live';
      this.detail = '';
      this.error = null;
      if (this.silenceTimer) clearTimeout(this.silenceTimer);
      this.publish();
      void this.gapFill(this.gen);
    }
    if (data.e === 'markPriceUpdate') {
      const rate = Number(data.r);
      const next = Number(data.T);
      if (Number.isFinite(rate)) {
        this.funding = { rate, nextTime: Number.isFinite(next) ? next : this.funding?.nextTime ?? null };
        this.publishSoon();
      }
      return;
    }
    if (data.e === 'kline' && data.k && typeof data.k === 'object') {
      const kline = data.k as Record<string, unknown>;
      const bar = this.barFromNumbers(kline.t, kline.o, kline.h, kline.l, kline.c, kline.v);
      if (bar) this.applyBar(bar);
      return;
    }
    if (record.topic === 'kline' && Array.isArray(record.data)) {
      const row = record.data[0] as Record<string, unknown> | undefined;
      if (!row) return;
      const bar = this.barFromNumbers(row.t, row.o, row.h, row.l, row.c, row.v);
      if (bar) this.applyBar(bar);
    }
  }

  private barFromNumbers(
    time: unknown,
    open: unknown,
    high: unknown,
    low: unknown,
    close: unknown,
    volume: unknown,
  ): Candle | null {
    const candle: Candle = {
      time: Math.floor(Number(time) / 1000),
      open: Number(open),
      high: Number(high),
      low: Number(low),
      close: Number(close),
      volume: Number(volume),
    };
    if (![candle.time, candle.open, candle.high, candle.low, candle.close, candle.volume].every(Number.isFinite)) {
      return null;
    }
    if (candle.high < candle.low) return null;
    return candle;
  }

  private buildSnap(): Snapshot {
    const quote = this.quotes[this.params.symbol];
    const lastCandle = this.candles[this.candles.length - 1];
    const last = lastCandle?.close ?? quote?.last ?? null;
    let changePercent = quote?.changePercent ?? null;
    if (quote && last != null && quote.open) changePercent = ((last - quote.open) / quote.open) * 100;
    const quotes = { ...this.quotes };
    if (quote && last != null) {
      quotes[this.params.symbol] = { ...quote, last, changePercent: changePercent ?? quote.changePercent };
    }
    return {
      status: this.status,
      detail: this.detail,
      error: this.error,
      symbols: this.symbols,
      quotes,
      last,
      changePercent,
      quoteVolume: quote?.quoteVolume ?? null,
      funding: this.funding?.rate ?? null,
      nextFundingTime: this.funding?.nextTime ?? null,
      candleCount: this.candles.length,
    };
  }

  private publish() {
    this.snap = this.buildSnap();
    for (const listener of this.listeners) listener();
  }

  private publishSoon() {
    if (this.pubTimer) return;
    this.pubTimer = setTimeout(() => {
      this.pubTimer = null;
      if (!this.stopped) this.publish();
    }, 180);
  }
}
