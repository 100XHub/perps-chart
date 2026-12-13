import { useLayoutEffect, useRef, type RefObject } from 'react';
import type { IChartApi, ISeriesApi } from 'lightweight-charts';
import type { Exchange, ToolId } from '../types';
import type { PaperExecutionAdapter } from '../lib/paper';
import { formatPrice, formatQty, formatUsd } from '../lib/format';

type DragField = 'stopLoss' | 'takeProfit';

type Props = {
  stackRef: RefObject<HTMLDivElement | null>;
  chartRef: RefObject<IChartApi | null>;
  seriesRef: RefObject<ISeriesApi<'Candlestick'> | null>;
  chartReady: number;
  adapter: PaperExecutionAdapter;
  symbol: string;
  exchange: Exchange;
  tick: number;
  base: string;
  up: string;
  down: string;
  tool: ToolId;
  onReject: (message: string) => void;
};

function isUiTarget(target: EventTarget | null): boolean {
  return target instanceof Element && Boolean(target.closest('.chart-ui'));
}

export function ExecutionOverlay(props: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const propsRef = useRef(props);
  propsRef.current = props;
  const previewRef = useRef<{ id: string; field: DragField; price: number } | null>(null);
  const paintRef = useRef<() => void>(() => {});

  const paint = () => {
    const canvas = canvasRef.current;
    const { stackRef, chartRef, seriesRef, adapter, symbol, exchange, tick, base, up, down } = propsRef.current;
    const stack = stackRef.current;
    const chart = chartRef.current;
    const series = seriesRef.current;
    if (!canvas || !stack || !chart || !series) return;
    const dpr = window.devicePixelRatio || 1;
    const width = Math.max(1, stack.clientWidth);
    const height = Math.max(1, stack.clientHeight);
    if (canvas.width !== Math.floor(width * dpr) || canvas.height !== Math.floor(height * dpr)) {
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
    }
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);
    const pane = chart.paneSize(0);
    const plotW = pane.width;
    const plotH = pane.height;
    const yOf = (price: number): number | null => {
      const y = series.priceToCoordinate(price);
      return y == null ? null : (y as number);
    };
    const snap = adapter.getSnapshot();
    const preview = previewRef.current;
    const position = snap.positions.find((item) => item.symbol === symbol && item.exchange === exchange);
    const limits = snap.orders.filter((order) => order.kind === 'limit' && order.symbol === symbol && order.exchange === exchange);
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, plotW, plotH);
    ctx.clip();
    const labels: { y: number; text: string; color: string }[] = [];
    if (position) {
      const sideColor = position.side === 'long' ? up : down;
      const pnl = formatUsd(position.unrealizedPnl);
      labels.push({
        y: yOf(position.entryPrice) ?? Number.NaN,
        text: `${position.side === 'long' ? 'LONG' : 'SHORT'} ${formatQty(position.qty)} ${base}  ${pnl}`,
        color: sideColor,
      });
      strokeLine(ctx, yOf(position.entryPrice), plotW, sideColor, []);
      const stop = preview?.id === position.id && preview.field === 'stopLoss' ? preview.price : position.stopLoss;
      const take = preview?.id === position.id && preview.field === 'takeProfit' ? preview.price : position.takeProfit;
      if (stop != null) {
        strokeLine(ctx, yOf(stop), plotW, down, [6, 4]);
        labels.push({ y: yOf(stop) ?? Number.NaN, text: `SL ${formatPrice(stop, tick)}`, color: down });
      }
      if (take != null) {
        strokeLine(ctx, yOf(take), plotW, up, [6, 4]);
        labels.push({ y: yOf(take) ?? Number.NaN, text: `TP ${formatPrice(take, tick)}`, color: up });
      }
    }
    for (const order of limits) {
      strokeLine(ctx, yOf(order.price), plotW, '#f0b429', [1.5, 3.5]);
      labels.push({
        y: yOf(order.price) ?? Number.NaN,
        text: `LMT ${order.side === 'long' ? 'BUY' : 'SELL'} ${formatQty(order.qty)}`,
        color: '#f0b429',
      });
    }
    ctx.restore();
    ctx.font = '11px "IBM Plex Mono", ui-monospace, monospace';
    const placed: { x: number; y: number; w: number }[] = [];
    const tags: { y: number; text: string; color: string }[] = [];
    for (const label of labels) {
      if (!Number.isFinite(label.y) || label.y < 8 || label.y > plotH - 8) continue;
      const w = ctx.measureText(label.text).width + 10;
      let x = label.y < 78 ? 196 : 10;
      for (const prev of placed) {
        if (Math.abs(prev.y - label.y) < 16 && x < prev.x + prev.w + 4) x = prev.x + prev.w + 6;
      }
      if (x + w > plotW - 4) x = Math.max(10, plotW - w - 4);
      placed.push({ x, y: label.y, w });
      chip(ctx, x, label.y, label.text, label.color);
      tags.push({ y: label.y, text: label.text.split('  ')[0], color: label.color });
    }
    const usedTagY: number[] = [];
    for (const tag of tags) {
      let y = tag.y;
      while (usedTagY.some((other) => Math.abs(other - y) < 15)) y += 16;
      if (y < plotH - 8) {
        usedTagY.push(y);
        axisTag(ctx, y, tag.text, tag.color, plotW, width);
      }
    }
  };
  paintRef.current = paint;

  useLayoutEffect(() => {
    const stack = props.stackRef.current;
    if (!stack || !props.chartReady) return;
    let raf = 0;
    const frame = () => {
      paintRef.current();
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);

    const priceAt = (clientY: number): number | null => {
      const series = propsRef.current.seriesRef.current;
      const host = propsRef.current.stackRef.current;
      if (!series || !host) return null;
      const rect = host.getBoundingClientRect();
      const y = clientY - rect.top;
      const price = series.coordinateToPrice(y);
      return price == null ? null : (price as number);
    };

    const hitLine = (clientX: number, clientY: number): { id: string; field: DragField } | null => {
      if (propsRef.current.tool !== 'cursor') return null;
      const { seriesRef, stackRef, chartRef, adapter, symbol, exchange } = propsRef.current;
      const series = seriesRef.current;
      const host = stackRef.current;
      const chart = chartRef.current;
      if (!series || !host || !chart) return null;
      const rect = host.getBoundingClientRect();
      const x = clientX - rect.left;
      const y = clientY - rect.top;
      const plotW = chart.paneSize(0).width;
      if (x < 0 || x > plotW) return null;
      const position = adapter.getSnapshot().positions.find((item) => item.symbol === symbol && item.exchange === exchange);
      if (!position) return null;
      const candidates: { field: DragField; price: number | null }[] = [
        { field: 'stopLoss', price: position.stopLoss },
        { field: 'takeProfit', price: position.takeProfit },
      ];
      let bestDist = 7;
      let best: { id: string; field: DragField } | null = null;
      for (const candidate of candidates) {
        if (candidate.price == null) continue;
        const line = series.priceToCoordinate(candidate.price);
        if (line == null) continue;
        const dist = Math.abs(y - (line as number));
        if (dist > bestDist) continue;
        bestDist = dist;
        best = { id: position.id, field: candidate.field };
      }
      return best;
    };

    let drag: { id: string; field: DragField } | null = null;

    const onDown = (event: PointerEvent) => {
      if (isUiTarget(event.target) || event.button !== 0) return;
      const found = hitLine(event.clientX, event.clientY);
      if (!found) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      drag = found;
      const price = priceAt(event.clientY);
      if (price != null) previewRef.current = { ...found, price };
      stack.setPointerCapture(event.pointerId);
      paintRef.current();
    };
    const onMove = (event: PointerEvent) => {
      if (!drag) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      const price = priceAt(event.clientY);
      if (price == null || !(price > 0)) return;
      previewRef.current = { id: drag.id, field: drag.field, price };
      paintRef.current();
    };
    const onUp = (event: PointerEvent) => {
      if (!drag) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      const preview = previewRef.current;
      drag = null;
      previewRef.current = null;
      if (preview && preview.price > 0) {
        const patch = preview.field === 'stopLoss' ? { stopLoss: preview.price } : { takeProfit: preview.price };
        const result = propsRef.current.adapter.modifyProtection(preview.id, patch);
        if (!result.ok) propsRef.current.onReject(result.error);
      }
      paintRef.current();
    };

    stack.addEventListener('pointerdown', onDown, true);
    stack.addEventListener('pointermove', onMove, true);
    stack.addEventListener('pointerup', onUp, true);
    return () => {
      cancelAnimationFrame(raf);
      stack.removeEventListener('pointerdown', onDown, true);
      stack.removeEventListener('pointermove', onMove, true);
      stack.removeEventListener('pointerup', onUp, true);
    };
  }, [props.chartReady, props.stackRef]);

  return <canvas ref={canvasRef} className="exec-layer" />;
}

