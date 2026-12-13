import { describe, expect, it } from 'vitest';
import { applyHandle, fibPrice, hitTest, positionFromPoints, positionRR, sanitizeDrawings, smoothFreehand, type Project } from './drawings';
import type { Drawing, DrawStyle } from '../types';

const style: DrawStyle = { color: '#2962ff', width: 1, lineStyle: 'solid' };
const project: Project = {
  x: (time) => time,
  y: (price) => 1000 - price,
  plotW: 1000,
  plotH: 1000,
};

describe('drawings', () => {
  it('places fibonacci levels from the swing end back toward the start', () => {
    expect(fibPrice(110, 100, 0)).toBe(100);
    expect(fibPrice(110, 100, 1)).toBe(110);
    expect(fibPrice(110, 100, 0.5)).toBe(105);
    expect(fibPrice(110, 100, 0.618)).toBeCloseTo(106.18);
  });

  it('mirrors a 1:1 stop on a new long position', () => {
    const drawing = positionFromPoints({ time: 10, price: 100 }, { time: 40, price: 110 }, style, 60);
    expect(drawing.type).toBe('position');
    if (drawing.type !== 'position') return;
    expect(drawing.stop).toBeCloseTo(90);
    expect(positionRR(drawing.entry, drawing.stop, drawing.takeProfit)).toBeCloseTo(1);
  });

  it('hits a trendline body and an anchor', () => {
    const drawings: Drawing[] = [{ id: 't', type: 'trend', a: { time: 0, price: 500 }, b: { time: 100, price: 500 }, style }];
    expect(hitTest(drawings, 50, 500, project)?.handle).toBe('body');
    expect(hitTest(drawings, 0, 500, project)?.handle).toBe('a');
    expect(hitTest(drawings, 50, 540, project)).toBeNull();
  });

  it('moves a whole trendline by the drag delta', () => {
    const start: Drawing = { id: 't', type: 'trend', a: { time: 0, price: 10 }, b: { time: 5, price: 12 }, style };
    const moved = applyHandle(start, 'body', { time: 3, price: 14 }, { time: 1, price: 10 });
    expect(moved).toMatchObject({ a: { time: 2, price: 14 }, b: { time: 7, price: 16 } });
  });

  it('smooths a freehand stroke without moving the endpoints', () => {
    const raw = Array.from({ length: 30 }, (_, index) => ({
      time: index,
      price: index + (index % 2 === 0 ? 0.8 : -0.8),
    }));
    raw[0] = { time: 0, price: 0 };
    raw[raw.length - 1] = { time: 29, price: 29 };
    const smooth = smoothFreehand(raw);
    expect(smooth[0]).toEqual({ time: 0, price: 0 });
    expect(smooth.at(-1)).toEqual({ time: 29, price: 29 });
    expect(smooth.length).toBeGreaterThan(2);
    const mean = (points: { time: number; price: number }[]) =>
      points.reduce((sum, point) => sum + Math.abs(point.price - point.time), 0) / points.length;
    expect(mean(smooth.slice(1, -1))).toBeLessThan(mean(raw.slice(1, -1)));
    const straight = smoothFreehand(Array.from({ length: 12 }, (_, index) => ({ time: index, price: 10 + index })));
    straight.forEach((point) => expect(point.price).toBeCloseTo(10 + point.time, 5));
  });

  it('hits and moves a pen stroke locked to time and price', () => {
    const pen: Drawing = {
      id: 'p',
      type: 'pen',
      points: [
        { time: 0, price: 500 },
        { time: 50, price: 500 },
        { time: 100, price: 500 },
      ],
      style,
    };
    expect(hitTest([pen], 50, 500, project)?.handle).toBe('body');
    expect(hitTest([pen], 0, 500, project)?.handle).toBe('a');
    const moved = applyHandle(pen, 'body', { time: 4, price: 503 }, { time: 1, price: 500 });
    expect(moved.type).toBe('pen');
    if (moved.type !== 'pen') return;
    expect(moved.points[0]).toEqual({ time: 3, price: 503 });
    expect(moved.points[2]).toEqual({ time: 103, price: 503 });
  });

  it('round-trips a pen through sanitize, which is what backup import uses', () => {
    const clean = sanitizeDrawings([
      {
        id: 'pen',
        type: 'pen',
        points: [
          { time: 1, price: 2 },
          { time: 3, price: 4 },
        ],
        style: { ...style, lineStyle: 'dashed', width: 2 },
      },
      { id: 'short', type: 'pen', points: [{ time: 1, price: 2 }], style },
      { id: 'junk', type: 'pen', points: [{ time: 'no' }], style },
    ]);
    expect(clean.map((item) => item.id)).toEqual(['pen']);
    expect(clean[0]).toMatchObject({ type: 'pen', style: { lineStyle: 'dashed', width: 2 } });
    expect(sanitizeDrawings(JSON.parse(JSON.stringify(clean)))).toEqual(clean);
  });

  it('drops malformed saved drawings', () => {
    const clean = sanitizeDrawings([
      { id: 'ok', type: 'hline', price: 10, style },
      { id: 'bad', type: 'trend', a: { time: 1 }, style },
      { type: 'hline', price: 1, style },
    ]);
    expect(clean.map((item) => item.id)).toEqual(['ok']);
  });
});
