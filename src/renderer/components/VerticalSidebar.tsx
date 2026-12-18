import React, { useState } from 'react';
import {
  Bookmark,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  EyeOff,
  FolderPlus,
  History,
  LayoutPanelTop,
  Plus,
  Settings,
  X,
} from 'lucide-react';
import { INTERNAL_URLS } from '@shared/constants';
import { type TabGroupColor, useBrowserStore } from '../store/useBrowserStore';
import { TabItem } from './TabItem';

const GROUP_COLOR_STYLES: Record<
  TabGroupColor,
  { dot: string; border: string; bg: string; text: string }
> = {
  indigo: {
    dot: 'bg-indigo-400',
    border: 'border-indigo-500/35',
    bg: 'bg-indigo-500/10',
    text: 'text-indigo-300',
  },
  emerald: {
    dot: 'bg-emerald-400',
    border: 'border-emerald-500/35',
    bg: 'bg-emerald-500/10',
    text: 'text-emerald-300',
  },
  amber: {
    dot: 'bg-amber-400',
    border: 'border-amber-500/35',
    bg: 'bg-amber-500/10',
    text: 'text-amber-300',
  },
  rose: {
    dot: 'bg-rose-400',
    border: 'border-rose-500/35',
    bg: 'bg-rose-500/10',
    text: 'text-rose-300',
  },
  cyan: {
    dot: 'bg-cyan-400',
    border: 'border-cyan-500/35',
    bg: 'bg-cyan-500/10',
    text: 'text-cyan-300',
  },
  violet: {
    dot: 'bg-violet-400',
    border: 'border-violet-500/35',
    bg: 'bg-violet-500/10',
    text: 'text-violet-300',
  },
};

const GROUP_COLORS: TabGroupColor[] = ['indigo', 'emerald', 'amber', 'rose', 'cyan', 'violet'];

