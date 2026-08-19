import { useState } from 'react';
import { ClipboardCopy, ClipboardPaste } from 'lucide-react';
import { Button } from '../ui/Button';
import { useToastStore } from '../../stores/toast';

interface Props {
  clipboardText: string | null;
  onPush: (text: string) => void;
  onPull: () => void;
  disabled: boolean;
}

/**
 * Clipboard transfer, deliberately manual.
 *
 * Automatic two-way sync would silently push whatever an admin happened to copy
 * — a password, a customer name — onto an unattended public kiosk. It also
 * cannot work: `navigator.clipboard.readText()` requires a user gesture. Two
 * explicit buttons it is.
 */
export function ClipboardPanel({ clipboardText, onPush, onPull, disabled }: Props) {
  const [text, setText] = useState('');
  const toast = useToastStore((s) => s.addToast);

  const sendLocalClipboard = async () => {
    try {
      const local = await navigator.clipboard.readText();
      if (!local) {
        toast('info', 'Your clipboard is empty');
        return;
      }
      onPush(local.slice(0, 100_000));
      toast('success', `Sent ${local.length} characters to the device`);
    } catch {
      toast('error', 'The browser blocked clipboard access — paste into the box instead');
    }
  };

  const copyRemoteClipboard = async () => {
    if (!clipboardText) return;
    try {
      await navigator.clipboard.writeText(clipboardText);
      toast('success', 'Copied the device clipboard');
    } catch {
      toast('error', 'The browser blocked clipboard access');
    }
  };

  return (
    <div className="card" style={{ display: 'grid', gap: 10 }}>
      <div style={{ fontWeight: 600, fontSize: 13 }}>Clipboard</div>

      <div className="row" style={{ gap: 8 }}>
        <Button variant="secondary" size="sm" onClick={sendLocalClipboard} disabled={disabled}>
          <ClipboardPaste size={13} /> Send mine
        </Button>
        <Button variant="secondary" size="sm" onClick={onPull} disabled={disabled}>
          <ClipboardCopy size={13} /> Fetch theirs
        </Button>
      </div>

      <textarea
        className="input"
        rows={3}
        placeholder="Or type text to send to the device…"
        value={text}
        onChange={(e) => setText(e.target.value)}
        // The canvas mirrors keystrokes to the kiosk; stop them escaping this box.
        onKeyDown={(e) => e.stopPropagation()}
        onKeyUp={(e) => e.stopPropagation()}
        disabled={disabled}
        style={{ resize: 'vertical' }}
      />
      <Button
        variant="secondary"
        size="sm"
        disabled={disabled || !text}
        onClick={() => {
          onPush(text.slice(0, 100_000));
          toast('success', 'Sent to the device clipboard');
        }}
      >
        Send text
      </Button>

      {clipboardText !== null && (
        <div style={{ display: 'grid', gap: 6 }}>
          <div style={{ fontSize: 12, color: 'var(--text-2)' }}>From the device</div>
          <textarea className="input" rows={3} readOnly value={clipboardText} style={{ resize: 'vertical' }} />
          <Button variant="secondary" size="sm" onClick={copyRemoteClipboard}>
            Copy to my clipboard
          </Button>
        </div>
      )}
    </div>
  );
}
