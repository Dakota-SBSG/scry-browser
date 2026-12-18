import React, { useEffect, useRef } from 'react';
import { ChevronDown, ChevronUp, Search, X } from 'lucide-react';
import { useBrowserStore } from '../store/useBrowserStore';

export const FindBar: React.FC = () => {
  const findBarOpen = useBrowserStore((s) => s.findBarOpen);
  const findQuery = useBrowserStore((s) => s.findQuery);
  const findMatchCase = useBrowserStore((s) => s.findMatchCase);
  const findResult = useBrowserStore((s) => s.findResult);
  const setFindQuery = useBrowserStore((s) => s.setFindQuery);
  const setFindMatchCase = useBrowserStore((s) => s.setFindMatchCase);
  const closeFindBar = useBrowserStore((s) => s.closeFindBar);

  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (findBarOpen) {
      requestAnimationFrame(() => {
        inputRef.current?.focus();
        inputRef.current?.select();
      });
    }
  }, [findBarOpen]);

  useEffect(() => {
    if (!findBarOpen) return;
    void window.browserAPI.tabs.findInPage(findQuery, {
      forward: true,
      newSession: true,
      matchCase: findMatchCase,
    });
  }, [findBarOpen, findQuery, findMatchCase]);

  if (!findBarOpen) return null;

  const stepMatch = (forward: boolean) => {
    if (!findQuery.trim()) return;
    void window.browserAPI.tabs.findInPage(findQuery, {
      forward,
      newSession: false,
      matchCase: findMatchCase,
    });
  };

  const countLabel =
    findQuery.trim().length === 0
      ? ''
      : findResult
        ? `${findResult.activeMatchOrdinal} / ${findResult.matches}`
        : '0 / 0';

  return (
    <div className="flex h-10 w-full shrink-0 items-center justify-end gap-2 border-b border-chrome-border bg-chrome-bg px-3">
      <div className="flex items-center gap-1.5 rounded-lg border border-chrome-border bg-chrome-surface px-2.5 py-1">
        <Search className="h-3.5 w-3.5 text-chrome-muted" />
        <input
          ref={inputRef}
          type="text"
          value={findQuery}
          placeholder="Find in page..."
          aria-label="Find in page"
          onChange={(e) => setFindQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              stepMatch(!e.shiftKey);
            } else if (e.key === 'Escape') {
              e.preventDefault();
              closeFindBar();
            }
          }}
          className="w-52 bg-transparent text-xs text-chrome-text placeholder:text-chrome-muted focus:outline-none"
        />
        {countLabel && (
          <span className="min-w-[44px] text-right text-[11px] tabular-nums text-chrome-muted">
            {countLabel}
          </span>
        )}
      </div>

      <button
        type="button"
        onClick={() => setFindMatchCase(!findMatchCase)}
        title="Match case"
        className={[
          'flex h-7 items-center justify-center rounded-md px-2 text-[11px] font-semibold border transition-colors',
          findMatchCase
            ? 'border-chrome-accent bg-chrome-accent-soft text-chrome-accent'
            : 'border-transparent text-chrome-muted hover:bg-chrome-hover hover:text-chrome-text',
        ].join(' ')}
      >
        Aa
      </button>

      <div className="flex items-center gap-0.5">
        <button
          type="button"
          onClick={() => stepMatch(false)}
          title="Previous match (Shift+Enter)"
          aria-label="Previous match"
          className="flex h-7 w-7 items-center justify-center rounded-md text-chrome-muted hover:bg-chrome-hover hover:text-chrome-text transition-colors"
        >
          <ChevronUp className="h-4 w-4" />
        </button>
        <button
          type="button"
          onClick={() => stepMatch(true)}
          title="Next match (Enter)"
          aria-label="Next match"
          className="flex h-7 w-7 items-center justify-center rounded-md text-chrome-muted hover:bg-chrome-hover hover:text-chrome-text transition-colors"
        >
          <ChevronDown className="h-4 w-4" />
        </button>
        <button
          type="button"
          onClick={closeFindBar}
          title="Close find bar (Esc)"
          aria-label="Close find bar"
          className="flex h-7 w-7 items-center justify-center rounded-md text-chrome-muted hover:bg-chrome-hover hover:text-chrome-text transition-colors"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>
    </div>
  );
};
