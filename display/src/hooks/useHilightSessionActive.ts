import { useEffect, useState } from 'react';
import { localEventManager } from '@/lib/localEvents';

/**
 * True while an administrator is remote-controlling this kiosk over HiLight.
 *
 * The agent broadcasts `hilight:session-start` / `hilight:session-end` on the
 * local event socket (ws://127.0.0.1:3402) around every session. Templates use
 * this to suppress behaviour that assumes an absent visitor — above all the
 * 30-second inactivity reset, which would otherwise remount the template back
 * to its home screen under the admin's hands, mid-diagnosis.
 *
 * Fails safe: if the local socket is unavailable this stays false, and the
 * template behaves exactly as it always has.
 */
export function useHilightSessionActive(): boolean {
  const [active, setActive] = useState(false);

  useEffect(() => {
    const onStart = () => setActive(true);
    const onEnd = () => setActive(false);

    localEventManager.on('hilight:session-start', onStart);
    localEventManager.on('hilight:session-end', onEnd);
    localEventManager.connect();

    return () => {
      localEventManager.off('hilight:session-start', onStart);
      localEventManager.off('hilight:session-end', onEnd);
    };
  }, []);

  return active;
}
