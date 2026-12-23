import React, { useEffect, useState } from 'react';
import { X, AlertCircle, AlertTriangle } from 'lucide-react';

export type ToastType = 'success' | 'error' | 'warning' | 'info' | 'loading';

export interface Toast {
  id: string;
  type: ToastType;
  title: string;
  message?: string;
  duration?: number; // 0 for persistent
  progress?: number; // 0-100 for progress toasts
  expired?: boolean; // no longer on the page, still in the notification list
}

interface ToastItemProps {
  toast: Toast;
  onDismiss: (id: string) => void;
  onExpire: (id: string) => void;
}

const ToastItem: React.FC<ToastItemProps> = ({ toast, onDismiss, onExpire }) => {
  const [isExiting, setIsExiting] = useState(false);

  useEffect(() => {
    if (!toast.duration) return;
    const fade = setTimeout(() => setIsExiting(true), toast.duration);
    const expire = setTimeout(() => onExpire(toast.id), toast.duration + 200);
    return () => { clearTimeout(fade); clearTimeout(expire); };
    // Not onExpire: the app passes a new function on every render, which would restart the time.
  }, [toast.id, toast.duration]);

  const failed = toast.type === 'error';
  const Icon = failed ? AlertCircle : AlertTriangle;

  return (
    <div className={`flex min-w-0 items-start gap-3 p-3 motion-safe:transition-opacity motion-safe:duration-200 sm:p-4 ${isExiting ? 'opacity-0' : ''}`}>
      <div className={`grid size-9 shrink-0 place-items-center rounded-full ring-1 ring-inset ${failed ? 'bg-red-400/10 text-red-300 ring-red-300/20' : 'bg-amber-400/10 text-amber-200 ring-amber-300/20'}`}>
        <Icon aria-hidden="true" className="size-5" />
      </div>
      <div className="min-w-0 flex-1 self-center [overflow-wrap:anywhere]">
        <h4 className="text-sm font-semibold text-white">{toast.title}</h4>
        {toast.message && <p className="mt-1 text-sm leading-snug text-[var(--pr-muted)]">{toast.message}</p>}
      </div>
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
    </div>
  );
};

interface ToastContainerProps {
  toasts: Toast[];
  onDismiss: (id: string) => void;
  onExpire: (id: string) => void;
}

/** Errors and warnings also show on the page for a while; everything stays in the notification list,
 * which announces them, so this has no live region of its own. */
export const ToastContainer: React.FC<ToastContainerProps> = ({ toasts, onDismiss, onExpire }) => {
  const shown = toasts.filter(toast => (toast.type === 'error' || toast.type === 'warning') && !toast.expired);
  if (!shown.length) return null;

  return (
    <div className="pr-popover fixed inset-x-3 top-[calc(var(--pr-head)+0.75rem)] z-[90] ml-auto max-h-[max(6.5rem,min(65dvh,calc(100dvh-var(--pr-head)-1.5rem-var(--generation-bar-safe-area))))] max-w-[26rem] divide-y divide-[var(--pr-line)] overflow-y-auto overscroll-contain sm:inset-x-5">
      {shown.map(toast => <ToastItem key={toast.id} toast={toast} onDismiss={onDismiss} onExpire={onExpire} />)}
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

  const expireToast = (id: string) => {
    setToasts((prev) => prev.map((t) => (t.id === id ? { ...t, expired: true } : t)));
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
    expireToast,
    dismissAll,
    updateToast,
    success,
    error,
    warning,
    info,
    loading,
  };
};
