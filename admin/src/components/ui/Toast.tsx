import { useToastStore } from '../../stores/toast';

/**
 * Bottom-centre, not bottom-right. A toast is a response to something the user
 * just did, and the centre is where their attention already is.
 *
 * Click anywhere on a toast to dismiss it; they also self-clear after 5s in the
 * store. The store emits four types but only three read differently — success
 * and info are both the neutral inverted pill.
 */
const TYPE_CLASS: Record<string, string> = {
  error: 'err',
  warning: 'warn',
};

export function ToastContainer() {
  const toasts = useToastStore((s) => s.toasts);
  const removeToast = useToastStore((s) => s.removeToast);

  if (toasts.length === 0) return null;

  return (
    <div className="toast-host">
      {toasts.map((toast) => (
        <div
          key={toast.id}
          role="status"
          className={`toast ${TYPE_CLASS[toast.type] ?? ''}`.trim()}
          onClick={() => removeToast(toast.id)}
        >
          {toast.message}
        </div>
      ))}
    </div>
  );
}