function strokeLine(ctx: CanvasRenderingContext2D, y: number | null, plotW: number, color: string, dash: number[]) {
  if (y == null) return;
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = 1.5;
  ctx.setLineDash(dash);
  ctx.beginPath();
  ctx.moveTo(0, Math.round(y) + 0.5);
  ctx.lineTo(plotW, Math.round(y) + 0.5);
  ctx.stroke();
  ctx.restore();
}

function chip(ctx: CanvasRenderingContext2D, x: number, y: number, text: string, color: string) {
  ctx.save();
  ctx.font = '11px "IBM Plex Mono", ui-monospace, monospace';
  const width = ctx.measureText(text).width + 10;
  const height = 16;
  ctx.fillStyle = color;
  ctx.beginPath();
  if (typeof ctx.roundRect === 'function') ctx.roundRect(x, Math.round(y - height / 2), width, height, 3);
  else ctx.rect(x, Math.round(y - height / 2), width, height);
  ctx.fill();
  ctx.fillStyle = '#ffffff';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, x + 5, y + 0.5);
  ctx.restore();
}

function axisTag(
  ctx: CanvasRenderingContext2D,
  y: number,
  text: string,
  color: string,
  plotW: number,
  width: number,
) {
  ctx.save();
  ctx.font = '11px "IBM Plex Mono", ui-monospace, monospace';
  const tagW = Math.max(ctx.measureText(text).width + 10, width - plotW);
  const h = 16;
  ctx.fillStyle = color;
  ctx.fillRect(plotW, Math.round(y - h / 2), tagW, h);
  ctx.fillStyle = '#ffffff';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, plotW + 5, y + 0.5);
  ctx.restore();
}
