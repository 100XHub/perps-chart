import { useEffect, useMemo, useRef, useState } from 'react';
import { ChartPane } from './components/ChartPane';
import { ExecutionDock } from './components/ExecutionDock';
import { SettingsModal } from './components/SettingsModal';
import { Toolbar } from './components/Toolbar';
import { TopBar } from './components/TopBar';
import { TradeTicket } from './components/TradeTicket';
import { Watchlist } from './components/Watchlist';
import { baseAsset, convertSymbol, displaySymbol, intervalSpec } from './defaults';
import { MarketController } from './lib/feed';
import { makePlannerPosition, positionSide } from './lib/drawings';
import type { ExecResult } from './lib/execution';
import { PaperExecutionAdapter } from './lib/paper';
import { planQuote, type PlannerPrefs } from './lib/risk';
import {
  loadDrawings,
  loadPlanner,
  loadSession,
  loadSettings,
  loadWatchlists,
  saveDrawings,
  savePlanner,
  saveSession,
  saveSettings,
  saveWatchlists,
} from './lib/storage';
import { useMarketSnapshot } from './lib/useMarket';
import { usePaper } from './lib/usePaper';
import type { ChartSettings, Drawing, Exchange, IntervalId, Side, ToolId } from './types';

type DrawingState = { key: string; drawings: Drawing[] };

