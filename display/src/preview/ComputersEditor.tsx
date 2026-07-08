import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import computersSvg from '@/templates/custom/custom11-computers/svg/computers.svg';
import { HOTSPOTS, SVG_VIEWBOX } from '@/templates/custom/custom11-computers/data/hotspots';
import type { HotspotDef } from '@/templates/custom/custom11-computers/data/hotspots';
import { COMPUTERS } from '@/templates/custom/custom11-computers/data/computers';

// ==========================================
// ComputersEditor — TEMPORARY editing tool (LOCAL ONLY)
//
// Open at: http://localhost:3403/display/preview?preview=computers-editor
//
// The custom11-computers banner has 39 computers and 38 tappable rectangles
// ("boxes") baked into data/hotspots.ts, mapped to computers via each
// computer's `defaultMarker` in data/computers.ts. That mapping is wrong. This
// tool renders the artwork and lets you drag/resize each rectangle onto the
// correct illustration, move each "+" marker, and assign the correct computer,
// then Export the corrected `hotspots.ts` array + a computer->marker map.
//
// Numbering note: a box's number is its position in the list; it NEVER changes
// when you drag a box (only add/delete shifts numbers), and it IS the marker
// index it exports as. Names are read reliably from the right-hand list — the
// dense vertical clusters on the artwork make on-canvas labels overlap, so the
// list (not the floating labels) is the source of truth.
//
// State autosaves to localStorage. Temporary harness — safe to delete (with its
// branch in App.tsx) once baked.
// ==========================================

const VB = SVG_VIEWBOX; // { width: 1712, height: 321 }
const STORAGE_KEY = 'custom11-editor-v1';
const MIN_SIZE = 4; // min box w/h in SVG units
const DEFAULT_COLOR = '#C3CCE8';

interface EditorBox {
  id: string; // stable local id (survives reorder/add/delete)
  x: number;
  y: number;
  w: number;
  h: number;
  cx: number; // "+" marker centre
  cy: number;
  color: string;
  above?: [number, number, number];
}

type Assignment = Record<string, string>; // boxId -> computerId (one computer may be on many boxes)

interface EditorState {
  boxes: EditorBox[];
  assignment: Assignment;
}

function round(n: number, d: number): number {
  const f = Math.pow(10, d);
  return Math.round(n * f) / f;
}

function newId(): string {
  return 'b' + Math.random().toString(36).slice(2, 9);
}

const compName = (id: string | undefined) => (id ? COMPUTERS.find((c) => c.id === id)?.name ?? id : '');

// Seed the editor from the live template data.
function seedState(): EditorState {
  const boxes: EditorBox[] = HOTSPOTS.map((hs: HotspotDef) => ({
    id: `h${hs.index}`,
    x: hs.box ? hs.box[0] : hs.cx - 15,
    y: hs.box ? hs.box[1] : hs.cy - 15,
    w: hs.box ? hs.box[2] : 30,
    h: hs.box ? hs.box[3] : 30,
    cx: hs.cx,
    cy: hs.cy,
    color: hs.color || DEFAULT_COLOR,
    above: hs.above,
  }));
  const assignment: Assignment = {};
  for (const c of COMPUTERS) {
    const markers = Array.isArray(c.defaultMarker) ? c.defaultMarker : [c.defaultMarker];
    for (const mk of markers) {
      if (mk < 0) continue;
      const box = boxes.find((b) => b.id === `h${mk}`);
      if (box) assignment[box.id] = c.id;
    }
  }
  return { boxes, assignment };
}

function readInitial(): EditorState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as EditorState;
      if (parsed && Array.isArray(parsed.boxes) && parsed.assignment) return parsed;
    }
  } catch {
    /* ignore */
  }
  return seedState();
}

type DragMode = 'move' | 'marker' | `resize-${'n' | 's' | 'e' | 'w' | 'ne' | 'nw' | 'se' | 'sw'}`;

interface DragState {
  mode: DragMode;
  boxId: string;
  startClientX: number;
  startClientY: number;
  start: EditorBox;
  moved: boolean;
}

const HANDLES: { dir: string; cursor: string; sx: number; sy: number }[] = [
  { dir: 'nw', cursor: 'nwse-resize', sx: 0, sy: 0 },
  { dir: 'n', cursor: 'ns-resize', sx: 0.5, sy: 0 },
  { dir: 'ne', cursor: 'nesw-resize', sx: 1, sy: 0 },
  { dir: 'e', cursor: 'ew-resize', sx: 1, sy: 0.5 },
  { dir: 'se', cursor: 'nwse-resize', sx: 1, sy: 1 },
  { dir: 's', cursor: 'ns-resize', sx: 0.5, sy: 1 },
  { dir: 'sw', cursor: 'nesw-resize', sx: 0, sy: 1 },
  { dir: 'w', cursor: 'ew-resize', sx: 0, sy: 0.5 },
];

