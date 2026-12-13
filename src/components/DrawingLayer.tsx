import { useEffect, useRef, useState, type RefObject } from 'react';
import {
  type IChartApi,
  type ISeriesApi,
  type Logical,
  type UTCTimestamp,
} from 'lightweight-charts';
import type { Candle, Drawing, DrawStyle, HandleName, PricePoint, ToolId } from '../types';
import { coordinateOnIndex, floatLogicalAt, logicalToTime, timeToLogical } from '../lib/candles';
import {
  DEFAULT_DRAW_STYLE,
  applyHandle,
  hitTest,
  newDrawingId,
  positionFromPoints,
  sanitizeDrawing,
  smoothFreehand,
  snapToCandle,
  type Project,
} from '../lib/drawings';
import { paintScene, type Scene } from '../lib/paint';

type Draft = {
  tool: 'trend' | 'rect' | 'fib' | 'position';
  a: PricePoint;
  b?: PricePoint;
};

type Editor = {
  id?: string;
  point: PricePoint;
  text: string;
  x: number;
  y: number;
};

type Drag = {
  id: string;
  handle: HandleName;
  origin: PricePoint;
  start: Drawing;
  moved: boolean;
};

const HINTS: Record<ToolId, string> = {
  cursor: '',
  trend: 'Click two points · drag also works · Esc cancels',
  hline: 'Click to place a horizontal price level',
  hray: 'Click to start a ray to the right',
  rect: 'Click two corners of a zone',
  fib: 'Click the swing start, then the swing end',
  pen: 'Drag a freehand stroke · it stays locked to time and price',
  position: 'Click entry, then target. Stop mirrors at 1:1 · drag feeds the ticket',
  text: 'Click to place a label',
};

type Props = {
  stackRef: RefObject<HTMLDivElement | null>;
  chartRef: RefObject<IChartApi | null>;
  seriesRef: RefObject<ISeriesApi<'Candlestick'> | null>;
  chartReady: number;
  getCandles: () => Candle[];
  intervalSec: number;
  tick: number;
  tool: ToolId;
  setTool: (tool: ToolId) => void;
  magnet: boolean;
  visible: boolean;
  drawings: Drawing[];
  onCommit: (next: Drawing[]) => void;
  onUndo: () => void;
  onRedo: () => void;
  up: string;
  down: string;
  hotkeys: boolean;
  focusId?: string | null;
  focusNonce?: number;
  onFocusPosition?: (id: string) => void;
  executePlan?: { id: string; ready: boolean; reason: string | null } | null;
  onExecutePlan?: (id: string) => void;
};

function isUiTarget(target: EventTarget | null): boolean {
  return target instanceof Element && Boolean(target.closest('.chart-ui'));
}

