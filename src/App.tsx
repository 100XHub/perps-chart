import { useEffect, useMemo, useRef, useState } from 'react';
import { ChartPane } from './components/ChartPane';
import { SettingsModal } from './components/SettingsModal';
import { Toolbar } from './components/Toolbar';
import { TopBar } from './components/TopBar';
import { Watchlist } from './components/Watchlist';
import { convertSymbol, intervalSpec } from './defaults';
import { MarketController } from './lib/feed';
import {
  loadDrawings,
  loadSession,
  loadSettings,
  loadWatchlists,
  saveDrawings,
  saveSession,
  saveSettings,
  saveWatchlists,
} from './lib/storage';
import { useMarketSnapshot } from './lib/useMarket';
import type { ChartSettings, Drawing, Exchange, IntervalId, ToolId } from './types';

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
  const [tool, setTool] = useState<ToolId>('cursor');
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [watchlists, setWatchlists] = useState(() => loadWatchlists());
  const [drawingState, setDrawingState] = useState<DrawingState>(() => ({
    key: `${session.exchange}:${session.symbol}`,
    drawings: loadDrawings(session.exchange, session.symbol),
  }));
  const [history, setHistory] = useState({ undo: 0, redo: 0 });
  const undoRef = useRef<Drawing[][]>([]);
  const redoRef = useRef<Drawing[][]>([]);
  const controllerRef = useRef<MarketController | null>(null);
  if (!controllerRef.current) {
    controllerRef.current = new MarketController({ exchange: session.exchange, symbol: session.symbol, interval: session.interval });
  }
  const controller = controllerRef.current;
  const snap = useMarketSnapshot(controller);
  const spec = intervalSpec(interval);
  const activeKey = `${exchange}:${symbol}`;
  const drawings = drawingState.key === activeKey ? drawingState.drawings : [];

  useEffect(() => {
    controller.setParams({ exchange, symbol, interval });
    controller.start();
    return () => controller.stop();
  }, [controller, exchange, symbol, interval]);

  useEffect(() => {
    saveSettings(settings);
  }, [settings]);

  useEffect(() => {
    saveWatchlists(watchlists);
  }, [watchlists]);

  useEffect(() => {
    saveSession({ exchange, symbol, interval, volume: volumeOn, magnet, drawingsVisible, watchlistOpen });
  }, [exchange, symbol, interval, volumeOn, magnet, drawingsVisible, watchlistOpen]);

  useEffect(() => {
    if (drawingState.key !== activeKey) return;
    saveDrawings(exchange, symbol, drawingState.drawings);
  }, [drawingState, exchange, symbol, activeKey]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && settingsOpen) setSettingsOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [settingsOpen]);

  const resetHistory = () => {
    undoRef.current = [];
    redoRef.current = [];
    setHistory({ undo: 0, redo: 0 });
  };

  const openPair = (nextExchange: Exchange, nextSymbol: string) => {
    setExchange(nextExchange);
    setSymbol(nextSymbol);
    setDrawingState({ key: `${nextExchange}:${nextSymbol}`, drawings: loadDrawings(nextExchange, nextSymbol) });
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

  const tick = snap.symbols.find((item) => item.symbol === symbol)?.tickSize ?? (symbol.startsWith('BTC') ? 0.1 : 0.01);

  return (
    <div className={watchlistOpen ? 'app' : 'app watch-closed'} style={{ background: '#131722' }}>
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
      />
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
