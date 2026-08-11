import { Save } from 'lucide-react';
import type { ReactNode } from 'react';
import { Button } from './Button';

interface SaveBarProps {
  dirty: boolean;
  saving: boolean;
  onSave: () => void;
  disabled?: boolean;
  label?: string;
  /** Extra content left of the dirty indicator — sync badges, rollout %, counts. */
  status?: ReactNode;
}

/**
 * Sticks to the TOP of the scrolling `.content` region, so Save follows you down
 * a long editor. A name edited at the bottom of a long list shouldn't need a
 * scroll back up to keep it — that is how changes get forgotten.
 *
 * Requires `.content` to be the scroll container. If a page nests its own
 * `overflow-y: auto`, the bar will stick to that box instead.
 */
export function SaveBar({ dirty, saving, onSave, disabled = false, label = 'Unsaved changes', status }: SaveBarProps) {
  return (
    <div className={`save-sticky${dirty ? ' dirty' : ''}`}>
      <div className="row" style={{ gap: 10, minWidth: 0 }}>
        {status}
        {dirty && (
          <div className="row cfg-fade-in" style={{ gap: 8, minWidth: 0 }}>
            <span className="unsaved-dot" />
            <span className="sm t3">{label}</span>
          </div>
        )}
      </div>
      <Button onClick={onSave} loading={saving} disabled={disabled || (!dirty && !saving)}>
        <Save />
        Save
      </Button>
    </div>
  );
}
