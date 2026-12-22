import React, { useEffect, useState } from 'react';
import { X, CheckCircle, AlertCircle, AlertTriangle, Info, Loader2 } from 'lucide-react';

export type ToastType = 'success' | 'error' | 'warning' | 'info' | 'loading';

export interface Toast {
  id: string;
  type: ToastType;
  title: string;
  message?: string;
  duration?: number; // 0 for persistent
  progress?: number; // 0-100 for progress toasts
}

interface ToastItemProps {
  toast: Toast;
  onDismiss: (id: string) => void;
}

const toastStyles = {
  success: { Icon: CheckCircle, color: 'bg-emerald-400/10 text-emerald-300 ring-emerald-300/20' },
  error: { Icon: AlertCircle, color: 'bg-red-400/10 text-red-300 ring-red-300/20' },
  warning: { Icon: AlertTriangle, color: 'bg-amber-400/10 text-amber-200 ring-amber-300/20' },
  info: { Icon: Info, color: 'bg-royal-400/15 text-royal-300 ring-royal-300/25' },
  loading: { Icon: Loader2, color: 'bg-royal-600/30 text-royal-200 ring-royal-300/30' },
};

const ToastItem: React.FC<ToastItemProps> = ({ toast, onDismiss }) => {
  const [isExiting, setIsExiting] = useState(false);

  useEffect(() => {
    if (toast.duration && toast.duration > 0) {
      const timer = setTimeout(() => {
        setIsExiting(true);
        setTimeout(() => onDismiss(toast.id), 200);
      }, toast.duration);
      return () => clearTimeout(timer);
    }
  }, [toast.id, toast.duration, onDismiss]);

  const { Icon, color } = toastStyles[toast.type];
  const loading = toast.type === 'loading';
  const progress = loading && typeof toast.progress === 'number' ? Math.round(toast.progress) : null;

  return (
    <div className={`flex min-w-0 items-start gap-3 p-3 motion-safe:transition-opacity motion-safe:duration-200 sm:p-4 ${isExiting ? 'opacity-0' : ''}`}>
      <div className={`grid size-9 shrink-0 place-items-center rounded-full ring-1 ring-inset ${color}`}>
        <Icon aria-hidden="true" className={`size-5 ${loading ? 'motion-safe:animate-spin' : ''}`} />
      </div>
      <div className="min-w-0 flex-1 self-center [overflow-wrap:anywhere]">
        <h4 className="text-sm font-semibold text-white">{toast.title}</h4>
        {toast.message && <p className="mt-1 text-sm leading-snug text-[var(--pr-muted)]">{toast.message}</p>}
        {progress !== null && (
          <div className="mt-3">
            <div className="mb-1.5 flex justify-between gap-2 text-xs text-[var(--pr-muted)]">
              <span>Progress</span>
              <span className="font-medium tabular-nums text-royal-200">{progress}%</span>
            </div>
            <div role="progressbar" aria-label={toast.title} aria-valuemin={0} aria-valuemax={100} aria-valuenow={progress}
              className="h-1.5 overflow-hidden rounded-full bg-white/10">
              <div
                className="h-full rounded-full bg-gradient-to-r from-royal-600 to-royal-300 motion-safe:transition-[width] motion-safe:duration-300"
                style={{ width: `${toast.progress}%` }}
              />
            </div>
          </div>
        )}
      </div>
      {!loading && (
        <button
          type="button"
          aria-label={`Dismiss notification: ${toast.title}`}
          onClick={() => {
            setIsExiting(true);
            setTimeout(() => onDismiss(toast.id), 200);
          }}
          className="pr-icon grid size-10 shrink-0 place-items-center"
        >
          <X aria-hidden="true" className="size-4" />
        </button>
      )}
    </div>
  );
};

interface ToastContainerProps {
  toasts: Toast[];
  onDismiss: (id: string) => void;
  onDismissAll?: () => void;
}

