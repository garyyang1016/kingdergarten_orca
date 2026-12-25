import { createContext, useCallback, useContext, useState, type ReactNode } from 'react';
import { AlertTriangle, CheckCircle2, Info, X, XCircle } from 'lucide-react';
import { generateClientId } from '../utils/id';

export type ToastKind = 'success' | 'error' | 'warning' | 'info';

interface ToastItem {
  id: string;
  kind: ToastKind;
  title: string;
  description?: string;
}

interface ToastContextValue {
  push: (kind: ToastKind, title: string, description?: string) => void;
  success: (title: string, description?: string) => void;
  error: (title: string, description?: string) => void;
  warning: (title: string, description?: string) => void;
  info: (title: string, description?: string) => void;
}

const ToastContext = createContext<ToastContextValue | null>(null);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]);

  const remove = useCallback((id: string) => {
    setItems((prev) => prev.filter((item) => item.id !== id));
  }, []);

  const push = useCallback(
    (kind: ToastKind, title: string, description?: string) => {
      const id = generateClientId('toast');
      setItems((prev) => [...prev.slice(-3), { id, kind, title, description }]);
      window.setTimeout(() => remove(id), 4500);
    },
    [remove],
  );

  const iconFor = (kind: ToastKind) => {
    switch (kind) {
      case 'success':
        return <CheckCircle2 size={18} color="#3D8B68" />;
      case 'error':
        return <XCircle size={18} color="#C85E4B" />;
      case 'warning':
        return <AlertTriangle size={18} color="#D6902E" />;
      case 'info':
      default:
        return <Info size={18} color="#4A7FA5" />;
    }
  };

  return (
    <ToastContext.Provider
      value={{
        push,
        success: (t, d) => push('success', t, d),
        error: (t, d) => push('error', t, d),
        warning: (t, d) => push('warning', t, d),
        info: (t, d) => push('info', t, d),
      }}
    >
      {children}
      <div className="toast-container" role="status" aria-live="polite">
        {items.map((item) => (
          <div key={item.id} className={`toast toast--${item.kind}`}>
            <span style={{ flexShrink: 0, marginTop: 2 }}>{iconFor(item.kind)}</span>
            <div className="toast__body">
              <div style={{ fontWeight: 700 }}>{item.title}</div>
              {item.description ? (
                <div className="text-muted" style={{ fontSize: 12, marginTop: 2 }}>
                  {item.description}
                </div>
              ) : null}
            </div>
            <button
              type="button"
              onClick={() => remove(item.id)}
              aria-label="關閉提示"
              style={{ color: '#656F67', padding: 2 }}
            >
              <X size={16} />
            </button>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast(): ToastContextValue {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error('useToast must be used inside ToastProvider');
  return ctx;
}
