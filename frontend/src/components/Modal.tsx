import { useEffect, type ReactNode } from 'react';
import { X } from 'lucide-react';
import { cn } from '../utils/format';

interface ModalProps {
  open: boolean;
  title: string;
  onClose: () => void;
  size?: 'md' | 'lg';
  footer?: ReactNode;
  children: ReactNode;
}

export function Modal({ open, title, onClose, size = 'md', footer, children }: ModalProps) {
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [open, onClose]);

  if (!open) return null;

  return (
    <>
      <div className="overlay-backdrop" onClick={onClose} aria-hidden="true" />
      <div className="modal-wrap">
        <div
          className={cn('modal', size === 'lg' && 'modal--lg')}
          role="dialog"
          aria-modal="true"
          aria-label={title}
        >
          <div className="drawer__header">
            <h2 className="drawer__title">{title}</h2>
            <button
              type="button"
              className="btn btn--ghost btn--icon"
              onClick={onClose}
              aria-label="關閉視窗"
            >
              <X size={20} />
            </button>
          </div>
          <div className="drawer__body">{children}</div>
          {footer ? <div className="drawer__footer">{footer}</div> : null}
        </div>
      </div>
    </>
  );
}
