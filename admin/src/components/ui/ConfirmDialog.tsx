import { Button } from './Button';
import { Modal } from './Overlay';

interface ConfirmDialogProps {
  open: boolean;
  title: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  variant?: 'primary' | 'danger';
  loading?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

export function ConfirmDialog({
  open,
  title,
  message,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  variant = 'primary',
  loading = false,
  onConfirm,
  onCancel,
}: ConfirmDialogProps) {
  if (!open) return null;

  return (
    // A confirm that is mid-flight must not be dismissable by veil or Escape,
    // or the user loses sight of an action that is still running.
    <Modal onClose={loading ? () => {} : onCancel} title={title}>
      <div className="sm t3" style={{ lineHeight: 1.6 }}>{message}</div>
      <div className="row" style={{ justifyContent: 'flex-end', gap: 8, marginTop: 20 }}>
        <Button variant="secondary" onClick={onCancel} disabled={loading}>
          {cancelLabel}
        </Button>
        <Button variant={variant === 'danger' ? 'danger' : 'primary'} onClick={onConfirm} loading={loading}>
          {confirmLabel}
        </Button>
      </div>
    </Modal>
  );
}
