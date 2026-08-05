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

// 'idle'    — no transition in flight; the current layer must sit fully opaque.
// 'armed'   — resting styles committed, one frame before the animation starts.
// 'running' — animating toward the settled styles.
type Phase = 'idle' | 'armed' | 'running';

function layerStyle(
  isCurrent: boolean,
  transition: TransitionType,
  durationMs: number,
  phase: Phase
): React.CSSProperties {
  const running = phase === 'running';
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

  // One dissolve: the outgoing item fades fully out, then the incoming one
  // fades up from nothing — the same out-then-in shape custom07-osc's
  // IdleSlideshow uses, so a dissolve looks identical across the templates.
  // It occupies two windows of durationMs, hence the delay on the enter ramp.
  //
  // 'fade' and 'dissolve' both land here and behave the same. The admin now
  // offers a single "Dissolve" option storing 'fade'; 'dissolve' stays mapped
  // for configs already saved with it. (The old split — an overlapping
  // cross-fade vs. a steps(8) variant that strobed — is gone.)
  if (isCurrent) {
    // With no transition in flight the layer MUST be plainly opaque: this is
    // the resting state the stage sits in between swaps, and anything that
    // leaves an animated opacity here blanks the artwork when the run ends.
    if (phase === 'idle') return base;
    return {
      ...base,
      opacity: running ? 1 : 0,
      // Waits out the outgoing fade before ramping in.
      transition: running ? `opacity ${durationMs}ms ease-in ${durationMs}ms` : 'none',
    };
  }
  return {
    ...base,
    opacity: running ? 0 : 1,
    transition: running ? `opacity ${durationMs}ms ease-out` : 'none',
  };
}

export function StageTransition(props: StageTransitionProps) {
  const { contentKey, transition, durationMs, children } = props;
  const animates = transition !== 'none' && durationMs > 0;

  const [slot, setSlot] = useState(0);
  const [outgoing, setOutgoing] = useState<ReactNode>(null);
  const [phase, setPhase] = useState<Phase>('idle');

  const keyRef = useRef(contentKey);
  // The element last rendered for keyRef.current. Read by the effect below
  // BEFORE the trailing effect refreshes it, so it holds the outgoing item.
  const nodeRef = useRef<ReactNode>(children);

  useEffect(() => {
    if (keyRef.current === contentKey) return;
    const previous = nodeRef.current;
    keyRef.current = contentKey;

    setSlot((s) => 1 - s);
    // Reset to 'idle' too, so a swap that doesn't animate can never strand the
    // current layer in a transitional (transparent) style.
    if (!animates) { setOutgoing(null); setPhase('idle'); return; }

    setOutgoing(previous);
    setPhase('armed');

    // Two frames so the resting style commits before the animated one.
    let inner = 0;
    const outer = requestAnimationFrame(() => {
      inner = requestAnimationFrame(() => setPhase('running'));
    });
    // The dissolve runs out-then-in, so it occupies two transition windows;
    // a slide is a single move. Returning to 'idle' hands the current layer
    // back its plain opaque style, so this must not fire before the incoming
    // fade has finished — hence the generous guard on top of the full run.
    const isSlide = transition in SLIDE;
    const total = isSlide ? durationMs : durationMs * 2;
    const done = setTimeout(() => {
      setOutgoing(null);
      setPhase('idle');
    }, total + 120);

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
          <div key={i} style={layerStyle(isCurrent, transition, durationMs, phase)}>
            {node}
          </div>
        );
      })}
    </div>
  );
}
