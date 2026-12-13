import { useEffect, useRef, useState } from 'react';
import {
  CandlestickSeries,
  ColorType,
  CrosshairMode,
  HistogramSeries,
  LineStyle,
  TickMarkType,
  createChart,
  type Time,
  type CandlestickData,
  type HistogramData,
  type IChartApi,
  type ISeriesApi,
  type LogicalRange,
  type UTCTimestamp,
} from 'lightweight-charts';
import type { Candle, ChartSettings, Exchange, ToolId } from '../types';
import type { PaperExecutionAdapter } from '../lib/paper';
import { displaySymbol } from '../defaults';
import { findCandle } from '../lib/candles';
import type { MarketController } from '../lib/feed';
import { decimalsFromTick, formatChange, formatDateTime, formatPrice, formatTick, formatVolume, hexToRgba } from '../lib/format';
import type { Drawing } from '../types';
import { DrawingLayer } from './DrawingLayer';
import { ExecutionOverlay } from './ExecutionOverlay';

const LINE: Record<ChartSettings['crosshairStyle'], LineStyle> = {
  solid: LineStyle.Solid,
  dashed: LineStyle.Dashed,
  dotted: LineStyle.Dotted,
};

type Props = {
  controller: MarketController;
  symbol: string;
  intervalLabel: string;
  intervalSec: number;
  settings: ChartSettings;
  volumeOn: boolean;
  tool: ToolId;
  setTool: (tool: ToolId) => void;
  magnet: boolean;
  drawingsVisible: boolean;
  drawings: Drawing[];
  onCommit: (next: Drawing[]) => void;
  onUndo: () => void;
  onRedo: () => void;
  hotkeys: boolean;
  error: string | null;
  status: string;
  onRetry: () => void;
  candleCount: number;
  adapter: PaperExecutionAdapter;
  exchange: Exchange;
  base: string;
  focusId: string | null;
  focusNonce: number;
  onFocusPosition: (id: string) => void;
  executePlan: { id: string; ready: boolean; reason: string | null } | null;
  onExecutePlan: (id: string) => void;
  onProtectReject: (message: string) => void;
};

