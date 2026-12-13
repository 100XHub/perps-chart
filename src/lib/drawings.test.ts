import { describe, expect, it } from 'vitest';
import { applyHandle, fibPrice, hitTest, positionFromPoints, positionRR, sanitizeDrawings, type Project } from './drawings';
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

  it('drops malformed saved drawings', () => {
    const clean = sanitizeDrawings([
      { id: 'ok', type: 'hline', price: 10, style },
      { id: 'bad', type: 'trend', a: { time: 1 }, style },
      { type: 'hline', price: 1, style },
    ]);
    expect(clean.map((item) => item.id)).toEqual(['ok']);
  });
});