export function ComputersEditor() {
  const initial = useRef<EditorState>(readInitial());
  const [boxes, setBoxes] = useState<EditorBox[]>(initial.current.boxes);
  const [assignment, setAssignment] = useState<Assignment>(initial.current.assignment);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const [view, setView] = useState<'all' | 'selected'>('all');
  const [showNames, setShowNames] = useState(false);
  const [scale, setScale] = useState(0); // px per SVG unit
  const [query, setQuery] = useState('');
  const [showExport, setShowExport] = useState(false);
  const [copied, setCopied] = useState('');
  const [drawMode, setDrawMode] = useState(false);
  const [drawRect, setDrawRect] = useState<{ x: number; y: number; w: number; h: number } | null>(null);

  const scrollRef = useRef<HTMLDivElement>(null);
  const bannerRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<DragState | null>(null);
  const restoreRef = useRef<HTMLInputElement>(null);
  const drawStartRef = useRef<{ x: number; y: number } | null>(null);
  const drawRectRef = useRef<{ x: number; y: number; w: number; h: number } | null>(null);
  const [savedFlash, setSavedFlash] = useState(false);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({ boxes, assignment }));
      setSavedFlash(true);
      const t = setTimeout(() => setSavedFlash(false), 700);
      return () => clearTimeout(t);
    } catch {
      /* ignore */
    }
  }, [boxes, assignment]);

  // ---- backup / restore to a file (origin-independent, survives Reset) ----
  const backup = useCallback(() => {
    const blob = new Blob([JSON.stringify({ boxes, assignment }, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'computers-editor-backup.json';
    a.click();
    URL.revokeObjectURL(url);
  }, [boxes, assignment]);

  const restore = useCallback((file: File) => {
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result)) as EditorState;
        if (parsed && Array.isArray(parsed.boxes) && parsed.assignment) {
          setBoxes(parsed.boxes);
          setAssignment(parsed.assignment);
          setSelectedId(null);
          setView('all');
        } else {
          window.alert('That file is not a valid editor backup.');
        }
      } catch {
        window.alert('Could not read that file.');
      }
    };
    reader.readAsText(file);
  }, []);

  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    if (scale === 0) setScale(el.clientWidth / VB.width);
  }, [scale]);

  const fit = useCallback(() => {
    const el = scrollRef.current;
    if (el) setScale(el.clientWidth / VB.width);
  }, []);

  const selected = boxes.find((b) => b.id === selectedId) || null;

  // Box number = position in the (stable) array. Does NOT change when a box is
  // dragged — only add(append)/delete(shift) changes numbers. This IS the
  // marker index the box exports as, so there's a single, consistent numbering.
  const boxIndex = useMemo(() => {
    const m = new Map<string, number>();
    boxes.forEach((b, i) => m.set(b.id, i));
    return m;
  }, [boxes]);

  // computerId -> how many boxes it's on (for duplicate detection)
  const countByComp = useMemo(() => {
    const m = new Map<string, number>();
    for (const id of Object.values(assignment)) m.set(id, (m.get(id) || 0) + 1);
    return m;
  }, [assignment]);

  const patchBox = useCallback((id: string, patch: Partial<EditorBox>) => {
    setBoxes((prev) => prev.map((b) => (b.id === id ? { ...b, ...patch } : b)));
  }, []);

  const scrollToBox = useCallback(
    (b: EditorBox) => {
      const el = scrollRef.current;
      if (el && scale > 0) el.scrollTo({ left: Math.max(0, b.cx * scale - el.clientWidth / 2), behavior: 'smooth' });
    },
    [scale],
  );

  const selectBox = useCallback(
    (id: string, scroll = false) => {
      setSelectedId(id);
      setView('selected');
      if (scroll) {
        const b = boxes.find((x) => x.id === id);
        if (b) scrollToBox(b);
      }
    },
    [boxes, scrollToBox],
  );

  // Client px -> SVG-viewBox coords, relative to the banner (accounts for scroll).
  const toSvg = useCallback(
    (clientX: number, clientY: number) => {
      const r = bannerRef.current?.getBoundingClientRect();
      if (!r || scale <= 0) return null;
      return { x: (clientX - r.left) / scale, y: (clientY - r.top) / scale };
    },
    [scale],
  );

  // Pointer-down on empty canvas: start drawing a new box (draw mode) or deselect.
  const onCanvasPointerDown = useCallback(
    (e: React.PointerEvent) => {
      if (drawMode) {
        const p = toSvg(e.clientX, e.clientY);
        if (p) {
          drawStartRef.current = p;
          drawRectRef.current = { x: p.x, y: p.y, w: 0, h: 0 };
          setDrawRect({ x: p.x, y: p.y, w: 0, h: 0 });
        }
        return;
      }
      setSelectedId(null);
      setView('all');
    },
    [drawMode, toSvg],
  );

  // Draw-to-create: drag on the artwork to make a rectangle where you want it.
  useEffect(() => {
    const move = (e: PointerEvent) => {
      if (!drawStartRef.current) return;
      const p = toSvg(e.clientX, e.clientY);
      if (!p) return;
      const s = drawStartRef.current;
      const rect = { x: Math.min(s.x, p.x), y: Math.min(s.y, p.y), w: Math.abs(p.x - s.x), h: Math.abs(p.y - s.y) };
      drawRectRef.current = rect;
      setDrawRect(rect);
    };
    const up = () => {
      if (drawStartRef.current && drawRectRef.current) {
        const r = drawRectRef.current;
        if (r.w >= MIN_SIZE && r.h >= MIN_SIZE) {
          const nb: EditorBox = {
            id: newId(),
            x: r.x,
            y: r.y,
            w: r.w,
            h: r.h,
            cx: r.x + r.w / 2,
            cy: r.y + r.h / 2,
            color: DEFAULT_COLOR,
          };
          setBoxes((prev) => [...prev, nb]);
          selectBox(nb.id);
        }
      }
      drawStartRef.current = null;
      drawRectRef.current = null;
      setDrawRect(null);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    return () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
    };
  }, [toSvg, selectBox]);

  // ---- drag / resize / marker-move ----
  const beginDrag = useCallback(
    (e: React.PointerEvent, boxId: string, mode: DragMode) => {
      e.stopPropagation();
      const box = boxes.find((b) => b.id === boxId);
      if (!box) return;
      setSelectedId(boxId);
      setView('selected');
      dragRef.current = { mode, boxId, startClientX: e.clientX, startClientY: e.clientY, start: { ...box }, moved: false };
    },
    [boxes],
  );

  useEffect(() => {
    if (scale === 0) return;
    const onMove = (e: PointerEvent) => {
      const d = dragRef.current;
      if (!d) return;
      const dx = (e.clientX - d.startClientX) / scale;
      const dy = (e.clientY - d.startClientY) / scale;
      if (Math.abs(dx) > 0.2 || Math.abs(dy) > 0.2) d.moved = true;
      const s = d.start;

      if (d.mode === 'move') {
        patchBox(d.boxId, { x: s.x + dx, y: s.y + dy, cx: s.cx + dx, cy: s.cy + dy });
        return;
      }
      if (d.mode === 'marker') {
        patchBox(d.boxId, { cx: s.cx + dx, cy: s.cy + dy });
        return;
      }
      const dir = d.mode.slice('resize-'.length);
      let { x, y, w, h } = s;
      if (dir.includes('e')) w = s.w + dx;
      if (dir.includes('s')) h = s.h + dy;
      if (dir.includes('w')) {
        x = s.x + dx;
        w = s.w - dx;
      }
      if (dir.includes('n')) {
        y = s.y + dy;
        h = s.h - dy;
      }
      if (w < MIN_SIZE) {
        if (dir.includes('w')) x = s.x + (s.w - MIN_SIZE);
        w = MIN_SIZE;
      }
      if (h < MIN_SIZE) {
        if (dir.includes('n')) y = s.y + (s.h - MIN_SIZE);
        h = MIN_SIZE;
      }
      patchBox(d.boxId, { x, y, w, h });
    };
    const onUp = () => {
      dragRef.current = null;
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
  }, [scale, patchBox]);

  // ---- assignment ----
  // A computer may sit on several boxes (same machine shown in two places), so
  // we only set THIS box's computer and leave every other box untouched.
  const assignComputer = useCallback((boxId: string, compId: string) => {
    setAssignment((prev) => ({ ...prev, [boxId]: compId }));
  }, []);

  const unassignBox = useCallback((boxId: string) => {
    setAssignment((prev) => {
      const next = { ...prev };
      delete next[boxId];
      return next;
    });
  }, []);

  // ---- add / delete ----
  const addBox = useCallback(() => {
    const el = scrollRef.current;
    const centerPx = el ? el.scrollLeft + el.clientWidth / 2 : 0;
    const sx = scale > 0 ? centerPx / scale : VB.width / 2;
    const nb: EditorBox = {
      id: newId(),
      x: sx - 20,
      y: VB.height / 2 - 20,
      w: 40,
      h: 40,
      cx: sx,
      cy: VB.height / 2,
      color: DEFAULT_COLOR,
    };
    setBoxes((prev) => [...prev, nb]);
    selectBox(nb.id);
  }, [scale, selectBox]);

  const deleteBox = useCallback((boxId: string) => {
    setBoxes((prev) => prev.filter((b) => b.id !== boxId));
    setAssignment((prev) => {
      const next = { ...prev };
      delete next[boxId];
      return next;
    });
    setSelectedId((cur) => (cur === boxId ? null : cur));
    setView('all');
  }, []);

  const resetAll = useCallback(() => {
    if (!window.confirm('Discard ALL edits and reload from the current template data?')) return;
    try {
      localStorage.removeItem(STORAGE_KEY);
    } catch {
      /* ignore */
    }
    const seed = seedState();
    setBoxes(seed.boxes);
    setAssignment(seed.assignment);
    setSelectedId(null);
    setView('all');
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (e.key === 'Escape') {
        setSelectedId(null);
        setView('all');
      }
      if ((e.key === 'Delete' || e.key === 'Backspace') && selectedId) {
        e.preventDefault();
        deleteBox(selectedId);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [selectedId, deleteBox]);

  // ---- export text (boxes in array order == marker index) ----
  const exportTexts = useMemo(() => {
    const lines = boxes.map((b, i) => {
      const parts = [
        `index: ${i}`,
        `cx: ${round(b.cx, 2)}`,
        `cy: ${round(b.cy, 2)}`,
        `color: '${b.color}'`,
        `box: [${round(b.x, 1)}, ${round(b.y, 1)}, ${round(b.w, 1)}, ${round(b.h, 1)}]`,
      ];
      if (b.above) parts.push(`above: [${b.above.map((n) => round(n, 1)).join(', ')}]`);
      return `  { ${parts.join(', ')} },`;
    });
    const hotspots = `export const HOTSPOTS: HotspotDef[] = [\n${lines.join('\n')}\n];`;

    // computer -> marker index(es). A computer on several boxes exports as an
    // array (e.g. [10, 25]); on one box as a number; on none as -1.
    const markerLines = COMPUTERS.map((c) => {
      const idxs: number[] = [];
      for (const [boxId, compId] of Object.entries(assignment)) {
        if (compId === c.id) {
          const i = boxIndex.get(boxId);
          if (i !== undefined) idxs.push(i);
        }
      }
      idxs.sort((a, b) => a - b);
      const val = idxs.length === 0 ? '-1' : idxs.length === 1 ? String(idxs[0]) : `[${idxs.join(', ')}]`;
      return `  "${c.id}": ${val}`;
    });
    const markers = `{\n${markerLines.join(',\n')}\n}`;
    return { hotspots, markers };
  }, [boxes, assignment, boxIndex]);

  const copy = useCallback((text: string, which: string) => {
    navigator.clipboard?.writeText(text).then(
      () => {
        setCopied(which);
        setTimeout(() => setCopied(''), 1500);
      },
      () => {},
    );
  }, []);

  // ---- derived report ----
  const assignedCount = Object.keys(assignment).length;
  const unassignedComputers = COMPUTERS.filter((c) => !countByComp.has(c.id));
  const duplicateComputers = COMPUTERS.filter((c) => (countByComp.get(c.id) || 0) > 1);
  const emptyBoxes = boxes.filter((b) => !assignment[b.id]);

  const q = query.trim().toLowerCase();
  const filteredComputers = COMPUTERS.filter(
    (c) => !q || c.name.toLowerCase().includes(q) || c.id.toLowerCase().includes(q),
  );

  const bannerW = VB.width * scale;
  const bannerH = VB.height * scale;

  return (
    <div style={S.root}>
      {/* Toolbar */}
      <div style={S.toolbar}>
        <strong style={{ fontSize: 14 }}>Computers Editor</strong>
        <span style={S.dim}>
          {boxes.length} boxes · {assignedCount} assigned · {unassignedComputers.length} unassigned
        </span>
        <div style={{ flex: 1 }} />
        <button style={showNames ? S.btnOn : S.btn} onClick={() => setShowNames((v) => !v)} title="Toggle all name labels on the artwork">
          Names {showNames ? 'on' : 'off'}
        </button>
        <button style={S.btn} onClick={() => setScale((s) => Math.max(0.2, s / 1.25))}>
          −
        </button>
        <button style={S.btn} onClick={() => setScale((s) => Math.min(6, s * 1.25))}>
          +
        </button>
        <button style={S.btn} onClick={fit}>
          Fit
        </button>
        <span style={{ ...S.dim, minWidth: 42, textAlign: 'center' }}>{scale ? scale.toFixed(2) + '×' : ''}</span>
        <button style={drawMode ? S.btnOn : S.btn} onClick={() => setDrawMode((v) => !v)} title="Draw a new rectangle by dragging on the artwork">
          ✏ Draw
        </button>
        <button style={S.btn} onClick={addBox} title="Add a rectangle at the center of the view (position it afterwards)">
          + Add
        </button>
        <button style={S.btn} onClick={backup} title="Download the full editor state as a JSON file (survives refresh, Reset, and different URLs)">
          Backup ⤓
        </button>
        <button style={S.btn} onClick={() => restoreRef.current?.click()} title="Load a previously downloaded backup file">
          Restore ⤴
        </button>
        <button style={S.btn} onClick={resetAll}>
          Reset
        </button>
        <button style={S.btnPrimary} onClick={() => setShowExport(true)}>
          Export
        </button>
        <span style={{ ...S.dim, minWidth: 78, color: savedFlash ? '#22c55e' : '#475569' }}>
          {savedFlash ? 'Saved ✓' : 'Autosaved'}
        </span>
        <input
          ref={restoreRef}
          type="file"
          accept="application/json,.json"
          style={{ display: 'none' }}
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) restore(f);
            e.target.value = '';
          }}
        />
      </div>

      {drawMode && (
        <div style={S.drawBar}>✏ Draw mode — drag on the artwork to create a rectangle. Click “✏ Draw” again to exit.</div>
      )}

      <div style={S.body}>
        {/* Canvas */}
        <div
          ref={scrollRef}
          style={{ ...S.canvasScroll, cursor: drawMode ? 'crosshair' : undefined }}
          onPointerDown={onCanvasPointerDown}
        >
          {scale > 0 && (
            <div ref={bannerRef} style={{ position: 'relative', width: bannerW, height: bannerH, flex: 'none' }}>
              <img
                src={computersSvg}
                alt="computers"
                draggable={false}
                style={{ width: bannerW, height: bannerH, display: 'block', userSelect: 'none', pointerEvents: 'none' }}
              />
              {boxes.map((b) => {
                const compId = assignment[b.id];
                const isSel = b.id === selectedId;
                const isHover = b.id === hoveredId;
                const idx = boxIndex.get(b.id) ?? 0;
                const multi = compId ? (countByComp.get(compId) || 0) > 1 : false;
                const stroke = isSel ? '#38bdf8' : !compId ? '#ef4444' : multi ? '#a78bfa' : '#22c55e';
                const showLabel = isSel || isHover || showNames;
                return (
                  <div
                    key={b.id}
                    onPointerDown={(e) => beginDrag(e, b.id, 'move')}
                    onPointerEnter={() => setHoveredId(b.id)}
                    onPointerLeave={() => setHoveredId((cur) => (cur === b.id ? null : cur))}
                    style={{
                      position: 'absolute',
                      left: b.x * scale,
                      top: b.y * scale,
                      width: b.w * scale,
                      height: b.h * scale,
                      border: `2px solid ${stroke}`,
                      background: isSel ? 'rgba(56,189,248,0.18)' : compId ? 'rgba(34,197,94,0.10)' : 'rgba(239,68,68,0.16)',
                      boxSizing: 'border-box',
                      cursor: 'move',
                      zIndex: isSel ? 40 : isHover ? 30 : 5,
                    }}
                  >
                    {/* stable number badge (always visible) */}
                    <div style={{ ...S.numBadge, background: stroke }}>{idx}</div>
                    {/* name label — only when relevant, to avoid cluster overlap */}
                    {showLabel && compId && <div style={{ ...S.nameLabel, zIndex: isSel ? 45 : 35 }}>{compName(compId)}</div>}
                    {/* resize handles (selected only) */}
                    {isSel &&
                      HANDLES.map((hd) => (
                        <div
                          key={hd.dir}
                          onPointerDown={(e) => beginDrag(e, b.id, `resize-${hd.dir}` as DragMode)}
                          style={{
                            position: 'absolute',
                            left: `calc(${hd.sx * 100}% - 5px)`,
                            top: `calc(${hd.sy * 100}% - 5px)`,
                            width: 10,
                            height: 10,
                            background: '#38bdf8',
                            border: '1px solid #fff',
                            borderRadius: 2,
                            cursor: hd.cursor,
                            zIndex: 50,
                          }}
                        />
                      ))}
                    {/* marker "+" dot */}
                    <div
                      onPointerDown={(e) => beginDrag(e, b.id, 'marker')}
                      title="Move the + marker (bubble tail target)"
                      style={{
                        position: 'absolute',
                        left: (b.cx - b.x) * scale - 6,
                        top: (b.cy - b.y) * scale - 6,
                        width: 12,
                        height: 12,
                        borderRadius: '50%',
                        background: '#f59e0b',
                        border: '2px solid #fff',
                        boxShadow: '0 0 0 1px rgba(0,0,0,0.4)',
                        cursor: 'crosshair',
                        zIndex: 55,
                      }}
                    />
                  </div>
                );
              })}
              {/* live preview while drawing a new rectangle */}
              {drawRect && (
                <div
                  style={{
                    position: 'absolute',
                    left: drawRect.x * scale,
                    top: drawRect.y * scale,
                    width: drawRect.w * scale,
                    height: drawRect.h * scale,
                    border: '2px dashed #38bdf8',
                    background: 'rgba(56,189,248,0.15)',
                    pointerEvents: 'none',
                    zIndex: 60,
                  }}
                />
              )}
            </div>
          )}
        </div>

        {/* Right panel */}
        <div style={S.panel}>
          {/* tabs */}
          <div style={S.tabs}>
            <button style={view === 'all' ? S.tabOn : S.tab} onClick={() => setView('all')}>
              All boxes
            </button>
            <button
              style={view === 'selected' ? S.tabOn : S.tab}
              onClick={() => selectedId && setView('selected')}
              disabled={!selectedId}
            >
              Selected {selected ? `(#${boxIndex.get(selected.id)})` : ''}
            </button>
          </div>

          {view === 'all' ? (
            <div style={{ paddingTop: 10 }}>
              {/* issues */}
              {(unassignedComputers.length > 0 || emptyBoxes.length > 0 || duplicateComputers.length > 0) && (
                <div style={S.issues}>
                  {duplicateComputers.length > 0 && (
                    <div style={{ marginBottom: 6 }}>
                      <b style={{ color: '#a78bfa' }}>{duplicateComputers.length} computer(s) on multiple boxes (OK):</b>{' '}
                      {duplicateComputers.map((c) => `${c.name} ×${countByComp.get(c.id)}`).join(', ')}
                    </div>
                  )}
                  {emptyBoxes.length > 0 && (
                    <div style={{ marginBottom: 6 }}>
                      <b style={{ color: '#f87171' }}>{emptyBoxes.length} empty box(es) — open nothing:</b>{' '}
                      {emptyBoxes.map((b) => `#${boxIndex.get(b.id)}`).join(', ')}
                    </div>
                  )}
                  {unassignedComputers.length > 0 && (
                    <div>
                      <b style={{ color: '#fbbf24' }}>{unassignedComputers.length} computer(s) with no box:</b>{' '}
                      {unassignedComputers.map((c) => c.name).join(', ')}
                    </div>
                  )}
                </div>
              )}

              <div style={S.label}>All boxes → assigned computer</div>
              <div style={S.dimHint}>Click a row to select &amp; jump to that rectangle. Number = marker index.</div>
              <div style={S.boxList}>
                {boxes.map((b) => {
                  const idx = boxIndex.get(b.id) ?? 0;
                  const compId = assignment[b.id];
                  const cnt = compId ? countByComp.get(compId) || 0 : 0;
                  const multi = cnt > 1;
                  return (
                    <button
                      key={b.id}
                      onClick={() => selectBox(b.id, true)}
                      onPointerEnter={() => setHoveredId(b.id)}
                      onPointerLeave={() => setHoveredId((cur) => (cur === b.id ? null : cur))}
                      style={{ ...S.boxRow, background: b.id === selectedId ? 'rgba(56,189,248,0.18)' : 'transparent' }}
                    >
                      <span style={{ ...S.rowNum, background: multi ? '#a78bfa' : compId ? '#22c55e' : '#ef4444' }}>{idx}</span>
                      <span style={{ flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', color: compId ? '#e5e7eb' : '#f87171' }}>
                        {compId ? compName(compId) : '— empty —'}
                      </span>
                      {multi && <span style={{ color: '#a78bfa', fontSize: 11 }} title="This computer is on several boxes">×{cnt}</span>}
                    </button>
                  );
                })}
              </div>
            </div>
          ) : selected ? (
            <div style={{ paddingTop: 10 }}>
              <div style={S.selHead}>
                <span style={{ ...S.rowNum, background: '#38bdf8' }}>{boxIndex.get(selected.id)}</span>
                <span style={{ flex: 1 }}>Box #{boxIndex.get(selected.id)} (marker index)</span>
                <button style={S.miniBtnDanger} onClick={() => deleteBox(selected.id)}>
                  Delete
                </button>
              </div>

              <div style={{ margin: '10px 0' }}>
                <div style={S.label}>Assigned computer</div>
                {assignment[selected.id] ? (
                  <div style={S.assignedRow}>
                    <span style={{ flex: 1 }}>{compName(assignment[selected.id])}</span>
                    <button style={S.miniBtn} onClick={() => unassignBox(selected.id)}>
                      Unassign
                    </button>
                  </div>
                ) : (
                  <div style={{ ...S.dim, padding: '4px 0' }}>None — pick one below.</div>
                )}
              </div>

              <div style={S.label}>Geometry (SVG units)</div>
              <div style={S.grid}>
                {(['x', 'y', 'w', 'h', 'cx', 'cy'] as const).map((k) => (
                  <label key={k} style={S.field}>
                    <span style={S.fieldName}>{k}</span>
                    <input
                      type="number"
                      step={0.5}
                      value={round(selected[k], 2)}
                      onChange={(e) => patchBox(selected.id, { [k]: parseFloat(e.target.value) || 0 } as Partial<EditorBox>)}
                      style={S.input}
                    />
                  </label>
                ))}
              </div>

              <div style={{ ...S.label, marginTop: 12 }}>Pick a computer</div>
              <input
                type="text"
                placeholder="Search name or id…"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                style={{ ...S.input, width: '100%', marginBottom: 6 }}
              />
              <div style={S.list}>
                {filteredComputers.map((c) => {
                  const cnt = countByComp.get(c.id) || 0;
                  const here = assignment[selected.id] === c.id;
                  const others = cnt - (here ? 1 : 0);
                  return (
                    <button
                      key={c.id}
                      onClick={() => assignComputer(selected.id, c.id)}
                      style={{ ...S.listRow, background: here ? 'rgba(34,197,94,0.25)' : 'transparent' }}
                      title={c.name}
                    >
                      <span style={{ ...S.dim, width: 32, flex: 'none', fontFamily: 'ui-monospace, monospace' }}>{c.id}</span>
                      {/* full name, wrapped — near-duplicate names differ only in the suffix */}
                      <span style={{ flex: 1, whiteSpace: 'normal', lineHeight: 1.3, wordBreak: 'break-word' }}>{c.name}</span>
                      {here && <span style={{ color: '#22c55e', flex: 'none' }}>✓</span>}
                      {others > 0 && (
                        <span style={{ color: '#a78bfa', fontSize: 10, flex: 'none' }} title="Also on other boxes">
                          on {others} other{others > 1 ? 's' : ''}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          ) : (
            <div style={{ ...S.dim, padding: 12 }}>Select a box.</div>
          )}
        </div>
      </div>

      {/* Export modal */}
      {showExport && (
        <div style={S.modalWrap} onClick={() => setShowExport(false)}>
          <div style={S.modal} onClick={(e) => e.stopPropagation()}>
            <div style={S.modalHead}>
              <strong>Export</strong>
              <span style={S.dim}>
                {boxes.length} boxes · {assignedCount} assigned
              </span>
              <div style={{ flex: 1 }} />
              <button style={S.btn} onClick={() => setShowExport(false)}>
                Close
              </button>
            </div>

            {(unassignedComputers.length > 0 || duplicateComputers.length > 0) && (
              <div style={S.warn}>
                {duplicateComputers.length > 0 && <div>On multiple boxes (exports as an array): {duplicateComputers.map((c) => c.id).join(', ')}</div>}
                {unassignedComputers.length > 0 && <div>Not on any box (defaultMarker = -1): {unassignedComputers.map((c) => c.id).join(', ')}</div>}
              </div>
            )}

            <div style={S.exportBlock}>
              <div style={S.exportHead}>
                <span>
                  1. <code>data/hotspots.ts</code> → replace the <code>HOTSPOTS</code> array
                </span>
                <button style={S.miniBtn} onClick={() => copy(exportTexts.hotspots, 'hotspots')}>
                  {copied === 'hotspots' ? 'Copied!' : 'Copy'}
                </button>
              </div>
              <textarea readOnly value={exportTexts.hotspots} style={S.textarea} />
            </div>

            <div style={S.exportBlock}>
              <div style={S.exportHead}>
                <span>
                  2. computer → marker map — apply as <code>defaultMarker</code> (a computer on several boxes is an array, e.g. <code>[10, 25]</code>)
                </span>
                <button style={S.miniBtn} onClick={() => copy(exportTexts.markers, 'markers')}>
                  {copied === 'markers' ? 'Copied!' : 'Copy'}
                </button>
              </div>
              <textarea readOnly value={exportTexts.markers} style={{ ...S.textarea, height: 160 }} />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// ---- inline styles (self-contained, dark tool chrome) ----
const S: Record<string, React.CSSProperties> = {
  root: { position: 'fixed', inset: 0, display: 'flex', flexDirection: 'column', background: '#0f172a', color: '#e5e7eb', fontFamily: 'system-ui, sans-serif', fontSize: 13 },
  toolbar: { display: 'flex', alignItems: 'center', gap: 6, padding: '8px 12px', background: '#111827', borderBottom: '1px solid #1f2937', flex: 'none', flexWrap: 'wrap' },
  dim: { color: '#94a3b8', fontSize: 12 },
  dimHint: { color: '#64748b', fontSize: 11, marginBottom: 6 },
  drawBar: { flex: 'none', background: '#0e7490', color: '#fff', padding: '6px 12px', fontSize: 12, textAlign: 'center' },
  btn: { background: '#1f2937', color: '#e5e7eb', border: '1px solid #374151', borderRadius: 6, padding: '5px 10px', cursor: 'pointer', fontSize: 12 },
  btnOn: { background: '#0e7490', color: '#fff', border: '1px solid #0e7490', borderRadius: 6, padding: '5px 10px', cursor: 'pointer', fontSize: 12 },
  btnPrimary: { background: '#2563eb', color: '#fff', border: '1px solid #2563eb', borderRadius: 6, padding: '5px 12px', cursor: 'pointer', fontSize: 12, fontWeight: 600 },
  body: { flex: 1, display: 'flex', minHeight: 0 },
  canvasScroll: { flex: 1, overflow: 'auto', background: '#606AA5', display: 'flex', alignItems: 'flex-start' },
  panel: { width: 360, flex: 'none', borderLeft: '1px solid #1f2937', background: '#0b1220', padding: 12, overflowY: 'auto', display: 'flex', flexDirection: 'column' },
  tabs: { display: 'flex', gap: 4, background: '#111827', borderRadius: 8, padding: 3, flex: 'none' },
  tab: { flex: 1, background: 'transparent', color: '#94a3b8', border: 'none', borderRadius: 6, padding: '6px 8px', cursor: 'pointer', fontSize: 12 },
  tabOn: { flex: 1, background: '#334155', color: '#fff', border: 'none', borderRadius: 6, padding: '6px 8px', cursor: 'pointer', fontSize: 12, fontWeight: 600 },
  label: { fontSize: 11, textTransform: 'uppercase', letterSpacing: 0.5, color: '#94a3b8', marginBottom: 4 },
  issues: { background: 'rgba(245,158,11,0.10)', border: '1px solid rgba(245,158,11,0.35)', borderRadius: 8, padding: '8px 10px', fontSize: 12, lineHeight: 1.5, marginBottom: 12 },
  boxList: { display: 'flex', flexDirection: 'column', border: '1px solid #1f2937', borderRadius: 8, overflow: 'hidden' },
  boxRow: { display: 'flex', alignItems: 'center', gap: 8, padding: '6px 8px', border: 'none', borderBottom: '1px solid #1f2937', color: '#e5e7eb', cursor: 'pointer', textAlign: 'left', fontSize: 12 },
  rowNum: { flex: 'none', minWidth: 22, height: 18, padding: '0 4px', borderRadius: 4, color: '#0b1220', fontWeight: 700, fontSize: 11, display: 'inline-flex', alignItems: 'center', justifyContent: 'center' },
  selHead: { display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, fontWeight: 600 },
  grid: { display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 6 },
  field: { display: 'flex', flexDirection: 'column', gap: 2 },
  fieldName: { fontSize: 10, color: '#64748b' },
  input: { background: '#111827', border: '1px solid #374151', borderRadius: 5, color: '#e5e7eb', padding: '4px 6px', fontSize: 12, width: '100%', boxSizing: 'border-box' },
  assignedRow: { display: 'flex', alignItems: 'center', gap: 6, background: 'rgba(34,197,94,0.15)', border: '1px solid rgba(34,197,94,0.4)', borderRadius: 6, padding: '6px 8px' },
  miniBtn: { background: '#1f2937', color: '#e5e7eb', border: '1px solid #374151', borderRadius: 5, padding: '3px 8px', cursor: 'pointer', fontSize: 11 },
  miniBtnDanger: { background: 'rgba(239,68,68,0.15)', color: '#f87171', border: '1px solid rgba(239,68,68,0.4)', borderRadius: 5, padding: '3px 8px', cursor: 'pointer', fontSize: 11 },
  list: { display: 'flex', flexDirection: 'column', maxHeight: 260, overflowY: 'auto', border: '1px solid #1f2937', borderRadius: 6 },
  listRow: { display: 'flex', alignItems: 'flex-start', gap: 8, padding: '7px 8px', border: 'none', borderBottom: '1px solid #1f2937', color: '#e5e7eb', cursor: 'pointer', textAlign: 'left', fontSize: 12 },
  numBadge: { position: 'absolute', left: -1, top: -1, minWidth: 15, height: 15, padding: '0 3px', borderRadius: 3, color: '#0b1220', fontWeight: 700, fontSize: 10, lineHeight: '15px', textAlign: 'center', pointerEvents: 'none' },
  nameLabel: { position: 'absolute', left: 0, top: -17, fontSize: 10, lineHeight: '15px', padding: '0 5px', background: 'rgba(0,0,0,0.8)', color: '#fff', borderRadius: 3, whiteSpace: 'nowrap', pointerEvents: 'none', boxShadow: '0 1px 3px rgba(0,0,0,0.5)' },
  modalWrap: { position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.6)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 100, padding: 20 },
  modal: { background: '#0b1220', border: '1px solid #1f2937', borderRadius: 10, width: 720, maxWidth: '100%', maxHeight: '90vh', overflowY: 'auto', padding: 16 },
  modalHead: { display: 'flex', alignItems: 'center', gap: 10, marginBottom: 12 },
  warn: { background: 'rgba(245,158,11,0.15)', border: '1px solid rgba(245,158,11,0.4)', color: '#fbbf24', borderRadius: 6, padding: '8px 10px', fontSize: 12, marginBottom: 12, lineHeight: 1.5 },
  exportBlock: { marginBottom: 14 },
  exportHead: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginBottom: 4, fontSize: 12 },
  textarea: { width: '100%', height: 260, background: '#020617', border: '1px solid #1f2937', borderRadius: 6, color: '#cbd5e1', fontFamily: 'ui-monospace, monospace', fontSize: 11, padding: 8, boxSizing: 'border-box', resize: 'vertical' },
};
