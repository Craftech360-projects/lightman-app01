import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import type { TransitionType } from '@/lib/types';

// ==========================================
// StageTransition — animates the swap from one auto-play item to the next.
// Used by app06-media-browser's stage and custom13-art-explorer's attract loop.
//
// Two fixed slots alternate. The slot holding the CURRENT item renders the live
// children, so props that change without changing the item — above all app06's
// attract→browse, which retunes video muting, looping and image panning — still
// reach the player. The outgoing slot re-renders the element it already held,
// with the same React key, so that component instance is preserved: a playing
// video dissolves out mid-frame instead of restarting for the fade.
//
// (core/TransitionLayer keeps a frozen snapshot in its front slot, which is why
// it isn't used here: those live props would go stale between item changes.)
// ==========================================

interface StageTransitionProps {
  /** Changes when a different item should be shown. */
  contentKey: string;
  transition: TransitionType;
  /** Length of the animation in ms. 0 (or 'none') swaps instantly. */
  durationMs: number;
  children: ReactNode;
}

const SLIDE = { 'slide-left': ['100%', '-100%'], 'slide-right': ['-100%', '100%'] } as const;

function layerStyle(
  isCurrent: boolean,
  transition: TransitionType,
  durationMs: number,
  running: boolean
): React.CSSProperties {
  const base: React.CSSProperties = {
    position: 'absolute', inset: 0, transform: 'translateZ(0)',
    zIndex: isCurrent ? 1 : 2,
    ...(isCurrent ? null : { pointerEvents: 'none' as const }),
  };

  const slide = SLIDE[transition as keyof typeof SLIDE];
  if (slide) {
    const [enterFrom, exitTo] = slide;
    const resting = isCurrent ? enterFrom : '0';
    const settled = isCurrent ? '0' : exitTo;
    return {
      ...base,
      transform: `translateX(${running ? settled : resting}) translateZ(0)`,
      transition: running ? `transform ${durationMs}ms ease-in-out` : 'none',
    };
  }

  // Cross-dissolve: the incoming item sits underneath at full opacity and the
  // outgoing one fades off the top of it, so the picture never dips to grey
  // mid-swap the way a symmetric fade does. 'dissolve' steps rather than ramps.
  if (isCurrent) return base;
  return {
    ...base,
    opacity: running ? 0 : 1,
    transition: running
      ? `opacity ${durationMs}ms ${transition === 'dissolve' ? 'steps(8)' : 'ease-in-out'}`
      : 'none',
  };
}

export function StageTransition(props: StageTransitionProps) {
  const { contentKey, transition, durationMs, children } = props;
  const animates = transition !== 'none' && durationMs > 0;

  const [slot, setSlot] = useState(0);
  const [outgoing, setOutgoing] = useState<ReactNode>(null);
  const [running, setRunning] = useState(false);

  const keyRef = useRef(contentKey);
  // The element last rendered for keyRef.current. Read by the effect below
  // BEFORE the trailing effect refreshes it, so it holds the outgoing item.
  const nodeRef = useRef<ReactNode>(children);

  useEffect(() => {
    if (keyRef.current === contentKey) return;
    const previous = nodeRef.current;
    keyRef.current = contentKey;

    setSlot((s) => 1 - s);
    if (!animates) { setOutgoing(null); return; }

    setOutgoing(previous);
    setRunning(false);

    // Two frames so the resting style commits before the animated one.
    let inner = 0;
    const outer = requestAnimationFrame(() => {
      inner = requestAnimationFrame(() => setRunning(true));
    });
    const done = setTimeout(() => {
      setOutgoing(null);
      setRunning(false);
    }, durationMs);

    return () => {
      cancelAnimationFrame(outer);
      if (inner) cancelAnimationFrame(inner);
      clearTimeout(done);
    };
    // Only an item change starts an animation; prop-only updates must not.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [contentKey]);

  // Declared after the effect above so that effect still sees the previous element.
  useEffect(() => { nodeRef.current = children; });

  return (
    <div style={{ position: 'relative', width: '100%', height: '100%', overflow: 'hidden' }}>
      {[0, 1].map((i) => {
        const isCurrent = i === slot;
        const node = isCurrent ? children : outgoing;
        if (!node) return null;
        return (
          <div key={i} style={layerStyle(isCurrent, transition, durationMs, running)}>
            {node}
          </div>
        );
      })}
    </div>
  );
}
