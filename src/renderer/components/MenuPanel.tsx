import React from 'react';
import {
  Bookmark,
  Code2,
  Download,
  EyeOff,
  History,
  KeyRound,
  LayoutPanelLeft,
  Lock,
  Minus,
  Monitor,
  Moon,
  Plus,
  PlusSquare,
  RotateCcw,
  Search,
  Settings,
  Sun,
  X,
} from 'lucide-react';
import { INTERNAL_URLS, ZOOM_STEP } from '@shared/constants';
import type { ThemeMode } from '@shared/types';
import { selectActiveTab, useBrowserStore } from '../store/useBrowserStore';
import { ScorchedEarthControl } from './ScorchedEarthControl';

export const MenuPanel: React.FC = () => {
  const activeTab = useBrowserStore(selectActiveTab);
  const settings = useBrowserStore((s) => s.settings);
  const vault = useBrowserStore((s) => s.vault);
  const canReopenClosedTab = useBrowserStore((s) => s.canReopenClosedTab);
  const setActivePanel = useBrowserStore((s) => s.setActivePanel);
  const openFindBar = useBrowserStore((s) => s.openFindBar);
  const updateSettings = useBrowserStore((s) => s.updateSettings);

  const openInternal = (url: string) => {
    setActivePanel('none');
    void window.browserAPI.tabs.create({ url, active: true });
  };

  const zoomPercent = activeTab ? Math.round(activeTab.zoomFactor * 100) : 100;

  return (
    <aside className="flex h-full w-72 shrink-0 flex-col border-l border-chrome-border bg-chrome-bg">
      <div className="flex h-11 items-center justify-between border-b border-chrome-border px-4">
        <h2 className="text-xs font-semibold tracking-wide uppercase text-chrome-text">
          SCRY
        </h2>
        <button
          type="button"
          onClick={() => setActivePanel('none')}
          aria-label="Close menu"
          className="flex h-6 w-6 items-center justify-center rounded-md text-chrome-muted hover:bg-chrome-hover hover:text-chrome-text"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>

      <div className="flex-1 overflow-y-auto p-3 space-y-3 text-xs">
        {/* Windows & Tabs */}
        <div className="space-y-0.5">
          <MenuAction
            icon={<Plus className="h-3.5 w-3.5" />}
            label="New Tab"
            shortcut="Ctrl+T"
            onClick={() => {
              setActivePanel('none');
              void window.browserAPI.tabs.create();
            }}
          />
          <MenuAction
            icon={<PlusSquare className="h-3.5 w-3.5" />}
            label="New Window"
            shortcut="Ctrl+N"
            onClick={() => {
              setActivePanel('none');
              void window.browserAPI.window.openNewWindow();
            }}
          />
          <MenuAction
            icon={<EyeOff className="h-3.5 w-3.5 text-purple-400" />}
            label="New Private Window"
            shortcut="Ctrl+Shift+N"
            onClick={() => {
              setActivePanel('none');
              void window.browserAPI.window.openPrivateWindow();
            }}
          />
          {canReopenClosedTab && (
            <MenuAction
              icon={<RotateCcw className="h-3.5 w-3.5" />}
              label="Reopen Closed Tab"
              shortcut="Ctrl+Shift+T"
              onClick={() => {
                setActivePanel('none');
                void window.browserAPI.tabs.reopenClosed();
              }}
            />
          )}
        </div>

        {/* Zoom Row */}
        <div className="flex items-center justify-between rounded-lg border border-chrome-border bg-chrome-surface px-3 py-2">
          <span className="text-chrome-muted font-medium">Zoom</span>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => void window.browserAPI.tabs.zoomDelta(-ZOOM_STEP)}
              aria-label="Zoom out"
              className="flex h-6 w-6 items-center justify-center rounded bg-chrome-bg text-chrome-text hover:bg-chrome-hover"
            >
              <Minus className="h-3 w-3" />
            </button>
            <button
              type="button"
              onClick={() => void window.browserAPI.tabs.resetZoom()}
              title="Reset zoom"
              className="min-w-[44px] text-center text-[11px] font-semibold tabular-nums text-chrome-text hover:text-chrome-accent"
            >
              {zoomPercent}%
            </button>
            <button
              type="button"
              onClick={() => void window.browserAPI.tabs.zoomDelta(ZOOM_STEP)}
              aria-label="Zoom in"
              className="flex h-6 w-6 items-center justify-center rounded bg-chrome-bg text-chrome-text hover:bg-chrome-hover"
            >
              <Plus className="h-3 w-3" />
            </button>
          </div>
        </div>

        {/* Theme Switcher */}
        <div className="rounded-lg border border-chrome-border bg-chrome-surface p-2 space-y-1.5">
          <span className="px-1 text-[11px] font-medium text-chrome-muted">Theme</span>
          <div className="grid grid-cols-3 gap-1">
            {(
              [
                { id: 'dark', label: 'Dark', icon: <Moon className="h-3 w-3" /> },
                { id: 'light', label: 'Light', icon: <Sun className="h-3 w-3" /> },
                { id: 'system', label: 'System', icon: <Monitor className="h-3 w-3" /> },
              ] as { id: ThemeMode; label: string; icon: React.ReactNode }[]
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => void updateSettings({ theme: opt.id })}
                className={[
                  'flex items-center justify-center gap-1 rounded-md py-1.5 text-[11px] font-medium transition-colors',
                  settings.theme === opt.id
                    ? 'bg-chrome-accent text-white'
                    : 'bg-chrome-bg text-chrome-muted hover:text-chrome-text',
                ].join(' ')}
              >
                {opt.icon}
                <span>{opt.label}</span>
              </button>
            ))}
          </div>
        </div>

        {/* Layout & Page Controls */}
        <div className="space-y-0.5 border-t border-chrome-border pt-2">
          <MenuAction
            icon={<Search className="h-3.5 w-3.5" />}
            label="Find in Page"
            shortcut="Ctrl+F"
            onClick={() => {
              setActivePanel('none');
              openFindBar();
            }}
          />
          <MenuAction
            icon={<LayoutPanelLeft className="h-3.5 w-3.5" />}
            label={
              settings.layoutMode === 'horizontal'
                ? 'Switch to Vertical Sidebar'
                : 'Switch to Top Tab Bar'
            }
            shortcut="Ctrl+B"
            onClick={() =>
              void updateSettings({
                layoutMode: settings.layoutMode === 'horizontal' ? 'vertical' : 'horizontal',
              })
            }
          />
          <MenuAction
            icon={<Bookmark className="h-3.5 w-3.5" />}
            label={settings.showBookmarksBar ? 'Hide Bookmarks Bar' : 'Show Bookmarks Bar'}
            onClick={() =>
              void updateSettings({ showBookmarksBar: !settings.showBookmarksBar })
            }
          />
          <MenuAction
            icon={<Code2 className="h-3.5 w-3.5" />}
            label="Toggle Developer Tools"
            shortcut="F12"
            disabled={!activeTab || activeTab.isInternal}
            onClick={() => {
              setActivePanel('none');
              void window.browserAPI.tabs.toggleDevTools();
            }}
          />
        </div>

        {/* Internal Pages */}
        <div className="space-y-0.5 border-t border-chrome-border pt-2">
          <MenuAction
            icon={<KeyRound className="h-3.5 w-3.5 text-emerald-400" />}
            label="Encryption Suite (Vault)"
            onClick={() => openInternal(INTERNAL_URLS.vault)}
          />
          {vault.configured && (
            <MenuAction
              icon={<Lock className="h-3.5 w-3.5 text-chrome-accent" />}
              label="Lock SCRY"
              shortcut="Ctrl+Shift+L"
              onClick={() => {
                setActivePanel('none');
                void window.browserAPI.vault.lock();
              }}
            />
          )}
          <MenuAction
            icon={<History className="h-3.5 w-3.5" />}
            label="History"
            onClick={() => openInternal(INTERNAL_URLS.history)}
          />
          <MenuAction
            icon={<Bookmark className="h-3.5 w-3.5" />}
            label="Bookmarks Manager"
            onClick={() => openInternal(INTERNAL_URLS.bookmarks)}
          />
          <MenuAction
            icon={<Download className="h-3.5 w-3.5" />}
            label="Downloads"
            onClick={() => setActivePanel('downloads')}
          />
          <MenuAction
            icon={<Settings className="h-3.5 w-3.5" />}
            label="Settings"
            onClick={() => openInternal(INTERNAL_URLS.settings)}
          />
        </div>

        {/* Scorched Earth Emergency Reset */}
        <div className="border-t border-chrome-border pt-3">
          <ScorchedEarthControl variant="compact" />
        </div>
      </div>
    </aside>
  );
};

interface MenuActionProps {
  icon: React.ReactNode;
  label: string;
  shortcut?: string;
  disabled?: boolean;
  onClick: () => void;
}

const MenuAction: React.FC<MenuActionProps> = ({
  icon,
  label,
  shortcut,
  disabled,
  onClick,
}) => (
  <button
    type="button"
    disabled={disabled}
    onClick={onClick}
    className="flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-left text-chrome-text hover:bg-chrome-hover disabled:opacity-40 disabled:pointer-events-none transition-colors"
  >
    <span className="flex items-center gap-2.5">
      <span className="text-chrome-muted">{icon}</span>
      <span className="font-medium">{label}</span>
    </span>
    {shortcut && (
      <span className="font-mono text-[10px] text-chrome-muted">{shortcut}</span>
    )}
  </button>
);
