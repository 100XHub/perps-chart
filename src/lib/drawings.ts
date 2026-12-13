import type { Candle, Drawing, DrawStyle, HandleName, PricePoint } from '../types';
import { nearestCandle } from './candles';

export const FIB_LEVELS = [0, 0.236, 0.382, 0.5, 0.618, 0.786, 1];

export const DEFAULT_DRAW_STYLE: DrawStyle = {
  color: '#2962ff',
  width: 1,
  lineStyle: 'solid',
};

export function newDrawingId(): string {
  return `${Math.random().toString(36).slice(2, 8)}${Date.now().toString(36).slice(-4)}`;
}

type NormPoint = { x: number; y: number };

function perpDistance(point: NormPoint, a: NormPoint, b: NormPoint): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len = Math.hypot(dx, dy);
  if (len === 0) return Math.hypot(point.x - a.x, point.y - a.y);
  return Math.abs(dy * point.x - dx * point.y + b.x * a.y - b.y * a.x) / len;
}

function rdp(points: NormPoint[], epsilon: number): NormPoint[] {
  if (points.length < 3) return points.slice();
  let max = 0;
  let index = 0;
  const first = points[0];
  const last = points[points.length - 1];
  for (let i = 1; i < points.length - 1; i += 1) {
    const distance = perpDistance(points[i], first, last);
    if (distance > max) {
      max = distance;
      index = i;
    }
  }
  if (max > epsilon) {
    const left = rdp(points.slice(0, index + 1), epsilon);
    const right = rdp(points.slice(index), epsilon);
    return [...left.slice(0, -1), ...right];
  }
  return [first, last];
}

function relax(points: NormPoint[]): NormPoint[] {
  if (points.length < 3) return points.slice();
  return points.map((point, index) => {
    if (index === 0 || index === points.length - 1) return point;
    const prev = points[index - 1];
    const next = points[index + 1];
    return {
      x: prev.x * 0.25 + point.x * 0.5 + next.x * 0.25,
      y: prev.y * 0.25 + point.y * 0.5 + next.y * 0.25,
    };
  });
}

/** Simplify a freehand stroke in time/price space and round the corners. Endpoints stay put. */
export function smoothFreehand(points: PricePoint[]): PricePoint[] {
  const clean = points.filter((point) => Number.isFinite(point.time) && Number.isFinite(point.price));
  if (clean.length < 2) return clean.slice();
  const first = clean[0];
  const last = clean[clean.length - 1];
  let tMin = first.time;
  let tMax = first.time;
  let pMin = first.price;
  let pMax = first.price;
  for (const point of clean) {
    tMin = Math.min(tMin, point.time);
    tMax = Math.max(tMax, point.time);
    pMin = Math.min(pMin, point.price);
    pMax = Math.max(pMax, point.price);
  }
  const tSpan = tMax - tMin || 1;
  const pSpan = pMax - pMin || 1;
  const norm = clean.map((point) => ({ x: (point.time - tMin) / tSpan, y: (point.price - pMin) / pSpan }));
  let shaped = relax(relax(rdp(norm, 0.008)));
  if (shaped.length > 600) {
    const step = Math.ceil(shaped.length / 500);
    const down = shaped.filter((_, index) => index % step === 0);
    if (down[down.length - 1] !== shaped[shaped.length - 1]) down.push(shaped[shaped.length - 1]);
    shaped = down;
  }
  const mapped = shaped.map((point) => ({ time: tMin + point.x * tSpan, price: pMin + point.y * pSpan }));
  mapped[0] = { time: first.time, price: first.price };
  mapped[mapped.length - 1] = { time: last.time, price: last.price };
  return mapped;
}

export function fibPrice(start: number, end: number, level: number): number {
  return end + (start - end) * level;
}

export function positionSide(entry: number, takeProfit: number): 'long' | 'short' {
  return takeProfit >= entry ? 'long' : 'short';
}

export function positionRR(entry: number, stop: number, takeProfit: number): number {
  const risk = Math.abs(entry - stop);
  if (risk === 0) return 0;
  return Math.abs(takeProfit - entry) / risk;
}

export function makePlannerPosition(side: 'long' | 'short', entry: number, time: number, intervalSec: number): Drawing {
  const risk = Math.abs(entry) * 0.008;
  const span = Math.max(60, intervalSec * 16);
  return {
    id: newDrawingId(),
    type: 'position',
    entryTime: time - span,
    endTime: time + span,
    entry,
    stop: side === 'long' ? entry - risk : entry + risk,
    takeProfit: side === 'long' ? entry + risk * 2 : entry - risk * 2,
    style: {
      color: side === 'long' ? '#26a69a' : '#ef5350',
      width: 1,
      lineStyle: 'solid',
    },
  };
}