export function App() {
  const session = useMemo(() => loadSession(), []);
  const [exchange, setExchange] = useState<Exchange>(session.exchange);
  const [symbol, setSymbol] = useState(session.symbol);
  const [interval, setIntervalId] = useState<IntervalId>(session.interval);
  const [settings, setSettings] = useState<ChartSettings>(() => loadSettings());
  const [volumeOn, setVolumeOn] = useState(session.volume);
  const [magnet, setMagnet] = useState(session.magnet);
  const [drawingsVisible, setDrawingsVisible] = useState(session.drawingsVisible);
  const [watchlistOpen, setWatchlistOpen] = useState(session.watchlistOpen);
  const [ticketOpen, setTicketOpen] = useState(session.ticketOpen);
  const [dockOpen, setDockOpen] = useState(session.dockOpen);
  const [tool, setTool] = useState<ToolId>('cursor');
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [watchlists, setWatchlists] = useState(() => loadWatchlists());
  const [drawingState, setDrawingState] = useState<DrawingState>(() => ({
    key: `${session.exchange}:${session.symbol}`,
    drawings: loadDrawings(session.exchange, session.symbol),
  }));
  const [history, setHistory] = useState({ undo: 0, redo: 0 });
  const [prefs, setPrefs] = useState<PlannerPrefs>(() => loadPlanner());
  const [linkedId, setLinkedId] = useState<string | null>(null);
  const [focusNonce, setFocusNonce] = useState(0);
  const [intent, setIntent] = useState<Side>('long');
  const [engineError, setEngineError] = useState<string | null>(null);
  const undoRef = useRef<Drawing[][]>([]);
  const redoRef = useRef<Drawing[][]>([]);
  const controllerRef = useRef<MarketController | null>(null);
  const paperRef = useRef<PaperExecutionAdapter | null>(null);
  if (!controllerRef.current) {
    controllerRef.current = new MarketController({ exchange: session.exchange, symbol: session.symbol, interval: session.interval });
  }
  if (!paperRef.current) paperRef.current = new PaperExecutionAdapter();
  const controller = controllerRef.current;
  const paper = paperRef.current;
  const snap = useMarketSnapshot(controller);
  const book = usePaper(paper);
  const spec = intervalSpec(interval);
  const activeKey = `${exchange}:${symbol}`;
  const drawings = drawingState.key === activeKey ? drawingState.drawings : [];
  const toolRef = useRef(tool);
  const hotkeysRef = useRef(!settingsOpen);
  toolRef.current = tool;
  hotkeysRef.current = !settingsOpen;

  useEffect(() => {
    controller.setParams({ exchange, symbol, interval });
    controller.start();
    return () => controller.stop();
  }, [controller, exchange, symbol, interval]);

  useEffect(() => {
    return controller.subscribe(() => {
      const candle = controller.getCandles().at(-1);
      const price = controller.getSnapshot().last ?? candle?.close;
      if (price == null || !(price > 0)) return;
      paper.onPrice(symbol, exchange, {
        time: candle?.time ?? Math.floor(Date.now() / 1000),
        high: candle?.high ?? price,
        low: candle?.low ?? price,
        close: price,
      });
    });
  }, [controller, paper, symbol, exchange]);

  useEffect(() => {
    saveSettings(settings);
  }, [settings]);

  useEffect(() => {
    saveWatchlists(watchlists);
  }, [watchlists]);

  useEffect(() => {
    savePlanner(prefs);
  }, [prefs]);

  useEffect(() => {
    saveSession({
      exchange,
      symbol,
      interval,
      volume: volumeOn,
      magnet,
      drawingsVisible,
      watchlistOpen,
      ticketOpen,
      dockOpen,
    });
  }, [exchange, symbol, interval, volumeOn, magnet, drawingsVisible, watchlistOpen, ticketOpen, dockOpen]);

  useEffect(() => {
    if (drawingState.key !== activeKey) return;
    saveDrawings(exchange, symbol, drawingState.drawings);
  }, [drawingState, exchange, symbol, activeKey]);

  useEffect(() => {
    if (linkedId && !drawings.some((item) => item.id === linkedId && item.type === 'position')) setLinkedId(null);
  }, [drawings, linkedId]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && settingsOpen) setSettingsOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [settingsOpen]);

  const armRef = useRef<(side: Side) => void>(() => {});
  const resetHistory = () => {
    undoRef.current = [];
    redoRef.current = [];
    setHistory({ undo: 0, redo: 0 });
  };

  const openPair = (nextExchange: Exchange, nextSymbol: string) => {
    setExchange(nextExchange);
    setSymbol(nextSymbol);
    setDrawingState({ key: `${nextExchange}:${nextSymbol}`, drawings: loadDrawings(nextExchange, nextSymbol) });
    setLinkedId(null);
    resetHistory();
  };

  const commit = (next: Drawing[]) => {
    undoRef.current.push(structuredClone(drawings));
    if (undoRef.current.length > 80) undoRef.current.shift();
    redoRef.current = [];
    setDrawingState({ key: activeKey, drawings: next });
    setHistory({ undo: undoRef.current.length, redo: 0 });
  };

  const undo = () => {
    const prev = undoRef.current.pop();
    if (!prev) return;
    redoRef.current.push(structuredClone(drawings));
    setDrawingState({ key: activeKey, drawings: prev });
    setHistory({ undo: undoRef.current.length, redo: redoRef.current.length });
  };

  const redo = () => {
    const next = redoRef.current.pop();
    if (!next) return;
    undoRef.current.push(structuredClone(drawings));
    setDrawingState({ key: activeKey, drawings: next });
    setHistory({ undo: undoRef.current.length, redo: redoRef.current.length });
  };

  const plan = drawings.find((item) => item.id === linkedId && item.type === 'position');
  const planDrawing = plan && plan.type === 'position' ? plan : null;
  const side: Side = planDrawing ? positionSide(planDrawing.entry, planDrawing.takeProfit) : intent;
  const livePosition = book.positions.find((item) => item.symbol === symbol && item.exchange === exchange) ?? null;
  const reduceQty = livePosition && livePosition.side !== side ? livePosition.qty : null;
  const quote = planDrawing
    ? planQuote({
        side,
        chartEntry: planDrawing.entry,
        stop: planDrawing.stop,
        takeProfit: planDrawing.takeProfit,
        mark: snap.last,
        equity: book.account.equity,
        available: book.account.availableMargin,
        prefs,
        reduceQty,
      })
    : null;

  const tickFor = (nextSymbol: string) => snap.symbols.find((item) => item.symbol === nextSymbol)?.tickSize ?? (nextSymbol.startsWith('BTC') ? 0.1 : 0.01);
  const tick = tickFor(symbol);

  const note = (result: ExecResult) => {
    setEngineError(result.ok ? null : result.error);
  };

  const patchPlan = (patch: { entry?: number; stop?: number; takeProfit?: number }) => {
    if (!planDrawing) return;
    commit(drawings.map((item) => (item.id === planDrawing.id && item.type === 'position' ? { ...item, ...patch } : item)));
  };

  const armPlanner = (nextSide: Side) => {
    setIntent(nextSide);
    setTicketOpen(true);
    setTool('cursor');
    setEngineError(null);
    const price = snap.last ?? controller.getCandles().at(-1)?.close;
    if (price == null || !(price > 0)) {
      setEngineError('Waiting for a live price.');
      return;
    }
    const time = controller.getCandles().at(-1)?.time ?? Math.floor(Date.now() / 1000);
    const drawing = makePlannerPosition(nextSide, price, time, spec.sec);
    commit([...drawings, drawing]);
    setLinkedId(drawing.id);
    setFocusNonce((value) => value + 1);
  };
  armRef.current = armPlanner;

  const chooseSide = (nextSide: Side) => {
    setIntent(nextSide);
    setEngineError(null);
    if (!planDrawing) {
      armPlanner(nextSide);
      return;
    }
    if (positionSide(planDrawing.entry, planDrawing.takeProfit) === nextSide) return;
    const risk = Math.abs(planDrawing.entry - planDrawing.stop) || Math.abs(planDrawing.entry) * 0.008;
    const reward = Math.abs(planDrawing.takeProfit - planDrawing.entry) || risk * 2;
    commit(
      drawings.map((item) =>
        item.id === planDrawing.id && item.type === 'position'
          ? {
              ...item,
              stop: nextSide === 'long' ? item.entry - risk : item.entry + risk,
              takeProfit: nextSide === 'long' ? item.entry + reward : item.entry - reward,
              style: { ...item.style, color: nextSide === 'long' ? '#26a69a' : '#ef5350' },
            }
          : item,
      ),
    );
  };

  const execute = (id?: string) => {
    const target = drawings.find((item) => item.id === (id ?? linkedId) && item.type === 'position');
    if (!target || target.type !== 'position') {
      setEngineError('Draw a position or press L / S to place entry, stop, and target.');
      return;
    }
    if (snap.last == null) {
      setEngineError('Waiting for a live price.');
      return;
    }
    const targetSide = positionSide(target.entry, target.takeProfit);
    const opposing = book.positions.find((item) => item.symbol === symbol && item.exchange === exchange);
    const nextQuote = planQuote({
      side: targetSide,
      chartEntry: target.entry,
      stop: target.stop,
      takeProfit: target.takeProfit,
      mark: snap.last,
      equity: book.account.equity,
      available: book.account.availableMargin,
      prefs,
      reduceQty: opposing && opposing.side !== targetSide ? opposing.qty : null,
    });
    if (!nextQuote.ok) {
      setEngineError(nextQuote.blockers[0]?.message ?? 'Trade blocked.');
      setLinkedId(target.id);
      return;
    }
    note(
      paper.placeOrder(
        {
          symbol,
          exchange,
          side: nextQuote.side,
          type: prefs.orderType,
          qty: nextQuote.qty,
          limitPrice: prefs.orderType === 'limit' ? nextQuote.entry : undefined,
          stopLoss: prefs.reduceOnly ? null : target.stop,
          takeProfit: prefs.reduceOnly ? null : target.takeProfit,
          leverage: nextQuote.leverage,
          postOnly: prefs.postOnly,
          reduceOnly: prefs.reduceOnly,
          riskUsd: nextQuote.maxLossUsd,
        },
        snap.last,
      ),
    );
  };

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (!hotkeysRef.current) return;
      const target = event.target;
      if (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement || target instanceof HTMLSelectElement) return;
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      const active = toolRef.current;
      if (active !== 'cursor' && active !== 'position') return;
      if (event.key.toLowerCase() === 'l') {
        event.preventDefault();
        armRef.current('long');
      } else if (event.key.toLowerCase() === 's') {
        event.preventDefault();
        armRef.current('short');
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const appClass = ['app', watchlistOpen ? '' : 'watch-closed', ticketOpen ? '' : 'ticket-closed'].filter(Boolean).join(' ');

  return (
    <div className={appClass} style={{ background: '#131722' }}>
      <TopBar
        exchange={exchange}
        onExchange={(next) => openPair(next, convertSymbol(symbol, next))}
        symbol={symbol}
        symbols={snap.symbols}
        onSymbol={(next) => openPair(exchange, next)}
        interval={interval}
        onInterval={setIntervalId}
        volumeOn={volumeOn}
        onVolume={() => setVolumeOn((value) => !value)}
        onSettings={() => setSettingsOpen(true)}
        watchlistOpen={watchlistOpen}
        onWatchlist={() => setWatchlistOpen((value) => !value)}
        ticketOpen={ticketOpen}
        onTicket={() => setTicketOpen((value) => !value)}
        equity={book.account.equity}
        status={snap.status}
        detail={snap.detail || snap.error || ''}
        last={snap.last}
        changePercent={snap.changePercent}
        quoteVolume={snap.quoteVolume}
        funding={snap.funding}
        nextFundingTime={snap.nextFundingTime}
        tick={tick}
        settings={settings}
      />
      <Toolbar
        tool={tool}
        onTool={setTool}
        magnet={magnet}
        onMagnet={() => setMagnet((value) => !value)}
        visible={drawingsVisible}
        onVisible={() => setDrawingsVisible((value) => !value)}
        canClear={drawings.length > 0}
        onClear={() => commit([])}
        canUndo={history.undo > 0}
        canRedo={history.redo > 0}
        onUndo={undo}
        onRedo={redo}
      />
      <div className="stage">
        <ChartPane
          controller={controller}
          symbol={symbol}
          intervalLabel={spec.label}
          intervalSec={spec.sec}
          settings={settings}
          volumeOn={volumeOn}
          tool={tool}
          setTool={setTool}
          magnet={magnet}
          drawingsVisible={drawingsVisible}
          drawings={drawings}
          onCommit={commit}
          onUndo={undo}
          onRedo={redo}
          hotkeys={!settingsOpen}
          error={snap.error}
          status={snap.status}
          onRetry={() => controller.reload()}
          candleCount={snap.candleCount}
          adapter={paper}
          exchange={exchange}
          base={baseAsset(symbol)}
          focusId={linkedId}
          focusNonce={focusNonce}
          onFocusPosition={(id) => {
            setLinkedId(id);
            setEngineError(null);
          }}
          executePlan={planDrawing && quote ? { id: planDrawing.id, ready: quote.ok, reason: quote.blockers[0]?.message ?? null } : null}
          onExecutePlan={(id) => execute(id)}
          onProtectReject={setEngineError}
        />
      </div>
      <ExecutionDock
          open={dockOpen}
          onToggle={() => setDockOpen((value) => !value)}
          account={book.account}
          positions={book.positions}
          orders={book.orders}
          history={book.history}
          activeSymbol={symbol}
          activeExchange={exchange}
          tickFor={tickFor}
          timezone={settings.timezone}
          up={settings.upBody}
          down={settings.downBody}
          onStartingBalance={(amount) => note(paper.setStartingBalance(amount))}
          onReset={() => {
            paper.reset();
            setEngineError(null);
          }}
          onBreakeven={(id) => note(paper.moveStopToBreakeven(id))}
          onPartial={(id, fraction) => note(paper.partialClose(id, fraction))}
          onClose={(id) => note(paper.closePosition(id))}
          onCloseAll={() => note(paper.closeAll())}
          onCancel={(id) => note(paper.cancelOrder(id))}
          onCancelAll={() => note(paper.cancelAll())}
        />
      {ticketOpen ? (
        <TradeTicket
          symbolLabel={displaySymbol(symbol)}
          base={baseAsset(symbol)}
          tick={tick}
          side={side}
          mark={snap.last}
          chartEntry={planDrawing?.entry ?? null}
          stop={planDrawing?.stop ?? null}
          takeProfit={planDrawing?.takeProfit ?? null}
          hasPlan={planDrawing != null}
          quote={quote}
          prefs={prefs}
          account={book.account}
          position={livePosition}
          engineError={engineError}
          onPrefs={(patch) => {
            setPrefs((current) => ({ ...current, ...patch }));
            setEngineError(null);
          }}
          onSide={chooseSide}
          onPatch={patchPlan}
          onExecute={() => execute()}
          onBreakeven={() => {
            if (livePosition) note(paper.moveStopToBreakeven(livePosition.id));
          }}
          onPartial={(fraction) => {
            if (livePosition) note(paper.partialClose(livePosition.id, fraction));
          }}
          onClosePosition={() => {
            if (livePosition) note(paper.closePosition(livePosition.id));
          }}
          onCollapse={() => setTicketOpen(false)}
        />
      ) : null}
      <Watchlist
        open={watchlistOpen}
        symbols={watchlists[exchange]}
        catalog={snap.symbols}
        quotes={snap.quotes}
        active={symbol}
        up={settings.upBody}
        down={settings.downBody}
        onSelect={(next) => openPair(exchange, next)}
        onAdd={(next) => {
          setWatchlists((lists) => (lists[exchange].includes(next) ? lists : { ...lists, [exchange]: [...lists[exchange], next] }));
        }}
        onRemove={(next) => {
          setWatchlists((lists) => ({ ...lists, [exchange]: lists[exchange].filter((item) => item !== next) }));
        }}
      />
      {settingsOpen ? (
        <SettingsModal
          settings={settings}
          onChange={setSettings}
          onClose={() => setSettingsOpen(false)}
          onImported={(result) => {
            if (result.settings) setSettings(result.settings);
            if (result.watchlists) setWatchlists(result.watchlists);
            setDrawingState({ key: activeKey, drawings: loadDrawings(exchange, symbol) });
            resetHistory();
          }}
        />
      ) : null}
    </div>
  );
}
