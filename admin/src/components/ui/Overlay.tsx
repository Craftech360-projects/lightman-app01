import { useEffect } from 'react';
import { X } from 'lucide-react';

/**
 * Escape-to-close, shared by Drawer and Modal.
 *
 * Note this is not a full WAI-ARIA dialog implementation: there is no focus
 * trap and no focus restoration on close. It is still strictly more than the
 * 20-odd hand-rolled `fixed inset-0` overlays it replaces, none of which
 * handled Escape or carried a dialog role at all.
 */
function useEscape(onClose: () => void): void {
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [onClose]);
}

interface OverlayProps {
  onClose: () => void;
  children: React.ReactNode;
  title?: React.ReactNode;
}

function Header({ title, onClose }: { title?: React.ReactNode; onClose: () => void }) {
  if (!title) return null;
  return (
    <div className="row" style={{ justifyContent: 'space-between', marginBottom: 16 }}>
      <h2>{title}</h2>
      <button
        onClick={onClose}
        aria-label="Close"
        style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-2)', display: 'flex', padding: 4 }}
      >
        <X />
      </button>
    </div>
  );
}

/** Right-hand slide-over. For a quick look at one thing without leaving the page. */
export function Drawer({ onClose, children, title }: OverlayProps) {
  useEscape(onClose);
  return (
    <>
      <div className="drawer-veil" onClick={onClose} />
      <div className="drawer" role="dialog" aria-modal="true">
        <Header title={title} onClose={onClose} />
        {children}
      </div>
    </>
  );
}

/** Centred dialog. The single modal implementation for the whole admin. */
export function Modal({ onClose, children, title }: OverlayProps) {
  useEscape(onClose);
  return (
    <>
      <div className="modal-veil" onClick={onClose} />
      <div className="modal" role="dialog" aria-modal="true">
        <Header title={title} onClose={onClose} />
        {children}
      </div>
    </>
  );
}
