import type { Drawing, DrawStyle } from '../types';
import { FIB_LEVELS, fibPrice, positionRR, positionSide } from './drawings';
import { formatPrice, hexToRgba } from './format';

export type Scene = {
  x: (time: number) => number | null;
  y: (price: number) => number | null;
  plotW: number;
  plotH: number;
  width: number;
  height: number;
  tick: number;
  up: string;
  down: string;
};

function dash(style: DrawStyle['lineStyle']): number[] {
  if (style === 'dashed') return [7, 4];
  if (style === 'dotted') return [1.5, 3.5];
  return [];
}

function stroke(ctx: CanvasRenderingContext2D, style: DrawStyle) {
  ctx.strokeStyle = style.color;
  ctx.lineWidth = style.width;
  ctx.setLineDash(dash(style.lineStyle));
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
}

function crisp(value: number, width: number): number {
  return width % 2 === 1 ? Math.round(value) + 0.5 : Math.round(value);
}

function handle(ctx: CanvasRenderingContext2D, x: number, y: number, color: string) {
  ctx.save();
  ctx.setLineDash([]);
  ctx.fillStyle = '#131722';
  ctx.strokeStyle = color;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.rect(Math.round(x) - 4, Math.round(y) - 4, 8, 8);
  ctx.fill();
  ctx.stroke();
  ctx.restore();
}

function priceTag(ctx: CanvasRenderingContext2D, y: number, text: string, color: string, scene: Scene) {
  if (y < 8 || y > scene.plotH - 8) return;
  ctx.save();
  ctx.setLineDash([]);
  ctx.font = '11px "IBM Plex Mono", ui-monospace, monospace';
  const pad = 5;
  const width = ctx.measureText(text).width + pad * 2;
  const x = scene.plotW;
  const h = 16;
  ctx.fillStyle = color;
  const tagW = Math.max(width, scene.width - scene.plotW);
  const tagY = Math.round(y - h / 2);
  ctx.beginPath();
  if (typeof ctx.roundRect === 'function') ctx.roundRect(x, tagY, tagW, h, 2);
  else ctx.rect(x, tagY, tagW, h);
  ctx.fill();
  ctx.fillStyle = '#ffffff';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, x + pad, y + 0.5);
  ctx.restore();
}

function clipPlot(ctx: CanvasRenderingContext2D, scene: Scene) {
  ctx.beginPath();
  ctx.rect(0, 0, scene.plotW, scene.plotH);
  ctx.clip();
}

export function paintScene(
  ctx: CanvasRenderingContext2D,
  drawings: Drawing[],
  scene: Scene,
  selectedId: string | null,
  hoverId: string | null,
) {
  ctx.clearRect(0, 0, scene.width, scene.height);
  for (const drawing of drawings) {
    const active = drawing.id === selectedId || drawing.id === hoverId;
    ctx.save();
    clipPlot(ctx, scene);
    drawOne(ctx, drawing, scene, active);
    ctx.restore();
    if (drawing.type === 'hline' || drawing.type === 'hray') {
      const y = scene.y(drawing.type === 'hline' ? drawing.price : drawing.a.price);
      if (y != null) priceTag(ctx, y, formatPrice(drawing.type === 'hline' ? drawing.price : drawing.a.price, scene.tick), drawing.style.color, scene);
    }
    if (active) {
      ctx.save();
      clipPlot(ctx, scene);
      drawAnchors(ctx, drawing, scene);
      ctx.restore();
    }
  }
}

