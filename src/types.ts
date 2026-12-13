export type Exchange = 'binance' | 'toobit';

export type IntervalId = '1m' | '5m' | '15m' | '30m' | '1h' | '4h' | '1D' | '1W';

export type Candle = {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
};

export type MarketSymbol = {
  symbol: string;
  display: string;
  base: string;
  quote: string;
  tickSize: number;
};

export type Quote = {
  symbol: string;
  last: number;
  open: number;
  high: number;
  low: number;
  changePercent: number;
  quoteVolume: number;
};

export type ChartSettings = {
  upBody: string;
  downBody: string;
  upBorder: string;
  downBorder: string;
  upWick: string;
  downWick: string;
  background: string;
  grid: string;
  gridVisible: boolean;
  crosshair: string;
  crosshairStyle: 'solid' | 'dashed' | 'dotted';
  volumeOpacity: number;
  timezone: string;
};

export type LineStyleName = 'solid' | 'dashed' | 'dotted';

export type DrawStyle = {
  color: string;
  width: number;
  lineStyle: LineStyleName;
};

export type PricePoint = {
  time: number;
  price: number;
};

export type Drawing =
  | { id: string; type: 'trend'; a: PricePoint; b: PricePoint; style: DrawStyle }
  | { id: string; type: 'hline'; price: number; style: DrawStyle }
  | { id: string; type: 'hray'; a: PricePoint; style: DrawStyle }
  | { id: string; type: 'rect'; a: PricePoint; b: PricePoint; style: DrawStyle }
  | { id: string; type: 'fib'; a: PricePoint; b: PricePoint; style: DrawStyle }
  | { id: string; type: 'pen'; points: PricePoint[]; style: DrawStyle }
  | {
      id: string;
      type: 'position';
      entryTime: number;
      endTime: number;
      entry: number;
      stop: number;
      takeProfit: number;
      style: DrawStyle;
    }
  | { id: string; type: 'text'; a: PricePoint; text: string; style: DrawStyle };

export type ToolId = 'cursor' | 'trend' | 'hline' | 'hray' | 'rect' | 'fib' | 'pen' | 'position' | 'text';

export type Side = 'long' | 'short';

export type HandleName =
  | 'body'
  | 'a'
  | 'b'
  | 'nw'
  | 'ne'
  | 'sw'
  | 'se'
  | 'entry'
  | 'stop'
  | 'tp'
  | 'end';

export type ConnStatus = 'connecting' | 'live' | 'reconnecting' | 'offline';
