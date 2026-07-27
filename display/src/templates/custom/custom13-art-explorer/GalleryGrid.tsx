import React from 'react';
import type { PlaylistItem } from '@/lib/types';
import { T, RADIUS, EASE, FONT_HEADING, FONT_BODY } from './tokens';
import { GalleryCard } from './GalleryCard';

// ==========================================
// GalleryGrid — the browse home.
//   An editorial header (title + category filter chips) above a responsive,
//   scrollable grid of type-aware cards. Tapping a card opens its detail view.
// ==========================================

export interface GridEntry {
  item: PlaylistItem;     // the representative item (document cover, or the media itself)
  isDocument: boolean;    // opens the reader instead of a still viewer
}

export interface GalleryGridProps {
  title: string;
  entries: GridEntry[];
  categories: string[];
  selectedCategory: string | null;
  onSelectCategory: (c: string | null) => void;
  onOpen: (index: number) => void;
  onActivity: () => void;
  scale: number;
  /** Fixed column count; 0/undefined = auto-fill by min card width. */
  columns?: number;
}

export function GalleryGrid(props: GalleryGridProps) {
  const { title, entries, categories, selectedCategory, onSelectCategory, onOpen, onActivity, scale } = props;

  const pad = Math.round(48 * scale);
  const minCard = Math.round(300 * scale);
  const gap = Math.round(28 * scale);

  const containerStyle: React.CSSProperties = {
    position: 'absolute', inset: 0,
    backgroundColor: T.paper,
    ...(T.gradient ? { backgroundImage: T.gradient } : null),
    display: 'flex', flexDirection: 'column',
    overflow: 'hidden',
  };

  const headerStyle: React.CSSProperties = {
    flexShrink: 0,
    padding: `${Math.round(40 * scale)}px ${pad}px ${Math.round(20 * scale)}px`,
    borderBottom: `1px solid ${T.line}`,
    display: 'flex', flexDirection: 'column', gap: Math.round(20 * scale),
  };

  const gridWrapStyle: React.CSSProperties = {
    flex: 1, minHeight: 0, overflowY: 'auto', WebkitOverflowScrolling: 'touch',
    padding: `${Math.round(32 * scale)}px ${pad}px ${Math.round(56 * scale)}px`,
    touchAction: 'pan-y',
  };

  const gridStyle: React.CSSProperties = {
    display: 'grid',
    gridTemplateColumns: props.columns && props.columns > 0
      ? `repeat(${props.columns}, minmax(0, 1fr))`
      : `repeat(auto-fill, minmax(${minCard}px, 1fr))`,
    gap,
  };

  const chip = (label: string, active: boolean, onTap: () => void) => (
    <button
      key={label}
      onPointerDown={(e) => { e.preventDefault(); onTap(); onActivity(); }}
      style={{
        ['--app-font-family' as string]: FONT_BODY,
        appearance: 'none', cursor: 'pointer',
        border: `1px solid ${active ? T.ink : T.line}`,
        backgroundColor: active ? T.ink : T.surface,
        color: active ? T.paper : T.ink,
        borderRadius: RADIUS.chip,
        padding: `${Math.round(9 * scale)}px ${Math.round(18 * scale)}px`,
        fontSize: Math.round(14 * scale), fontWeight: 600, letterSpacing: '0.01em',
        minHeight: 44, // touch target
        transition: `background-color 180ms ${EASE}, border-color 180ms ${EASE}, color 180ms ${EASE}`,
      }}
    >
      {label}
    </button>
  );

  return (
    <div style={containerStyle} onPointerDown={onActivity}>
      <div style={headerStyle}>
        <div style={{
          ['--app-font-family' as string]: FONT_HEADING,
          color: T.ink, fontSize: Math.round(34 * scale), fontWeight: 700,
          letterSpacing: '-0.02em', lineHeight: 1.05,
        }}>{title}</div>

        {categories.length > 0 && (
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: Math.round(10 * scale) }}>
            {chip('All', selectedCategory === null, () => onSelectCategory(null))}
            {categories.map((c) => chip(c, selectedCategory === c, () => onSelectCategory(c)))}
          </div>
        )}
      </div>

      <div style={gridWrapStyle}>
        {entries.length === 0 ? (
          <div style={{
            ['--app-font-family' as string]: FONT_BODY,
            color: T.inkMuted, fontSize: Math.round(16 * scale),
            padding: `${Math.round(48 * scale)}px 0`, textAlign: 'center',
          }}>
            No items in this category.
          </div>
        ) : (
          <div style={gridStyle}>
            {entries.map((e, i) => (
              <GalleryCard
                key={e.item.id + '-' + i}
                item={e.item}
                isDocument={e.isDocument}
                scale={scale}
                onTap={() => onOpen(i)}
              />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