function drawOne(ctx: CanvasRenderingContext2D, drawing: Drawing, scene: Scene, active: boolean) {
  const style = drawing.style;
  stroke(ctx, style);
  if (active) ctx.globalAlpha = 1;
  if (drawing.type === 'trend') {
    const x1 = scene.x(drawing.a.time);
    const y1 = scene.y(drawing.a.price);
    const x2 = scene.x(drawing.b.time);
    const y2 = scene.y(drawing.b.price);
    if (x1 == null || y1 == null || x2 == null || y2 == null) return;
    ctx.beginPath();
    ctx.moveTo(crisp(x1, style.width), crisp(y1, style.width));
    ctx.lineTo(crisp(x2, style.width), crisp(y2, style.width));
    ctx.stroke();
    return;
  }
  if (drawing.type === 'hline') {
    const y = scene.y(drawing.price);
    if (y == null) return;
    ctx.beginPath();
    ctx.moveTo(0, crisp(y, style.width));
    ctx.lineTo(scene.plotW, crisp(y, style.width));
    ctx.stroke();
    return;
  }
  if (drawing.type === 'hray') {
    const x = scene.x(drawing.a.time);
    const y = scene.y(drawing.a.price);
    if (x == null || y == null) return;
    ctx.beginPath();
    ctx.moveTo(crisp(x, style.width), crisp(y, style.width));
    ctx.lineTo(scene.plotW, crisp(y, style.width));
    ctx.stroke();
    return;
  }
  if (drawing.type === 'rect') {
    const x1 = scene.x(drawing.a.time);
    const y1 = scene.y(drawing.a.price);
    const x2 = scene.x(drawing.b.time);
    const y2 = scene.y(drawing.b.price);
    if (x1 == null || y1 == null || x2 == null || y2 == null) return;
    const left = Math.min(x1, x2);
    const top = Math.min(y1, y2);
    ctx.fillStyle = hexToRgba(style.color, 0.12);
    ctx.fillRect(left, top, Math.abs(x2 - x1), Math.abs(y2 - y1));
    ctx.strokeRect(crisp(left, style.width), crisp(top, style.width), Math.abs(x2 - x1), Math.abs(y2 - y1));
    return;
  }
  if (drawing.type === 'fib') {
    const xStart = scene.x(Math.min(drawing.a.time, drawing.b.time));
    if (xStart == null) return;
    const right = scene.plotW;
    ctx.font = '11px "IBM Plex Sans", sans-serif';
    ctx.textBaseline = 'bottom';
    for (const level of FIB_LEVELS) {
      const price = fibPrice(drawing.a.price, drawing.b.price, level);
      const y = scene.y(price);
      if (y == null) continue;
      ctx.globalAlpha = level === 0 || level === 1 ? 1 : 0.9;
      stroke(ctx, style);
      ctx.beginPath();
      ctx.moveTo(xStart, crisp(y, style.width));
      ctx.lineTo(right, crisp(y, style.width));
      ctx.stroke();
      const label = `${level.toFixed(3).replace(/0+$/, '').replace(/\.$/, '')}  ${formatPrice(price, scene.tick)}`;
      ctx.setLineDash([]);
      ctx.fillStyle = style.color;
      ctx.fillText(label, Math.min(right - 150, Math.max(xStart + 6, 8)), y - 2);
    }
    const y0 = scene.y(fibPrice(drawing.a.price, drawing.b.price, 0));
    const y1 = scene.y(fibPrice(drawing.a.price, drawing.b.price, 1));
    if (y0 != null && y1 != null) {
      ctx.fillStyle = hexToRgba(style.color, 0.06);
      ctx.fillRect(xStart, Math.min(y0, y1), right - xStart, Math.abs(y1 - y0));
    }
    return;
  }
  if (drawing.type === 'text') {
    const x = scene.x(drawing.a.time);
    const y = scene.y(drawing.a.price);
    if (x == null || y == null) return;
    ctx.setLineDash([]);
    ctx.font = '13px "IBM Plex Sans", sans-serif';
    ctx.fillStyle = style.color;
    ctx.textBaseline = 'bottom';
    ctx.fillText(drawing.text, x + 4, y - 2);
    return;
  }
  if (drawing.type === 'pen') {
    const coords: { x: number; y: number }[] = [];
    for (const point of drawing.points) {
      const x = scene.x(point.time);
      const y = scene.y(point.price);
      if (x == null || y == null) continue;
      coords.push({ x, y });
    }
    if (coords.length < 2) return;
    stroke(ctx, style);
    ctx.beginPath();
    ctx.moveTo(coords[0].x, coords[0].y);
    if (coords.length === 2) {
      ctx.lineTo(coords[1].x, coords[1].y);
    } else {
      for (let i = 1; i < coords.length - 1; i += 1) {
        const mx = (coords[i].x + coords[i + 1].x) / 2;
        const my = (coords[i].y + coords[i + 1].y) / 2;
        ctx.quadraticCurveTo(coords[i].x, coords[i].y, mx, my);
      }
      const end = coords[coords.length - 1];
      ctx.lineTo(end.x, end.y);
    }
    ctx.stroke();
    return;
  }
  const x1 = scene.x(drawing.entryTime);
  const x2 = scene.x(drawing.endTime);
  const yEntry = scene.y(drawing.entry);
  const yTp = scene.y(drawing.takeProfit);
  const yStop = scene.y(drawing.stop);
  if (x1 == null || x2 == null || yEntry == null || yTp == null || yStop == null) return;
  const left = Math.min(x1, x2);
  const right = Math.max(x1, x2);
  const width = Math.max(1, right - left);
  ctx.setLineDash([]);
  ctx.fillStyle = hexToRgba(scene.up, 0.16);
  ctx.fillRect(left, Math.min(yEntry, yTp), width, Math.abs(yTp - yEntry));
  ctx.fillStyle = hexToRgba(scene.down, 0.16);
  ctx.fillRect(left, Math.min(yEntry, yStop), width, Math.abs(yStop - yEntry));
  ctx.strokeStyle = scene.up;
  ctx.lineWidth = style.width;
  ctx.beginPath();
  ctx.moveTo(left, crisp(yTp, style.width));
  ctx.lineTo(right, crisp(yTp, style.width));
  ctx.stroke();
  ctx.strokeStyle = scene.down;
  ctx.beginPath();
  ctx.moveTo(left, crisp(yStop, style.width));
  ctx.lineTo(right, crisp(yStop, style.width));
  ctx.stroke();
  ctx.strokeStyle = style.color;
  ctx.setLineDash([4, 3]);
  ctx.beginPath();
  ctx.moveTo(left, crisp(yEntry, style.width));
  ctx.lineTo(right, crisp(yEntry, style.width));
  ctx.stroke();
  const side = positionSide(drawing.entry, drawing.takeProfit);
  const rr = positionRR(drawing.entry, drawing.stop, drawing.takeProfit);
  const midX = left + width / 2;
  const profitMid = (yEntry + yTp) / 2;
  ctx.setLineDash([]);
  ctx.font = '600 12px "IBM Plex Sans", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = side === 'long' ? scene.up : scene.down;
  ctx.fillText(side === 'long' ? 'LONG' : 'SHORT', midX, profitMid - 8);
  ctx.font = '12px "IBM Plex Mono", ui-monospace, monospace';
  ctx.fillStyle = '#d1d4dc';
  ctx.fillText(`${rr.toFixed(2)} R:R`, midX, profitMid + 8);
  ctx.textAlign = 'left';
  ctx.font = '11px "IBM Plex Mono", ui-monospace, monospace';
  ctx.fillStyle = scene.up;
  ctx.fillText(`TP ${formatPrice(drawing.takeProfit, scene.tick)}`, right + 6, yTp);
  ctx.fillStyle = style.color;
  ctx.fillText(formatPrice(drawing.entry, scene.tick), right + 6, yEntry);
  ctx.fillStyle = scene.down;
  ctx.fillText(`SL ${formatPrice(drawing.stop, scene.tick)}`, right + 6, yStop);
}

