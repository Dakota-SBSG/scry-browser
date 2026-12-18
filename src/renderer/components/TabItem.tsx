import React, { useState } from 'react';
import { Globe, Loader2, Pin, Volume2, VolumeX, X } from 'lucide-react';
import type { TabState } from '@shared/types';
import { useScryIcon } from '../hooks/useScryIcon';

interface TabIconProps {
  tab: TabState;
}

export const TabFavicon: React.FC<TabIconProps> = ({ tab }) => {
  const scryIcon = useScryIcon();
  const [failedUrl, setFailedUrl] = useState<string | null>(null);

  if (tab.isLoading) {
    return <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-chrome-accent" />;
  }

  if (tab.isInternal) {
    return (
      <img
        src={scryIcon}
        alt=""
        className="h-3.5 w-3.5 shrink-0 rounded-[3px] object-contain"
      />
    );
  }

  if (tab.favicon && failedUrl !== tab.favicon) {
    return (
      <img
        src={tab.favicon}
        alt=""
        className="h-3.5 w-3.5 shrink-0 rounded-sm object-contain"
        onError={() => setFailedUrl(tab.favicon)}
      />
    );
  }

  return <Globe className="h-3.5 w-3.5 shrink-0 text-chrome-muted" />;
};

interface TabItemProps {
  tab: TabState;
  index: number;
  isActive: boolean;
  variant: 'horizontal' | 'vertical';
  compact?: boolean;
  isDragOver: boolean;
  onDragStart: (index: number) => void;
  onDragOver: (index: number) => void;
  onDrop: (index: number) => void;
  onDragEnd: () => void;
}

export const TabItem: React.FC<TabItemProps> = ({
  tab,
  index,
  isActive,
  variant,
  compact = false,
  isDragOver,
  onDragStart,
  onDragOver,
  onDrop,
  onDragEnd,
}) => {
  const handleSelect = () => {
    void window.browserAPI.tabs.select(tab.id);
  };

  const handleClose = (e: React.MouseEvent) => {
    e.stopPropagation();
    void window.browserAPI.tabs.close(tab.id);
  };

  const handleMute = (e: React.MouseEvent) => {
    e.stopPropagation();
    void window.browserAPI.tabs.toggleMute(tab.id);
  };

  const handleAuxClick = (e: React.MouseEvent) => {
    if (e.button === 1 && !tab.pinned) {
      e.preventDefault();
      e.stopPropagation();
      void window.browserAPI.tabs.close(tab.id);
    }
  };

  const handleContextMenu = (e: React.MouseEvent) => {
    e.preventDefault();
    void window.browserAPI.window.showTabContextMenu(tab.id);
  };

  const isPinnedHorizontal = variant === 'horizontal' && tab.pinned;
  const isCompactVertical = variant === 'vertical' && compact;

  return (
    <div
      role="tab"
      aria-selected={isActive}
      title={`${tab.title}${tab.url && !tab.isInternal ? `\n${tab.url}` : ''}`}
      draggable
      onDragStart={(e) => {
        e.dataTransfer.effectAllowed = 'move';
        e.dataTransfer.setData('text/plain', String(index));
        onDragStart(index);
      }}
      onDragOver={(e) => {
        e.preventDefault();
        e.dataTransfer.dropEffect = 'move';
        onDragOver(index);
      }}
      onDrop={(e) => {
        e.preventDefault();
        onDrop(index);
      }}
      onDragEnd={onDragEnd}
      onClick={handleSelect}
      onAuxClick={handleAuxClick}
      onContextMenu={handleContextMenu}
      className={[
        'app-no-drag group relative flex items-center gap-2 rounded-lg text-xs transition-all duration-100 cursor-pointer border',
        variant === 'horizontal'
          ? isPinnedHorizontal
            ? 'h-8 w-9 justify-center px-0 shrink-0'
            : 'h-8 min-w-[110px] max-w-[210px] flex-1 px-2.5'
          : isCompactVertical
            ? 'h-9 w-9 justify-center px-0 mx-auto'
            : 'h-9 w-full px-2.5',
        isActive
          ? 'bg-chrome-surface text-chrome-text border-chrome-border shadow-sm'
          : 'bg-transparent text-chrome-muted border-transparent hover:bg-chrome-hover/70 hover:text-chrome-text',
        isDragOver ? 'ring-1 ring-chrome-accent' : '',
      ].join(' ')}
    >
      <TabFavicon tab={tab} />

      {!isPinnedHorizontal && !isCompactVertical && (
        <span className="min-w-0 flex-1 truncate font-medium leading-none">
          {tab.title || 'New Tab'}
        </span>
      )}

      {!isPinnedHorizontal && !isCompactVertical && tab.pinned && (
        <Pin className="h-3 w-3 shrink-0 text-chrome-accent/80" />
      )}

      {(tab.isAudible || tab.isMuted) && !isCompactVertical && (
        <button
          type="button"
          onClick={handleMute}
          title={tab.isMuted ? 'Unmute tab' : 'Mute tab'}
          aria-label={tab.isMuted ? 'Unmute tab' : 'Mute tab'}
          className={[
            'flex h-5 w-5 shrink-0 items-center justify-center rounded hover:bg-chrome-active transition-colors',
            tab.isMuted ? 'text-amber-400' : 'text-chrome-accent',
            isPinnedHorizontal ? 'absolute -right-0.5 -top-0.5 h-4 w-4 bg-chrome-surface rounded-full border border-chrome-border' : '',
          ].join(' ')}
        >
          {tab.isMuted ? <VolumeX className="h-3 w-3" /> : <Volume2 className="h-3 w-3" />}
        </button>
      )}

      {!tab.pinned && !isCompactVertical && (
        <button
          type="button"
          onClick={handleClose}
          title="Close tab"
          aria-label={`Close ${tab.title}`}
          className={[
            'flex h-5 w-5 shrink-0 items-center justify-center rounded-md text-chrome-muted hover:bg-chrome-active hover:text-chrome-text transition-opacity',
            isActive ? 'opacity-70 hover:opacity-100' : 'opacity-0 group-hover:opacity-80 hover:!opacity-100',
          ].join(' ')}
        >
          <X className="h-3 w-3" />
        </button>
      )}
    </div>
  );
};