export function positionFromPoints(a: PricePoint, b: PricePoint, style: DrawStyle, intervalSec: number): Drawing {
  const entry = a.price;
  const takeProfit = b.price;
  const stop = entry - (takeProfit - entry);
  let entryTime = Math.min(a.time, b.time);
  let endTime = Math.max(a.time, b.time);
  const minSpan = Math.max(60, intervalSec * 8);
  if (endTime - entryTime < minSpan) endTime = entryTime + minSpan;
  return {
    id: newDrawingId(),
    type: 'position',
    entryTime,
    endTime,
    entry,
    stop,
    takeProfit,
    style,
  };
}

export type Project = {
  x: (time: number) => number | null;
  y: (price: number) => number | null;
  plotW: number;
  plotH: number;
};

export type Hit = { id: string; handle: HandleName };

const ANCHOR = 9;
const LINE = 8;

function dist(x1: number, y1: number, x2: number, y2: number): number {
  return Math.hypot(x1 - x2, y1 - y2);
}

export function distToSegment(px: number, py: number, x1: number, y1: number, x2: number, y2: number): number {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len = dx * dx + dy * dy;
  if (len === 0) return dist(px, py, x1, y1);
  let t = ((px - x1) * dx + (py - y1) * dy) / len;
  t = Math.max(0, Math.min(1, t));
  return dist(px, py, x1 + t * dx, y1 + t * dy);
}

function near(px: number, py: number, x: number | null, y: number | null, radius = ANCHOR): boolean {
  if (x == null || y == null) return false;
  return dist(px, py, x, y) <= radius;
}

function hitOne(drawing: Drawing, px: number, py: number, project: Project): HandleName | null {
  if (drawing.type === 'trend') {
    const ax = project.x(drawing.a.time);
    const ay = project.y(drawing.a.price);
    const bx = project.x(drawing.b.time);
    const by = project.y(drawing.b.price);
    if (near(px, py, ax, ay)) return 'a';
    if (near(px, py, bx, by)) return 'b';
    if (ax == null || ay == null || bx == null || by == null) return null;
    return distToSegment(px, py, ax, ay, bx, by) <= LINE ? 'body' : null;
  }
  if (drawing.type === 'hline') {
    const y = project.y(drawing.price);
    if (y == null) return null;
    if (near(px, py, project.plotW * 0.5, y)) return 'body';
    return Math.abs(py - y) <= LINE && px >= 0 && px <= project.plotW ? 'body' : null;
  }
  if (drawing.type === 'hray' || drawing.type === 'text') {
    const x = project.x(drawing.a.time);
    const y = project.y(drawing.a.price);
    if (near(px, py, x, y)) return 'a';
    if (drawing.type === 'text') {
      if (x == null || y == null) return null;
      const width = Math.max(24, drawing.text.length * 7.2);
      return px >= x - 4 && px <= x + width + 4 && py >= y - 16 && py <= y + 6 ? 'body' : null;
    }
    if (x == null || y == null) return null;
    return Math.abs(py - y) <= LINE && px >= x - 2 && px <= project.plotW ? 'body' : null;
  }
  if (drawing.type === 'rect' || drawing.type === 'fib') {
    const leftT = Math.min(drawing.a.time, drawing.b.time);
    const rightT = Math.max(drawing.a.time, drawing.b.time);
    const topP = Math.max(drawing.a.price, drawing.b.price);
    const botP = Math.min(drawing.a.price, drawing.b.price);
    const corners: { handle: HandleName; time: number; price: number }[] = [
      { handle: 'nw', time: leftT, price: topP },
      { handle: 'ne', time: rightT, price: topP },
      { handle: 'sw', time: leftT, price: botP },
      { handle: 'se', time: rightT, price: botP },
    ];
    if (drawing.type === 'fib') {
      const ax = project.x(drawing.a.time);
      const ay = project.y(drawing.a.price);
      const bx = project.x(drawing.b.time);
      const by = project.y(drawing.b.price);
      if (near(px, py, ax, ay)) return 'a';
      if (near(px, py, bx, by)) return 'b';
    } else {
      for (const corner of corners) {
        if (near(px, py, project.x(corner.time), project.y(corner.price))) return corner.handle;
      }
    }
    const x1 = project.x(leftT);
    const x2 = drawing.type === 'fib' ? project.plotW : project.x(rightT);
    const yTop = project.y(topP);
    const yBot = project.y(botP);
    if (x1 == null || x2 == null || yTop == null || yBot == null) return null;
    const left = Math.min(x1, x2);
    const right = Math.max(x1, x2);
    if (drawing.type === 'fib') {
      for (const level of FIB_LEVELS) {
        const price = fibPrice(drawing.a.price, drawing.b.price, level);
        const y = project.y(price);
        if (y == null) continue;
        if (Math.abs(py - y) <= LINE && px >= Math.min(x1, project.x(rightT) ?? x1) - 4 && px <= project.plotW) {
          return 'body';
        }
      }
      return null;
    }
    const top = Math.min(yTop, yBot);
    const bottom = Math.max(yTop, yBot);
    if (px >= left && px <= right && py >= top && py <= bottom) return 'body';
    return null;
  }
  if (drawing.type === 'pen') {
    const first = drawing.points[0];
    const last = drawing.points[drawing.points.length - 1];
    if (!first || !last) return null;
    if (near(px, py, project.x(first.time), project.y(first.price))) return 'a';
    if (near(px, py, project.x(last.time), project.y(last.price))) return 'b';
    const radius = LINE + drawing.style.width;
    for (let i = 1; i < drawing.points.length; i += 1) {
      const prev = drawing.points[i - 1];
      const next = drawing.points[i];
      const x1 = project.x(prev.time);
      const y1 = project.y(prev.price);
      const x2 = project.x(next.time);
      const y2 = project.y(next.price);
      if (x1 == null || y1 == null || x2 == null || y2 == null) continue;
      if (distToSegment(px, py, x1, y1, x2, y2) <= radius) return 'body';
    }
    return null;
  }
  if (drawing.type !== 'position') return null;
  const x1 = project.x(drawing.entryTime);
  const x2 = project.x(drawing.endTime);
  const yEntry = project.y(drawing.entry);
  const yTp = project.y(drawing.takeProfit);
  const yStop = project.y(drawing.stop);
  if (x1 == null || x2 == null || yEntry == null || yTp == null || yStop == null) return null;
  const left = Math.min(x1, x2);
  const right = Math.max(x1, x2);
  if (near(px, py, x1, yEntry)) return 'a';
  if (near(px, py, x2, yEntry)) return 'end';
  const onSpan = px >= left - 2 && px <= right + 2;
  if (onSpan && Math.abs(py - yTp) <= LINE) return 'tp';
  if (onSpan && Math.abs(py - yStop) <= LINE) return 'stop';
  if (onSpan && Math.abs(py - yEntry) <= LINE) return 'entry';
  const top = Math.min(yEntry, yTp, yStop);
  const bottom = Math.max(yEntry, yTp, yStop);
  if (Math.abs(px - x1) <= LINE && py >= top && py <= bottom) return 'a';
  if (Math.abs(px - x2) <= LINE && py >= top && py <= bottom) return 'end';
  if (px >= left && px <= right && py >= top && py <= bottom) return 'body';
  return null;
}

