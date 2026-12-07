import React, { useEffect, useRef } from 'react';
import { X } from 'lucide-react';

export interface TabOption<T extends string = string> {
  id: T;
  label: string;
  count?: number;
}

export function SegmentedTabs<T extends string>({
  tabs,
  active,
  onChange,
  className = '',
}: {
  tabs: TabOption<T>[];
  active: T;
  onChange: (id: T) => void;
  className?: string;
}) {
  const activeRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    activeRef.current?.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
  }, [active]);

  return (
    <div
      role="tablist"
      className={`flex items-center gap-1 overflow-x-auto border-b border-stone-200 dark:border-stone-800 pb-0 ${className}`}
    >
      {tabs.map((tab) => {
        const isActive = tab.id === active;
        return (
          <button
            key={tab.id}
            ref={isActive ? activeRef : undefined}
            role="tab"
            type="button"
            aria-selected={isActive}
            onClick={() => onChange(tab.id)}
            className={`relative px-3.5 py-2.5 text-sm font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer min-h-[42px] ${
              isActive
                ? 'text-amber-800 dark:text-amber-400'
                : 'text-stone-600 dark:text-stone-400 hover:text-stone-900 dark:hover:text-stone-100'
            }`}
          >
            <span>{tab.label}</span>
            {tab.count !== undefined && (
              <span className="ml-1.5 text-xs font-mono tabular-nums text-stone-400 dark:text-stone-500">
                {tab.count}
              </span>
            )}
            {isActive && (
              <span className="absolute bottom-0 left-0 right-0 h-0.5 bg-amber-700 dark:bg-amber-400" />
            )}
          </button>
        );
      })}
    </div>
  );
}

export function StatusText({
  status,
  tone = 'neutral',
}: {
  status: string;
  tone?: 'success' | 'warning' | 'danger' | 'neutral' | 'gold';
}) {
  const colors: Record<string, string> = {
    success: 'text-emerald-700 dark:text-emerald-400',
    warning: 'text-amber-700 dark:text-amber-400',
    danger: 'text-red-700 dark:text-red-400',
    gold: 'text-amber-800 dark:text-amber-300',
    neutral: 'text-stone-600 dark:text-stone-400',
  };
  return <span className={`text-xs font-semibold ${colors[tone]}`}>{status}</span>;
}

export function getStatusTone(status: string): 'success' | 'warning' | 'danger' | 'neutral' | 'gold' {
  const s = status.toLowerCase();
  if (['paid', 'cleared', 'delivered', 'settled', 'passed', 'approved', 'read', 'active', 'in stock', 'completed', 'received'].includes(s)) {
    return 'success';
  }
  if (['pending', 'partially paid', 'part-paid', 'in progress', 'in production', 'issued', 'not adjusted', 'draft', 'intake', 'processing'].includes(s)) {
    return 'warning';
  }
  if (['cancelled', 'overdue', 'reversed', 'exhausted', 'refunded', 'failed', 'sold', 'rework', 'expired', 'skipped (opt-out)'].includes(s)) {
    return 'danger';
  }
  if (['ready', 'adjusted', 'utilized', 'vip', 'urgent'].includes(s)) {
    return 'gold';
  }
  return 'neutral';
}

export function ModalDialog({
  open,
  title,
  onClose,
  children,
  maxWidth = 'max-w-xl',
}: {
  open: boolean;
  title: string;
  onClose: () => void;
  children: React.ReactNode;
  maxWidth?: string;
}) {
  if (!open) return null;
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={title}
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-stone-950/50 backdrop-blur-[2px] p-0 sm:p-4 no-print"
    >
      <div
        className={`w-full ${maxWidth} bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 rounded-t-2xl sm:rounded-xl shadow-xl max-h-[92vh] flex flex-col`}
      >
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-stone-200 dark:border-stone-800 shrink-0">
          <h3 className="text-base font-semibold text-stone-900 dark:text-stone-100">{title}</h3>
          <button
            type="button"
            onClick={onClose}
            aria-label={`Close ${title}`}
            className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg text-stone-500 hover:bg-stone-100 dark:hover:bg-stone-800 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="p-5 overflow-y-auto">{children}</div>
      </div>
    </div>
  );
}

export function EmptyState({
  title,
  description,
  actionLabel,
  onAction,
}: {
  title: string;
  description: string;
  actionLabel?: string;
  onAction?: () => void;
}) {
  return (
    <div className="border border-dashed border-stone-300 dark:border-stone-700 rounded-xl p-8 text-center bg-stone-50/50 dark:bg-stone-900/40">
      <p className="text-sm font-semibold text-stone-800 dark:text-stone-200">{title}</p>
      <p className="mt-1 text-xs text-stone-500 dark:text-stone-400 max-w-md mx-auto">{description}</p>
      {actionLabel && onAction && (
        <button
          type="button"
          onClick={onAction}
          className="mt-4 px-4 py-2 text-xs font-semibold rounded-lg bg-amber-700 text-white hover:bg-amber-800 transition-colors cursor-pointer whitespace-nowrap"
        >
          {actionLabel}
        </button>
      )}
    </div>
  );
}

export function downloadCsv(filename: string, headers: string[], rows: (string | number)[][]) {
  const escape = (v: string | number) => {
    const str = String(v ?? '');
    if (str.includes(',') || str.includes('"') || str.includes('\n')) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };
  const csv = [headers.map(escape).join(','), ...rows.map((r) => r.map(escape).join(','))].join('\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}
