import React from 'react';
import { Copy, Minus, Square, X } from 'lucide-react';
import { useBrowserStore } from '../store/useBrowserStore';

export const WindowControls: React.FC = () => {
  const { platform, isMaximized } = useBrowserStore((s) => s.windowMeta);

  if (platform === 'darwin') {
    return null;
  }

  return (
    <div className="app-no-drag flex h-full items-stretch shrink-0">
      <button
        type="button"
        onClick={() => void window.browserAPI.window.minimize()}
        title="Minimize"
        aria-label="Minimize window"
        className="flex h-full w-11 items-center justify-center text-chrome-muted hover:bg-chrome-hover hover:text-chrome-text transition-colors"
      >
        <Minus className="h-3.5 w-3.5" />
      </button>
      <button
        type="button"
        onClick={() => void window.browserAPI.window.toggleMaximize()}
        title={isMaximized ? 'Restore' : 'Maximize'}
        aria-label={isMaximized ? 'Restore window' : 'Maximize window'}
        className="flex h-full w-11 items-center justify-center text-chrome-muted hover:bg-chrome-hover hover:text-chrome-text transition-colors"
      >
        {isMaximized ? (
          <Copy className="h-3 w-3 rotate-90" />
        ) : (
          <Square className="h-3 w-3" />
        )}
      </button>
      <button
        type="button"
        onClick={() => void window.browserAPI.window.close()}
        title="Close"
        aria-label="Close window"
        className="flex h-full w-11 items-center justify-center text-chrome-muted hover:bg-red-500/90 hover:text-white transition-colors"
      >
        <X className="h-4 w-4" />
      </button>
    </div>
  );
};