export function hitTest(drawings: Drawing[], px: number, py: number, project: Project): Hit | null {
  for (let i = drawings.length - 1; i >= 0; i -= 1) {
    const handle = hitOne(drawings[i], px, py, project);
    if (handle) return { id: drawings[i].id, handle };
  }
  return null;
}

function shiftPoint(point: PricePoint, dt: number, dp: number): PricePoint {
  return { time: point.time + dt, price: point.price + dp };
}

export function applyHandle(start: Drawing, handle: HandleName, point: PricePoint, origin: PricePoint): Drawing {
  const dt = point.time - origin.time;
  const dp = point.price - origin.price;
  if (handle === 'body') {
    if (start.type === 'hline') return { ...start, price: start.price + dp };
    if (start.type === 'trend' || start.type === 'rect' || start.type === 'fib') {
      return { ...start, a: shiftPoint(start.a, dt, dp), b: shiftPoint(start.b, dt, dp) };
    }
    if (start.type === 'hray' || start.type === 'text') return { ...start, a: shiftPoint(start.a, dt, dp) };
    if (start.type === 'pen') {
      return { ...start, points: start.points.map((point) => shiftPoint(point, dt, dp)) };
    }
    return {
      ...start,
      entryTime: start.entryTime + dt,
      endTime: start.endTime + dt,
      entry: start.entry + dp,
      stop: start.stop + dp,
      takeProfit: start.takeProfit + dp,
    };
  }
  if (start.type === 'trend' || start.type === 'fib') {
    if (handle === 'a') return { ...start, a: point };
    if (handle === 'b') return { ...start, b: point };
  }
  if ((start.type === 'hray' || start.type === 'text') && handle === 'a') {
    return { ...start, a: point };
  }
  if (start.type === 'pen') {
    const points = start.points.slice();
    if (handle === 'a') points[0] = point;
    else if (handle === 'b') points[points.length - 1] = point;
    return { ...start, points };
  }
  if (start.type === 'hline') return { ...start, price: point.price };
  if (start.type === 'rect') {
    const left = Math.min(start.a.time, start.b.time);
    const right = Math.max(start.a.time, start.b.time);
    const top = Math.max(start.a.price, start.b.price);
    const bottom = Math.min(start.a.price, start.b.price);
    let nextL = left;
    let nextR = right;
    let nextT = top;
    let nextB = bottom;
    if (handle === 'nw' || handle === 'a') {
      nextL = point.time;
      nextT = point.price;
    } else if (handle === 'ne') {
      nextR = point.time;
      nextT = point.price;
    } else if (handle === 'sw') {
      nextL = point.time;
      nextB = point.price;
    } else if (handle === 'se' || handle === 'b') {
      nextR = point.time;
      nextB = point.price;
    }
    return { ...start, a: { time: nextL, price: nextT }, b: { time: nextR, price: nextB } };
  }
  if (start.type === 'position') {
    const next = { ...start };
    if (handle === 'a') {
      next.entryTime = point.time;
      next.entry = point.price;
    } else if (handle === 'end') next.endTime = point.time;
    else if (handle === 'entry') next.entry = point.price;
    else if (handle === 'stop') next.stop = point.price;
    else if (handle === 'tp') next.takeProfit = point.price;
    return next;
  }
  return start;
}

