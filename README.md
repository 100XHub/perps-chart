# Perps Chart

A dark, TradingView-style chart for crypto perpetual futures. Binance USDS-M is the primary market. Toobit USDT perps sit beside it.

The chart is [TradingView Lightweight Charts](https://github.com/tradingview/lightweight-charts). Candles, volume, and drawings stay locked to time and price while you pan, zoom, or change timeframe.

## Run on one port

```bash
npm install
npm run build
npm start
```

`npm start` is `node server/index.mjs`. That process serves the built app from `dist/` and the market proxy on the same port. `PORT` defaults to `8787` (`HOST` defaults to `0.0.0.0`). Open `http://127.0.0.1:8787/`. The page calls same-origin `/api/...` routes, so it also works behind an HTTPS reverse proxy with no second port.

```bash
PORT=8787 npm start
```

Dev mode (`npm run dev`) is separate: Vite on `127.0.0.1:5173` and this same server on `8787`.

`npm test` runs the parser and drawing tests.

## Markets

| | Binance USDS-M | Toobit perps |
| --- | --- | --- |
| Symbols | Trading USDT perpetuals from exchange info | Linear `*-SWAP-USDT` contracts |
| Candles | `/fapi/v1/klines` | `/quote/v1/klines` |
| 24h stats | `/fapi/v1/ticker/24hr` | `/quote/v1/contract/ticker/24hr` |
| Funding | `/fapi/v1/premiumIndex` | `/api/v1/futures/fundingRate` |
| Live | `wss://fstream.binance.com/market/stream` | `wss://stream.toobit.com/quote/ws/v1` |

REST calls go through the same-origin proxy so Toobit, which does not send CORS headers, still loads in the browser. The proxy also allowlists paths, caches exchange info, and rate-limits upstream calls.

`fapi.binance.com` answers HTTP 451 from some regions. The proxy then uses the same public futures routes on `https://www.binance.com`, which serve the live USDS-M book. Live candles still stream from `fstream.binance.com`. If that socket is quiet, the app tries the alternate stream URL, reconnects with exponential backoff, and keeps the last candles moving with a REST poll until the socket is live again. After a reconnect or when the tab wakes, it refetches any missed bars.

The status badge reads **Live**, **Connecting**, **Reconnecting**, or **Offline**.

## Using it

- Switch **Binance Perps** / **Toobit Perps**. A familiar symbol such as BTCUSDT maps to `BTC-SWAP-USDT` on Toobit.
- Search the active USDT perpetual list.
- Timeframes: 1m, 5m, 15m, 30m, 1h, 4h, 1D, 1W. Scroll left to page older candles.
- Volume is a histogram colored with the candle direction. Its opacity is in settings.
- The left toolbar draws trendlines, horizontal lines (with a price-axis tag), horizontal rays, zones, Fibonacci retracement (0, 0.236, 0.382, 0.5, 0.618, 0.786, 1), long/short positions with an R:R readout, and text labels.
- Click a drawing to select it. Drag an anchor or the whole shape. The floating bar sets color, width, and line style, or deletes it.
- `Esc` cancels or deselects. `Delete` / `Backspace` removes the selection. `Ctrl/Cmd+Z` undoes. `Ctrl/Cmd+Shift+Z` redoes.
- Magnet snaps new points and anchors to the nearest candle open, high, low, or close.
- Show/hide and clear affect the current pair. Drawings autosave in `localStorage` under `exchange:symbol`. Settings can export and import a JSON backup.
- Timezone defaults to `Europe/Budapest`. Color changes preview on the chart immediately.