export const VerticalSidebar: React.FC = () => {
  const tabs = useBrowserStore((s) => s.tabs);
  const activeTabId = useBrowserStore((s) => s.activeTabId);
  const sidebarCollapsed = useBrowserStore((s) => s.sidebarCollapsed);
  const toggleSidebarCollapsed = useBrowserStore((s) => s.toggleSidebarCollapsed);
  const updateSettings = useBrowserStore((s) => s.updateSettings);
  const triggerOmniboxFocus = useBrowserStore((s) => s.triggerOmniboxFocus);
  const tabGroups = useBrowserStore((s) => s.tabGroups);
  const tabGroupMap = useBrowserStore((s) => s.tabGroupMap);
  const createTabGroup = useBrowserStore((s) => s.createTabGroup);
  const toggleTabGroupCollapsed = useBrowserStore((s) => s.toggleTabGroupCollapsed);
  const deleteTabGroup = useBrowserStore((s) => s.deleteTabGroup);
  const assignTabToGroup = useBrowserStore((s) => s.assignTabToGroup);

  const [dragFrom, setDragFrom] = useState<number | null>(null);
  const [dragOver, setDragOver] = useState<number | null>(null);
  const [dragOverGroupId, setDragOverGroupId] = useState<string | null>(null);

  const [creatingGroup, setCreatingGroup] = useState(false);
  const [newGroupName, setNewGroupName] = useState('');
  const [newGroupColor, setNewGroupColor] = useState<TabGroupColor>('indigo');

  const handleDrop = (toIndex: number) => {
    if (dragFrom !== null && dragFrom !== toIndex) {
      void window.browserAPI.tabs.reorder(dragFrom, toIndex);
    }
    setDragFrom(null);
    setDragOver(null);
    setDragOverGroupId(null);
  };

  const handleDropOnGroup = (groupId: string | null) => {
    if (dragFrom !== null && tabs[dragFrom]) {
      assignTabToGroup(tabs[dragFrom].id, groupId);
    }
    setDragFrom(null);
    setDragOver(null);
    setDragOverGroupId(null);
  };

  const handleNewTab = async (groupId?: string) => {
    const created = await window.browserAPI.tabs.create();
    if (groupId && created?.ok && created.data) {
      assignTabToGroup(created.data, groupId);
    }
    triggerOmniboxFocus();
  };

  const handleCreateGroup = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newGroupName.trim()) return;
    createTabGroup(newGroupName.trim(), newGroupColor);
    setNewGroupName('');
    setCreatingGroup(false);
  };

  const ungroupedTabs = tabs
    .map((tab, index) => ({ tab, index }))
    .filter(({ tab }) => !tabGroupMap[tab.id] || !tabGroups.some((g) => g.id === tabGroupMap[tab.id]));

  return (
    <aside
      className={[
        'flex h-full shrink-0 flex-col border-r border-chrome-border bg-chrome-bg transition-all duration-150',
        sidebarCollapsed ? 'w-14' : 'w-60',
      ].join(' ')}
    >
      {/* Top action bar */}
      <div className="flex items-center justify-between gap-1 px-2 pt-2 pb-1.5">
        {!sidebarCollapsed && (
          <>
            <button
              type="button"
              onClick={() => void handleNewTab()}
              className="flex flex-1 items-center gap-2 rounded-lg border border-chrome-border bg-chrome-surface px-2.5 py-1.5 text-xs font-medium text-chrome-text hover:bg-chrome-hover transition-colors"
            >
              <Plus className="h-3.5 w-3.5 text-chrome-accent" />
              <span>New Tab</span>
            </button>
            <button
              type="button"
              onClick={() => setCreatingGroup((v) => !v)}
              title="New Workspace Folder / Tab Group"
              aria-label="New Tab Group"
              className={[
                'flex h-7 w-7 shrink-0 items-center justify-center rounded-md transition-colors',
                creatingGroup
                  ? 'bg-chrome-accent-soft text-chrome-accent'
                  : 'text-chrome-muted hover:bg-chrome-hover hover:text-chrome-text',
              ].join(' ')}
            >
              <FolderPlus className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => void updateSettings({ layoutMode: 'horizontal' })}
              title="Switch to Top Tab Bar"
              className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-chrome-muted hover:bg-chrome-hover hover:text-chrome-text transition-colors"
            >
              <LayoutPanelTop className="h-3.5 w-3.5" />
            </button>
          </>
        )}
        {sidebarCollapsed && (
          <button
            type="button"
            onClick={() => void handleNewTab()}
            title="New Tab (Ctrl+T)"
            className="mx-auto flex h-8 w-8 items-center justify-center rounded-lg border border-chrome-border bg-chrome-surface text-chrome-text hover:bg-chrome-hover transition-colors"
          >
            <Plus className="h-4 w-4 text-chrome-accent" />
          </button>
        )}
      </div>

      {/* Inline New Group Creator */}
      {!sidebarCollapsed && creatingGroup && (
        <form
          onSubmit={handleCreateGroup}
          className="mx-2 mb-1.5 rounded-xl border border-chrome-border bg-chrome-surface p-2.5 space-y-2"
        >
          <input
            type="text"
            value={newGroupName}
            onChange={(e) => setNewGroupName(e.target.value)}
            placeholder="Folder name (e.g. Work, Research)"
            autoFocus
            className="w-full rounded-md border border-chrome-border bg-chrome-bg px-2 py-1 text-xs text-chrome-text focus:border-chrome-accent focus:outline-none"
          />
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-1.5">
              {GROUP_COLORS.map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => setNewGroupColor(c)}
                  aria-label={`Color ${c}`}
                  className={[
                    'h-4 w-4 rounded-full transition-transform',
                    GROUP_COLOR_STYLES[c].dot,
                    newGroupColor === c ? 'ring-2 ring-white scale-110' : 'opacity-65 hover:opacity-100',
                  ].join(' ')}
                />
              ))}
            </div>
            <button
              type="submit"
              disabled={!newGroupName.trim()}
              className="rounded-md bg-chrome-accent px-2.5 py-1 text-[11px] font-semibold text-white hover:opacity-90 disabled:opacity-40"
            >
              Add
            </button>
          </div>
        </form>
      )}

      {/* Tab Groups & Tab List */}
      <div
        role="tablist"
        aria-orientation="vertical"
        aria-label="Vertical tabs"
        className="flex-1 space-y-2 overflow-y-auto px-2 py-1"
      >
        {/* Workspace Folders / Tab Groups */}
        {!sidebarCollapsed &&
          tabGroups.map((group) => {
            const style = GROUP_COLOR_STYLES[group.color];
            const groupTabs = tabs
              .map((tab, index) => ({ tab, index }))
              .filter(({ tab }) => tabGroupMap[tab.id] === group.id);
            const isDropTarget = dragOverGroupId === group.id;

            return (
              <div
                key={group.id}
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragOverGroupId(group.id);
                }}
                onDragLeave={() => {
                  if (dragOverGroupId === group.id) setDragOverGroupId(null);
                }}
                onDrop={(e) => {
                  e.preventDefault();
                  handleDropOnGroup(group.id);
                }}
                className={[
                  'rounded-xl border p-1 transition-colors',
                  isDropTarget ? `${style.border} ${style.bg}` : 'border-chrome-border/60 bg-chrome-surface/40',
                ].join(' ')}
              >
                <div className="flex items-center justify-between gap-1 px-1.5 py-1">
                  <button
                    type="button"
                    onClick={() => toggleTabGroupCollapsed(group.id)}
                    className="flex min-w-0 flex-1 items-center gap-1.5 text-left text-[11px] font-semibold text-chrome-text"
                  >
                    {group.collapsed ? (
                      <ChevronRight className="h-3 w-3 shrink-0 text-chrome-muted" />
                    ) : (
                      <ChevronDown className="h-3 w-3 shrink-0 text-chrome-muted" />
                    )}
                    <span className={`h-2 w-2 shrink-0 rounded-full ${style.dot}`} />
                    <span className="truncate">{group.name}</span>
                    <span className="ml-auto shrink-0 font-mono text-[10px] text-chrome-muted">
                      {groupTabs.length}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleNewTab(group.id)}
                    title={`New tab in ${group.name}`}
                    className="rounded p-0.5 text-chrome-muted hover:bg-chrome-hover hover:text-chrome-text"
                  >
                    <Plus className="h-3 w-3" />
                  </button>
                  <button
                    type="button"
                    onClick={() => deleteTabGroup(group.id)}
                    title={`Ungroup ${group.name}`}
                    className="rounded p-0.5 text-chrome-muted hover:bg-chrome-hover hover:text-red-400"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </div>

                {!group.collapsed && (
                  <div className="mt-1 space-y-1 pl-1">
                    {groupTabs.length === 0 ? (
                      <div className="px-2 py-1.5 text-[10px] italic text-chrome-muted">
                        Drag tabs here or click +
                      </div>
                    ) : (
                      groupTabs.map(({ tab, index }) => (
                        <TabItem
                          key={tab.id}
                          tab={tab}
                          index={index}
                          isActive={tab.id === activeTabId}
                          variant="vertical"
                          compact={false}
                          isDragOver={dragOver === index && dragFrom !== index}
                          onDragStart={setDragFrom}
                          onDragOver={setDragOver}
                          onDrop={handleDrop}
                          onDragEnd={() => {
                            setDragFrom(null);
                            setDragOver(null);
                            setDragOverGroupId(null);
                          }}
                        />
                      ))
                    )}
                  </div>
                )}
              </div>
            );
          })}

        {/* Ungrouped Tabs (drop here to remove from a group) */}
        <div
          onDragOver={(e) => {
            if (tabGroups.length > 0) {
              e.preventDefault();
              setDragOverGroupId('__ungrouped__');
            }
          }}
          onDrop={(e) => {
            if (dragOverGroupId === '__ungrouped__') {
              e.preventDefault();
              handleDropOnGroup(null);
            }
          }}
          className="space-y-1"
        >
          {(sidebarCollapsed ? tabs.map((tab, index) => ({ tab, index })) : ungroupedTabs).map(
            ({ tab, index }) => (
              <TabItem
                key={tab.id}
                tab={tab}
                index={index}
                isActive={tab.id === activeTabId}
                variant="vertical"
                compact={sidebarCollapsed}
                isDragOver={dragOver === index && dragFrom !== index}
                onDragStart={setDragFrom}
                onDragOver={setDragOver}
                onDrop={handleDrop}
                onDragEnd={() => {
                  setDragFrom(null);
                  setDragOver(null);
                  setDragOverGroupId(null);
                }}
              />
            )
          )}
        </div>
      </div>

      {/* Bottom quick internal links & collapse */}
      <div className="border-t border-chrome-border p-2">
        <div
          className={[
            'flex items-center gap-1',
            sidebarCollapsed ? 'flex-col' : 'justify-between',
          ].join(' ')}
        >
          <button
            type="button"
            onClick={() => void window.browserAPI.tabs.create({ url: INTERNAL_URLS.bookmarks })}
            title="Bookmarks"
            className="flex h-8 w-8 items-center justify-center rounded-md text-chrome-muted hover:bg-chrome-hover hover:text-chrome-text transition-colors"
          >
            <Bookmark className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => void window.browserAPI.tabs.create({ url: INTERNAL_URLS.history })}
            title="History"
            className="flex h-8 w-8 items-center justify-center rounded-md text-chrome-muted hover:bg-chrome-hover hover:text-chrome-text transition-colors"
          >
            <History className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => void window.browserAPI.window.openPrivateWindow()}
            title="New Private Window (Ctrl+Shift+N)"
            className="flex h-8 w-8 items-center justify-center rounded-md text-chrome-muted hover:bg-chrome-hover hover:text-chrome-text transition-colors"
          >
            <EyeOff className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => void window.browserAPI.tabs.create({ url: INTERNAL_URLS.settings })}
            title="Settings"
            className="flex h-8 w-8 items-center justify-center rounded-md text-chrome-muted hover:bg-chrome-hover hover:text-chrome-text transition-colors"
          >
            <Settings className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={toggleSidebarCollapsed}
            title={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            className="flex h-8 w-8 items-center justify-center rounded-md text-chrome-muted hover:bg-chrome-hover hover:text-chrome-text transition-colors"
          >
            {sidebarCollapsed ? (
              <ChevronRight className="h-3.5 w-3.5" />
            ) : (
              <ChevronLeft className="h-3.5 w-3.5" />
            )}
          </button>
        </div>
      </div>
    </aside>
  );
};
