import { useRef, useState } from 'react';
import { DEFAULT_SETTINGS, TIMEZONES } from '../defaults';
import { exportBackup, importBackup, type Backup } from '../lib/storage';
import type { ChartSettings, Exchange } from '../types';

type Props = {
  settings: ChartSettings;
  onChange: (settings: ChartSettings) => void;
  onClose: () => void;
  onImported: (result: { settings?: ChartSettings; watchlists?: Record<Exchange, string[]> }) => void;
};

const COLORS: { key: keyof ChartSettings; label: string }[] = [
  { key: 'upBody', label: 'Up body' },
  { key: 'downBody', label: 'Down body' },
  { key: 'upBorder', label: 'Up border' },
  { key: 'downBorder', label: 'Down border' },
  { key: 'upWick', label: 'Up wick' },
  { key: 'downWick', label: 'Down wick' },
  { key: 'background', label: 'Background' },
  { key: 'grid', label: 'Grid' },
  { key: 'crosshair', label: 'Crosshair' },
];

export function SettingsModal({ settings, onChange, onClose, onImported }: Props) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [note, setNote] = useState('');

  const setColor = (key: keyof ChartSettings, value: string) => {
    onChange({ ...settings, [key]: value });
  };

  return (
    <div className="modal-back" onMouseDown={onClose}>
      <div
        className="modal"
        role="dialog"
        aria-labelledby="settings-title"
        data-testid="settings-modal"
        onMouseDown={(event) => event.stopPropagation()}
      >
        <header>
          <h2 id="settings-title">Chart settings</h2>
          <button type="button" onClick={onClose} aria-label="Close settings">
            ×
          </button>
        </header>
        <section>
          <h3>Candles and chart</h3>
          <div className="color-grid">
            {COLORS.map((item) => (
              <label key={item.key}>
                <span>{item.label}</span>
                <input
                  type="color"
                  value={String(settings[item.key])}
                  onInput={(event) => setColor(item.key, event.currentTarget.value)}
                />
              </label>
            ))}
          </div>
          <label className="check">
            <input
              type="checkbox"
              checked={settings.gridVisible}
              onChange={(event) => onChange({ ...settings, gridVisible: event.target.checked })}
            />
            Show grid lines
          </label>
        </section>
        <section>
          <h3>Crosshair and volume</h3>
          <label className="field">
            <span>Crosshair style</span>
            <select
              value={settings.crosshairStyle}
              onChange={(event) =>
                onChange({ ...settings, crosshairStyle: event.target.value as ChartSettings['crosshairStyle'] })
              }
            >
              <option value="solid">Solid</option>
              <option value="dashed">Dashed</option>
              <option value="dotted">Dotted</option>
            </select>
          </label>
          <label className="field">
            <span>Volume opacity {Math.round(settings.volumeOpacity * 100)}%</span>
            <input
              type="range"
              min={0.1}
              max={1}
              step={0.05}
              value={settings.volumeOpacity}
              onChange={(event) => onChange({ ...settings, volumeOpacity: Number(event.target.value) })}
            />
          </label>
        </section>
        <section>
          <h3>Timezone</h3>
          <label className="field">
            <span>Candle clock</span>
            <select
              data-testid="timezone-select"
              value={settings.timezone}
              onChange={(event) => onChange({ ...settings, timezone: event.target.value })}
            >
              {TIMEZONES.map((zone) => (
                <option key={zone} value={zone}>
                  {zone}
                </option>
              ))}
            </select>
          </label>
          <p className="hint">Times display in this timezone. Bars themselves stay on exchange UTC opens. Default is Europe/Budapest.</p>
        </section>
        <section>
          <h3>Drawings backup</h3>
          <p className="hint">Drawings autosave per exchange and symbol in this browser. Export a JSON file to move them.</p>
          <div className="row-actions">
            <button
              type="button"
              onClick={() => {
                const blob = new Blob([JSON.stringify(exportBackup(), null, 2)], { type: 'application/json' });
                const url = URL.createObjectURL(blob);
                const link = document.createElement('a');
                link.href = url;
                link.download = 'perps-chart-backup.json';
                link.click();
                URL.revokeObjectURL(url);
                setNote('Backup downloaded.');
              }}
            >
              Export JSON
            </button>
            <button type="button" onClick={() => fileRef.current?.click()}>
              Import JSON
            </button>
            <input
              ref={fileRef}
              type="file"
              accept="application/json"
              hidden
              onChange={async (event) => {
                const file = event.target.files?.[0];
                event.target.value = '';
                if (!file) return;
                try {
                  const parsed = JSON.parse(await file.text()) as Backup;
                  const result = importBackup(parsed);
                  onImported(result);
                  setNote('Backup imported.');
                } catch (error) {
                  setNote(error instanceof Error ? error.message : 'Could not import that file');
                }
              }}
            />
          </div>
          {note ? <p className="hint">{note}</p> : null}
        </section>
        <footer>
          <button type="button" onClick={() => onChange({ ...DEFAULT_SETTINGS })}>
            Reset to defaults
          </button>
          <button type="button" className="primary" onClick={onClose}>
            Done
          </button>
        </footer>
      </div>
    </div>
  );
}
