import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Clock,
  Globe,
  Layers,
  Lock,
  Search,
  ShieldAlert,
  Star,
} from 'lucide-react';
import { INTERNAL_URLS, SEARCH_ENGINES } from '@shared/constants';
import type { OmniboxSuggestion } from '@shared/types';
import { getHostnameSafe, looksLikeUrl } from '@shared/urlParser';
import { useScryIcon } from '../hooks/useScryIcon';
import { selectActiveTab, useBrowserStore } from '../store/useBrowserStore';
import { EyePokersIcon } from './EyePokersIcon';

export function useOmniboxController() {
  const activeTab = useBrowserStore(selectActiveTab);
  const tabs = useBrowserStore((s) => s.tabs);
  const bookmarks = useBrowserStore((s) => s.bookmarks.items);
  const history = useBrowserStore((s) => s.history);
  const settings = useBrowserStore((s) => s.settings);
  const vault = useBrowserStore((s) => s.vault);
  const showToast = useBrowserStore((s) => s.showToast);
  const omniboxFocusNonce = useBrowserStore((s) => s.omniboxFocusNonce);
  const dropdownOpen = useBrowserStore((s) => s.omniboxDropdownOpen);
  const setDropdownOpen = useBrowserStore((s) => s.setOmniboxDropdownOpen);
  const navigateActive = useBrowserStore((s) => s.navigateActive);

  const inputRef = useRef<HTMLInputElement>(null);
  const [focused, setFocused] = useState(false);
  const [inputValue, setInputValue] = useState('');
  const [selectedIndex, setSelectedIndex] = useState(-1);
  const [matchingLogins, setMatchingLogins] = useState<
    Array<{ id: string; site: string; url: string; username: string }>
  >([]);
  const [autofillOpen, setAutofillOpen] = useState(false);

  const activeHost = activeTab && !activeTab.isInternal ? getHostnameSafe(activeTab.url) : null;

  useEffect(() => {
    setAutofillOpen(false);
    if (!activeHost || !vault.configured || vault.locked) {
      setMatchingLogins([]);
      return;
    }
    let cancelled = false;
    void window.browserAPI.vault.listPasswordsForHost(activeHost).then((list) => {
      if (!cancelled) setMatchingLogins(list);
    });
    return () => {
      cancelled = true;
    };
  }, [activeHost, vault.configured, vault.locked]);

  const handleAutofillAccount = useCallback(
    async (id: string, username: string) => {
      const res = await window.browserAPI.vault.autofillPassword(id);
      if (res.ok) {
        setAutofillOpen(false);
        showToast(`Filled ${username} from SCRY Vault.`);
      } else {
        showToast(res.error ?? 'No login field found on this page.', 'error');
      }
    },
    [showToast]
  );

  const displayUrl = useMemo(() => {
    if (!activeTab) return '';
    if (activeTab.url === INTERNAL_URLS.newtab) return '';
    return activeTab.url;
  }, [activeTab]);

  useEffect(() => {
    if (!focused) {
      setInputValue(displayUrl);
    }
  }, [displayUrl, focused]);

  useEffect(() => {
    if (omniboxFocusNonce === 0) return;
    setFocused(true);
    setInputValue(displayUrl);
    requestAnimationFrame(() => {
      inputRef.current?.focus();
      inputRef.current?.select();
    });
  }, [omniboxFocusNonce, displayUrl]);

  const suggestions = useMemo<OmniboxSuggestion[]>(() => {
    if (!focused) return [];
    const q = inputValue.trim().toLowerCase();
    const list: OmniboxSuggestion[] = [];
    const seenUrls = new Set<string>();

    // 1. Open tabs
    for (const t of tabs) {
      if (t.id === activeTab?.id || t.isInternal) continue;
      if (!q || t.title.toLowerCase().includes(q) || t.url.toLowerCase().includes(q)) {
        list.push({
          id: `tab-${t.id}`,
          kind: 'tab',
          title: t.title || t.url,
          url: t.url,
          favicon: t.favicon,
          tabId: t.id,
        });
        seenUrls.add(t.url);
        if (list.length >= 2) break;
      }
    }

    // 2. Bookmarks
    let bmAdded = 0;
    for (const bm of bookmarks) {
      if (seenUrls.has(bm.url)) continue;
      if (!q || bm.title.toLowerCase().includes(q) || bm.url.toLowerCase().includes(q)) {
        list.push({
          id: `bm-${bm.id}`,
          kind: 'bookmark',
          title: bm.title,
          url: bm.url,
          favicon: bm.favicon,
        });
        seenUrls.add(bm.url);
        bmAdded++;
        if (bmAdded >= 3) break;
      }
    }

    // 3. Browsing History
    const matchingHistory = history
      .filter(
        (h) =>
          !seenUrls.has(h.url) &&
          (!q || h.title.toLowerCase().includes(q) || h.url.toLowerCase().includes(q))
      )
      .slice(0, 4);

    for (const h of matchingHistory) {
      seenUrls.add(h.url);
      list.push({
        id: `hist-${h.id}`,
        kind: 'history',
        title: h.title,
        url: h.url,
        favicon: h.favicon,
      });
    }

    // 4. Primary direct URL / search fallback when user has typed text
    if (q) {
      const engine = SEARCH_ENGINES[settings.searchEngine] ?? SEARCH_ENGINES.duckduckgo;
      if (looksLikeUrl(inputValue)) {
        list.unshift({
          id: 'direct-url',
          kind: 'url',
          title: inputValue.trim(),
          url: inputValue.trim(),
        });
      } else {
        list.unshift({
          id: 'direct-search',
          kind: 'search',
          title: `Search ${engine.name} for "${inputValue.trim()}"`,
          url: inputValue.trim(),
        });
      }
    }

    return list.slice(0, 7);
  }, [focused, inputValue, tabs, activeTab, bookmarks, history, settings.searchEngine]);

  const showTray = focused && dropdownOpen && suggestions.length > 0;

  useEffect(() => {
    setSelectedIndex(-1);
  }, [inputValue, showTray]);

  const commitSuggestion = useCallback(
    (suggestion: OmniboxSuggestion) => {
      setDropdownOpen(false);
      setFocused(false);
      inputRef.current?.blur();
      if (suggestion.kind === 'tab' && suggestion.tabId) {
        void window.browserAPI.tabs.select(suggestion.tabId);
        return;
      }
      void navigateActive(suggestion.url);
    },
    [navigateActive, setDropdownOpen]
  );

  const handleSubmit = useCallback(
    (e: React.FormEvent) => {
      e.preventDefault();
      if (selectedIndex >= 0 && selectedIndex < suggestions.length) {
        commitSuggestion(suggestions[selectedIndex]);
        return;
      }
      const target = inputValue.trim();
      setDropdownOpen(false);
      setFocused(false);
      inputRef.current?.blur();
      if (target) {
        void navigateActive(target);
      }
    },
    [selectedIndex, suggestions, commitSuggestion, inputValue, setDropdownOpen, navigateActive]
  );

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLInputElement>) => {
      if (e.key === 'ArrowDown' && showTray) {
        e.preventDefault();
        setSelectedIndex((prev) => (prev + 1) % suggestions.length);
      } else if (e.key === 'ArrowUp' && showTray) {
        e.preventDefault();
        setSelectedIndex((prev) => (prev <= 0 ? suggestions.length - 1 : prev - 1));
      } else if (e.key === 'Escape') {
        e.preventDefault();
        setDropdownOpen(false);
        setInputValue(displayUrl);
        setFocused(false);
        inputRef.current?.blur();
      }
    },
    [showTray, suggestions.length, setDropdownOpen, displayUrl]
  );

  return {
    inputRef,
    focused,
    setFocused,
    inputValue,
    setInputValue,
    displayUrl,
    selectedIndex,
    setSelectedIndex,
    suggestions,
    showTray,
    setDropdownOpen,
    commitSuggestion,
    handleSubmit,
    handleKeyDown,
    matchingLogins,
    autofillOpen,
    setAutofillOpen,
    handleAutofillAccount,
  };
}

