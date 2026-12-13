import { useState } from 'react';
import type { ToolId } from '../types';
import {
  IconCursor,
  IconEye,
  IconEyeOff,
  IconFib,
  IconHLine,
  IconMagnet,
  IconPen,
  IconPosition,
  IconRay,
  IconRect,
  IconRedo,
  IconText,
  IconTrash,
  IconTrend,
  IconUndo,
} from './icons';

const TOOLS: { id: ToolId; label: string; hint: string; icon: JSX.Element }[] = [
  { id: 'cursor', label: 'Cursor', hint: 'Select, pan, and zoom', icon: <IconCursor /> },
  { id: 'trend', label: 'Trendline', hint: 'Two clicks or a drag', icon: <IconTrend /> },
  { id: 'hline', label: 'Horizontal line', hint: 'Price level with axis tag', icon: <IconHLine /> },
  { id: 'hray', label: 'Horizontal ray', hint: 'Level extending right', icon: <IconRay /> },
  { id: 'rect', label: 'Rectangle', hint: 'Price zone', icon: <IconRect /> },
  { id: 'fib', label: 'Fibonacci', hint: '0, 0.236, 0.382, 0.5, 0.618, 0.786, 1', icon: <IconFib /> },
  { id: 'pen', label: 'Pen', hint: 'Freehand stroke locked to time and price', icon: <IconPen /> },
  { id: 'position', label: 'Long / Short', hint: 'Entry, stop, and target', icon: <IconPosition /> },
  { id: 'text', label: 'Text', hint: 'Click to label a price', icon: <IconText /> },
];

type Props = {
  tool: ToolId;
  onTool: (tool: ToolId) => void;
  magnet: boolean;
  onMagnet: () => void;
  visible: boolean;
  onVisible: () => void;
  canClear: boolean;
  onClear: () => void;
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
};

export function Toolbar(props: Props) {
  const [confirm, setConfirm] = useState(false);
  return (
    <aside className="toolbar" aria-label="Drawing tools">
      {TOOLS.map((item) => (
        <button
          key={item.id}
          type="button"
          className={props.tool === item.id ? 'on' : ''}
          data-testid={`tool-${item.id}`}
          aria-pressed={props.tool === item.id}
          aria-label={item.label}
          title={`${item.label} — ${item.hint}`}
          onClick={() => props.onTool(item.id)}
        >
          {item.icon}
        </button>
      ))}
      <div className="toolbar-gap" />
      <button
        type="button"
        className={props.magnet ? 'on' : ''}
        data-testid="magnet-toggle"
        aria-pressed={props.magnet}
        title="Magnet — snap to candle OHLC"
        aria-label="Magnet mode"
        onClick={props.onMagnet}
      >
        <IconMagnet />
      </button>
      <button
        type="button"
        className={!props.visible ? 'on' : ''}
        data-testid="drawings-visibility"
        aria-pressed={props.visible}
        title={props.visible ? 'Hide drawings' : 'Show drawings'}
        aria-label={props.visible ? 'Hide drawings' : 'Show drawings'}
        onClick={props.onVisible}
      >
        {props.visible ? <IconEye /> : <IconEyeOff />}
      </button>
      <div className="clear-wrap">
        <button
          type="button"
          data-testid="clear-drawings"
          title="Clear all drawings on this pair"
          aria-label="Clear all drawings"
          disabled={!props.canClear}
          onClick={() => setConfirm((value) => !value)}
        >
          <IconTrash />
        </button>
        {confirm ? (
          <div className="confirm-pop chart-ui">
            <p>Delete all drawings on this pair?</p>
            <div>
              <button type="button" onClick={() => setConfirm(false)}>
                Cancel
              </button>
              <button
                type="button"
                className="danger"
                onClick={() => {
                  setConfirm(false);
                  props.onClear();
                }}
              >
                Delete
              </button>
            </div>
          </div>
        ) : null}
      </div>
      <button type="button" title="Undo (Ctrl+Z)" aria-label="Undo" disabled={!props.canUndo} onClick={props.onUndo}>
        <IconUndo />
      </button>
      <button type="button" title="Redo (Ctrl+Shift+Z)" aria-label="Redo" disabled={!props.canRedo} onClick={props.onRedo}>
        <IconRedo />
      </button>
    </aside>
  );
}
