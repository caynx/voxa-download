import { useEffect, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import { useI18n } from '../lib/i18n';

type ModalProps = {
  title?: string;
  subtitle?: string;
  icon?: ReactNode;
  onClose: () => void;
  children: ReactNode;
  size?: 'sm' | 'md' | 'lg';
  className?: string;
};

export function Modal({ title, subtitle, icon, onClose, children, size = 'md', className = '' }: ModalProps) {
  const { t } = useI18n();
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  return createPortal(
    <div className="modal-overlay" onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
      <div className={`modal-card modal-${size} ${className}`.trim()} role="dialog" aria-modal="true" aria-label={title ?? t('Pencere', 'Dialog')}>
        {(title || subtitle) && (
          <div className="modal-head">
            {icon && <div className="modal-head-icon">{icon}</div>}
            <div className="modal-head-text">
              {title && <h2>{title}</h2>}
              {subtitle && <p>{subtitle}</p>}
            </div>
            <button type="button" className="icon-btn modal-close" onClick={onClose} aria-label={t('Kapat', 'Close')} title={t('Kapat', 'Close')}>
              <X size={18} />
            </button>
          </div>
        )}
        <div className="modal-body">{children}</div>
      </div>
    </div>,
    document.body,
  );
}