type OmniboxController = ReturnType<typeof useOmniboxController>;

export const Omnibox: React.FC<{ controller: OmniboxController }> = ({ controller }) => {
  const scryIcon = useScryIcon();
  const activeTab = useBrowserStore(selectActiveTab);
  const bookmarks = useBrowserStore((s) => s.bookmarks.items);
  const settings = useBrowserStore((s) => s.settings);
  const activePanel = useBrowserStore((s) => s.activePanel);
  const togglePanel = useBrowserStore((s) => s.togglePanel);

  const currentHostname = activeTab ? getHostnameSafe(activeTab.url) : null;
  const isSiteAllowlisted =
    currentHostname !== null && settings.adBlockerAllowlist.includes(currentHostname);
  const isProtectionActive = settings.adBlockerEnabled && !isSiteAllowlisted;

  const isBookmarked = useMemo(() => {
    if (!activeTab || activeTab.isInternal) return false;
    return bookmarks.some((b) => b.url === activeTab.url);
  }, [activeTab, bookmarks]);

  const handleToggleBookmark = () => {
    if (!activeTab || activeTab.isInternal) return;
    if (isBookmarked) {
      void window.browserAPI.bookmarks.removeByUrl(activeTab.url);
    } else {
      void window.browserAPI.bookmarks.add({
        title: activeTab.title || activeTab.url,
        url: activeTab.url,
        favicon: activeTab.favicon,
      });
    }
  };

  const renderSecurityIcon = () => {
    if (!activeTab) {
      return (
        <img
          src={scryIcon}
          alt=""
          className="h-3.5 w-3.5 rounded-[3px] object-contain"
        />
      );
    }
    switch (activeTab.securityState) {
      case 'secure':
        return (
          <span title="Connection is secure (HTTPS)" className="text-emerald-400">
            <Lock className="h-3.5 w-3.5" />
          </span>
        );
      case 'cert-error':
        return (
          <span
            title={activeTab.certErrorMessage || 'Invalid TLS Certificate'}
            className="text-red-400"
          >
            <ShieldAlert className="h-3.5 w-3.5" />
          </span>
        );
      case 'insecure':
        return (
          <span title="Not secure (HTTP)" className="text-amber-400">
            <AlertTriangle className="h-3.5 w-3.5" />
          </span>
        );
      case 'internal':
      default:
        return (
          <span title="SCRY Internal Page" className="flex items-center">
            <img
              src={scryIcon}
              alt=""
              className="h-3.5 w-3.5 rounded-[3px] object-contain"
            />
          </span>
        );
    }
  };

  const zoomPercent = activeTab ? Math.round(activeTab.zoomFactor * 100) : 100;

  return (
    <form
      onSubmit={controller.handleSubmit}
      className={[
        'flex h-8 min-w-0 flex-1 items-center gap-1.5 rounded-lg border bg-chrome-surface px-2.5 transition-all',
        controller.focused
          ? 'border-chrome-accent ring-2 ring-chrome-accent/25'
          : 'border-chrome-border hover:border-chrome-muted/30',
      ].join(' ')}
    >
      <div className="flex shrink-0 items-center">{renderSecurityIcon()}</div>

      <input
        ref={controller.inputRef}
        type="text"
        value={controller.inputValue}
        spellCheck={false}
        autoComplete="off"
        placeholder={`Search with ${SEARCH_ENGINES[settings.searchEngine]?.name ?? 'DuckDuckGo'} or enter URL`}
        aria-label="Address and search bar"
        onFocus={(e) => {
          controller.setFocused(true);
          controller.setDropdownOpen(true);
          e.currentTarget.select();
        }}
        onBlur={() => {
          window.setTimeout(() => {
            controller.setFocused(false);
            controller.setDropdownOpen(false);
          }, 150);
        }}
        onChange={(e) => {
          controller.setInputValue(e.target.value);
          controller.setDropdownOpen(true);
        }}
        onKeyDown={controller.handleKeyDown}
        className="min-w-0 flex-1 bg-transparent text-[13px] text-chrome-text placeholder:text-chrome-muted/70 focus:outline-none"
      />

      {zoomPercent !== 100 && (
        <button
          type="button"
          onClick={() => void window.browserAPI.tabs.resetZoom()}
          title="Reset zoom to 100% (Ctrl+0)"
          className="shrink-0 rounded bg-chrome-hover px-1.5 py-0.5 text-[11px] font-medium text-chrome-muted hover:text-chrome-text transition-colors"
        >
          {zoomPercent}%
        </button>
      )}

      {activeTab && !activeTab.isInternal && (
        <button
          type="button"
          onClick={handleToggleBookmark}
          title={isBookmarked ? 'Remove bookmark' : 'Bookmark this page'}
          aria-label={isBookmarked ? 'Remove bookmark' : 'Bookmark this page'}
          className={[
            'flex h-6 w-6 shrink-0 items-center justify-center rounded-md hover:bg-chrome-hover transition-colors',
            isBookmarked ? 'text-amber-400' : 'text-chrome-muted hover:text-chrome-text',
          ].join(' ')}
        >
          <Star className={isBookmarked ? 'h-3.5 w-3.5 fill-amber-400' : 'h-3.5 w-3.5'} />
        </button>
      )}

      <button
        type="button"
        onClick={() => togglePanel('shield')}
        title={
          isProtectionActive
            ? `Eye Pokers active (${activeTab?.blockedCount ?? 0} blocked on this page)`
            : 'Eye Pokers paused'
        }
        aria-label="Eye Pokers"
        className={[
          'flex h-6 shrink-0 items-center gap-1 rounded-md px-1.5 text-[11px] font-medium transition-colors',
          activePanel === 'shield'
            ? 'bg-red-500/15 text-red-400'
            : isProtectionActive
              ? 'text-red-400 hover:bg-chrome-hover hover:text-red-300'
              : 'text-amber-400/80 hover:bg-chrome-hover',
        ].join(' ')}
      >
        <EyePokersIcon className="h-4 w-4" active={isProtectionActive} />
        {activeTab && activeTab.blockedCount > 0 && (
          <span className="tabular-nums text-[10px] font-semibold">
            {activeTab.blockedCount}
          </span>
        )}
      </button>
    </form>
  );
};