export function ChartPane(props: Props) {
  const hostRef = useRef<HTMLDivElement>(null);
  const stackRef = useRef<HTMLDivElement>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const seriesRef = useRef<ISeriesApi<'Candlestick'> | null>(null);
  const volumeRef = useRef<ISeriesApi<'Histogram'> | null>(null);
  const settingsRef = useRef(props.settings);
  const volumeFlag = useRef(props.volumeOn);
  const toolRef = useRef(props.tool);
  const legendRef = useRef<HTMLDivElement>(null);
  const hoverRef = useRef<number | null>(null);
  const applyRef = useRef<() => void>(() => {});
  const [chartReady, setChartReady] = useState(0);
  const [tick, setTick] = useState(0.01);
  settingsRef.current = props.settings;
  volumeFlag.current = props.volumeOn;
  toolRef.current = props.tool;

  const paintLegend = (time: number | null) => {
    const root = legendRef.current;
    const series = seriesRef.current;
    if (!root || !series) return;
    const candles = props.controller.getCandles();
    const candle = time == null ? candles[candles.length - 1] : findCandle(candles, time) ?? candles[candles.length - 1];
    const head = root.querySelector('[data-k="head"]');
    const set = (key: string, text: string, color?: string) => {
      const node = root.querySelector(`[data-k="${key}"]`);
      if (!(node instanceof HTMLElement)) return;
      node.textContent = text;
      if (color) node.style.color = color;
    };
    const meta = props.controller.getSymbolMeta();
    const step = meta?.tickSize ?? tick;
    if (head) {
      const when = candle ? formatDateTime(candle.time, settingsRef.current.timezone) : '';
      head.textContent = `${displaySymbol(props.symbol)} · ${props.intervalLabel}${when ? ` · ${when}` : ''}`;
    }
    if (!candle) {
      set('o', '—');
      set('h', '—');
      set('l', '—');
      set('c', '—');
      set('chg', '');
      set('v', '—');
      return;
    }
    const up = candle.close >= candle.open;
    const color = up ? settingsRef.current.upBody : settingsRef.current.downBody;
    const change = candle.open ? ((candle.close - candle.open) / candle.open) * 100 : 0;
    set('o', formatPrice(candle.open, step));
    set('h', formatPrice(candle.high, step));
    set('l', formatPrice(candle.low, step));
    set('c', formatPrice(candle.close, step), color);
    set('chg', formatChange(change), color);
    set('v', formatVolume(candle.volume));
  };

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const settings = settingsRef.current;
    const chart = createChart(host, {
      autoSize: true,
      layout: {
        background: { type: ColorType.Solid, color: settings.background },
        textColor: '#d1d4dc',
        fontFamily: '"IBM Plex Sans", sans-serif',
        fontSize: 12,
      },
      grid: {
        vertLines: { color: settings.grid, visible: settings.gridVisible },
        horzLines: { color: settings.grid, visible: settings.gridVisible },
      },
      crosshair: {
        mode: CrosshairMode.Normal,
        vertLine: { color: settings.crosshair, style: LINE[settings.crosshairStyle], labelBackgroundColor: '#363a45' },
        horzLine: { color: settings.crosshair, style: LINE[settings.crosshairStyle], labelBackgroundColor: '#363a45' },
      },
      rightPriceScale: {
        borderColor: '#2a2e39',
        scaleMargins: { top: 0.08, bottom: volumeFlag.current ? 0.24 : 0.08 },
      },
      timeScale: {
        borderColor: '#2a2e39',
        timeVisible: true,
        secondsVisible: false,
        rightOffset: 8,
        barSpacing: 8,
        minBarSpacing: 0.5,
        tickMarkFormatter: (time: Time, tickType: TickMarkType) =>
          typeof time === 'number' ? formatTick(time, tickType, settingsRef.current.timezone) : null,
      },
      localization: {
        timeFormatter: (time: Time) => (typeof time === 'number' ? formatDateTime(time, settingsRef.current.timezone) : ''),
      },
      handleScroll: {
        mouseWheel: true,
        pressedMouseMove: toolRef.current === 'cursor',
        horzTouchDrag: toolRef.current === 'cursor',
        vertTouchDrag: false,
      },
      handleScale: {
        axisPressedMouseMove: { time: true, price: true },
        mouseWheel: true,
        pinch: true,
      },
    });
    const series = chart.addSeries(CandlestickSeries, candleOptions(settings));
    chartRef.current = chart;
    seriesRef.current = series;

    const toCandle = (candle: Candle): CandlestickData => ({
      time: candle.time as UTCTimestamp,
      open: candle.open,
      high: candle.high,
      low: candle.low,
      close: candle.close,
    });
    const toVolume = (candle: Candle): HistogramData => ({
      time: candle.time as UTCTimestamp,
      value: candle.volume,
      color: hexToRgba(candle.close >= candle.open ? settingsRef.current.upBody : settingsRef.current.downBody, settingsRef.current.volumeOpacity),
    });

    let readyForHistory = false;
    const write = (candles: Candle[]) => {
      series.setData(candles.map(toCandle));
      volumeRef.current?.setData(candles.map(toVolume));
      paintLegend(hoverRef.current);
    };
    const fit = (candles: Candle[]) => {
      if (!candles.length) return;
      const count = candles.length;
      chart.timeScale().setVisibleLogicalRange({ from: Math.max(0, count - 170), to: count + 8 });
      requestAnimationFrame(() => {
        readyForHistory = true;
        const range = chart.timeScale().getVisibleLogicalRange();
        if (range && range.from < 30) props.controller.loadOlder();
      });
    };

    props.controller.setChartHooks({
      onReset: (candles, mode) => {
        write(candles);
        if (mode === 'initial') fit(candles);
      },
      onPrepend: (candles, added) => {
        const range = chart.timeScale().getVisibleLogicalRange();
        write(candles);
        if (range && added > 0) {
          chart.timeScale().setVisibleLogicalRange({ from: range.from + added, to: range.to + added });
        }
      },
      onUpdate: (candle) => {
        try {
          series.update(toCandle(candle));
          volumeRef.current?.update(toVolume(candle));
        } catch {
          write(props.controller.getCandles());
        }
        if (hoverRef.current == null) paintLegend(null);
      },
    });

    const onRange = (range: LogicalRange | null) => {
      if (!readyForHistory || !range) return;
      if (range.from < 24) props.controller.loadOlder();
    };
    chart.timeScale().subscribeVisibleLogicalRangeChange(onRange);
    chart.subscribeCrosshairMove((param) => {
      hoverRef.current = typeof param.time === 'number' ? param.time : null;
      paintLegend(hoverRef.current);
    });

    const apply = () => {
      const next = settingsRef.current;
      const meta = props.controller.getSymbolMeta();
      const step = meta?.tickSize ?? 0.01;
      setTick(step);
      chart.applyOptions({
        layout: {
          background: { type: ColorType.Solid, color: next.background },
          textColor: '#d1d4dc',
        },
        grid: {
          vertLines: { color: next.grid, visible: next.gridVisible },
          horzLines: { color: next.grid, visible: next.gridVisible },
        },
        crosshair: {
          vertLine: { color: next.crosshair, style: LINE[next.crosshairStyle], labelBackgroundColor: '#363a45' },
          horzLine: { color: next.crosshair, style: LINE[next.crosshairStyle], labelBackgroundColor: '#363a45' },
        },
        rightPriceScale: { scaleMargins: { top: 0.08, bottom: volumeFlag.current ? 0.24 : 0.08 } },
        handleScroll: {
          mouseWheel: true,
          pressedMouseMove: toolRef.current === 'cursor',
          horzTouchDrag: toolRef.current === 'cursor',
          vertTouchDrag: false,
        },
      });
      series.applyOptions({
        ...candleOptions(next),
        priceFormat: { type: 'price', precision: decimalsFromTick(step), minMove: step },
      });
      if (volumeFlag.current && !volumeRef.current) {
        volumeRef.current = chart.addSeries(HistogramSeries, {
          priceFormat: { type: 'volume' },
          priceScaleId: 'volume',
          priceLineVisible: false,
          lastValueVisible: false,
        });
        chart.priceScale('volume').applyOptions({
          scaleMargins: { top: 0.8, bottom: 0 },
          borderVisible: false,
        });
      }
      if (!volumeFlag.current && volumeRef.current) {
        chart.removeSeries(volumeRef.current);
        volumeRef.current = null;
      }
      const candles = props.controller.getCandles();
      if (volumeRef.current) volumeRef.current.setData(candles.map(toVolume));
      paintLegend(hoverRef.current);
    };
    applyRef.current = apply;
    apply();
    setChartReady((value) => value + 1);

    return () => {
      chart.timeScale().unsubscribeVisibleLogicalRangeChange(onRange);
      props.controller.setChartHooks(null);
      chartRef.current = null;
      seriesRef.current = null;
      volumeRef.current = null;
      chart.remove();
    };
    // Chart instance follows the market subscription, not appearance tweaks.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.controller, props.symbol, props.intervalLabel]);

  useEffect(() => {
    applyRef.current();
  }, [props.settings, props.volumeOn, chartReady]);

  useEffect(() => {
    const chart = chartRef.current;
    if (!chart) return;
    const drawing = props.tool !== 'cursor';
    chart.applyOptions({
      handleScroll: {
        mouseWheel: true,
        pressedMouseMove: !drawing,
        horzTouchDrag: !drawing,
        vertTouchDrag: false,
      },
    });
  }, [props.tool, chartReady]);

  const showLoader = props.candleCount === 0 && props.status !== 'offline';

  return (
    <div
      className="chart-stack"
      ref={stackRef}
      data-testid="chart-stack"
      data-tool={props.tool}
      style={{ background: props.settings.background }}
    >
      <div ref={hostRef} className="chart-host" />
      <DrawingLayer
        stackRef={stackRef}
        chartRef={chartRef}
        seriesRef={seriesRef}
        chartReady={chartReady}
        getCandles={() => props.controller.getCandles()}
        intervalSec={props.intervalSec}
        tick={tick}
        tool={props.tool}
        setTool={props.setTool}
        magnet={props.magnet}
        visible={props.drawingsVisible}
        drawings={props.drawings}
        onCommit={props.onCommit}
        onUndo={props.onUndo}
        onRedo={props.onRedo}
        up={props.settings.upBody}
        down={props.settings.downBody}
        hotkeys={props.hotkeys}
        focusId={props.focusId}
        focusNonce={props.focusNonce}
        onFocusPosition={props.onFocusPosition}
        executePlan={props.executePlan}
        onExecutePlan={props.onExecutePlan}
      />
      <ExecutionOverlay
        stackRef={stackRef}
        chartRef={chartRef}
        seriesRef={seriesRef}
        chartReady={chartReady}
        adapter={props.adapter}
        symbol={props.symbol}
        exchange={props.exchange}
        tick={tick}
        base={props.base}
        up={props.settings.upBody}
        down={props.settings.downBody}
        tool={props.tool}
        onReject={props.onProtectReject}
      />
      <div className="legend" ref={legendRef}>
        <div className="legend-head" data-k="head">
          {displaySymbol(props.symbol)} · {props.intervalLabel}
        </div>
        <div className="legend-row">
          <span>O <b data-k="o">—</b></span>
          <span>H <b data-k="h">—</b></span>
          <span>L <b data-k="l">—</b></span>
          <span>C <b data-k="c">—</b></span>
          <b data-k="chg" />
        </div>
        <div className="legend-vol">
          Vol <b data-k="v">—</b>
        </div>
      </div>
      <div className="watermark">{displaySymbol(props.symbol)}</div>
      {showLoader ? <div className="chart-status">Loading {displaySymbol(props.symbol)}…</div> : null}
      {props.error ? (
        <div className="chart-banner" role="status">
          <span>{props.error}</span>
          <button type="button" onClick={props.onRetry}>
            Retry
          </button>
        </div>
      ) : null}
    </div>
  );
}

function candleOptions(settings: ChartSettings) {
  return {
    upColor: settings.upBody,
    downColor: settings.downBody,
    borderVisible: true,
    borderUpColor: settings.upBorder,
    borderDownColor: settings.downBorder,
    wickUpColor: settings.upWick,
    wickDownColor: settings.downWick,
  };
}
