import type { ThemeMode } from '../types/parking';

interface AccessibilityControlsProps {
  showFloatingButton: boolean;
  panelOpen: boolean;
  theme: ThemeMode;
  onTogglePanel: () => void;
  onToggleTheme: () => void;
  onChangeFontScale: (delta: number) => void;
}

export function AccessibilityControls({
  showFloatingButton,
  panelOpen,
  theme,
  onTogglePanel,
  onToggleTheme,
  onChangeFontScale,
}: AccessibilityControlsProps) {
  return (
    <>
      {showFloatingButton && (
        <button
          type="button"
          className="ico-btn auth-access-btn"
          onClick={onTogglePanel}
          title="Accesibilidad"
        >
          Aa
        </button>
      )}

      {panelOpen && (
        <div className="access-panel">
          <button
            type="button"
            className="ico-btn"
            onClick={onToggleTheme}
            title="Modo Día/Noche"
          >
            <span>{theme === 'day' ? '🌙' : '☀️'}</span>
          </button>
          <button
            type="button"
            className="ico-btn"
            onClick={() => onChangeFontScale(-0.1)}
            title="Disminuir Letra"
          >
            A-
          </button>
          <button
            type="button"
            className="ico-btn"
            onClick={() => onChangeFontScale(0.1)}
            title="Aumentar Letra"
          >
            A+
          </button>
        </div>
      )}
    </>
  );
}