export const OmniboxSuggestionsTray: React.FC<{ controller: OmniboxController }> = ({
  controller,
}) => {
  if (!controller.showTray) return null;

  const renderIcon = (kind: OmniboxSuggestion['kind']) => {
    switch (kind) {
      case 'tab':
        return <Layers className="h-3.5 w-3.5 shrink-0 text-chrome-accent" />;
      case 'bookmark':
        return <Star className="h-3.5 w-3.5 shrink-0 text-amber-400" />;
      case 'history':
        return <Clock className="h-3.5 w-3.5 shrink-0 text-chrome-muted" />;
      case 'url':
        return <Globe className="h-3.5 w-3.5 shrink-0 text-emerald-400" />;
      case 'search':
        return <Search className="h-3.5 w-3.5 shrink-0 text-chrome-accent" />;
    }
  };

  return (
    <div
      role="listbox"
      aria-label="Omnibox suggestions"
      className="w-full border-b border-chrome-border bg-chrome-bg/95 px-3 py-1.5"
    >
      <div className="mx-auto max-w-3xl space-y-0.5">
        {controller.suggestions.map((item, idx) => {
          const selected = idx === controller.selectedIndex;
          return (
            <button
              key={item.id}
              type="button"
              role="option"
              aria-selected={selected}
              onMouseDown={(e) => {
                // Prevent input blur before selection commits
                e.preventDefault();
                controller.commitSuggestion(item);
              }}
              onMouseEnter={() => controller.setSelectedIndex(idx)}
              className={[
                'flex w-full items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-left text-xs transition-colors',
                selected
                  ? 'bg-chrome-accent-soft text-chrome-text'
                  : 'text-chrome-text hover:bg-chrome-hover',
              ].join(' ')}
            >
              {renderIcon(item.kind)}
              <span className="min-w-0 flex-1 truncate font-medium">{item.title}</span>
              {item.kind !== 'search' && item.kind !== 'url' && (
                <span className="max-w-[40%] truncate text-[11px] text-chrome-muted">
                  {item.url}
                </span>
              )}
              {item.kind === 'tab' && (
                <span className="flex shrink-0 items-center gap-1 rounded bg-chrome-surface px-1.5 py-0.5 text-[10px] font-medium text-chrome-accent border border-chrome-border">
                  Switch <ArrowRight className="h-2.5 w-2.5" />
                </span>
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
};