function drawAnchors(ctx: CanvasRenderingContext2D, drawing: Drawing, scene: Scene) {
  const color = drawing.style.color;
  const points: { x: number | null; y: number | null }[] = [];
  if (drawing.type === 'trend' || drawing.type === 'fib' || drawing.type === 'rect') {
    points.push(
      { x: scene.x(drawing.a.time), y: scene.y(drawing.a.price) },
      { x: scene.x(drawing.b.time), y: scene.y(drawing.b.price) },
    );
    if (drawing.type === 'rect') {
      points.push(
        { x: scene.x(drawing.a.time), y: scene.y(drawing.b.price) },
        { x: scene.x(drawing.b.time), y: scene.y(drawing.a.price) },
      );
    }
  } else if (drawing.type === 'hline') {
    points.push({ x: scene.plotW * 0.5, y: scene.y(drawing.price) });
  } else if (drawing.type === 'hray' || drawing.type === 'text') {
    points.push({ x: scene.x(drawing.a.time), y: scene.y(drawing.a.price) });
  } else if (drawing.type === 'pen') {
    const first = drawing.points[0];
    const last = drawing.points[drawing.points.length - 1];
    if (first) points.push({ x: scene.x(first.time), y: scene.y(first.price) });
    if (last) points.push({ x: scene.x(last.time), y: scene.y(last.price) });
  } else {
    points.push(
      { x: scene.x(drawing.entryTime), y: scene.y(drawing.entry) },
      { x: scene.x(drawing.endTime), y: scene.y(drawing.entry) },
      { x: (Number(scene.x(drawing.entryTime)) + Number(scene.x(drawing.endTime))) / 2, y: scene.y(drawing.takeProfit) },
      { x: (Number(scene.x(drawing.entryTime)) + Number(scene.x(drawing.endTime))) / 2, y: scene.y(drawing.stop) },
    );
  }
  for (const point of points) {
    if (point.x == null || point.y == null || Number.isNaN(point.x)) continue;
    handle(ctx, point.x, point.y, color);
  }
}