export const ToastContainer: React.FC<ToastContainerProps> = ({ toasts, onDismiss, onDismissAll }) => {
  const [isMinimized, setIsMinimized] = useState(false);
  if (toasts.length === 0) return null;

  const minimized = isMinimized && toasts.length > 1;
  const loadingCount = toasts.filter(t => t.type === 'loading').length;
  const otherCount = toasts.length - loadingCount;

  return (
    <div className="pr-popover fixed inset-x-3 top-[calc(var(--pr-head)+0.75rem)] z-[200] ml-auto max-h-[min(65dvh,calc(100dvh-var(--pr-head)-1.5rem-env(safe-area-inset-bottom)))] max-w-[26rem] overflow-y-auto overscroll-contain sm:inset-x-5">
      {toasts.length > 1 && (
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 bg-gradient-to-r from-royal-500/15 to-transparent px-3 py-2">
          <div className="flex flex-wrap items-center gap-x-2 text-xs font-medium text-[var(--pr-muted)]">
            {loadingCount > 0 && (
              <span className="inline-flex items-center gap-1.5 text-royal-200">
                <Loader2 aria-hidden="true" className="size-4 motion-safe:animate-spin" />
                {loadingCount} generating
              </span>
            )}
            {otherCount > 0 && <span>{otherCount} notification{otherCount > 1 ? 's' : ''}</span>}
          </div>
          <div className="ml-auto flex flex-wrap items-center gap-2 text-xs font-medium">
            <button type="button" aria-expanded={!minimized} onClick={() => setIsMinimized(!minimized)}
              className="pr-secondary min-h-10 px-3">
              {minimized ? 'Expand' : 'Minimize'}
            </button>
            {onDismissAll && (
              <button type="button" onClick={onDismissAll} disabled={!otherCount}
                className="min-h-10 rounded-full px-3 text-[var(--pr-muted)] enabled:hover:bg-white/10 enabled:hover:text-white disabled:opacity-50">
                Dismiss All
              </button>
            )}
          </div>
        </div>
      )}
      {!minimized && (
        <div className="divide-y divide-[var(--pr-line)] [&:not(:first-child)]:border-t [&:not(:first-child)]:border-[var(--pr-line)]">
          {toasts.map(toast => <ToastItem key={toast.id} toast={toast} onDismiss={onDismiss} />)}
        </div>
      )}
    </div>
  );
};

// Hook for managing toasts
export const useToast = () => {
  const [toasts, setToasts] = useState<Toast[]>([]);

  const addToast = (toast: Omit<Toast, 'id'>) => {
    const id = `toast-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;
    setToasts((prev) => [...prev, { ...toast, id }]);
    return id;
  };

  const dismissToast = (id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  };

  // A running generation has no per-item dismiss, so Clear All must keep its progress entry too.
  const dismissAll = () => {
    setToasts((prev) => prev.filter((t) => t.type === 'loading'));
  };

  const updateToast = (id: string, updates: Partial<Toast>) => {
    setToasts((prev) =>
      prev.map((t) => (t.id === id ? { ...t, ...updates } : t))
    );
  };

  // Convenience methods
  const success = (title: string, message?: string, duration = 4000) =>
    addToast({ type: 'success', title, message, duration });

  const error = (title: string, message?: string, duration = 6000) =>
    addToast({ type: 'error', title, message, duration });

  const warning = (title: string, message?: string, duration = 5000) =>
    addToast({ type: 'warning', title, message, duration });

  const info = (title: string, message?: string, duration = 4000) =>
    addToast({ type: 'info', title, message, duration });

  const loading = (title: string, message?: string) =>
    addToast({ type: 'loading', title, message, duration: 0, progress: 0 });

  return {
    toasts,
    addToast,
    dismissToast,
    dismissAll,
    updateToast,
    success,
    error,
    warning,
    info,
    loading,
  };
};
