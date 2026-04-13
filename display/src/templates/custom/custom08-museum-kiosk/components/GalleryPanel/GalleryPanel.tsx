import type { GalleryId } from '../../types';
import { galleriesById } from '../../data/galleries';
import { galleryCardPositions } from '../../data/mapViewports';
import './GalleryPanel.css';

interface GalleryPanelProps {
  readonly galleryId: GalleryId | null;
  readonly visible: boolean;
}

export function GalleryPanel({ galleryId, visible }: GalleryPanelProps) {
  if (!visible || !galleryId) return null;

  const gallery = galleriesById[galleryId];
  if (!gallery) return null;

  const position = galleryCardPositions[galleryId] || { top: '50%', left: '48px' };

  return (
    <div
      className="gallery-card"
      style={{
        '--gallery-color': gallery.cardColor,
        top: position.top,
        left: position.left,
      } as React.CSSProperties}
    >
      <svg className="gallery-card__star" viewBox="0 0 20 20" aria-hidden="true">
        <circle cx="10" cy="10" r="9" fill="var(--gallery-color, #999)" />
        <polygon
          fill="#fffdfd"
          points="10 4.4 11.72 8.74 16.32 9.04 12.8 12.05 13.96 16.59 9.97 14.09 6 16.59 7.14 12.04 3.64 9.04 8.24 8.74 10 4.4"
        />
      </svg>
      <h2 className="gallery-card__title">{gallery.name}</h2>
      <p className="gallery-card__desc">{gallery.description}</p>
    </div>
  );
}