export function snapToCandle(
  time: number,
  price: number,
  candles: Candle[],
  intervalSec: number,
  toY: (value: number) => number | null,
): PricePoint {
  const candle = nearestCandle(candles, time);
  if (!candle || Math.abs(candle.time - time) > intervalSec * 0.75) return { time, price };
  const cursorY = toY(price);
  let snapped = price;
  let best = 14;
  for (const value of [candle.open, candle.high, candle.low, candle.close]) {
    const y = toY(value);
    if (cursorY == null || y == null) continue;
    const delta = Math.abs(y - cursorY);
    if (delta < best) {
      best = delta;
      snapped = value;
    }
  }
  return { time: candle.time, price: snapped };
}

function isPoint(value: unknown): value is PricePoint {
  if (!value || typeof value !== 'object') return false;
  const point = value as PricePoint;
  return Number.isFinite(point.time) && Number.isFinite(point.price);
}

function isStyle(value: unknown): value is DrawStyle {
  if (!value || typeof value !== 'object') return false;
  const style = value as DrawStyle;
  return (
    /^#[0-9a-fA-F]{6}$/.test(style.color) &&
    (style.width === 1 || style.width === 2 || style.width === 3) &&
    (style.lineStyle === 'solid' || style.lineStyle === 'dashed' || style.lineStyle === 'dotted')
  );
}

export function sanitizeDrawing(value: unknown): Drawing | null {
  if (!value || typeof value !== 'object') return null;
  const raw = value as Drawing;
  if (typeof raw.id !== 'string' || !raw.id || !isStyle(raw.style)) return null;
  if (raw.type === 'hline') {
    return Number.isFinite(raw.price) ? { id: raw.id, type: 'hline', price: raw.price, style: raw.style } : null;
  }
  if (raw.type === 'hray' || raw.type === 'text') {
    if (!isPoint(raw.a)) return null;
    if (raw.type === 'text') {
      const text = typeof raw.text === 'string' ? raw.text.slice(0, 80) : '';
      if (!text.trim()) return null;
      return { id: raw.id, type: 'text', a: raw.a, text, style: raw.style };
    }
    return { id: raw.id, type: 'hray', a: raw.a, style: raw.style };
  }
  if (raw.type === 'trend' || raw.type === 'rect' || raw.type === 'fib') {
    if (!isPoint(raw.a) || !isPoint(raw.b)) return null;
    return { id: raw.id, type: raw.type, a: raw.a, b: raw.b, style: raw.style };
  }
  if (raw.type === 'pen') {
    if (!Array.isArray(raw.points)) return null;
    const points = raw.points.filter(isPoint).slice(0, 800);
    if (points.length < 2) return null;
    return { id: raw.id, type: 'pen', points, style: raw.style };
  }
  if (raw.type === 'position') {
    const fields = [raw.entryTime, raw.endTime, raw.entry, raw.stop, raw.takeProfit];
    if (!fields.every(Number.isFinite)) return null;
    return {
      id: raw.id,
      type: 'position',
      entryTime: raw.entryTime,
      endTime: raw.endTime,
      entry: raw.entry,
      stop: raw.stop,
      takeProfit: raw.takeProfit,
      style: raw.style,
    };
  }
  return null;
}

export function sanitizeDrawings(value: unknown): Drawing[] {
  if (!Array.isArray(value)) return [];
  return value.map(sanitizeDrawing).filter((item): item is Drawing => item !== null);
}