export function DrawingLayer(props: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const propsRef = useRef(props);
  propsRef.current = props;
  const styleRef = useRef<DrawStyle>({ ...DEFAULT_DRAW_STYLE });
  const previewRef = useRef<Drawing[] | null>(null);
  const draftRef = useRef<Draft | null>(null);
  const penRef = useRef<{ points: PricePoint[]; lastX: number; lastY: number; originX: number; originY: number } | null>(null);
  const dragRef = useRef<Drag | null>(null);
  const armRef = useRef<{ x: number; y: number; moved: boolean } | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [hoverId, setHoverId] = useState<string | null>(null);
  const [draftTick, setDraftTick] = useState(0);
  const [editor, setEditor] = useState<Editor | null>(null);
  const [stylePos, setStylePos] = useState<{ x: number; y: number } | null>(null);
  const selectedRef = useRef<string | null>(null);
  const hoverRef = useRef<string | null>(null);
  const paintRef = useRef<() => void>(() => {});
  selectedRef.current = selectedId;
  hoverRef.current = hoverId;

  const buildMaps = () => {
    const { chartRef, seriesRef, stackRef, getCandles, intervalSec } = propsRef.current;
    const chart = chartRef.current;
    const series = seriesRef.current;
    const stack = stackRef.current;
    if (!chart || !series || !stack) return null;
    const candles = getCandles();
    const xAt = (index: number): number | null => {
      const x = chart.timeScale().logicalToCoordinate(Math.trunc(index) as Logical);
      return x == null ? null : (x as number);
    };
    const xOf = (time: number): number | null => {
      const direct = chart.timeScale().timeToCoordinate(time as UTCTimestamp);
      if (direct != null) return direct as number;
      return coordinateOnIndex(timeToLogical(time, candles, intervalSec), xAt);
    };
    const yOf = (price: number): number | null => {
      const y = series.priceToCoordinate(price);
      return y == null ? null : (y as number);
    };
    const pane = chart.paneSize(0);
    const project: Project = { x: xOf, y: yOf, plotW: pane.width, plotH: pane.height };
    const scene: Scene = {
      ...project,
      width: stack.clientWidth,
      height: stack.clientHeight,
      tick: propsRef.current.tick,
      up: propsRef.current.up,
      down: propsRef.current.down,
    };
    return { chart, series, stack, candles, project, scene };
  };

  const locate = (event: PointerEvent, snap: boolean, precise = false): PricePoint | null => {
    const maps = buildMaps();
    if (!maps) return null;
    const rect = maps.stack.getBoundingClientRect();
    const x = event.clientX - rect.left;
    const y = event.clientY - rect.top;
    const rough = maps.chart.timeScale().coordinateToLogical(x);
    const xAt = (index: number): number | null => {
      const value = maps.chart.timeScale().logicalToCoordinate(Math.trunc(index) as Logical);
      return value == null ? null : (value as number);
    };
    const logical = precise && rough != null ? floatLogicalAt(x, rough as number, xAt) : rough;
    let time: number | null = null;
    if (logical != null) time = logicalToTime(logical as number, maps.candles, propsRef.current.intervalSec);
    else if (typeof maps.chart.timeScale().coordinateToTime(x) === 'number') {
      time = maps.chart.timeScale().coordinateToTime(x) as number;
    }
    if (time == null) return null;
    let price = maps.series.coordinateToPrice(y) as number | null;
    if (price == null) {
      const p1 = maps.series.coordinateToPrice(16) as number | null;
      const p2 = maps.series.coordinateToPrice(116) as number | null;
      if (p1 == null || p2 == null) return null;
      price = p1 + ((y - 16) / 100) * (p2 - p1);
    }
    if (!snap) return { time, price };
    return snapToCandle(time, price, maps.candles, propsRef.current.intervalSec, (value) => maps.project.y(value));
  };

  const shownDrawings = (): Drawing[] => {
    const base = previewRef.current ?? propsRef.current.drawings;
    const extras: Drawing[] = [];
    const draft = draftRef.current;
    if (draft?.b) {
      const ghost = draftDrawing(draft, styleRef.current, propsRef.current.intervalSec);
      if (ghost) extras.push(ghost);
    }
    const pen = penRef.current;
    if (pen && pen.points.length >= 2) {
      const ghost = sanitizeDrawing({ id: 'draft', type: 'pen', points: pen.points, style: styleRef.current });
      if (ghost) extras.push(ghost);
    }
    return extras.length ? [...base, ...extras] : base;
  };

  const paint = () => {
    const canvas = canvasRef.current;
    const maps = buildMaps();
    if (!canvas || !maps) return;
    const dpr = window.devicePixelRatio || 1;
    const width = Math.max(1, maps.stack.clientWidth);
    const height = Math.max(1, maps.stack.clientHeight);
    if (canvas.width !== Math.floor(width * dpr) || canvas.height !== Math.floor(height * dpr)) {
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
    }
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const drawings = propsRef.current.visible ? shownDrawings() : [];
    paintScene(ctx, drawings, { ...maps.scene, width, height }, selectedRef.current, hoverRef.current);
    if (selectedRef.current && !dragRef.current) {
      const drawing = propsRef.current.drawings.find((item) => item.id === selectedRef.current);
      if (drawing) {
        const pos = styleAnchor(drawing, maps.project);
        setStylePos((prev) => {
          if (!pos) return prev === null ? prev : null;
          if (prev && Math.abs(prev.x - pos.x) < 0.5 && Math.abs(prev.y - pos.y) < 0.5) return prev;
          return pos;
        });
      }
    }
  };
  paintRef.current = paint;

  useEffect(() => {
    const stack = props.stackRef.current;
    if (!stack || !props.chartReady) return;
    let raf = 0;
    let lastSig = '';
    const frame = () => {
      const maps = buildMaps();
      const sig = maps
        ? `${maps.scene.plotW}:${maps.scene.plotH}:${maps.scene.width}:${maps.chart.timeScale().getVisibleLogicalRange()?.from}:${maps.chart.timeScale().getVisibleLogicalRange()?.to}:${maps.series.priceToCoordinate(maps.candles.at(-1)?.close ?? 0)}`
        : '';
      if (sig !== lastSig) {
        lastSig = sig;
        paintRef.current();
      }
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);

    const onDown = (event: PointerEvent) => {
      if (isUiTarget(event.target)) return;
      const current = propsRef.current;
      if (!current.visible && current.tool === 'cursor') return;
      const local = localOf(stack, event);
      if (!local) return;
      const maps = buildMaps();
      if (!maps) return;
      if (current.tool === 'cursor') {
        const hit = current.visible ? hitTest(shownDrawings().filter((item) => item.id !== 'draft'), local.x, local.y, maps.project) : null;
        if (!hit) {
          setSelectedId(null);
          return;
        }
        const start = current.drawings.find((item) => item.id === hit.id);
        if (!start) return;
        event.preventDefault();
        event.stopPropagation();
        const origin = locate(event, false);
        if (!origin) return;
        dragRef.current = { id: hit.id, handle: hit.handle, origin, start: structuredClone(start), moved: false };
        setSelectedId(hit.id);
        if (start.type === 'position') current.onFocusPosition?.(hit.id);
        stack.setPointerCapture(event.pointerId);
        return;
      }
      if (current.tool === 'pen') {
        event.preventDefault();
        event.stopPropagation();
        const point = locate(event, false, true);
        if (!point) return;
        penRef.current = { points: [point], lastX: event.clientX, lastY: event.clientY, originX: event.clientX, originY: event.clientY };
        stack.setPointerCapture(event.pointerId);
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      const point = locate(event, current.magnet);
      if (!point) return;
      if (current.tool === 'hline' || current.tool === 'hray') {
        const drawing = sanitizeDrawing({
          id: newDrawingId(),
          type: current.tool,
          price: point.price,
          a: point,
          style: styleRef.current,
        });
        if (drawing) current.onCommit([...current.drawings, drawing]);
        return;
      }
      if (current.tool === 'text') {
        const screen = { x: local.x, y: local.y };
        setEditor({ point, text: '', x: screen.x, y: screen.y });
        return;
      }
      if (draftRef.current) {
        finishDraft(draftRef.current.a, point);
        return;
      }
      draftRef.current = { tool: current.tool, a: point };
      armRef.current = { x: event.clientX, y: event.clientY, moved: false };
      setDraftTick((value) => value + 1);
      stack.setPointerCapture(event.pointerId);
    };

    const onMove = (event: PointerEvent) => {
      const current = propsRef.current;
      const local = localOf(stack, event);
      const maps = buildMaps();
      if (!local || !maps) return;
      if (current.tool === 'cursor' && !dragRef.current && current.visible) {
        const hit = hitTest(current.drawings, local.x, local.y, maps.project);
        setHoverId((prev) => (prev === (hit?.id ?? null) ? prev : hit?.id ?? null));
      }
      if (penRef.current && current.tool === 'pen') {
        const pen = penRef.current;
        if (Math.hypot(event.clientX - pen.lastX, event.clientY - pen.lastY) < 2.5) return;
        const point = locate(event, false, true);
        if (!point) return;
        event.preventDefault();
        event.stopPropagation();
        pen.points.push(point);
        pen.lastX = event.clientX;
        pen.lastY = event.clientY;
        paintRef.current();
        return;
      }
      if (dragRef.current) {
        event.preventDefault();
        event.stopPropagation();
        const point = locate(event, current.magnet && dragRef.current.handle !== 'body');
        if (!point) return;
        dragRef.current.moved = true;
        const next = applyHandle(dragRef.current.start, dragRef.current.handle, point, dragRef.current.origin);
        previewRef.current = current.drawings.map((item) => (item.id === next.id ? next : item));
        paintRef.current();
        return;
      }
      if (draftRef.current && armRef.current) {
        const moved = Math.hypot(event.clientX - armRef.current.x, event.clientY - armRef.current.y) > 5;
        if (!moved && !draftRef.current.b) return;
        armRef.current.moved = armRef.current.moved || moved;
        const point = locate(event, current.magnet);
        if (!point) return;
        event.preventDefault();
        event.stopPropagation();
        draftRef.current = { ...draftRef.current, b: point };
        paintRef.current();
      }
    };

    const onUp = (event: PointerEvent) => {
      const pen = penRef.current;
      if (pen) {
        penRef.current = null;
        const point = locate(event, false, true);
        if (point) pen.points.push(point);
        const travel = Math.hypot(event.clientX - pen.originX, event.clientY - pen.originY);
        const smoothed = smoothFreehand(pen.points);
        if (travel >= 4 && smoothed.length >= 2) {
          const drawing = sanitizeDrawing({
            id: newDrawingId(),
            type: 'pen',
            points: smoothed,
            style: styleRef.current,
          });
          if (drawing) {
            propsRef.current.onCommit([...propsRef.current.drawings, drawing]);
            setSelectedId(drawing.id);
          }
        }
        paintRef.current();
        return;
      }
      const drag = dragRef.current;
      if (drag) {
        dragRef.current = null;
        if (drag.moved && previewRef.current) propsRef.current.onCommit(previewRef.current);
        previewRef.current = null;
        paintRef.current();
        return;
      }
      const arm = armRef.current;
      const draft = draftRef.current;
      armRef.current = null;
      if (!arm || !draft) return;
      if (arm.moved) {
        const point = locate(event, propsRef.current.magnet);
        if (point) finishDraft(draft.a, point);
      }
    };

    const onDouble = (event: MouseEvent) => {
      if (propsRef.current.tool !== 'cursor' || isUiTarget(event.target)) return;
      const local = localOf(stack, event);
      const maps = buildMaps();
      if (!local || !maps) return;
      const hit = hitTest(propsRef.current.drawings, local.x, local.y, maps.project);
      const drawing = propsRef.current.drawings.find((item) => item.id === hit?.id);
      if (!drawing || drawing.type !== 'text') return;
      event.preventDefault();
      event.stopPropagation();
      const x = maps.project.x(drawing.a.time) ?? local.x;
      const y = maps.project.y(drawing.a.price) ?? local.y;
      setSelectedId(drawing.id);
      setEditor({ id: drawing.id, point: drawing.a, text: drawing.text, x, y });
    };

    stack.addEventListener('pointerdown', onDown, true);
    stack.addEventListener('pointermove', onMove, true);
    stack.addEventListener('pointerup', onUp, true);
    stack.addEventListener('dblclick', onDouble, true);
    return () => {
      cancelAnimationFrame(raf);
      stack.removeEventListener('pointerdown', onDown, true);
      stack.removeEventListener('pointermove', onMove, true);
      stack.removeEventListener('pointerup', onUp, true);
      stack.removeEventListener('dblclick', onDouble, true);
    };
    // Rebind once the chart exists. Handlers read the latest props through propsRef.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.chartReady, props.stackRef]);

  useEffect(() => {
    paintRef.current();
  }, [props.drawings, props.visible, props.tool, props.up, props.down, props.tick, selectedId, hoverId, editor]);

  useEffect(() => {
    if (selectedId && !props.drawings.some((item) => item.id === selectedId)) setSelectedId(null);
  }, [props.drawings, selectedId]);

  useEffect(() => {
    if (props.focusId) setSelectedId(props.focusId);
  }, [props.focusNonce, props.focusId]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (!propsRef.current.hotkeys) return;
      const target = event.target;
      if (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement || target instanceof HTMLSelectElement) {
        return;
      }
      if (event.key === 'Escape') {
        draftRef.current = null;
        armRef.current = null;
        previewRef.current = null;
        setEditor(null);
        setSelectedId(null);
        setDraftTick((value) => value + 1);
        if (propsRef.current.tool !== 'cursor') propsRef.current.setTool('cursor');
        paintRef.current();
        return;
      }
      if (event.key === 'Delete' || event.key === 'Backspace') {
        if (!selectedRef.current) return;
        event.preventDefault();
        propsRef.current.onCommit(propsRef.current.drawings.filter((item) => item.id !== selectedRef.current));
        setSelectedId(null);
        return;
      }
      const meta = event.metaKey || event.ctrlKey;
      if (meta && event.key.toLowerCase() === 'z') {
        event.preventDefault();
        if (event.shiftKey) propsRef.current.onRedo();
        else propsRef.current.onUndo();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const finishDraft = (a: PricePoint, b: PricePoint) => {
    const tool = draftRef.current?.tool ?? (propsRef.current.tool as Draft['tool']);
    draftRef.current = null;
    armRef.current = null;
    setDraftTick((value) => value + 1);
    if (Math.abs(a.time - b.time) < 1 && Math.abs(a.price - b.price) === 0) return;
    const style = styleRef.current;
    const drawing =
      tool === 'position'
        ? positionFromPoints(a, b, style, propsRef.current.intervalSec)
        : sanitizeDrawing({ id: newDrawingId(), type: tool, a, b, style });
    if (!drawing) return;
    propsRef.current.onCommit([...propsRef.current.drawings, drawing]);
    setSelectedId(drawing.id);
    if (drawing.type === 'position') propsRef.current.onFocusPosition?.(drawing.id);
  };

  const selected = props.drawings.find((item) => item.id === selectedId) ?? null;
  const patchStyle = (patch: Partial<DrawStyle>) => {
    styleRef.current = { ...styleRef.current, ...patch };
    if (!selected) return;
    props.onCommit(props.drawings.map((item) => (item.id === selected.id ? { ...item, style: { ...item.style, ...patch } } : item)));
  };

  const commitText = () => {
    if (!editor) return;
    const text = editor.text.trim().slice(0, 80);
    setEditor(null);
    if (!text) {
      if (editor.id) props.onCommit(props.drawings.filter((item) => item.id !== editor.id));
      return;
    }
    if (editor.id) {
      props.onCommit(
        props.drawings.map((item) => (item.id === editor.id && item.type === 'text' ? { ...item, text, a: editor.point } : item)),
      );
      return;
    }
    const drawing = sanitizeDrawing({
      id: newDrawingId(),
      type: 'text',
      a: editor.point,
      text,
      style: styleRef.current,
    });
    if (drawing) {
      props.onCommit([...props.drawings, drawing]);
      setSelectedId(drawing.id);
    }
  };

  const hint = draftRef.current ? 'Click to finish · Esc cancels' : HINTS[props.tool];
  void draftTick;

  return (
    <>
      <canvas ref={canvasRef} className="draw-layer" />
      {props.tool !== 'cursor' && hint ? <div className="tool-hint">{hint}</div> : null}
      {selected && stylePos && props.visible ? (
        <div className="stylebar chart-ui" style={{ left: stylePos.x, top: stylePos.y }} data-testid="style-bar">
          <input
            aria-label="Drawing color"
            type="color"
            value={selected.style.color}
            onChange={(event) => patchStyle({ color: event.target.value })}
          />
          {([1, 2, 3] as const).map((width) => (
            <button
              key={width}
              type="button"
              className={selected.style.width === width ? 'on' : ''}
              onClick={() => patchStyle({ width })}
              aria-label={`Line width ${width}`}
            >
              {width}
            </button>
          ))}
          {(['solid', 'dashed', 'dotted'] as const).map((lineStyle) => (
            <button
              key={lineStyle}
              type="button"
              className={selected.style.lineStyle === lineStyle ? 'on' : ''}
              onClick={() => patchStyle({ lineStyle })}
              aria-label={lineStyle}
            >
              {lineStyle === 'solid' ? '—' : lineStyle === 'dashed' ? '- -' : '···'}
            </button>
          ))}
          {selected.type === 'position' && props.onExecutePlan ? (
            <button
              type="button"
              className="exec"
              data-testid="chart-execute"
              disabled={!props.executePlan || props.executePlan.id !== selected.id || !props.executePlan.ready}
              title={props.executePlan?.id === selected.id ? props.executePlan.reason ?? 'Execute trade' : 'Execute trade'}
              onClick={() => props.onExecutePlan?.(selected.id)}
            >
              Execute
            </button>
          ) : null}
          <button
            type="button"
            className="danger"
            aria-label="Delete drawing"
            onClick={() => {
              props.onCommit(props.drawings.filter((item) => item.id !== selected.id));
              setSelectedId(null);
            }}
          >
            Delete
          </button>
        </div>
      ) : null}
      {editor ? (
        <input
          className="chart-ui text-editor"
          style={{ left: editor.x, top: editor.y }}
          autoFocus
          placeholder="Label"
          value={editor.text}
          onChange={(event) => setEditor({ ...editor, text: event.target.value })}
          onBlur={commitText}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault();
              commitText();
            } else if (event.key === 'Escape') {
              event.preventDefault();
              event.stopPropagation();
              setEditor(null);
            }
          }}
        />
      ) : null}
    </>
  );
}

function localOf(stack: HTMLElement, event: MouseEvent): { x: number; y: number } | null {
  const rect = stack.getBoundingClientRect();
  return { x: event.clientX - rect.left, y: event.clientY - rect.top };
}

function draftDrawing(draft: Draft, style: DrawStyle, intervalSec: number): Drawing | null {
  if (!draft.b) return null;
  if (draft.tool === 'position') {
    const drawing = positionFromPoints(draft.a, draft.b, style, intervalSec);
    return { ...drawing, id: 'draft' };
  }
  return sanitizeDrawing({ id: 'draft', type: draft.tool, a: draft.a, b: draft.b, style });
}

function styleAnchor(drawing: Drawing, project: Project): { x: number; y: number } | null {
  let time = 0;
  let price = 0;
  if (drawing.type === 'hline') {
    time = 0;
    price = drawing.price;
    const y = project.y(price);
    if (y == null) return null;
    return { x: Math.max(8, project.plotW * 0.35), y: Math.max(8, y - 36) };
  }
  if (drawing.type === 'position') {
    time = drawing.entryTime;
    price = Math.max(drawing.entry, drawing.takeProfit, drawing.stop);
  } else if (drawing.type === 'pen') {
    const top = drawing.points.reduce((best, point) => (point.price > best.price ? point : best), drawing.points[0]);
    time = top.time;
    price = top.price;
  } else if (drawing.type === 'hray' || drawing.type === 'text') {
    time = drawing.a.time;
    price = drawing.a.price;
  } else {
    time = Math.min(drawing.a.time, drawing.b.time);
    price = Math.max(drawing.a.price, drawing.b.price);
  }
  const x = project.x(time);
  const y = project.y(price);
  if (x == null || y == null) return null;
  return {
    x: Math.min(Math.max(8, x), Math.max(8, project.plotW - (drawing.type === 'position' ? 360 : 220))),
    y: Math.max(8, y - 36),
  };
}
