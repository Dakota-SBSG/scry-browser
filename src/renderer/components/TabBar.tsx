import React, { useState } from 'react';
import { EyeOff, PanelLeft, Plus } from 'lucide-react';
import { useBrowserStore } from '../store/useBrowserStore';
import { TabItem } from './TabItem';
import { WindowControls } from './WindowControls';

export const TabBar: React.FC = () => {
  const tabs = useBrowserStore((s) => s.tabs);
  const activeTabId = useBrowserStore((s) => s.activeTabId);
  const windowMeta = useBrowserStore((s) => s.windowMeta);
  const layoutMode = useBrowserStore((s) => s.settings.layoutMode);
  const updateSettings = useBrowserStore((s) => s.updateSettings);
  const toggleSidebarCollapsed = useBrowserStore((s) => s.toggleSidebarCollapsed);
  const triggerOmniboxFocus = useBrowserStore((s) => s.triggerOmniboxFocus);

  const [dragFrom, setDragFrom] = useState<number | null>(null);
  const [dragOver, setDragOver] = useState<number | null>(null);

  const handleNewTab = async () => {
    await window.browserAPI.tabs.create();
    triggerOmniboxFocus();
  };

  const handleDrop = (toIndex: number) => {
    if (dragFrom !== null && dragFrom !== toIndex) {
      void window.browserAPI.tabs.reorder(dragFrom, toIndex);
    }
    setDragFrom(null);
    setDragOver(null);
  };

  const handleDoubleClickStrip = (e: React.MouseEvent) => {
    if (e.target === e.currentTarget) {
      void window.browserAPI.window.toggleMaximize();
    }
  };

  return (
    <header
      onDoubleClick={handleDoubleClickStrip}
      className="app-drag flex h-9 w-full shrink-0 items-center border-b border-chrome-border bg-chrome-bg pl-1.5"
    >
      {/* macOS traffic-light spacer */}
      {windowMeta.platform === 'darwin' && <div className="w-[70px] shrink-0" />}

      {/* Sidebar toggle + Private Pill (only in Private mode) */}
      <div className="app-no-drag mr-1 flex items-center gap-1 shrink-0">
        <button
          type="button"
          onClick={() => {
            if (layoutMode === 'horizontal') {
              void updateSettings({ layoutMode: 'vertical' });
            } else {
              toggleSidebarCollapsed();
            }
          }}
          title={
            layoutMode === 'horizontal'
              ? 'Switch to Vertical Sidebar (Ctrl+B)'
              : 'Collapse / Expand Sidebar (Ctrl+B)'
          }
          aria-label="Toggle sidebar"
          className="flex h-7 w-7 items-center justify-center rounded-md text-chrome-muted hover:bg-chrome-hover hover:text-chrome-text transition-colors"
        >
          <PanelLeft className="h-3.5 w-3.5" />
        </button>

        {windowMeta.isPrivate && (
          <div className="flex items-center gap-1 rounded-md bg-chrome-accent-soft px-2 py-0.5 text-[11px] font-semibold text-chrome-accent">
            <EyeOff className="h-3 w-3" />
            <span>Private</span>
          </div>
        )}
      </div>

      {/* Horizontal Tab Strip (only shown in horizontal layout mode) */}
      {layoutMode === 'horizontal' ? (
        <div
          role="tablist"
          aria-label="Browser tabs"
          onDoubleClick={handleDoubleClickStrip}
          className="no-scrollbar flex min-w-0 flex-1 items-center gap-1 overflow-x-auto px-1"
        >
          {tabs.map((tab, index) => (
            <TabItem
              key={tab.id}
              tab={tab}
              index={index}
              isActive={tab.id === activeTabId}
              variant="horizontal"
              isDragOver={dragOver === index && dragFrom !== index}
              onDragStart={setDragFrom}
              onDragOver={setDragOver}
              onDrop={handleDrop}
              onDragEnd={() => {
                setDragFrom(null);
                setDragOver(null);
              }}
            />
          ))}
          <button
            type="button"
            onClick={() => void handleNewTab()}
            title="New Tab (Ctrl+T)"
            aria-label="New tab"
            className="app-no-drag ml-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-chrome-muted hover:bg-chrome-hover hover:text-chrome-text transition-colors"
          >
            <Plus className="h-4 w-4" />
          </button>
        </div>
      ) : (
        <div
          onDoubleClick={handleDoubleClickStrip}
          className="flex min-w-0 flex-1 items-center justify-center px-4 text-xs text-chrome-muted truncate"
        >
          <span className="truncate">
            {tabs.find((t) => t.id === activeTabId)?.title ?? 'SCRY'}
          </span>
        </div>
      )}

      <WindowControls />
    </header>
  );
};
